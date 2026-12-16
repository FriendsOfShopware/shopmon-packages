import { env } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import { processPublicSync, processSyncToken, type DownloadPackageMessage } from "../src/sync";
import { processDownload } from "../src/download";
import { zipKey } from "../src/download-jobs";
import { zipFiles } from "./zip";

afterEach(() => vi.restoreAllMocks());

const sent = { metadata: { metrics: { backlogCount: 0, backlogBytes: 0 } } };

async function fixture(label: string, count = 1) {
  const name = "store/" + label;
  const versions = Array.from({ length: count }, (_, i) => `1.0.${i}`);
  const payload = {
    packages: {
      [name]: Object.fromEntries(
        versions.map((version) => [
          version,
          {
            name,
            version,
            dist: {
              type: "zip",
              url: "https://packages.shopware.com/download?downloadUrl=%2Fpackages%2Fpublic%2Fplugins%2Fexample",
            },
          },
        ]),
      ),
    },
  };
  const tokens = await env.DB.prepare("INSERT INTO tokens (token) VALUES (?), (?) RETURNING id")
    .bind(label + "-a", label + "-b")
    .all<{ id: number }>();
  const [first, second] = tokens.results.map((row) => row.id);
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => Response.json(payload));
  const send = vi.spyOn(env.DOWNLOAD_QUEUE, "sendBatch").mockResolvedValue(sent);
  const jobs = () =>
    send.mock.calls.flatMap(([items]) =>
      Array.from(items, (item) => item.body as DownloadPackageMessage),
    );
  const scope = async (id: number) =>
    JSON.parse(
      (await env.DB.prepare("SELECT packages FROM tokens WHERE id=?")
        .bind(id)
        .first<string>("packages"))!,
    );
  return { name, versions, first, second, fetch, send, jobs, scope };
}

it("reserves a single download across concurrent public and token syncs without losing scopes", async () => {
  const { name, versions, first, second, jobs, scope } = await fixture("shared");
  await Promise.all([
    processSyncToken(first, env),
    processSyncToken(second, env),
    processPublicSync(env, {
      cache: { purge: vi.fn().mockResolvedValue({ success: true, errors: [] }) },
    }),
  ]);
  expect(jobs()).toHaveLength(1);
  expect(await scope(first)).toEqual({ [name]: versions });
  expect(await scope(second)).toEqual({ [name]: versions });
  const row = await env.DB.prepare("SELECT * FROM download_jobs WHERE name=?").bind(name).first();
  expect(row).toMatchObject({ claim_id: jobs()[0].claimId });
  expect(JSON.stringify(row)).not.toContain("shared-a");
  expect(JSON.stringify(row)).not.toContain("shared-b");
});

it("releases only the failed batch for another queue send", async () => {
  const { first, send, jobs } = await fixture("partial", 101);
  send.mockResolvedValueOnce(sent).mockRejectedValueOnce(new Error("Queue unavailable"));
  await expect(processSyncToken(first, env)).rejects.toThrow("Queue unavailable");
  expect(send).toHaveBeenCalledTimes(2);
  send.mockClear();
  await processSyncToken(first, env);
  expect(jobs().map((job) => job.version)).toEqual(["1.0.100"]);
});

it("reclaims expired jobs and ignores stale or already completed deliveries", async () => {
  const { name, first, second, jobs, fetch } = await fixture("expired");
  await processSyncToken(first, env);
  await env.DB.prepare("UPDATE download_jobs SET expires_at=0 WHERE name=?").bind(name).run();
  await processSyncToken(second, env);
  expect(jobs()).toHaveLength(2);
  const [stale, current] = jobs();
  fetch.mockClear();
  await processDownload(stale, env);
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(new Response(await zipFiles({ a: new Uint8Array([1]) })));
  await processDownload(current, env);
  const read = vi.spyOn(env.PACKAGES_BUCKET, "head");
  await processDownload(current, env);
  expect(read).not.toHaveBeenCalled();
  expect(
    await env.DB.prepare("SELECT * FROM download_jobs WHERE name=?").bind(name).first(),
  ).toBeNull();
  await processSyncToken(first, env);
  expect(jobs()).toHaveLength(2);
});

