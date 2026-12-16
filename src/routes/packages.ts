import type { Context } from "hono";
import { getArchive, getVersions } from "../package-cache";
import type { AuthEnv } from "../middleware/auth";

type AuthContext = Context<AuthEnv>;

export async function getPackagesJson(c: AuthContext) {
  const scope = c.get("scope");

  return c.json({
    "metadata-url": "/p2/%package%.json",
    "available-packages": Object.keys(scope).sort(),
    ...(c.env.SECURITY_ADVISORIES_URL
      ? {
          "security-advisories": {
            metadata: false,
            "api-url": c.env.SECURITY_ADVISORIES_URL,
          },
        }
      : {}),
  });
}

export async function getPackageMetadata(c: AuthContext) {
  const scope = c.get("scope");
  const packageName = c.req.path.replace("/p2/", "").replace(".json", "");

  // Check if the caller has access to this package
  const allowedVersions = scope[packageName];
  if (!Array.isArray(allowedVersions)) {
    return c.notFound();
  }

  const cache = c.get("packageCache");
  const allVersions = await getVersions(c.env, packageName, cache);

  // Filter to only versions the caller has access to
  const versionList = allVersions
    .filter((pkg) => allowedVersions.includes(pkg.version))
    .map((pkg) => ({
      ...pkg.composerJson,
      dist: {
        url: new URL(`/download/${packageName}/${pkg.version}`, c.req.url).toString(),
        type: "zip",
      },
    }));

  if (versionList.length === 0) {
    return c.notFound();
  }

  if (!cache) c.header("Cache-Tag", `p-${packageName}`);
  return c.json({
    packages: {
      [packageName]: versionList,
    },
  });
}

export async function downloadPackage(c: AuthContext) {
  const scope = c.get("scope");
  const path = c.req.path.replace("/download/", "");
  const lastSlash = path.lastIndexOf("/");
  const name = path.substring(0, lastSlash);
  const version = path.substring(lastSlash + 1);

  // Check if the caller has access to this package+version
  const allowedVersions = scope[name];
  if (!Array.isArray(allowedVersions) || !allowedVersions.includes(version)) {
    return c.req.header("Authorization") === undefined
      ? c.text("Unauthorized", 401)
      : c.text("Forbidden", 403);
  }

  const body = await getArchive(c.env, name, version, c.get("packageCache"));
  if (!body) {
    return c.text("Package not found", 404);
  }

  return c.body(body, 200, {
    "Content-Type": "application/zip",
    "Content-Disposition": `attachment; filename="${name.replace(/\//g, "-")}-${version}.zip"`,
  });
}
