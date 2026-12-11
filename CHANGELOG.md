# Changelog

All notable changes to `@utexo/rgb-lib-bare` are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
while pre-`1.0`.

## [0.4.0-beta.1] — Unreleased

Moves to the rgb-lib release `0.3.0-beta.8`.

### Changed
- `rgb-lib` submodule now points at RGB-Tools/rgb-lib, pinned to the tag
  `0.3.0-beta.8` (commit `5006b03`); `rgblib.h` regenerated from its C FFI.
- `inspectFascia` takes a seventh argument, `assetSchemas` (`null`, or an
  object mapping asset ids to `AssetSchema` values): the transitions of each
  listed asset are checked against its schema, and every inspected operation
  reports `checkedSchema`.

### rgb-lib changes that reach the JS API
- A wallet directory can be opened by one `Wallet` at a time: opening it
  again before `drop()` fails with `WalletAlreadyOpen`.
- `blindReceive` and `witnessReceive` accept at most 1 transport endpoint,
  and a send can't mix proxy and out-of-band recipients.
- `sendEnd` fails with `SendCancelled` when an earlier attempt could not post
  the consignment and the signed TX was revoked; a new send is needed.
- `restoreBackup` fails with `WalletRestoreIncomplete` if a restore was
  interrupted; restore the backup again.
- `validateConsignment` options take `inspect` (a bundle filter) and the
  result has `inspection`; a mined witness reports its `blockHash`; inspected
  operations have `checkedSchema`.

## [0.4.0-beta.0] — 2026-12-07

Moves to UTEXO-Protocol/rgb-lib master. The JS API is rewritten and is not
compatible with 0.3.x.

### Changed
- `rgb-lib` submodule now tracks UTEXO-Protocol/rgb-lib master (pinned
  commit `93ee51c`); `rgblib.h` regenerated from its C FFI.
- `binding.cc` rewritten: arguments are type-checked before any native
  call, and every C FFI function (60 `rgblib_*`) is wrapped.
- `index.js` rewritten in the style of the official Node.js bindings
  (rgb-lib-nodejs `wrapper.js`): methods take arguments in C FFI order, every
  argument must be given (`null` for an optional one) and is checked against
  its type, and integers are `BigInt` both as arguments and in the results,
  checked against the range of their Rust type. Structured values are
  objects; results rgb-lib returns as JSON are parsed.
- `goOnline` returns the plain object `{ id }`, with no native resource, and
  requires `proxyAuthKeys` and `evmChains` (which may be empty).
- Issuance methods are named as in rgb-lib-nodejs: `issueAssetNIA`,
  `issueAssetCFA`, `issueAssetUDA`, `issueAssetIFA`, `issueAssetBFA`.
- `scripts/download-libs.sh` takes the release tag from `package.json`
  (override with `RGB_LIB_BARE_RELEASE`).
- The postinstall downloads only the prebuilt addons (`.bare`, every platform),
  not the static libraries (about 1.3 GB), which only building from source
  needs: set `RGB_LIB_BARE_STATIC=1` to download them. CMake stops with a clear
  error when a target's static library is missing.
- `RGB_LIB_BARE_PLATFORMS` (e.g. `ios-arm64,android-arm64`) limits the
  download to some platforms; all of them by default.
- Prebuilds are built as `Release`, so cmake-bare drops the code no export
  reaches and strips the symbols (`--gc-sections --strip-all` on Android,
  `-dead_strip -S -x` on Apple): the macOS addon goes from 101 MB to 40 MB. The
  release workflow checks that the Android addons still export the module.
- `scripts/download-libs.sh` downloads each asset to a temporary file and
  renames it once complete, so an interrupted download is no longer taken as
  present on the next run; it uses curl only (with retries), as an installed
  but logged-out `gh` made the install fail.
- `scripts/build-ios.sh` builds from the submodule by default.
- CI: new optional `rgb_lib_ref` input; builds with `--features camel_case`.

### Added
- `Wallet.load`, `getReceivedMint`, `issueAssetBfa`, `burn`/`burnBegin`/
  `burnEnd`, `mintBegin`/`mintEnd`, `link`/`linkBegin`/`linkEnd`,
  `importContract`, `exportContract`.
- Module functions `checkIndexerUrl`, `inspectConsignment`,
  `inspectFascia`.
- `AssetSchema.Ifa`, `AssetSchema.Bfa`, `BitcoinNetwork.SignetCustom`, and the
  `Encryption`, `ReceiveAmountPolicy`, `SyncKeychain`, `SyncStrategy` and
  `WitnessVersion` enums.
- `WalletData` and `SinglesigKeys`, which check a plain object and return it.

### Removed
- `Invoice` (`invoiceNew`, `invoiceString`), `dropOnline`,
  `validateConsignmentOffchain`, address rotation, and all VSS backup
  functions — none exist in the new C FFI.

### Fixed
- Android prebuilds align their segments to 16 KB (`-z max-page-size=16384`),
  so they load on 16 KB page devices (Android 15+) and pass Google Play's
  16 KB requirement for 64-bit apps; NDK r27 linked them at 4 KB. The release
  workflow checks the alignment of the arm64 and x64 prebuilds.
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
