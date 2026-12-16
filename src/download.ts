import { db, packages } from "./db/db";
import { writeChecksums } from "./checksum-failures";
import { finishDownload, isCurrentDownload, rejectSource, zipKey } from "./download-jobs";
import type { DownloadPackageMessage, PurgePackageCacheMessage } from "./sync";

export async function processDownload(message: DownloadPackageMessage, env: CloudflareBindings) {
  if (!(await isCurrentDownload(message))) return;
  const { name, version, composerJson, downloadUrl, token } = message;
  const r2Key = zipKey(message);

  const checksumKey = `packages/${name}/${version}.checksums.json`;
  let object = await env.PACKAGES_BUCKET.head(r2Key);
  const alreadyDownloaded = object !== null;

  if (!object) {
    // Download from upstream
    let response = await fetch(downloadUrl, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      redirect: "manual",
    });

    // Failures on a redirected URL may be temporary, even for a valid license.
    let redirected = false;
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("Location");
      if (location) {
        redirected = true;
        response = await fetch(new URL(location, downloadUrl).toString());
      }
    }

    if (!response.ok) {
      const errorMessage = await response.text();
      if (
        !redirected &&
        (errorMessage === '"Plugin license not found."' ||
          [400, 401, 403, 404].includes(response.status))
      ) {
        await rejectSource(env, message);
        console.warn(
          JSON.stringify({
            event: "download-source-rejected",
            name,
            version,
            status: response.status,
          }),
        );
        return;
      }
      throw new Error(
        `Failed to download ${name}@${version}: ${response.status} ${response.statusText} - ${errorMessage}`,
      );
    }

    // Upload to R2
    object = await env.PACKAGES_BUCKET.put(r2Key, response.body, {
      httpMetadata: { contentType: "application/zip" },
    });
  }

  if (!object) throw new Error(`Failed to store ${name}@${version}`);

  // Recover missing manifests on retries without downloading the ZIP again.
  if (!alreadyDownloaded || !(await env.PACKAGES_BUCKET.head(checksumKey))) {
    if (!(await writeChecksums(env.PACKAGES_BUCKET, object, checksumKey))) {
      await finishDownload(message);
      return;
    }
  }

  // Publish only after both the ZIP and its checksum manifest have been stored.
  await db.insert(packages).values({ name, version, composerJson }).onConflictDoNothing();

  // Enqueue cache invalidation for this package (deduplicated in batch handler)
  await env.DOWNLOAD_QUEUE.send({
    type: "purge-package-cache",
    name,
  } satisfies PurgePackageCacheMessage);
  await finishDownload(message);
}
