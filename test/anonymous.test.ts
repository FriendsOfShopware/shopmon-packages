import worker from "../src/index";
import { env as testEnv, SELF } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import {
  enqueueSyncForAllTokens,
  processPublicSync,
  type DownloadPackageMessage,
} from "../src/sync";
import { processDownload } from "../src/download";
import { zipFiles } from "./zip";

const env = testEnv as CloudflareBindings;

afterEach(() => vi.restoreAllMocks());

it("queues a public sync even with no registered tokens", async () => {
  const send = vi.spyOn(env.DOWNLOAD_QUEUE, "send");
  await enqueueSyncForAllTokens(env);
  expect(send).toHaveBeenCalledWith({ type: "sync-public" });
});

it("mirrors public plugin versions without granting access to other cached ZIPs", async () => {
  const purge = vi.fn().mockResolvedValue({ success: true, errors: [] });
  const ctx = { cache: { purge } };
  const name = "store.shopware.com/example";
  const dependency = "vendor/dependency";
  const url =
    "https://packages.shopware.com/download?downloadUrl=%2Fpackages%2Fpublic%2Fplugins%2FExample%2Fbinaries%2F1.0.0";
  const plugin = { name, version: "1.0.0", dist: { url, type: "zip" } };
  const payload = {
    packages: {
      [name]: { "1.0.0": plugin },
      [dependency]: {
        "2.0.0": {
          name: dependency,
          version: "2.0.0",
          dist: {
            url: "https://packages.shopware.com/download/dependency?dependencyId=123",
            type: "zip",
          },
        },
      },
    },
  };
  for (const cached of [name, dependency]) {
    await env.DB.prepare("INSERT INTO packages (name,version,composer_json) VALUES (?, '2.0.0', ?)")
      .bind(cached, JSON.stringify({ name: cached, version: "2.0.0" }))
      .run();
    await env.PACKAGES_BUCKET.put(`packages/${cached}/2.0.0.zip`, "private");
  }
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(payload));
  const send = vi.spyOn(env.DOWNLOAD_QUEUE, "sendBatch");
  await processPublicSync(env, ctx);
  expect(fetch).toHaveBeenCalledWith("https://packages.shopware.com/packages.json");
  const jobs = [...send.mock.calls[0][0]];
  expect(jobs).toHaveLength(1);
  const zip = await zipFiles({ "Example/file.txt": new TextEncoder().encode("hello") });
  fetch.mockResolvedValueOnce(new Response(zip));
  await processDownload(jobs[0].body as DownloadPackageMessage, env);
  expect(fetch).toHaveBeenLastCalledWith(url, { headers: {}, redirect: "manual" });
  fetch.mockRestore();

  const index = await SELF.fetch("https://mirror.test/packages.json");
  expect(await index.json()).toMatchObject({ "available-packages": [name] });
  const metadata = await SELF.fetch(`https://mirror.test/p2/${name}.json`);
  const downloadUrl = `https://mirror.test/download/${name}/1.0.0`;
  expect(metadata.headers.get("Cache-Tag")).toContain(`p-${name}`);
  expect(await metadata.json()).toEqual({
    packages: { [name]: [{ ...plugin, dist: { url: downloadUrl, type: "zip" } }] },
  });
  const download = await SELF.fetch(downloadUrl);
  for (const res of [index, metadata, download]) {
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=60");
    expect(res.headers.get("Vary")).toBe("Authorization");
    expect(res.headers.get("Cache-Tag")).toContain("composer-public");
  }
  expect(new Uint8Array(await download.arrayBuffer())).toEqual(zip);
  for (const cached of [name, dependency]) {
    expect((await SELF.fetch(`https://mirror.test/download/${cached}/2.0.0`)).status).toBe(401);
  }

  const refresh = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({ packages: {} }));
  await processPublicSync(env, ctx);
  refresh.mockRestore();
  expect(purge).toHaveBeenCalledTimes(2);
  expect(purge).toHaveBeenLastCalledWith({ tags: ["composer-public"] });
  expect((await SELF.fetch(downloadUrl)).status).toBe(401);
  expect((await SELF.fetch(`https://mirror.test/p2/${name}.json`)).status).toBe(404);
});

it("rejects an older public sync even when the newer list is unchanged", async () => {
  const ctx = { cache: { purge: vi.fn().mockResolvedValue({ success: true, errors: [] }) } };
  const empty = () => Response.json({ packages: {} });
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(empty());
  await processPublicSync(env, ctx);
  const paused = Promise.withResolvers<Response>();
  const started = Promise.withResolvers<void>();
  fetch
    .mockImplementationOnce(() => {
      started.resolve();
      return paused.promise;
    })
    .mockResolvedValueOnce(empty());
  const older = processPublicSync(env, ctx);
  await started.promise;
  await processPublicSync(env, ctx);
  paused.resolve(empty());
  await expect(older).rejects.toThrow("Concurrent public sync");
  expect(ctx.cache.purge).toHaveBeenCalledTimes(2);
});

it("limits anonymous misses before reading R2", async () => {
  const limit = vi.spyOn(env.ANONYMOUS_LIMIT, "limit").mockResolvedValue({ success: false });
  const read = vi.spyOn(env.PACKAGES_BUCKET, "get");
  const response = await worker.fetch(
    new Request("https://mirror.test/packages.json", {
      headers: { "CF-Connecting-IP": "192.0.2.5" },
    }),
    env,
  );
  expect(limit).toHaveBeenCalledWith({ key: "192.0.2.5" });
  expect(response.status).toBe(429);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(read).not.toHaveBeenCalled();
});