it("keeps a transient failure retryable and lets another token take over after a denial", async () => {
  const { first, second, jobs, fetch } = await fixture("denied");
  await processSyncToken(first, env);
  fetch.mockResolvedValueOnce(new Response("try again", { status: 503 }));
  await expect(processDownload(jobs()[0], env)).rejects.toThrow("503");
  await processSyncToken(second, env);
  expect(jobs()).toHaveLength(1);
  fetch.mockResolvedValueOnce(new Response('"Plugin license not found."', { status: 403 }));
  await processDownload(jobs()[0], env);
  await processSyncToken(first, env);
  expect(jobs()).toHaveLength(1);
  await processSyncToken(second, env);
  expect(jobs()).toHaveLength(2);
  expect(jobs()[1].token).toBe("denied-b");
});

it("skips a rejected ZIP on subsequent syncs and publishes it when replaced", async () => {
  const { name, first, second, jobs, fetch } = await fixture("replaced");
  await processSyncToken(first, env);
  const key = zipKey(jobs()[0]);
  fetch.mockResolvedValueOnce(new Response("broken ZIP"));
  await processDownload(jobs()[0], env);
  await processSyncToken(second, env);
  expect(jobs()).toHaveLength(1);
  expect(await env.DB.prepare("SELECT * FROM packages WHERE name=?").bind(name).first()).toBeNull();
  await env.PACKAGES_BUCKET.put(key, await zipFiles({ valid: new Uint8Array([2]) }));
  await processSyncToken(first, env);
  expect(jobs()).toHaveLength(2);
  await processDownload(jobs()[1], env);
  expect(
    await env.DB.prepare("SELECT * FROM packages WHERE name=?").bind(name).first(),
  ).not.toBeNull();
  expect(
    await env.DB.prepare("SELECT * FROM checksum_failures WHERE key=?").bind(key).first(),
  ).toBeNull();
});

it("queues only 22 jobs for 15 token scopes sharing 22 missing versions", async () => {
  const { first, second, name, versions, jobs, scope } = await fixture("overlap", 22);
  const ids = [first, second];
  for (let i = 2; i < 15; i++) {
    const row = await env.DB.prepare("INSERT INTO tokens (token) VALUES (?) RETURNING id")
      .bind(`overlap-${i}`)
      .first<{ id: number }>();
    ids.push(row!.id);
  }
  for (let i = 0; i < ids.length; i += 5) {
    await Promise.all(ids.slice(i, i + 5).map((id) => processSyncToken(id, env)));
  }
  expect(
    jobs()
      .map((job) => job.version)
      .sort(),
  ).toEqual([...versions].sort());
  for (const id of ids) expect(await scope(id)).toEqual({ [name]: versions });
});

it("retries redirected download failures and resets source denials after the cooldown", async () => {
  const { first, name, jobs, fetch } = await fixture("cooldown");
  await processSyncToken(first, env);
  fetch
    .mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { Location: "https://archive.test/package.zip" },
      }),
    )
    .mockResolvedValueOnce(new Response("expired", { status: 403 }));
  await expect(processDownload(jobs()[0], env)).rejects.toThrow("403");
  fetch.mockResolvedValueOnce(new Response("denied", { status: 403 }));
  await processDownload(jobs()[0], env);
  await processSyncToken(first, env);
  expect(jobs()).toHaveLength(1);
  await env.DB.prepare("UPDATE download_jobs SET reset_at = 0 WHERE name=?").bind(name).run();
  await processSyncToken(first, env);
  expect(jobs()).toHaveLength(2);
});

it("rechecks the same ETag after a validator revision change", async () => {
  const { first, jobs, fetch } = await fixture("revision");
  await processSyncToken(first, env);
  const key = zipKey(jobs()[0]);
  fetch.mockResolvedValueOnce(new Response("invalid ZIP"));
  await processDownload(jobs()[0], env);
  await env.DB.prepare("UPDATE checksum_failures SET validator = 0 WHERE key=?").bind(key).run();
  await processSyncToken(first, env);
  expect(jobs()).toHaveLength(2);
  const read = vi.spyOn(env.PACKAGES_BUCKET, "get");
  await processDownload(jobs()[1], env);
  expect(read).toHaveBeenCalledTimes(1);
});
