import { WorkerEntrypoint } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { purgeByCacheTags } from "./cache";
import { createReadSession, packages } from "./db/db";

async function readVersions(database: D1Database, name: string, constraint: D1SessionConstraint) {
  const db = createReadSession(database, constraint);
  return db
    .select({ version: packages.version, composerJson: packages.composerJson })
    .from(packages)
    .where(eq(packages.name, name));
}

function readZip(bucket: R2Bucket, name: string, version: string) {
  return bucket.get(`packages/${name}/${version}.zip`);
}

// Only the gateway calls this entrypoint. Build fresh requests without client headers,
// query parameters or credentials so all authorized callers share the same cache key.
function packageUrl(name: string, version?: string) {
  const url = new URL(
    version === undefined
      ? "https://packages.internal/metadata"
      : "https://packages.internal/archive.zip",
  );
  url.searchParams.set("name", name);
  if (version !== undefined) url.searchParams.set("version", version);
  return url.toString();
}

type PackageCache = Cloudflare.Exports["CachedPackages"];

export async function getVersions(env: CloudflareBindings, name: string, cache?: PackageCache) {
  if (!cache) return readVersions(env.DB, name, "first-unconstrained");

  const response = await cache.fetch(packageUrl(name));
  if (!response.ok) throw new Error(`Package metadata lookup failed: ${response.status}`);
  return response.json<Awaited<ReturnType<typeof readVersions>>>();
}

export async function getArchive(
  env: CloudflareBindings,
  name: string,
  version: string,
  cache?: PackageCache,
) {
  if (!cache) return (await readZip(env.PACKAGES_BUCKET, name, version))?.body;

  const response = await cache.fetch(packageUrl(name, version));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Package download failed: ${response.status}`);
  return response.body;
}

export class CachedPackages extends WorkerEntrypoint<CloudflareBindings> {
  async fetch(request: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const name = searchParams.get("name");
    const version = searchParams.get("version");
    if (name && pathname === "/metadata") {
      // Use the primary on a miss so a purge cannot repopulate from a lagging replica.
      const rows = await readVersions(this.env.DB, name, "first-primary");
      // The gateway builds the mirror URL. Omit upstream distribution links.
      for (const row of rows) delete row.composerJson.dist;
      return Response.json(rows, {
        headers: rows.length
          ? { "Cache-Control": "s-maxage=300", "Cache-Tag": `p-${name}` }
          : { "Cache-Control": "no-store" },
      });
    }
    if (name && version && pathname === "/archive.zip") {
      const object = await readZip(this.env.PACKAGES_BUCKET, name, version);
      if (object) {
        return new Response(object.body, {
          headers: { "Content-Type": "application/zip", "Cache-Control": "s-maxage=2592000" },
        });
      }
    }
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  // Workers Cache purges are scoped to the calling entrypoint.
  async purge(tags: string[]) {
    await purgeByCacheTags(tags, this.ctx);
  }
}
