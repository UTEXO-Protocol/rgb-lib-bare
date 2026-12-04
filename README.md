# RGB Lib Bare bindings

[Bare]-runtime native addon for the [rgb-lib] Rust library — built to plug
RGB into the [Tether WDK] (Wallet Development Kit) alongside BTC, EVM, TON,
Solana, and the other chains WDK supports.

This project includes `rgb-lib` as a git submodule, wraps its [C FFI] via
`binding.cc`, and builds a `.bare` native addon using [cmake-bare]. The
static library is statically linked into the addon so a single `.bare` file
is self-contained — required for iOS and optimal for Android.

## Why Bare?

Node.js bindings ([rgb-lib-nodejs]) and Swift bindings ([rgb-lib-swift]) cover
desktop and native iOS. This package exists for a specific consumer: the
**[Tether WDK]** (Wallet Development Kit). WDK runs its chain-specific wallet
logic inside a [Bare] worklet — a sandboxed JS runtime that executes inside
the host app via [react-native-bare-kit] on mobile or as a subprocess on
desktop. Each supported chain (BTC, EVM, TON, Solana, etc.) ships as a
`@wdk/wallet-*` package that runs inside the worklet.

For RGB to join WDK, `rgb-lib` needs to be callable from inside that worklet.
That means the native code must **link statically** into a `.bare` addon
(worklets can't dlopen shared libraries the way Node can, and iOS App Store
policy forbids dynamic linking anyway).

This package is that layer. Consumers normally use it through
[`@utexo/wdk-wallet-rgb`][wdk-wallet-rgb] rather than importing it directly.

## Platform support

Bindings are pre-built and distributed as a **single package** containing
static libraries (`.a`) for all supported targets. The cmake-bare build system
picks the correct one at install time.

| Platform        | Target                       | Linking |
|-----------------|------------------------------|---------|
| iOS arm64       | `aarch64-apple-ios`          | Static  |
| iOS arm64 sim   | `aarch64-apple-ios-sim`      | Static  |
| iOS x64 sim     | `x86_64-apple-ios`           | Static  |
| macOS arm64     | `aarch64-apple-darwin`       | Static  |
| Android arm64   | `aarch64-linux-android`      | Static  |
| Android arm     | `armv7-linux-androideabi`    | Static  |
| Android x64     | `x86_64-linux-android`       | Static  |
| Android x86     | `i686-linux-android`         | Static  |

Static linking is required for iOS (App Store policy) and gives a single
self-contained `.bare` addon on Android.

## Requirements

- Node.js 18+ (for `cmake-bare` and install scripts)
- [bare] runtime (for actually running the addon)

## Installation

You don't normally install this package directly. It's a transitive
dependency of [`@utexo/wdk-wallet-rgb`][wdk-wallet-rgb], which gets pulled in
automatically when you use WDK with the RGB chain enabled.

If you are building something that runs inside a bare worklet and need
`rgb-lib` directly, you can install it explicitly:

```sh
npm install @utexo/rgb-lib-bare
```

A postinstall script fetches the pre-built static libraries and `.bare`
prebuilds from this repo's GitHub Releases. No Rust toolchain or cross-compiler
is needed on the consumer machine.

## Usage

