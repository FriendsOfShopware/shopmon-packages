# Shopmon Packages

A Cloudflare Worker that mirrors and caches Shopware store packages, allowing multiple tokens to share a single package cache backed by Cloudflare R2 and D1.

## Features

- **Package Mirroring** - Syncs packages from `packages.shopware.com` and stores them in Cloudflare R2
- **Multi-Token Support** - Register multiple Shopware account tokens, each with their own package access scope
- **Composer-Compatible** - Serves a Composer repository API (`packages.json`, `/p2/` metadata, `/download/` endpoints)
- **Automatic Sync** - Hourly cron trigger keeps packages up to date via Cloudflare Queues
- **Admin API** - Manage tokens via a separate admin API secured with a static API token
- **Public Package Browser** - A Svelte frontend at `/` highlights recent packages. Use `/search` to filter the latest releases by Shopware core, PHP, license and package type.

## Architecture

- **Runtime**: Cloudflare Workers (Hono)
- **Frontend**: Svelte 5 + Vite + Tailwind CSS, served as Worker static assets from `frontend/dist`
- **Database**: Cloudflare D1 (SQLite) via Drizzle ORM
- **Storage**: Cloudflare R2
- **Queue**: Cloudflare Queues for background sync and downloads

## Download queue

Apply `drizzle/0004_download_jobs.sql` before deploying this Worker. Each public or token sync still saves its own version list. Syncs share one D1 reservation per package and version in `download_jobs`. An atomic insert selects the jobs to enqueue, even when multiple syncs run concurrently. A failed queue send releases just that batch. A later sync can reclaim an abandoned job after 30 minutes, and the consumer skips deliveries whose reservation has been replaced or completed.

When Shopware directly denies a download or returns HTTP 400, 401, 403 or 404, the Worker releases the reservation and remembers the rejected source ID for that version. Other tokens and the public sync remain eligible. The rejection list resets six hours after the first denial. Rate limits, server errors, failed redirected downloads and storage failures use normal queue retries.

## File checksums

Each new package download stores two objects in R2:

- `packages/{vendor/name}/{version}.zip` — the original archive
- `packages/{vendor/name}/{version}.checksums.json` — checksums of the uncompressed file contents

The manifest uses **XXH128 (XXH3-128, seed 0)**, encoded as 32 lowercase hexadecimal characters, compatible with PHP's `hash('xxh128', $contents)`:

```json
{
  "algorithm": "xxh128",
  "files": {
    "Plugin/src/Example.php": "06b05ab6733a618578af5f94892f3950"
  }
}
```

Paths are preserved exactly as stored in the ZIP, including any top-level plugin directory. Directory entries are omitted; empty files are included. Checksums cover contents, not permissions or other ZIP metadata. Manifests are stored in R2 and publicly readable without authentication at `/api/public/checksums/{vendor}/{name}/{version}`. Composer ZIP access is checked separately for each version.

Successful checksum responses use `Cache-Control: public, max-age=31536000, immutable` (one year) and include the R2 object's `ETag`. Missing manifests return `404` with `Cache-Control: no-store`, so a later backfill can make them available. HTTP caching is not literally permanent—caches may evict entries—but clients can reuse a versioned manifest for a year without revalidation. Treat published manifests as immutable: replacing one at the same URL can leave clients with the previous cached contents.

```bash
curl https://packages.fos.gg/api/public/checksums/store/my-plugin/1.2.0
```

The Worker reads the ZIP from R2 once and checks the entry count before hashing. Each archive can contain up to 30,000 entries, including directories, and 512 MiB of uncompressed file contents. The Worker decompresses and hashes files in 64 KiB chunks. It rejects corrupt archives, encrypted files, unsafe or duplicate paths, and archives above either limit. A package is published in D1 only after both objects are stored. Retried download jobs recover missing manifests from the existing ZIP without downloading it again.

