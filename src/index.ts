import { Hono } from "hono";
import {
  enqueueSyncForAllTokens,
  processPublicSync,
  processSyncToken,
  type QueueMessage,
} from "./sync";
import { processDownload } from "./download";
import {
  processChecksumBackfill,
  processGenerateChecksums,
  type BackfillChecksumsMessage,
} from "./checksum-backfill";
import { getPackagesJson, getPackageMetadata, downloadPackage } from "./routes/packages";
import { createToken, listTokens, deleteToken, syncToken } from "./routes/tokens";
import { getPublicPackageDetail, listPublicPackages } from "./routes/public";
import { getPublicChecksums } from "./routes/checksums";
import { authMiddleware } from "./middleware/auth";
import { adminAuthMiddleware } from "./middleware/admin-auth";
import { purgeByCacheTags } from "./cache";

export { CachedPackages } from "./package-cache";

const app = new Hono<{ Bindings: CloudflareBindings }>();

app.get("/packages.json", authMiddleware, getPackagesJson);
app.get("/p2/*", authMiddleware, getPackageMetadata);
app.get("/download/*", authMiddleware, downloadPackage);
app.get("/api/public/packages", listPublicPackages);
app.get("/api/public/packages/:vendor/:name", getPublicPackageDetail);
app.get("/api/public/checksums/:vendor/:name/:version", getPublicChecksums);

app.use("/api/*", adminAuthMiddleware);
app.post("/api/tokens", createToken);
app.get("/api/tokens", listTokens);
app.delete("/api/tokens/:id", deleteToken);
app.post("/api/tokens/:id/sync", syncToken);

app.get("/api/sync", async (c) => {
  await enqueueSyncForAllTokens(c.env);
  return c.text("Sync enqueued for all tokens");
});

app.post("/api/checksums/backfill", async (c) => {
  await c.env.DOWNLOAD_QUEUE.send({
    type: "backfill-checksums",
  } satisfies BackfillChecksumsMessage);
  return c.json({ message: "Checksum backfill enqueued" }, 202);
});

// SPA fallback: unmatched GET requests serve the frontend so client-side
// routes like /package/store/foo work on deep links and reloads.
app.get("*", (c) => {
  const path = c.req.path;
  if (
    path.startsWith("/api/") ||
    path.startsWith("/p2/") ||
    path.startsWith("/download/") ||
    path === "/packages.json" ||
    path === "/security-advisories.json"
  ) {
    return c.notFound();
  }
  return c.env.ASSETS.fetch(new URL("/", c.req.url));
});

export default {
  fetch: app.fetch,

  async scheduled(controller: ScheduledController, env: CloudflareBindings, ctx: ExecutionContext) {
    ctx.waitUntil(enqueueSyncForAllTokens(env));
  },

  async queue(batch: MessageBatch<QueueMessage>, env: CloudflareBindings, ctx: ExecutionContext) {
    const packagesToPurge = new Set<string>();

    for (const message of batch.messages) {
      try {
        switch (message.body.type) {
          case "sync-public":
            await processPublicSync(env, ctx);
            break;
          case "sync-token":
            await processSyncToken(message.body.tokenId, env);
            break;
          case "download-package":
            await processDownload(message.body, env);
            break;
          case "backfill-checksums":
            await processChecksumBackfill(message.body, env);
            break;
          case "generate-checksums":
            await processGenerateChecksums(message.body, env);
            break;
          case "purge-package-cache":
            packagesToPurge.add(message.body.name);
            // Leave purge messages unacknowledged until both entrypoints succeed.
            continue;
        }
        message.ack();
      } catch (error) {
        console.error(
          `Error processing message:`,
          error instanceof Error ? error.message : error,
          error instanceof Error ? error.stack : "",
        );
        message.retry();
      }
    }

    if (packagesToPurge.size > 0) {
      const tags = [...packagesToPurge].map((name) => `p-${name}`);
      await Promise.all([purgeByCacheTags(tags, ctx), ctx.exports.CachedPackages.purge(tags)]);
    }
  },
};
