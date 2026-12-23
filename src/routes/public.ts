import type { Context } from "hono";
import { eq, max, min, sql } from "drizzle-orm";
import { createReadSession, packages, tokens } from "../db/db";

// Compares composer-style versions ("2.1.0", "v1.0.0-rc1") newest-first.
function compareVersionsDesc(a: string, b: string): number {
  const parse = (v: string) => {
    const [release, preRelease] = v.replace(/^v/i, "").split("-", 2);
    return {
      parts: release.split(".").map((p) => Number.parseInt(p, 10) || 0),
      preRelease: preRelease ?? null,
    };
  };
  const pa = parse(a);
  const pb = parse(b);

  for (let i = 0; i < Math.max(pa.parts.length, pb.parts.length); i++) {
    const diff = (pb.parts[i] ?? 0) - (pa.parts[i] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }

  // A release is newer than its own pre-releases.
  if (pa.preRelease === pb.preRelease) {
    return 0;
  }
  if (pa.preRelease === null) {
    return -1;
  }
  if (pb.preRelease === null) {
    return 1;
  }
  return pb.preRelease.localeCompare(pa.preRelease);
}

function text(value: unknown) {
  return typeof value === "string" ? value : null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function metadata(composer: Record<string, unknown>) {
  const require = record(composer.require);
  return {
    description: text(composer.description),
    type: text(composer.type),
    license:
      [composer.license]
        .flat()
        .filter((item) => typeof item === "string")
        .join(", ") || null,
    releasedAt: text(composer.time),
    php: text(require.php),
    shopwareCore: text(require["shopware/core"]),
  };
}

function distReference(composer: Record<string, unknown>) {
  const reference = text(record(composer.dist).reference);
  return reference && /^[a-f\d]{7,64}$/i.test(reference) ? reference : null;
}

// SQLite evaluates this uncorrelated subquery once per statement.
const lastSyncedAt = sql<number | null>`(SELECT max(${tokens.lastSyncedAt}) FROM ${tokens})`;

export async function getPublicPackageDetail(c: Context<{ Bindings: CloudflareBindings }>) {
  const name = `${c.req.param("vendor")}/${c.req.param("name")}`;
  const db = createReadSession(c.env.DB, "first-unconstrained");
  const rows = await db
    .select({
      id: packages.id,
      version: packages.version,
      composerJson: packages.composerJson,
      lastSyncedAt,
    })
    .from(packages)
    .where(eq(packages.name, name));

  if (rows.length === 0) {
    return c.notFound();
  }

  rows.sort((a, b) => compareVersionsDesc(a.version, b.version));
  const { id, version, composerJson: latest } = rows[0];
  const { description, type, license } = metadata(latest);
  const homepage = text(latest.homepage);
  const versions = rows.map(({ version, composerJson }) => {
    const { releasedAt, php, shopwareCore } = metadata(composerJson);
    return { version, releasedAt, php, shopwareCore, distReference: distReference(composerJson) };
  });

  // Only publish the fields needed by the inspector. Upstream dist URLs, source
  // credentials and arbitrary plugin configuration must stay out of public JSON.
  const require = Object.fromEntries(
    Object.entries(record(latest.require)).filter(([, value]) => typeof value === "string"),
  );
  const psr4 = Object.fromEntries(
    Object.entries(record(record(latest.autoload)["psr-4"])).filter(
      ([, path]) =>
        typeof path === "string" ||
        (Array.isArray(path) && path.every((p) => typeof p === "string")),
    ),
  );

  return c.json(
    {
      id,
      name,
      description,
      type,
      homepage,
      license,
      latestVersion: version,
      versions,
      require,
      psr4,
      lastSyncedAt: rows[0].lastSyncedAt,
    },
    200,
    { "Cache-Control": "public, max-age=300" },
  );
}

export async function listPublicPackages(c: Context<{ Bindings: CloudflareBindings }>) {
  const db = createReadSession(c.env.DB, "first-unconstrained");
  // IDs follow insertion order, independent of Composer version and release date.
  const groups = await db
    .select({
      name: packages.name,
      firstMirrorId: min(packages.id),
      lastMirrorId: max(packages.id),
      versionIds: sql<string>`json_group_object(${packages.version}, ${packages.id})`,
    })
    .from(packages)
    .groupBy(packages.name);

  let totalVersions = 0;
  const latestIds: number[] = [];
  const summaries = groups.map(({ versionIds, ...group }) => {
    const ids: Record<string, number> = JSON.parse(versionIds);
    const versions = Object.keys(ids).sort(compareVersionsDesc);
    latestIds.push(ids[versions[0]]);
    totalVersions += versions.length;
    return { ...group, latestVersion: versions[0], versions };
  });

  // Fetch metadata for just the latest version of each package in one query.
  const latest = latestIds.length
    ? await db
        .select({ name: packages.name, composerJson: packages.composerJson, lastSyncedAt })
        .from(packages)
        .where(sql`${packages.id} IN (SELECT value FROM json_each(${JSON.stringify(latestIds)}))`)
    : [];
  const [sync] = latest.length
    ? latest
    : await db.select({ lastSyncedAt: max(tokens.lastSyncedAt) }).from(tokens);
  const byName = new Map(latest.map((row) => [row.name, metadata(row.composerJson)]));
  const packageList = summaries
    .map((pkg) => ({ ...pkg, ...byName.get(pkg.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return c.json(
    {
      packages: packageList,
      totalPackages: packageList.length,
      totalVersions,
      lastSyncedAt: sync.lastSyncedAt,
    },
    200,
    { "Cache-Control": "public, max-age=300" },
  );
}
