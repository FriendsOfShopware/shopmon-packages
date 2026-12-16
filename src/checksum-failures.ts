import { and, eq, inArray } from "drizzle-orm";
import { createChecksumManifest, InvalidZipError } from "./checksums";
import { db, checksumFailures } from "./db/db";

// Increment when a validator change can make a previously rejected ZIP valid.
const VALIDATOR = 1;

export async function failedZipEtags(keys: string[]) {
  const blocked = new Map<string, string>();
  for (let i = 0; i < keys.length; i += 90) {
    const failures = await db
      .select({ key: checksumFailures.key, etag: checksumFailures.etag })
      .from(checksumFailures)
      .where(
        and(
          eq(checksumFailures.validator, VALIDATOR),
          inArray(checksumFailures.key, keys.slice(i, i + 90)),
        ),
      );
    for (const { key, etag } of failures) blocked.set(key, etag);
  }
  return blocked;
}

// Also check on delivery for older queue messages, retries and explicit backfills.
export async function writeChecksums(bucket: R2Bucket, object: R2Object, checksumKey: string) {
  const { key, etag } = object;
  const previous = await db
    .select()
    .from(checksumFailures)
    .where(eq(checksumFailures.key, key))
    .get();
  if (previous?.etag === etag && previous.validator === VALIDATOR) return false;

  try {
    const manifest = await createChecksumManifest(bucket, object);
    const stored = await bucket.put(checksumKey, JSON.stringify(manifest), {
      httpMetadata: { contentType: "application/json" },
    });
    if (!stored) throw new Error(`Failed to store ${checksumKey}`);
  } catch (error) {
    // R2, D1 and runtime errors still go through normal queue retries.
    if (!(error instanceof InvalidZipError)) throw error;
    const failure = {
      etag,
      validator: VALIDATOR,
      reason: error.message.slice(0, 512),
      failedAt: Math.floor(Date.now() / 1000),
    };
    await db
      .insert(checksumFailures)
      .values({ key, ...failure })
      .onConflictDoUpdate({ target: checksumFailures.key, set: failure });
    console.warn(JSON.stringify({ event: "checksum-rejected", key, ...failure }));
    return false;
  }
  if (previous) {
    await db
      .delete(checksumFailures)
      .where(and(eq(checksumFailures.key, key), eq(checksumFailures.etag, previous.etag)));
  }
  return true;
}
