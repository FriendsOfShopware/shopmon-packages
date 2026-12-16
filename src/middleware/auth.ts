import { createMiddleware } from "hono/factory";
import { eq } from "drizzle-orm";
import { createReadSession, tokens } from "../db/db";
import { PUBLIC_SCOPE_KEY } from "../sync";
import { PUBLIC_CACHE_TAG } from "../cache";

function extractBearerToken(request: Request): string | undefined {
  const authHeader = request.headers.get("Authorization");
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7);
  }
  if (authHeader?.startsWith("Basic ")) {
    try {
      return atob(authHeader.slice(6)).split(":")[1];
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export type AuthEnv = {
  Bindings: CloudflareBindings;
  Variables: {
    scope: Record<string, string[]>;
    packageCache?: Cloudflare.Exports["CachedPackages"];
  };
};

export const authMiddleware = createMiddleware<AuthEnv>(async (c, next) => {
  if (c.req.header("Authorization") === undefined) {
    const key = c.req.header("CF-Connecting-IP") ?? "unknown";
    if (!(await c.env.ANONYMOUS_LIMIT.limit({ key })).success) {
      c.header("Retry-After", "60");
      c.header("Cache-Control", "no-store");
      return c.text("Too many requests", 429);
    }
    const snapshot = await c.env.PACKAGES_BUCKET.get(PUBLIC_SCOPE_KEY);
    c.set(
      "scope",
      snapshot ? (await snapshot.json<Pick<AuthEnv["Variables"], "scope">>()).scope : {},
    );
    await next();
    c.header("Vary", "Authorization");
    if (snapshot && c.res.status === 200) {
      c.header("Cache-Control", "max-age=0, s-maxage=60, must-revalidate");
      c.header("Cache-Tag", PUBLIC_CACHE_TAG, { append: true });
    } else {
      c.header("Cache-Control", "no-store");
    }
    return;
  }

  // Only the internal, scope-independent data may be cached for authenticated requests.
  c.header("Cache-Control", "private, no-store");
  c.header("Vary", "Authorization");
  const bearerToken = extractBearerToken(c.req.raw);
  if (!bearerToken) {
    return c.text("Unauthorized", 401);
  }

  // Check revocations on the primary before accessing shared package data.
  const db = createReadSession(c.env.DB, "first-primary");
  const token = await db
    .select({ packages: tokens.packages })
    .from(tokens)
    .where(eq(tokens.token, bearerToken))
    .get();

  if (!token) {
    return c.text("Unauthorized", 401);
  }

  c.set("packageCache", c.executionCtx.exports.CachedPackages);
  c.set("scope", token.packages);
  await next();
});