```javascript
const rgb = require('@utexo/rgb-lib-bare')

// Keys for a new wallet: { mnemonic, xpub, accountXpubVanilla,
// accountXpubColored, masterFingerprint, witnessVersion }
const keys = rgb.generateKeys(rgb.BitcoinNetwork.Regtest)

const wallet = new rgb.Wallet(
  {
    dataDir: '/path/to/data',
    bitcoinNetwork: rgb.BitcoinNetwork.Regtest,
    databaseType: rgb.DatabaseType.Sqlite,
    maxAllocationsPerUtxo: 1,
    supportedSchemas: [rgb.AssetSchema.Nia, rgb.AssetSchema.Cfa, rgb.AssetSchema.Uda],
    allowRecklessSchemas: false
  },
  {
    accountXpubVanilla: keys.accountXpubVanilla,
    accountXpubColored: keys.accountXpubColored,
    vanillaKeychain: null,
    masterFingerprint: keys.masterFingerprint,
    mnemonic: keys.mnemonic,
    witnessVersion: rgb.WitnessVersion.Taproot
  }
)

try {
  const address = wallet.getAddress()

  const online = wallet.goOnline({
    indexerConfig: { Electrum: { url: 'tcp://localhost:50001' } },
    skipConsistencyCheck: false,
    vanillaSyncLookback: 0,
    failedWitnessReceiveGraceSecs: 0,
    proxyAuthKeys: {},
    evmChains: {}
  })

  const balance = wallet.getBtcBalance(online, false)
  const assets = wallet.listAssets()
} finally {
  wallet.drop()
}

// Later: reopen the same wallet (omit the mnemonic for watch-only)
const reopened = rgb.Wallet.load('/path/to/data', keys.masterFingerprint, keys.mnemonic)
reopened.drop()
```

### Conventions

- **Argument order** follows the [C FFI]: the wallet's methods take
  `online` first where the operation needs one, then the remaining
  parameters in C FFI order.
- **Numbers** (amounts, fee rates, timestamps) accept `number`, `bigint` or
  a decimal string. Use `bigint` for amounts above 2^53.
- **Structured values** (assignments, filters, recipient maps, options)
  accept an object or an already-serialized JSON string. JSON keys are
  camelCase. Enum variants are plain strings (`'AnyOrNone'`, `'Whatever'`)
  or single-key objects (`{ Fungible: 100 }`, `{ Id: assetId }`).
- **Results** that rgb-lib returns as JSON are parsed. Integers above
  2^53 (u64 amounts) come back as `bigint`, smaller ones as `number`.
  PSBTs, addresses, txids and paths are returned as strings. Calls with no result return
  `undefined`.
- **Errors**: rgb-lib errors are thrown as `Error` with rgb-lib's message,
  e.g. `RgbLib(InsufficientAllocationSlots)`. A missing or wrongly typed
  argument throws `TypeError` before any native call.
- **Memory**: `Wallet` owns native memory. Call `wallet.drop()` when done;
  it is also freed when garbage-collected. Calling `drop()` twice is safe,
  and using a dropped wallet throws. `Online` is plain data and needs no
  release.

## API

Module functions: `generateKeys`, `restoreKeys`, `restoreBackup`,
`invoiceData`, `checkIndexerUrl`, `inspectConsignment`, `inspectFascia`,
`validateConsignment`.

Enums: `BitcoinNetwork`, `DatabaseType`, `AssetSchema` (Nia, Uda, Cfa, Ifa,
Bfa), `WitnessVersion`.

`Wallet` (`new Wallet(walletData, keys)`, `Wallet.load(dataDir,
masterFingerprint, mnemonic?)`, `drop()`):

- **Online** — `goOnline`
- **Queries** — `getAddress`, `getBtcBalance`, `getAssetBalance`,
  `getAssetMetadata`, `getFeeEstimation`, `getReceivedMint`, `listAssets`,
  `listTransfers`, `listTransactions`, `listUnspents`
- **Sync** — `sync`, `refresh`, `deleteTransfers`, `failTransfers`
- **UTXOs** — `createUtxos`, `createUtxosBegin`, `createUtxosEnd`,
  `drainToBegin`, `drainToEnd`
- **Send** — `send`, `sendBegin`, `sendEnd`, `sendBtc`, `sendBtcBegin`,
  `sendBtcEnd`
- **Receive** — `blindReceive`, `witnessReceive`
- **Issuance** — `issueAssetNia`, `issueAssetCfa`, `issueAssetUda`,
  `issueAssetIfa`, `issueAssetBfa`
