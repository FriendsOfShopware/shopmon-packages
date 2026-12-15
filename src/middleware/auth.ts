import { createMiddleware } from "hono/factory";
import { eq } from "drizzle-orm";
import { db, tokens } from "../db/db";

import { PUBLIC_SCOPE_KEY } from "../sync";
import { extractBearerToken, PUBLIC_CACHE_TAG } from "../cache";

export type AuthEnv = {
  Bindings: CloudflareBindings;
  Variables: { scope: Record<string, string[]> };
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
    c.set("scope", snapshot ? (await snapshot.json<AuthEnv["Variables"]>()).scope : {});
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

  const bearerToken = extractBearerToken(c.req.raw);
  if (!bearerToken) {
    return c.text("Unauthorized", 401);
  }

  const token = await db.select().from(tokens).where(eq(tokens.token, bearerToken)).get();

  if (!token) {
    return c.text("Unauthorized", 401);
  }

  c.set("scope", token.packages);
  await next();
});