A validation error from the checksum module records the R2 key, ETag, validator revision, reason and time in D1 `checksum_failures`. Syncs and backfills skip that archive while the ETag and revision match. The Worker logs `checksum-rejected` and acknowledges the message without publishing a new package. To retry, replace or remove the rejected ZIP in R2, or clear its failure row after correcting the cause. Increment `VALIDATOR` in `src/checksum-failures.ts` when a validator change could accept previously rejected files. Generating a valid manifest clears the old failure.

### Backfill existing ZIPs

Normal sync skips versions already indexed in D1. After deploying, start a backfill with the admin `API_TOKEN`:

```bash
curl --fail-with-body -X POST \
  https://packages.fos.gg/api/checksums/backfill \
  -H "Authorization: Bearer $API_TOKEN"
```

The endpoint returns HTTP **202** with `{"message":"Checksum backfill enqueued"}` once the first scan job is queued. Processing continues asynchronously on the existing download queue:

- Scans R2's `packages/` prefix in pages of up to 100 objects, queuing subsequent pages automatically.
- Queues a checksum job for each eligible `.zip`, including ZIPs not indexed in D1.
- Skips existing manifests and previously rejected ZIPs. Reads eligible ZIPs directly from R2 and writes the adjacent `.checksums.json` file. Only the checksum failure records can change in D1.
- Retries transient failures using the existing queue retry policy. ZIPs deleted after scanning are skipped; invalid archives fail without writing a manifest.

It is safe to rerun the endpoint after an interrupted backfill. Existing manifests are preserved. Repeated runs still incur R2 listing, D1 and queue operations.

Worker logs include `checksum-backfill-page` (scanned/enqueued counts and whether more pages remain), `checksum-backfill-generated`, and `checksum-backfill-missing-zip`. A final scan page does not mean every generation job has finished; monitor the queue backlog and processing errors as well. The endpoint does not currently expose job status.

**Security:** XXH128 is non-cryptographic. These checksums detect content changes but are not proof of authenticity or protection against deliberate tampering. For adversarial integrity verification, use a cryptographic hash (such as SHA-256) with a trusted or signed manifest.

## Security advisories

`packages.json` advertises an external Composer-compatible advisory API.

Staging defaults to `https://shopmon.staging.fos.gg/api/advisories/composer`.
Production defaults to `https://shopmon.fos.gg/api/advisories/composer`.
Set `SECURITY_ADVISORIES_URL` during development or deployment to override the default:

```bash
SECURITY_ADVISORIES_URL=https://your-shopmon.example/api/advisories/composer npm run deploy
```

```json
"security-advisories": {
  "metadata": false,
  "api-url": "https://your-shopmon.example/api/advisories/composer"
}
```

Composer queries this URL directly. The service must accept form-encoded POST
requests with indexed package names (`packages[0]`, `packages[1]`, etc.) and return
`{"advisories": {...}}` grouped by package name. No advisories are embedded in package
metadata or stored by this mirror. If the URL is empty, `security-advisories` is omitted.

Apply `drizzle/0003_remove_security_advisories.sql` with the existing migrations to
remove the old advisory table and its data. The local `/security-advisories.json`
endpoint has been removed.

## Setup

```bash
npm install
# Adjust D1/R2/Queue bindings in cloudflare.config.ts as needed.
```

Create the D1 database and R2 bucket, then run migrations:

```bash
npx cf d1 migrations apply <DATABASE_ID> --dir drizzle
```

