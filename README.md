# RGB Lib Bare bindings

Native [Bare] addon for [rgb-lib], used by [@utexo/wdk-wallet-rgb][wdk-wallet-rgb].
Uses [RGB-Tools/rgb-lib 0.3.0-beta.8](https://github.com/RGB-Tools/rgb-lib/releases/tag/0.3.0-beta.8), pinned at `5006b03`.
Wraps the pinned Rust library's [C FFI] and links it statically into a `.bare` addon.
Node.js is used for installation and builds, not as a runtime.

## Platform support

The addon is pre-built for every target below. The npm package holds the
JavaScript and the sources; its postinstall downloads the prebuilt addons
(`.bare`) of all targets from the GitHub Release of the same version, and Bare
loads the one for the platform it runs on. The Rust static libraries (`.a`) are
only needed to build the addon from source.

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

Android prebuilds are linked with 16 KB page alignment, so they load on
16 KB page devices (Android 15+), as Google Play requires.

## Installation

Requires Node.js 18+ for install scripts and [Bare] to run the addon.

```sh
npm install @utexo/rgb-lib-bare
```

Postinstall downloads the prebuilt addons of every platform from the GitHub
Release of the package's version, so an app can be packaged for iOS and
Android from any machine. No Rust toolchain is needed. To download only some
platforms, list them in `RGB_LIB_BARE_PLATFORMS` (names as in `prebuilds/`):

```sh
RGB_LIB_BARE_PLATFORMS=ios-arm64,android-arm64 npm install
```

To build the addon from source, also download the static libraries:

```sh
RGB_LIB_BARE_STATIC=1 bash node_modules/@utexo/rgb-lib-bare/scripts/download-libs.sh
```

WDK users install [@utexo/wdk-wallet-rgb][wdk-wallet-rgb] instead.

## Usage

```javascript
const rgb = require('@utexo/rgb-lib-bare')

// Keys for a new wallet: { mnemonic, xpub, accountXpubVanilla,
// accountXpubColored, masterFingerprint, witnessVersion }
const keys = rgb.generateKeys(rgb.BitcoinNetwork.Regtest, rgb.WitnessVersion.Taproot)

const wallet = new rgb.Wallet(
  {
    dataDir: '/path/to/data',
    bitcoinNetwork: rgb.BitcoinNetwork.Regtest,
    databaseType: rgb.DatabaseType.Sqlite,
    maxAllocationsPerUtxo: 1n,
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
    vanillaSyncLookback: 0n,
    failedWitnessReceiveGraceSecs: 0n,
    proxyAuthKeys: {},
    evmChains: {}
  })

  const balance = wallet.getBtcBalance(online, false) // { vanilla: { settled: 0n, ... }, ... }
  const assets = wallet.listAssets([])

  // amounts, fee rates and counts are BigInt
  wallet.createUtxos(online, false, 5n, 1000n, 1n, false)
  const asset = wallet.issueAssetNIA('TKN', 'Token', 0n, [1000n])
} finally {
  wallet.drop()
}

// Later: reopen the same wallet (pass null as mnemonic for watch-only)
const reopened = rgb.Wallet.load('/path/to/data', keys.masterFingerprint, keys.mnemonic)
reopened.drop()
```

### Conventions

Uses [rgb-lib-nodejs] typing conventions. Signatures follow UTEXO's current
[C FFI] and are not interchangeable with the older Node bindings.

- **Argument order** follows the [C FFI]: the wallet's methods take
  `online` first where the operation needs one, then the remaining
  parameters in C FFI order.
- **Every argument must be given.** Pass `null` for an optional one; a
  missing (`undefined`) argument throws.
- **Integers are `BigInt`**, both as arguments and in the results: amounts,
  fee rates, counts, timestamps, indexes, ids. Each is checked against the
  range of its Rust type (`u8`, `u16`, `u32`, `u64`, `i32`); a `number` or a
  value out of range throws. The bytes of byte arrays in results (media data,
  proofs) stay numbers, and non-integer results (fee estimations) are numbers.
- **Structured values** (assignments, filters, recipient maps, options) are
  objects with camelCase keys. Enum variants are plain strings (`'AnyOrNone'`,
  `'Whatever'`) or single-key objects (`{ Fungible: 100n }`, `{ Id: assetId }`).
- **`online`** is the plain object `goOnline` returns, `{ id }`. It owns no
  native resource.
- **Results** that rgb-lib returns as JSON are parsed. PSBTs, addresses,
  txids and paths are returned as strings. Calls with no result return
  `null` or `undefined`.
- **Errors**: rgb-lib errors are thrown as `Error` with rgb-lib's message,
  e.g. `RgbLib(InsufficientAllocationSlots)`. A missing or wrongly typed
  argument throws `TypeError` before any native call.
- **Memory**: `Wallet` owns native memory. Call `wallet.drop()` when done;
  it is also freed when garbage-collected. Calling `drop()` twice is safe,
  and using a dropped wallet throws.

## API

Module functions: `generateKeys`, `restoreKeys`, `restoreBackup`,
`invoiceData`, `checkIndexerUrl`, `inspectConsignment`, `inspectFascia`,
`validateConsignment`.

Enums: `AssetSchema` (Nia, Uda, Cfa, Ifa, Bfa), `BitcoinNetwork`,
`DatabaseType`, `Encryption`, `ReceiveAmountPolicy`, `SyncKeychain`,
`SyncStrategy`, `WitnessVersion`.

Data objects: `WalletData` and `SinglesigKeys` check a plain object and
return it.

`Wallet` (`new Wallet(walletData, singlesigKeys)`, `Wallet.load(dataDir,
masterFingerprint, mnemonic)`, `drop()`):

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
- **Issuance** — `issueAssetNIA`, `issueAssetCFA`, `issueAssetUDA`,
  `issueAssetIFA`, `issueAssetBFA`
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
# Fetch the pinned rgb-lib release (the submodule points at RGB-Tools/rgb-lib)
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
script downloads the prebuilt addons of the release `v<package.json version>`
(and its static libraries with `RGB_LIB_BARE_STATIC=1`).

[Bare]: https://github.com/holepunchto/bare
[bare]: https://github.com/holepunchto/bare
[cmake-bare]: https://github.com/holepunchto/cmake-bare
[react-native-bare-kit]: https://github.com/holepunchto/react-native-bare-kit
[Tether WDK]: https://github.com/tetherto/wdk
[wdk-wallet-rgb]: https://github.com/UTEXO-Protocol/wdk-wallet-rgb
[rgb-sdk]: https://github.com/UTEXO-Protocol/rgb-sdk
[rgb-lib]: https://github.com/RGB-Tools/rgb-lib
[rgb-lib-nodejs]: https://github.com/RGB-Tools/rgb-lib-nodejs
[rgb-lib-swift]: https://github.com/UTEXO-Protocol/rgb-lib-swift
[rgb-lib C FFI]: https://github.com/RGB-Tools/rgb-lib/tree/master/bindings/c-ffi
[C FFI]: https://github.com/RGB-Tools/rgb-lib/tree/master/bindings/c-ffi