- **Inflate, burn, mint, link** — `inflate`, `inflateBegin`, `inflateEnd`,
  `burn`, `burnBegin`, `burnEnd`, `mintBegin`, `mintEnd`, `link`,
  `linkBegin`, `linkEnd`
- **PSBT** — `signPsbt`, `finalizePsbt`
- **Backup and contracts** — `backup`, `backupInfo`, `importContract`,
  `exportContract`

`*Begin` methods return an unsigned PSBT (or JSON with it); sign it with
`signPsbt` or an external signer and pass the result to the matching `*End`.

All 60 `rgblib_*` functions of the C FFI are wrapped in `binding.cc` and
reachable through this API.

## Build and publish

If you are a maintainer and want to build and release this project from
source:

```shell
# Fetch the pinned rgb-lib commit (the submodule tracks rgb-lib master)
git submodule update --init --recursive

# Install Node dependencies (cmake-bare, cmake-npm) without the postinstall
# download, since you are building the binaries yourself
npm install --ignore-scripts

# Cross-compile the Rust static library for all targets
# (also regenerates rgblib.h and copies it to the repo root)
bash scripts/build-ios.sh all

# Build the .bare prebuilds via cmake-bare for each target
bash scripts/build-prebuilds.sh
```

To move to a newer rgb-lib, check out the wanted commit inside `rgb-lib/`,
rebuild, and commit the submodule pointer together with the regenerated
`rgblib.h`. If the C FFI signatures changed, update `binding.cc` and
`index.js` to match.

Releases are made by `.github/workflows/release.yml` (manual run, or a
`repository_dispatch` from rgb-lib). Its inputs:

- `rgb_lib_version` — the release tag and npm version (e.g. `v0.4.0-beta.0`)
- `rgb_lib_ref` — optional rgb-lib commit, branch or tag to build; empty
  builds the pinned submodule

The workflow builds all 8 targets, uploads them to a GitHub Release named
after the version, sets the npm version, and publishes. The postinstall
script downloads the assets of the release `v<package.json version>`.

## Architecture

```
rgb-lib (Rust)                  ← source of truth, as a submodule
  └── bindings/c-ffi/           ← cbindgen → rgblib.h
        └── cargo rustc          → librgblibcffi.a (static, per target)
              ↑
rgb-lib-bare (this repo)         ← cmake-bare + binding.cc
  └── binding.cc                 ← wraps the C FFI with bare's <js.h> API
  └── CMakeLists.txt             ← links librgblibcffi.a statically
        ↓
      utexo__rgb-lib-bare.bare   ← the loadable bare addon
```

`binding.cc` is a thin layer: it checks argument types, converts strings,
calls the C FFI, and turns `CResult` errors into JS exceptions while freeing
every Rust-owned string with `free_string`. `index.js` adds the JS API on
top (serialization per parameter, parsing of JSON results, the `Wallet`
class).

[Bare]: https://github.com/holepunchto/bare
[bare]: https://github.com/holepunchto/bare
[cmake-bare]: https://github.com/holepunchto/cmake-bare
[react-native-bare-kit]: https://github.com/holepunchto/react-native-bare-kit
[Tether WDK]: https://github.com/tetherto/wdk
[wdk-wallet-rgb]: https://github.com/UTEXO-Protocol/wdk-wallet-rgb
[rgb-sdk]: https://github.com/UTEXO-Protocol/rgb-sdk
[rgb-lib]: https://github.com/UTEXO-Protocol/rgb-lib
[rgb-lib-nodejs]: https://github.com/UTEXO-Protocol/rgb-lib-nodejs
[rgb-lib-swift]: https://github.com/UTEXO-Protocol/rgb-lib-swift
[rgb-lib C FFI]: https://github.com/UTEXO-Protocol/rgb-lib/tree/master/bindings/c-ffi
[C FFI]: https://github.com/UTEXO-Protocol/rgb-lib/tree/master/bindings/c-ffi