To serve package reads from replicas, enable [D1 read replication](https://developers.cloudflare.com/d1/best-practices/read-replication/#enable-read-replication) in each database’s settings. Public listings, details and anonymous Composer metadata can briefly lag behind updates. Authenticated Composer requests check the token on the primary and reuse that session for metadata. Without replication, all queries use the primary.

Set the `API_TOKEN` secret for admin API authentication:

```bash
npx cf deploy --secrets-file .env
```

## Development

```bash
npm run build:frontend  # build the static frontend once (cf serves it from frontend/dist)
npm run dev
```

For frontend work with hot reload, run the Vite dev server alongside `npm run dev` (API requests are proxied to the worker on port 8787):

```bash
npm run dev:frontend
```

## Deployment

```bash
npm run deploy
```

## API

### Composer Endpoints

Without credentials, Composer can access versions listed by [Shopware’s anonymous index](https://packages.shopware.com/packages.json) with a public plugin download URL (`/download` with a `downloadUrl` under `/packages/public/plugins/`). The index also lists dependency URLs that require authentication, which the mirror excludes from anonymous access.

The hourly job and admin `GET /api/sync` refresh the public version list in R2 even with no registered tokens. The list starts empty. Conditional writes prevent overlapping syncs from restoring an older list. New ZIPs become available as the download queue processes them.

Cloudflare can cache successful anonymous Composer responses for 60 seconds, with separate variants by Authorization header. Publishing a new list triggers a purge of the `composer-public` cache tag. If a purge is delayed, cached downloads can remain available until expiry. Anonymous requests reaching the Worker are limited to 240 per IP per minute per Cloudflare location before reading R2. Excess requests receive HTTP 429.

For requests with Bearer or Basic credentials, the Worker checks the token on the D1 primary on every request. Invalid credentials return HTTP 401. The Worker builds `/packages.json` from the current scope and returns authenticated responses with `Cache-Control: private, no-store`. Changes to a token’s scope and token deletions take effect on the next request without a cache purge.

The internal `CachedPackages` entrypoint shares package data across authorized callers. It caches metadata for five minutes per package and ZIPs for 30 days per package version. The Worker filters metadata by the caller’s allowed versions, builds download URLs for the current host, and checks version access before fetching a ZIP. Missing packages and archives are never cached. Publishing a new version queues a metadata purge on both the public and internal entrypoints.

Vitest simulates cache hits. To verify edge caching on staging, repeat an authorized metadata or download request and inspect cache hits for `CachedPackages` in Workers observability. The client-facing response stays private even on an internal cache hit.

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/packages.json` | List packages available to the caller |
| `GET` | `/p2/{vendor/name}.json` | Package metadata |
| `GET` | `/download/{vendor/name}/{version}` | Download a package zip |

### Public Endpoints (no auth)

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/` | Package browser frontend |
| `GET` | `/search` | Search, filter and sort mirrored packages |
| `GET` | `/api/public/packages` | All mirrored versions with latest release metadata and first and last mirror IDs |
| `GET` | `/api/public/packages/{vendor}/{name}` | Version requirements, release dates, archive references and the latest runtime dependencies and PSR-4 mappings |
| `GET` | `/api/public/checksums/{vendor}/{name}/{version}` | Public XXH128 file manifest with one-year immutable caching |

### Admin Endpoints (Bearer `API_TOKEN` auth)

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/tokens` | Register a new Shopware store token |
| `GET` | `/api/tokens` | List all tokens |
| `DELETE` | `/api/tokens/:id` | Delete a token |
| `POST` | `/api/tokens/:id/sync` | Trigger sync for a specific token |
| `GET` | `/api/sync` | Trigger sync for all tokens |
| `POST` | `/api/checksums/backfill` | Queue checksum generation for existing R2 ZIPs (202 Accepted) |

### Usage with Composer

For private packages, open [My Shops in Shopmon](https://shopmon.fos.gg/app/shops), edit your shop, and add your Shopware store token under **Packages Tokens**. Shopmon then shows the Composer configuration for your shop. Public packages need no token.

Replace `packages.shopware.com` with the mirror in your `composer.json`:

```json
{
    "repositories": [
        {
            "type": "composer",
            "url": "https://packages.fos.gg"
        }
    ]
}
```

For private packages, authenticate with the token you registered in Shopmon.

```bash
composer config --auth bearer.packages.fos.gg <your-token>
```

## License

MIT - see [LICENSE](LICENSE)
