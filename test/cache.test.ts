import { describe, it, expect, beforeAll, vi } from "vitest";
import { createExecutionContext, createMessageBatch, env, SELF } from "cloudflare:test";
import worker, { CachedPackages } from "../src/index";
import type { QueueMessage } from "../src/sync";

const name = "vendor/plugin-a";
const index = "https://mirror.test/packages.json";
const metadata = `https://mirror.test/p2/${name}.json`;
const download = `https://mirror.test/download/${name}/1.0.0`;
const bearer = "Bearer cache-token-1";
const basic = `Basic ${btoa("user:cache-token-2")}`;

async function seedToken(token: string, packages: Record<string, string[]>) {
  await env.DB.prepare("INSERT INTO tokens (token, source, packages) VALUES (?, ?, ?)")
    .bind(token, "default", JSON.stringify(packages))
    .run();
}

// Vitest runs the entrypoint but doesn't implement Workers Cache. Reuse its actual
// response for identical requests to exercise the gateway on simulated hits.
function gateway() {
  const entries = new Map<string, Response>();
  const inner = createExecutionContext().exports.CachedPackages;
  const fetch = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
    const request = new Request(input, init);
    expect(request.headers.has("Authorization")).toBe(false);
    expect(request.headers.has("Cookie")).toBe(false);
    expect(request.url).not.toContain("client-query");
    const hit = entries.get(request.url);
    if (hit) return hit.clone();
    const response = await inner.fetch(request);
    if (response.headers.get("Cache-Control")?.includes("s-maxage")) {
      entries.set(request.url, response.clone());
    }
    return response;
  });
  function get(url: string, authorization: string) {
    const ctx = createExecutionContext();
    Object.defineProperty(ctx, "exports", { value: { CachedPackages: { fetch } } });
    return worker.fetch(
      new Request(url, { headers: { Authorization: authorization, Cookie: "a=b" } }),
      env,
      ctx,
    );
  }
  return { entries, fetch, get };
}

