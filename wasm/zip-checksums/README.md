# ZIP checksums WASM

Rust module that takes a complete ZIP as one buffer and returns the XXH128
checksum manifest (`{"algorithm":"xxh128","files":{path: digest}}`) that
`src/checksums.ts` stores next to each package.

It replaces the previous zip.js reader, which performed several R2 range
reads per ZIP entry. Large packages such as SwagCommercial (5,738 entries,
~17k range reads) never finished checksum generation inside a queue
invocation, so their ZIP landed in R2 but the version was never published.

The module checks the 30,000-entry limit (including directories) before
hashing. It rejects duplicate or unsafe paths, encrypted entries, CRC
errors, and archives exceeding 512 MiB of uncompressed file contents.
It verifies declared sizes while streaming each file through XXH3-128
using one reusable 64 KiB buffer.

## Rebuild

```sh
rustup target add wasm32-unknown-unknown
node scripts/build-zip-checksums-wasm.mjs
cargo test --manifest-path wasm/zip-checksums/Cargo.toml
```

The ABI is three exports: `zip_checksums_alloc`, `zip_checksums_free`, and
`checksums_zip(ptr, len)`, which returns a packed `(ptr << 32) | len` u64
pointing at a JSON envelope: `{"ok":true,"manifest":...}` or
`{"ok":false,"error":"..."}`.
