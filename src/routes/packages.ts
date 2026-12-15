import type { Context } from "hono";
import { eq } from "drizzle-orm";
import { createReadSession, packages } from "../db/db";
import { extractBearerToken, withCacheHeaders } from "../cache";

import type { AuthEnv } from "../middleware/auth";

type AuthContext = Context<AuthEnv>;

export async function getPackagesJson(c: AuthContext) {
  const scope = c.get("scope");

  const response = c.json({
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

  const bearerToken = extractBearerToken(c.req.raw);
  if (bearerToken) {
    return withCacheHeaders(bearerToken, response);
  }
  return response;
}

export async function getPackageMetadata(c: AuthContext) {
  const scope = c.get("scope");
  const packageName = c.req.path.replace("/p2/", "").replace(".json", "");

  // Check if the caller has access to this package
  const allowedVersions = scope[packageName];
  if (!Array.isArray(allowedVersions)) {
    return c.notFound();
  }

  const db = c.get("readDb") ?? createReadSession(c.env.DB, "first-unconstrained");
  const allVersions = await db.select().from(packages).where(eq(packages.name, packageName));

  // Filter to only versions the caller has access to
  const versionList = allVersions
    .filter((pkg) => allowedVersions.includes(pkg.version))
    .map((pkg) => {
      const composerData = { ...pkg.composerJson } as Record<string, unknown>;
      composerData.dist = {
        url: new URL(`/download/${pkg.name}/${pkg.version}`, c.req.url).toString(),
        type: "zip",
      };
      return composerData;
    });

  if (versionList.length === 0) {
    return c.notFound();
  }

  const response = c.json({
    packages: {
      [packageName]: versionList,
    },
  });

  const bearerToken = extractBearerToken(c.req.raw);
  if (bearerToken) {
    return withCacheHeaders(bearerToken, response, [`p-${packageName}`]);
  }
  response.headers.set("Cache-Tag", `p-${packageName}`);
  return response;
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

  const r2Key = `packages/${name}/${version}.zip`;
  const object = await c.env.PACKAGES_BUCKET.get(r2Key);

  if (!object) {
    return c.text("Package not found", 404);
  }

  const response = new Response(object.body, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${name.replace(/\//g, "-")}-${version}.zip"`,
    },
  });

  const bearerToken = extractBearerToken(c.req.raw);
  if (bearerToken) {
    return withCacheHeaders(bearerToken, response);
  }
  return response;
}
