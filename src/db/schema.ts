import {
  sqliteTable,
  text,
  integer,
  uniqueIndex,
  index,
  primaryKey,
} from "drizzle-orm/sqlite-core";

export const tokens = sqliteTable(
  "tokens",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    token: text("token").notNull(),
    source: text("source").notNull().default("default"),
    packages: text("packages", { mode: "json" })
      .notNull()
      .default({})
      .$type<Record<string, string[]>>(),
    lastSyncedAt: integer("last_synced_at"),
  },
  (table) => [
    index("tokens_token_idx").on(table.token),
    index("tokens_source_idx").on(table.source),
  ],
);

export const packages = sqliteTable(
  "packages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    version: text("version").notNull(),
    composerJson: text("composer_json", { mode: "json" })
      .notNull()
      .$type<Record<string, unknown>>(),
  },
  (table) => [uniqueIndex("packages_name_version_idx").on(table.name, table.version)],
);

export const downloadJobs = sqliteTable(
  "download_jobs",
  {
    name: text("name").notNull(),
    version: text("version").notNull(),
    claimId: text("claim_id").notNull(),
    expiresAt: integer("expires_at").notNull(),
    rejectedSources: text("rejected_sources", { mode: "json" })
      .notNull()
      .default([])
      .$type<number[]>(),
    resetAt: integer("reset_at").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.name, table.version] }),
    index("download_jobs_claim_idx").on(table.claimId),
  ],
);

export const checksumFailures = sqliteTable("checksum_failures", {
  key: text("key").primaryKey(),
  etag: text("etag").notNull(),
  validator: integer("validator").notNull(),
  reason: text("reason").notNull(),
  failedAt: integer("failed_at").notNull(),
});
