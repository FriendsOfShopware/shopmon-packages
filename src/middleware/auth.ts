import { createMiddleware } from "hono/factory";
import { eq } from "drizzle-orm";
import { db, tokens } from "../db/db";

import { PUBLIC_SCOPE_KEY } from "../sync";
import { extractBearerToken } from "../cache";

export type AuthEnv = {
  Bindings: CloudflareBindings;
  Variables: { scope: Record<string, string[]> };
};

export const authMiddleware = createMiddleware<AuthEnv>(async (c, next) => {
  if (c.req.header("Authorization") === undefined) {
    const snapshot = await c.env.PACKAGES_BUCKET.get(PUBLIC_SCOPE_KEY);
    c.set("scope", snapshot ? await snapshot.json<Record<string, string[]>>() : {});
    await next();
    c.header("Vary", "Authorization");
    c.header("Cache-Control", "no-store");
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
