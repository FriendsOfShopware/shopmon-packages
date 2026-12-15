import { env } from "cloudflare:workers";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

export const db = drizzle(env.DB, { schema });

export function createReadSession(
  database: D1Database,
  constraint: D1SessionConstraint,
): Pick<typeof db, "select"> {
  const session = database.withSession(constraint);
  // Drizzle types require the full binding, but selects only use prepare().
  return drizzle(session as unknown as D1Database, { schema });
}

export * from "./schema";