describe("Composer caching", () => {
  beforeAll(async () => {
    await seedToken("cache-token-1", { [name]: ["1.0.0"] });
    await seedToken("cache-token-2", { [name]: ["1.0.0", "2.0.0"], "vendor/plugin-b": ["2.0.0"] });
    for (const version of ["1.0.0", "2.0.0"]) {
      await env.DB.prepare("INSERT INTO packages (name, version, composer_json) VALUES (?, ?, ?)")
        .bind(
          name,
          version,
          JSON.stringify({ name, version, dist: { url: "https://upstream.test" } }),
        )
        .run();
    }
    await env.PACKAGES_BUCKET.put(`packages/${name}/1.0.0.zip`, "zip");
  });

  it("builds each index directly from the caller's scope", async () => {
    const { get, fetch } = gateway();
    expect(await (await get(index, bearer)).json()).toMatchObject({ "available-packages": [name] });
    expect(await (await get(index, basic)).json()).toMatchObject({
      "available-packages": [name, "vendor/plugin-b"],
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("shares raw metadata and ZIPs across credentials and filters each response", async () => {
    const { entries, get, fetch } = gateway();
    const full = await get(metadata + "?client-query=1", basic);
    expect(await full.json()).toMatchObject({
      packages: { [name]: [{ version: "1.0.0" }, { version: "2.0.0" }] },
    });
    const limited = await get(metadata.replace("mirror.test", "second.test"), bearer);
    expect(await limited.json()).toEqual({
      packages: {
        [name]: [
          {
            name,
            version: "1.0.0",
            dist: { type: "zip", url: download.replace("mirror.test", "second.test") },
          },
        ],
      },
    });
    for (const authorization of [basic, bearer]) {
      const zip = await get(download, authorization);
      expect(await zip.bytes()).toEqual(new TextEncoder().encode("zip"));
    }
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(entries.size).toBe(2);
    const [rows, archive] = [...entries.values()];
    expect(rows.headers.get("Cache-Tag")).toBe(`p-${name}`);
    expect(rows.headers.get("Cache-Control")).toBe("s-maxage=300");
    expect(await rows.text()).not.toContain("upstream.test");
    expect(archive.headers.get("Cache-Control")).toBe("s-maxage=2592000");
  });

  it("reads metadata from the primary on a miss and only reads the token on a hit", async () => {
    const { get } = gateway();
    const sessions = vi.spyOn(env.DB, "withSession");
    try {
      expect((await get(metadata, bearer)).status).toBe(200);
      expect(sessions.mock.calls).toEqual([["first-primary"], ["first-primary"]]);
      sessions.mockClear();
      expect((await get(metadata, basic)).status).toBe(200);
      expect(sessions.mock.calls).toEqual([["first-primary"]]);
    } finally {
      sessions.mockRestore();
    }
  });

  it("applies scope changes and revocation even with warm entries", async () => {
    const { get, fetch } = gateway();
    await seedToken("changing", { [name]: ["1.0.0"] });
    const auth = "Bearer changing";
    expect((await get(metadata, auth)).status).toBe(200);
    expect((await get(download, auth)).status).toBe(200);
    await env.DB.prepare("UPDATE tokens SET packages = ? WHERE token = 'changing'")
      .bind(JSON.stringify({ [name]: ["2.0.0"] }))
      .run();
    expect(await (await get(metadata, auth)).json()).toMatchObject({
      packages: { [name]: [{ version: "2.0.0" }] },
    });
    expect((await get(download, auth)).status).toBe(403);
    const token = await env.DB.prepare("SELECT id FROM tokens WHERE token = 'changing'").first<{
      id: number;
    }>();
    const deleted = await SELF.fetch(`https://mirror.test/api/tokens/${token!.id}`, {
      method: "DELETE",
      headers: { Authorization: "Bearer test-api-token" },
    });
    expect(deleted.status).toBe(200);
    for (const url of [index, metadata, download]) {
      expect((await get(url, auth)).status).toBe(401);
    }
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("keeps authenticated responses and internal misses out of shared caches", async () => {
    for (const url of [index, metadata, download]) {
      const res = await SELF.fetch(url, { headers: { Authorization: bearer } });
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      expect(res.headers.get("Cache-Tag")).toBeNull();
      expect(res.headers.get("Vary")).toBe("Authorization");
    }
    const { get, entries } = gateway();
    expect((await get(metadata.replace("plugin-a", "plugin-b"), basic)).status).toBe(404);
    expect((await get(download.replace("1.0.0", "2.0.0"), basic)).status).toBe(404);
    expect(entries.size).toBe(0);
  });

  it("allows anonymous access but rejects invalid credentials", async () => {
    const res = await SELF.fetch(index);
    expect(res.status).toBe(200);
    expect(res.headers.get("Vary")).toBe("Authorization");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const invalid = await SELF.fetch(index, { headers: { Authorization: "Bearer invalid-token" } });
    expect(invalid.status).toBe(401);
    expect(invalid.headers.get("Cache-Control")).toContain("no-store");
  });

  it("purges a published package once per entrypoint and propagates purge failures", async () => {
    const outer = vi.fn().mockResolvedValue({ success: true, errors: [] });
    const inner = vi.fn().mockResolvedValue({ success: true, errors: [] });
    const ctx = createExecutionContext();
    const innerCtx = createExecutionContext();
    Object.defineProperty(innerCtx, "cache", { value: { purge: inner } });
    Object.defineProperty(ctx, "cache", { value: { purge: outer } });
    Object.defineProperty(ctx, "exports", {
      value: { CachedPackages: new CachedPackages(innerCtx, env) },
    });
    const batch = () =>
      createMessageBatch<QueueMessage>(
        "package-downloads",
        ["a", "b"].map((id) => ({
          id,
          timestamp: new Date(),
          attempts: 1,
          body: { type: "purge-package-cache", name },
        })),
      );
    await worker.queue(batch(), env, ctx);
    for (const purge of [outer, inner])
      expect(purge).toHaveBeenCalledExactlyOnceWith({ tags: [`p-${name}`] });
    inner.mockResolvedValueOnce({ success: false, errors: [{ message: "rate limited" }] });
    await expect(worker.queue(batch(), env, ctx)).rejects.toThrow("rate limited");
  });
});
