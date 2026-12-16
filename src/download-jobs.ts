import { and, eq } from "drizzle-orm";
import { db, downloadJobs } from "./db/db";
import { failedZipEtags } from "./checksum-failures";
import { queueBatches } from "./queue";
import type { DownloadPackageMessage } from "./sync";

// Leave room for a normal delivery and its retries. Abandoned jobs can be
// reclaimed by the next hourly sync even if a consumer runs out of CPU.
const LEASE_SECONDS = 30 * 60;
const SOURCE_COOLDOWN_SECONDS = 6 * 60 * 60;

type DownloadRequest = { body: DownloadPackageMessage };

export function zipKey({ name, version }: DownloadPackageMessage) {
  return `packages/${name}/${version}.zip`;
}

export async function queueDownloads(
  env: CloudflareBindings,
  requests: DownloadRequest[],
  sourceId: number,
) {
  if (!requests.length) return;
  const blocked = await failedZipEtags(requests.map(({ body }) => zipKey(body)));
  for (const [key, etag] of blocked) {
    if ((await env.PACKAGES_BUCKET.head(key))?.etag !== etag) blocked.delete(key);
  }
  // Account for the UUID and source when splitting jobs by serialized size.
  const eligible = requests
    .filter(({ body }) => !blocked.has(zipKey(body)))
    .map(({ body }) => ({ body: { ...body, sourceId, claimId: crypto.randomUUID() } }));
  for (const batch of queueBatches(eligible)) {
    // One atomic statement per batch. Recheck publication in case another
    // consumer finished since the sync read the package list.
    const keys = batch.map(({ body }) => [body.name, body.version, body.claimId]);
    const { results } = await env.DB.prepare(`
      INSERT INTO download_jobs (name, version, claim_id, expires_at)
      SELECT json_extract(j.value, '$[0]'), json_extract(j.value, '$[1]'), json_extract(j.value, '$[2]'), unixepoch() + ?
      FROM json_each(?) j
      WHERE NOT EXISTS (
        SELECT 1 FROM packages p
        WHERE p.name = json_extract(j.value, '$[0]') AND p.version = json_extract(j.value, '$[1]')
      )
      ON CONFLICT(name, version) DO UPDATE SET
        claim_id = excluded.claim_id, expires_at = excluded.expires_at
      WHERE download_jobs.expires_at <= unixepoch()
        AND (download_jobs.reset_at <= unixepoch() OR NOT EXISTS (
          SELECT 1 FROM json_each(download_jobs.rejected_sources) WHERE value = ?
        ))
      RETURNING claim_id
    `)
      .bind(LEASE_SECONDS, JSON.stringify(keys), sourceId)
      .all<{ claim_id: string }>();
    if (!results.length) continue;
    const claimed = new Set(results.map((row) => row.claim_id));
    const jobs = batch.filter(({ body }) => claimed.has(body.claimId));
    try {
      await env.DOWNLOAD_QUEUE.sendBatch(jobs);
    } catch (error) {
      // Keep earlier, successfully sent batches reserved on a partial failure.
      await env.DB.prepare(
        "UPDATE download_jobs SET claim_id = '', expires_at = 0 WHERE claim_id IN (SELECT value FROM json_each(?))",
      )
        .bind(JSON.stringify([...claimed]))
        .run();
      throw error;
    }
  }
}

function ownsClaim(job: DownloadPackageMessage) {
  return and(
    eq(downloadJobs.name, job.name),
    eq(downloadJobs.version, job.version),
    eq(downloadJobs.claimId, job.claimId!),
  );
}

export async function isCurrentDownload(job: DownloadPackageMessage) {
  if (!job.claimId) return true;
  return !!(await db
    .select({ id: downloadJobs.claimId })
    .from(downloadJobs)
    .where(ownsClaim(job))
    .get());
}

export async function finishDownload(job: DownloadPackageMessage) {
  if (job.claimId) await db.delete(downloadJobs).where(ownsClaim(job));
}

// A denied token should not block another source or win the next sync again.
// Source 0 is anonymous. No credentials are persisted in the job table.
export async function rejectSource(env: CloudflareBindings, job: DownloadPackageMessage) {
  if (!job.claimId || job.sourceId === undefined) return;
  await env.DB.prepare(`
    UPDATE download_jobs SET claim_id = '', expires_at = 0,
      rejected_sources = CASE WHEN reset_at <= unixepoch() THEN json_array(?)
        ELSE json_insert(rejected_sources, '$[#]', ?) END,
      reset_at = CASE WHEN reset_at <= unixepoch() THEN unixepoch() + ? ELSE reset_at END
    WHERE name = ? AND version = ? AND claim_id = ?
  `)
    .bind(job.sourceId, job.sourceId, SOURCE_COOLDOWN_SECONDS, job.name, job.version, job.claimId)
    .run();
}
