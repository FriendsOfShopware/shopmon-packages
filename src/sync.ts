import { eq, inArray } from "drizzle-orm";
import { db, tokens, packages } from "./db/db";
import { PUBLIC_CACHE_TAG, purgeByCacheTags, purgeByToken } from "./cache";
import { sendInBatches } from "./queue";
import type { BackfillChecksumsMessage, GenerateChecksumsMessage } from "./checksum-backfill";

interface UpstreamPackageVersion {
  name: string;
  version: string;
  dist: { url: string; type: string };
  [key: string]: unknown;
}

interface UpstreamResponse {
  packages: Record<string, Record<string, UpstreamPackageVersion>>;
}

export interface SyncTokenMessage {
  type: "sync-token";
  tokenId: number;
}

export interface DownloadPackageMessage {
  type: "download-package";
  name: string;
  version: string;
  composerJson: Record<string, unknown>;
  downloadUrl: string;
  token?: string;
}

export interface PurgePackageCacheMessage {
  type: "purge-package-cache";
  name: string;
}

export type QueueMessage =
  | { type: "sync-public" }
  | SyncTokenMessage
  | DownloadPackageMessage
  | PurgePackageCacheMessage
  | BackfillChecksumsMessage
  | GenerateChecksumsMessage;

export async function enqueueSyncForAllTokens(env: CloudflareBindings) {
  await env.DOWNLOAD_QUEUE.send({ type: "sync-public" } satisfies QueueMessage);
  const allTokens = await db.select({ id: tokens.id, token: tokens.token }).from(tokens);

  const seen = new Set<string>();
  for (const token of allTokens) {
    if (seen.has(token.token)) continue;
    seen.add(token.token);

    await env.DOWNLOAD_QUEUE.send({
      type: "sync-token",
      tokenId: token.id,
    } satisfies SyncTokenMessage);
  }
}

export async function processSyncToken(
  tokenId: number,
  env: CloudflareBindings,
  ctx: Partial<ExecutionContext>,
) {
  const token = await db.select().from(tokens).where(eq(tokens.id, tokenId)).get();

  if (!token) {
    console.error(`Token ${tokenId} not found`);
    return;
  }

  console.log(`Syncing token ${token.id}...`);

  const response = await fetch("https://packages.shopware.com/packages.json", {
    headers: { Authorization: `Bearer ${token.token}` },
  });

  if (!response.ok) {
    console.error(`Failed to fetch packages for token ${token.id}: ${response.status}`);
    return;
  }

  const data = (await response.json()) as UpstreamResponse;
  const tokenPackages = await enqueueMissingPackages(data, env, token.token);

  const packagesChanged = JSON.stringify(token.packages) !== JSON.stringify(tokenPackages);

  await db
    .update(tokens)
    .set({
      packages: tokenPackages,
      lastSyncedAt: Math.floor(Date.now() / 1000),
    })
    .where(eq(tokens.token, token.token));

  if (packagesChanged) {
    await purgeByToken(token.token, env, ctx);
  }

  console.log(`Finished syncing token ${token.id}`);
}

export const PUBLIC_SCOPE_KEY = "composer/public-versions.json";

export async function processPublicSync(env: CloudflareBindings, ctx: Partial<ExecutionContext>) {
  const previous = await env.PACKAGES_BUCKET.head(PUBLIC_SCOPE_KEY);
  const response = await fetch("https://packages.shopware.com/packages.json");
  if (!response.ok) throw new Error(`Public package sync failed: ${response.status}`);
  const data = (await response.json()) as UpstreamResponse;

  // The anonymous index also lists /download/dependency URLs that require a token.
  for (const [name, versions] of Object.entries(data.packages)) {
    for (const [version, pkg] of Object.entries(versions)) {
      const url = new URL(pkg.dist.url);
      if (
        url.origin !== "https://packages.shopware.com" ||
        url.pathname !== "/download" ||
        !url.searchParams.get("downloadUrl")?.startsWith("/packages/public/plugins/")
      ) {
        delete versions[version];
      }
    }
    if (!Object.keys(versions).length) delete data.packages[name];
  }

  const scope = await enqueueMissingPackages(data, env);
  // Replace the full list so delisted versions lose access even if their ZIP remains.
  // A unique revision changes the ETag even if two refreshes have identical lists.
  // On a conflict the queue retries the entire sync with fresh upstream data.
  const published = await env.PACKAGES_BUCKET.put(
    PUBLIC_SCOPE_KEY,
    JSON.stringify({ revision: crypto.randomUUID(), scope }),
    { onlyIf: previous ? { etagMatches: previous.etag } : { etagDoesNotMatch: "*" } },
  );
  if (!published) throw new Error("Concurrent public sync changed the snapshot");
  await purgeByCacheTags([PUBLIC_CACHE_TAG], env, ctx);
}

async function enqueueMissingPackages(
  data: UpstreamResponse,
  env: CloudflareBindings,
  token?: string,
) {
  const tokenPackages: Record<string, string[]> = {};

  const packageNames = Object.keys(data.packages);
  for (const name of packageNames) {
    tokenPackages[name] = Object.keys(data.packages[name]);
  }

  // Query existing versions for these package names
  const existingPackages = new Set<string>();
  for (let i = 0; i < packageNames.length; i += 90) {
    const chunk = packageNames.slice(i, i + 90);
    const rows = await db
      .select({ name: packages.name, version: packages.version })
      .from(packages)
      .where(inArray(packages.name, chunk));
    for (const row of rows) {
      existingPackages.add(`${row.name}@${row.version}`);
    }
  }

  const downloadBatch: { body: DownloadPackageMessage }[] = [];

  for (const [packageName, versions] of Object.entries(data.packages)) {
    for (const [versionStr, composerData] of Object.entries(versions)) {
      if (existingPackages.has(`${packageName}@${versionStr}`)) {
        continue;
      }

      downloadBatch.push({
        body: {
          type: "download-package",
          name: packageName,
          version: versionStr,
          composerJson: composerData as Record<string, unknown>,
          downloadUrl: composerData.dist.url,
          token,
        },
      });
    }
  }

  await sendInBatches(env.DOWNLOAD_QUEUE, downloadBatch);

  return tokenPackages;
}
