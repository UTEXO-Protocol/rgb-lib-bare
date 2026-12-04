# Changelog

All notable changes to `@utexo/rgb-lib-bare` are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
while pre-`1.0`.

## [0.4.0-beta.0] — Unreleased

Moves to UTEXO-Protocol/rgb-lib master. The JS API is rewritten and is not
compatible with 0.3.x.

### Changed
- `rgb-lib` submodule now tracks UTEXO-Protocol/rgb-lib master (pinned
  commit `93ee51c`); `rgblib.h` regenerated from its C FFI.
- `binding.cc` rewritten: arguments are type-checked before any native
  call, and every C FFI function (60 `rgblib_*`) is wrapped.
- `index.js` rewritten: methods take arguments in C FFI order, accept
  objects or JSON strings for structured values and `number`/`bigint`/string
  for amounts, and return parsed JSON where rgb-lib returns JSON. Integers
  above 2^53 are written and read without loss (`bigint`).
- `goOnline` now returns plain data (`Online`), with no native resource.
- `scripts/download-libs.sh` takes the release tag from `package.json`
  (override with `RGB_LIB_BARE_RELEASE`).
- `scripts/build-ios.sh` builds from the submodule by default.
- CI: new optional `rgb_lib_ref` input; builds with `--features camel_case`.

### Added
- `Wallet.load`, `getReceivedMint`, `issueAssetBfa`, `burn`/`burnBegin`/
  `burnEnd`, `mintBegin`/`mintEnd`, `link`/`linkBegin`/`linkEnd`,
  `importContract`, `exportContract`.
- Module functions `checkIndexerUrl`, `inspectConsignment`,
  `inspectFascia`.
- `AssetSchema.Ifa`, `AssetSchema.Bfa`, `WitnessVersion`.

### Removed
- `Invoice` (`invoiceNew`, `invoiceString`), `dropOnline`,
  `validateConsignmentOffchain`, address rotation, and all VSS backup
  functions — none exist in the new C FFI.
- SWIG-style uppercase aliases.

### Fixed
- Rust-owned strings were freed with libc `free()`; now `free_string`.
- Error strings from `CResult` leaked.
- Using a wallet after `freeWallet` was a use-after-free; it now throws.
- Passing `null` for a required argument crashed the process; it now
  throws `TypeError`.

## [0.3.0-beta.18] — 2026-04-20

### Added
- CI: `contents: write` permission on the release job so the GitHub
  Actions workflow can publish prebuild assets.

## [0.3.0-beta.17] — 2026-04-16

### Added
- `inflate_begin` / `inflate_end` and `drain_to_begin` / `drain_to_end`
  wrappers to support the two-phase PSBT flows added in `rgb-lib`.

## [0.3.0-beta.16] — 2026-04-15

### Fixed
- Android prebuild linking: pass `--unresolved-symbols=ignore-all` to
  the linker so platform-dependent NDK symbols don't fail the link.

## [0.3.0-beta.15] — 2026-03-25

### Added
- Full Android support: 4 static libs (arm64, arm, x64, x86), 4 prebuild
  variants, and updated build scripts.

## [0.3.0-beta.13] — 2026-03-21

### Added
- Initial public release: bare native addon wrapping `rgb-lib` C FFI.
  50 functions covering the full wallet lifecycle (BTC + RGB), VSS
  backup, asset issuance, send/receive, and PSBT signing.
