import { describe, it, expect, beforeAll } from "vitest";
import { env, SELF } from "cloudflare:test";

async function seedPackage(name: string, version: string, composerJson: Record<string, unknown>) {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO packages (name, version, composer_json) VALUES (?, ?, ?)",
  )
    .bind(name, version, JSON.stringify(composerJson))
    .run();
}

type PublicListing = {
  packages: {
    name: string;
    description: string | null;
    latestVersion: string;
    versions: string[];
    firstMirrorId: number;
    lastMirrorId: number;
  }[];
  totalPackages: number;
  totalVersions: number;
  lastSyncedAt: number | null;
};

it("keeps the last sync visible when no versions are mirrored", async () => {
  await env.DB.prepare("INSERT INTO tokens (token, last_synced_at) VALUES ('empty', 123)").run();
  const res = await SELF.fetch("http://localhost/api/public/packages");
  expect(await res.json()).toEqual({
    packages: [],
    totalPackages: 0,
    totalVersions: 0,
    lastSyncedAt: 123,
  });
});

describe("public package listing", () => {
  beforeAll(async () => {
    await seedPackage("store/alpha", "1.0.0", {
      name: "store/alpha",
      version: "1.0.0",
      description: "Old description",
    });
    await seedPackage("store/alpha", "1.10.0", {
      name: "store/alpha",
      version: "1.10.0",
      description: "Alpha plugin",
      time: "2024-06-01T00:00:00+00:00",
      type: "shopware-platform-plugin",
      license: ["MIT", "GPL-3.0"],
      require: { php: ">=8.2", "shopware/core": ">=6.6 <6.8" },
      autoload: { "psr-4": { "Alpha\\": ["src/", "lib/"] } },
      dist: { url: "https://example.org/private-download", reference: "abc123def456" },
      source: { url: "https://example.org/private-source" },
      extra: { key: "private-data" },
    });
    await seedPackage("store/alpha", "1.2.0", {
      name: "store/alpha",
      version: "1.2.0",
      description: "Alpha plugin",
    });
    await seedPackage("store/beta", "2.0.0", {
      name: "store/beta",
      version: "2.0.0",
    });
  });

  it("GET /api/public/packages lists packages without authentication", async () => {
    const res = await SELF.fetch("http://localhost/api/public/packages");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");

    const body = (await res.json()) as PublicListing;
    expect(body.totalPackages).toBe(2);
    expect(body.totalVersions).toBe(4);

    const [alpha, beta] = body.packages;
    expect(alpha.name).toBe("store/alpha");
    expect(alpha.description).toBe("Alpha plugin");
    expect(alpha.latestVersion).toBe("1.10.0");
    expect(alpha.versions).toEqual(["1.10.0", "1.2.0", "1.0.0"]);
    expect(alpha).toMatchObject({
      type: "shopware-platform-plugin",
      license: "MIT, GPL-3.0",
      php: ">=8.2",
      shopwareCore: ">=6.6 <6.8",
      releasedAt: "2024-06-01T00:00:00+00:00",
    });
    expect(alpha.firstMirrorId).toBeLessThan(alpha.lastMirrorId);
    expect(alpha.lastMirrorId).toBeLessThan(beta.firstMirrorId);
    expect(JSON.stringify(body)).not.toContain("private-");

    expect(beta.name).toBe("store/beta");
    expect(beta.description).toBeNull();
    expect(beta.latestVersion).toBe("2.0.0");
  });

  it("GET /api/public/packages/:vendor/:name returns version details", async () => {
    const res = await SELF.fetch("http://localhost/api/public/packages/store/alpha");
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      name: string;
      description: string | null;
      license: string | null;
      latestVersion: string;
      versions: { version: string; releasedAt: string | null; shopwareCore: string | null }[];
    };
    expect(body.name).toBe("store/alpha");
    expect(body.description).toBe("Alpha plugin");
    expect(body.latestVersion).toBe("1.10.0");
    expect(body.versions.map((v) => v.version)).toEqual(["1.10.0", "1.2.0", "1.0.0"]);
    expect(body.versions[0].releasedAt).toBe("2024-06-01T00:00:00+00:00");
    expect(body.versions[0].shopwareCore).toBe(">=6.6 <6.8");
    expect(body.versions[0]).toMatchObject({ php: ">=8.2", distReference: "abc123def456" });
    expect(body.versions[1]).toMatchObject({ php: null, distReference: null });
    expect(body).toMatchObject({
      id: expect.any(Number),
      require: { php: ">=8.2", "shopware/core": ">=6.6 <6.8" },
      psr4: { "Alpha\\": ["src/", "lib/"] },
    });
    expect(JSON.stringify(body)).not.toContain("private-");
  });

  it("GET /api/public/packages/:vendor/:name returns 404 for unknown packages", async () => {
    const res = await SELF.fetch("http://localhost/api/public/packages/store/missing");
    expect(res.status).toBe(404);
  });

  it("keeps incomplete metadata usable and omits unrecognized archive references", async () => {
    await seedPackage("store/minimal", "dev-main", {
      dist: { reference: "https://example.org/private-download" },
      require: { php: null },
      autoload: { "psr-4": { invalid: [null] } },
    });
    const res = await SELF.fetch("http://localhost/api/public/packages/store/minimal");
    expect(await res.json()).toMatchObject({
      name: "store/minimal",
      license: null,
      require: {},
      psr4: {},
      versions: [{ version: "dev-main", php: null, distReference: null, releasedAt: null }],
    });
  });

  it("GET /api/tokens still requires the admin token", async () => {
    const res = await SELF.fetch("http://localhost/api/tokens");
    expect(res.status).toBe(401);
  });
});
