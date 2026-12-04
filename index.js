/**
 * @utexo/rgb-lib-bare - JavaScript API over the rgb-lib C FFI
 * (https://github.com/UTEXO-Protocol/rgb-lib, bindings/c-ffi).
 *
 * Methods take their arguments in the order of the C FFI (wallet first,
 * then `online` where the operation needs one). Arguments are serialized per
 * parameter the way the C FFI reads them:
 *   - plain strings (ids, addresses, PSBTs, paths) are passed as is
 *   - numbers (amounts, fee rates, timestamps) accept number, bigint or string
 *   - amount lists accept an array of number, bigint or string
 *   - structured values (assignments, filters, options) accept an object or
 *     a JSON string
 *   - `online` is the Online returned by goOnline, or its JSON string
 * Results the C FFI returns as JSON are parsed; PSBTs, addresses, txids and
 * paths are returned as strings.
 */

const binding = require('./binding')

// ============================================================================
// Argument serialization
// ============================================================================

function isNil (value) {
  return value === null || value === undefined
}

/** Plain string parameter. Numbers and bigints are converted with String(). */
function str (value) {
  if (isNil(value)) return null
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'bigint') return String(value)
  throw new TypeError(`Expected a string, got ${typeof value}`)
}

/** Numeric parameter read by the C FFI from a decimal string. */
function num (value) {
  if (isNil(value)) return null
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError(`Expected a finite number, got ${value}`)
    return String(value)
  }
  if (typeof value === 'bigint' || typeof value === 'string') return String(value)
  throw new TypeError(`Expected a number, bigint or numeric string, got ${typeof value}`)
}

/** List of amounts, sent as a JSON array of decimal strings. */
function nums (values) {
  if (isNil(values)) return null
  if (typeof values === 'string') return values
  if (!Array.isArray(values)) throw new TypeError('Expected an array of amounts')
  return JSON.stringify(values.map(num))
}

/**
 * Structured parameter. Strings are taken as already-serialized JSON. Bigints
 * are written as JSON numbers so u64 amounts above 2^53 keep their value.
 */
function json (value) {
  if (isNil(value)) return null
  if (typeof value === 'string') return value
  return JSON.stringify(value, (key, v) =>
    typeof v === 'bigint' ? JSON.rawJSON(v.toString()) : v)
}

/**
 * JSON value that may itself be a string, such as an enum variant name.
 * A string that is valid JSON is passed as is; any other string is a variant
 * name and is quoted.
 */
function jsonValue (value) {
  if (isNil(value)) return null
  if (typeof value !== 'string') return json(value)
  try {
    JSON.parse(value)
    return value
  } catch {
    return JSON.stringify(value)
  }
}

function bool (value) {
  return !!value
}

function online (value) {
  if (isNil(value)) return null
  if (value instanceof Online) return value.toString()
  return json(value)
}

/**
 * Parses a C FFI JSON result. Integers beyond Number.MAX_SAFE_INTEGER (u64
 * amounts, ids) are returned as bigint so they keep their exact value.
 */
function parse (raw) {
  if (raw === undefined) return undefined
  return JSON.parse(raw, (key, v, context) =>
    typeof v === 'number' && !Number.isSafeInteger(v) && context &&
    /^-?\d+$/.test(context.source)
      ? BigInt(context.source)
      : v)
}

// ============================================================================
// Enums
// ============================================================================

const DatabaseType = Object.freeze({
  Sqlite: 'Sqlite'
})

const AssetSchema = Object.freeze({
  Nia: 'Nia',
  Uda: 'Uda',
  Cfa: 'Cfa',
  Ifa: 'Ifa',
  Bfa: 'Bfa'
})

const BitcoinNetwork = Object.freeze({
  Mainnet: 'Mainnet',
  Testnet: 'Testnet',
  Testnet4: 'Testnet4',
  Signet: 'Signet',
  Regtest: 'Regtest'
})

const WitnessVersion = Object.freeze({
  SegWitV0: 'SegWitV0',
  Taproot: 'Taproot'
})

// ============================================================================
// Online
// ============================================================================

/**
 * The online session returned by goOnline. It is plain data (the C FFI's
 * JSON), so it owns no native resource and needs no explicit release.
 */
class Online {
  constructor (jsonText) {
    this._json = jsonText
    /** Parsed session; ids above 2^53 are bigint. */
    this.data = parse(jsonText)
  }

  toString () {
    return this._json
  }

  /**
   * Serializes to the C FFI JSON. Large integers are emitted from their
   * original text, so ids keep their value.
   */
  toJSON () {
    return JSON.parse(this._json, (key, v, context) =>
      typeof v === 'number' && !Number.isSafeInteger(v) && context &&
      /^-?\d+$/.test(context.source)
        ? JSON.rawJSON(context.source)
        : v)
  }
}

// ============================================================================
// Wallet
// ============================================================================

class Wallet {
  /**
   * @param {object|string} walletData WalletData (dataDir, bitcoinNetwork,
   *   databaseType, maxAllocationsPerUtxo, supportedSchemas, ...)
   * @param {object|string} keys SinglesigKeys (accountXpubVanilla,
   *   accountXpubColored, masterFingerprint, mnemonic, witnessVersion, ...)
   */
  constructor (walletData, keys) {
    if (walletData === Wallet._fromHandle) {
      this._handle = keys
      return
    }
    if (isNil(walletData) || isNil(keys)) {
      throw new TypeError('new Wallet(walletData, keys) requires both arguments')
    }
    this._handle = binding.newWallet(json(walletData), json(keys))
  }

  /**
   * Load an existing wallet.
   * @param {string} dataDir the same base dataDir given to new Wallet()
   * @param {string} masterFingerprint
   * @param {string|null} [mnemonic] omit for a watch-only wallet
   */
  static load (dataDir, masterFingerprint, mnemonic = null) {
    const handle = binding.loadWallet(str(dataDir), str(masterFingerprint), str(mnemonic))
    return new Wallet(Wallet._fromHandle, handle)
  }

  get _h () {
    if (!this._handle) throw new Error('Wallet has been dropped')
    return this._handle
  }

  /** Frees the native wallet. The object cannot be used afterwards. */
  drop () {
    if (this._handle) {
      binding.freeWallet(this._handle)
      this._handle = null
    }
  }

  // ── Online session ────────────────────────────────────────────────────────

  /**
   * @param {object|string} onlineOptions OnlineOptions (indexerConfig,
   *   skipConsistencyCheck, vanillaSyncLookback,
   *   failedWitnessReceiveGraceSecs, proxyAuthKeys, evmChains)
   * @returns {Online}
   */
  goOnline (onlineOptions) {
    return new Online(binding.goOnline(this._h, json(onlineOptions)))
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  getAddress () {
    return binding.getAddress(this._h)
  }

  getAssetBalance (assetId) {
    return parse(binding.getAssetBalance(this._h, str(assetId)))
  }

  getAssetMetadata (assetId) {
    return parse(binding.getAssetMetadata(this._h, str(assetId)))
  }

  /** `online` may be null to read the cached balance. */
  getBtcBalance (onlineSession, skipSync) {
    return parse(binding.getBtcBalance(this._h, online(onlineSession), bool(skipSync)))
  }

  getFeeEstimation (onlineSession, blocks) {
    return parse(binding.getFeeEstimation(this._h, online(onlineSession), num(blocks)))
  }

  getReceivedMint (recipientId) {
    return parse(binding.getReceivedMint(this._h, str(recipientId)))
  }

  /** @param {string[]} [filterAssetSchemas] empty for all schemas */
  listAssets (filterAssetSchemas = []) {
    return parse(binding.listAssets(this._h, json(filterAssetSchemas)))
  }

  /**
   * @param {'AnyOrNone'|'None'|{Id: string}} [assetFilter]
   * @param {'All'|{Txid: string}|{BatchTransfer: number}} [scope] all if omitted
   */
  listTransfers (assetFilter = 'AnyOrNone', scope = null) {
    return parse(binding.listTransfers(this._h, jsonValue(assetFilter), jsonValue(scope)))
  }

  listTransactions (onlineSession, skipSync) {
    return parse(binding.listTransactions(this._h, online(onlineSession), bool(skipSync)))
  }

  listUnspents (onlineSession, settledOnly, skipSync) {
    return parse(binding.listUnspents(this._h, online(onlineSession), bool(settledOnly), bool(skipSync)))
  }

  /** @param {object|string} options SyncOptions ({ keychain, strategy }) */
  sync (onlineSession, options) {
    return binding.sync(this._h, online(onlineSession), json(options))
  }

  /** @param {object[]} [filter] RefreshFilter list, empty for all */
  refresh (onlineSession, assetId = null, filter = [], skipSync = false) {
    return parse(binding.refresh(this._h, online(onlineSession), str(assetId), json(filter), bool(skipSync)))
  }

  deleteTransfers (batchTransferIdx = null, noAssetOnly = false) {
    return parse(binding.deleteTransfers(this._h, json(batchTransferIdx), bool(noAssetOnly)))
  }

  failTransfers (onlineSession, batchTransferIdx = null, noAssetOnly = false, skipSync = false) {
    return parse(binding.failTransfers(this._h, online(onlineSession), json(batchTransferIdx),
      bool(noAssetOnly), bool(skipSync)))
  }

  // ── UTXOs ─────────────────────────────────────────────────────────────────

  createUtxos (onlineSession, upTo, num_, size, feeRate, skipSync) {
    return parse(binding.createUtxos(this._h, online(onlineSession), bool(upTo), json(num_),
      json(size), num(feeRate), bool(skipSync)))
  }

  /** @returns {string} unsigned PSBT */
  createUtxosBegin (onlineSession, upTo, num_, size, feeRate, skipSync, dryRun) {
    return binding.createUtxosBegin(this._h, online(onlineSession), bool(upTo), json(num_),
      json(size), num(feeRate), bool(skipSync), bool(dryRun))
  }

  createUtxosEnd (onlineSession, signedPsbt) {
    return parse(binding.createUtxosEnd(this._h, online(onlineSession), str(signedPsbt)))
  }

  /** @returns {string} unsigned PSBT */
  drainToBegin (onlineSession, address, feeRate, dryRun) {
    return binding.drainToBegin(this._h, online(onlineSession), str(address), num(feeRate), bool(dryRun))
  }

  /** @returns {string} txid */
  drainToEnd (onlineSession, signedPsbt) {
    return binding.drainToEnd(this._h, online(onlineSession), str(signedPsbt))
  }

  // ── Send ──────────────────────────────────────────────────────────────────

  /** @param {object|string} recipientMap { [assetId]: Recipient[] } */
  send (onlineSession, recipientMap, donation, feeRate, minConfirmations, expirationTimestamp,
    senderTransportEndpoint = null) {
    return parse(binding.send(this._h, online(onlineSession), json(recipientMap), bool(donation),
      num(feeRate), num(minConfirmations), num(expirationTimestamp), str(senderTransportEndpoint)))
  }

  sendBegin (onlineSession, recipientMap, donation, feeRate, minConfirmations, expirationTimestamp,
    senderTransportEndpoint = null, dryRun = false) {
    return parse(binding.sendBegin(this._h, online(onlineSession), json(recipientMap), bool(donation),
      num(feeRate), num(minConfirmations), num(expirationTimestamp), str(senderTransportEndpoint),
      bool(dryRun)))
  }

  sendEnd (onlineSession, signedPsbt) {
    return parse(binding.sendEnd(this._h, online(onlineSession), str(signedPsbt)))
  }

  /** @returns {string} txid */
  sendBtc (onlineSession, address, amount, feeRate, skipSync) {
    return binding.sendBtc(this._h, online(onlineSession), str(address), num(amount), num(feeRate), bool(skipSync))
  }

  /** @returns {string} unsigned PSBT */
  sendBtcBegin (onlineSession, address, amount, feeRate, skipSync, dryRun) {
    return binding.sendBtcBegin(this._h, online(onlineSession), str(address), num(amount), num(feeRate),
      bool(skipSync), bool(dryRun))
  }

  /** @returns {string} txid */
  sendBtcEnd (onlineSession, signedPsbt) {
    return binding.sendBtcEnd(this._h, online(onlineSession), str(signedPsbt))
  }

  // ── Receive ───────────────────────────────────────────────────────────────

  /**
   * @param assignment e.g. { Fungible: 100 }, 'Any', 'NonFungible'
   * @param receiveAmountPolicy 'Whatever' | 'Exact' | 'AtLeast'
   * @param {string[]} transportEndpoints
   */
  blindReceive (onlineSession, assetId, assignment, receiveAmountPolicy, expirationTimestamp,
    transportEndpoints, minConfirmations, encryption = null, quota = null) {
    return parse(binding.blindReceive(this._h, online(onlineSession), str(assetId), jsonValue(assignment),
      jsonValue(receiveAmountPolicy), num(expirationTimestamp), json(transportEndpoints),
      num(minConfirmations), jsonValue(encryption), json(quota)))
  }

  witnessReceive (onlineSession, assetId, assignment, receiveAmountPolicy, expirationTimestamp,
    transportEndpoints, minConfirmations, encryption = null, quota = null, address = null) {
    return parse(binding.witnessReceive(this._h, online(onlineSession), str(assetId), jsonValue(assignment),
      jsonValue(receiveAmountPolicy), num(expirationTimestamp), json(transportEndpoints),
      num(minConfirmations), jsonValue(encryption), json(quota), str(address)))
  }

  // ── Issuance ──────────────────────────────────────────────────────────────

  issueAssetNia (ticker, name, precision, amounts) {
    return parse(binding.issueAssetNia(this._h, str(ticker), str(name), num(precision), nums(amounts)))
  }

  issueAssetCfa (name, details, precision, amounts, filePath = null) {
    return parse(binding.issueAssetCfa(this._h, str(name), str(details), num(precision), nums(amounts),
      str(filePath)))
  }

  issueAssetUda (ticker, name, details, precision, mediaFilePath = null, attachmentsFilePaths = []) {
    return parse(binding.issueAssetUda(this._h, str(ticker), str(name), str(details), num(precision),
      str(mediaFilePath), json(attachmentsFilePaths)))
  }

  issueAssetIfa (ticker, name, precision, amounts, inflationAmounts, rejectListUrl = null,
    linkRight = false, linkedFromContract = null, skipContractChecks = false) {
    return parse(binding.issueAssetIfa(this._h, str(ticker), str(name), num(precision), nums(amounts),
      nums(inflationAmounts), str(rejectListUrl), bool(linkRight), str(linkedFromContract),
      bool(skipContractChecks)))
  }

  issueAssetBfa (ticker, name, precision, mintRights, chainId, contractAddress,
    rejectListAddress = null, linkRight = false, linkedFromContract = null, skipContractChecks = false) {
    return parse(binding.issueAssetBfa(this._h, str(ticker), str(name), num(precision), num(mintRights),
      num(chainId), str(contractAddress), str(rejectListAddress), bool(linkRight),
      str(linkedFromContract), bool(skipContractChecks)))
  }

  // ── Inflation, burn, mint, link ───────────────────────────────────────────

  inflate (onlineSession, assetId, inflationAmounts, feeRate, minConfirmations) {
    return parse(binding.inflate(this._h, online(onlineSession), str(assetId), nums(inflationAmounts),
      num(feeRate), num(minConfirmations)))
  }

  inflateBegin (onlineSession, assetId, inflationAmounts, feeRate, minConfirmations, dryRun = false) {
    return parse(binding.inflateBegin(this._h, online(onlineSession), str(assetId), nums(inflationAmounts),
      num(feeRate), num(minConfirmations), bool(dryRun)))
  }

  inflateEnd (onlineSession, signedPsbt) {
    return parse(binding.inflateEnd(this._h, online(onlineSession), str(signedPsbt)))
  }

  burn (onlineSession, assetId, amount, burnReason, feeRate, minConfirmations) {
    return parse(binding.burn(this._h, online(onlineSession), str(assetId), num(amount), str(burnReason),
      num(feeRate), num(minConfirmations)))
  }

  burnBegin (onlineSession, assetId, amount, burnReason, feeRate, minConfirmations, dryRun = false) {
    return parse(binding.burnBegin(this._h, online(onlineSession), str(assetId), num(amount),
      str(burnReason), num(feeRate), num(minConfirmations), bool(dryRun)))
  }

  burnEnd (onlineSession, signedPsbt) {
    return parse(binding.burnEnd(this._h, online(onlineSession), str(signedPsbt)))
  }

  /**
   * @param {object|string} recipient mint Recipient
   * @param {string} senderTransportEndpoint required by the C FFI
   */
  mintBegin (onlineSession, assetId, recipient, beforeBlock, feeRate, minConfirmations,
    senderTransportEndpoint) {
    if (typeof senderTransportEndpoint !== 'string' || senderTransportEndpoint === '') {
      throw new TypeError('mintBegin requires senderTransportEndpoint')
    }
    return parse(binding.mintBegin(this._h, online(onlineSession), str(assetId), json(recipient),
      num(beforeBlock), num(feeRate), num(minConfirmations), str(senderTransportEndpoint)))
  }

  mintEnd (onlineSession, signedPsbt) {
    return parse(binding.mintEnd(this._h, online(onlineSession), str(signedPsbt)))
  }

  link (onlineSession, assetId, linkedToContract, feeRate, minConfirmations, skipContractChecks = false) {
    return parse(binding.link(this._h, online(onlineSession), str(assetId), str(linkedToContract),
      num(feeRate), num(minConfirmations), bool(skipContractChecks)))
  }

  linkBegin (onlineSession, assetId, linkedToContract, feeRate, minConfirmations,
    skipContractChecks = false, dryRun = false) {
    return parse(binding.linkBegin(this._h, online(onlineSession), str(assetId), str(linkedToContract),
      num(feeRate), num(minConfirmations), bool(skipContractChecks), bool(dryRun)))
  }

  linkEnd (onlineSession, signedPsbt) {
    return parse(binding.linkEnd(this._h, online(onlineSession), str(signedPsbt)))
  }

  // ── PSBT ──────────────────────────────────────────────────────────────────

  /** Signs with the wallet's mnemonic. @returns {string} signed PSBT */
  signPsbt (unsignedPsbt) {
    return binding.signPsbt(this._h, str(unsignedPsbt))
  }

  /** @returns {string} finalized PSBT */
  finalizePsbt (signedPsbt) {
    return binding.finalizePsbt(this._h, str(signedPsbt))
  }

  // ── Backup and contracts ──────────────────────────────────────────────────

  backup (backupPath, password) {
    return binding.backup(this._h, str(backupPath), str(password))
  }

  backupInfo () {
    return parse(binding.backupInfo(this._h))
  }

  /** @param {string[]} [mediaFilePaths] */
  importContract (contractPath, mediaFilePaths = []) {
    return binding.importContract(this._h, str(contractPath), json(mediaFilePaths))
  }

  /** @returns {string} path of the exported contract */
  exportContract (assetId, destinationDir) {
    return binding.exportContract(this._h, str(assetId), str(destinationDir))
  }
}

Wallet._fromHandle = Symbol('Wallet.fromHandle')

// ============================================================================
// Module exports
// ============================================================================

module.exports = {
  Wallet,
  Online,

  DatabaseType,
  AssetSchema,
  BitcoinNetwork,
  WitnessVersion,

  generateKeys (bitcoinNetwork, witnessVersion = WitnessVersion.Taproot) {
    return parse(binding.generateKeys(str(bitcoinNetwork), str(witnessVersion)))
  },

  restoreKeys (bitcoinNetwork, mnemonic, witnessVersion = WitnessVersion.Taproot) {
    return parse(binding.restoreKeys(str(bitcoinNetwork), str(mnemonic), str(witnessVersion)))
  },

  restoreBackup (backupPath, password, targetDir) {
    return binding.restoreBackup(str(backupPath), str(password), str(targetDir))
  },

  invoiceData (invoice) {
    return parse(binding.invoiceData(str(invoice)))
  },

  /** @param {object|string|null} bitcoindAuth only for a bitcoind indexer */
  checkIndexerUrl (indexerUrl, bitcoindAuth, bitcoinNetwork) {
    return parse(binding.checkIndexerUrl(str(indexerUrl), json(bitcoindAuth), str(bitcoinNetwork)))
  },

  inspectConsignment (consignmentPath, bundleFilter) {
    return parse(binding.inspectConsignment(str(consignmentPath), jsonValue(bundleFilter)))
  },

  inspectFascia (psbt, fasciaPath, entropy, maxFasciaSize, maxBundles, bitcoinNetwork) {
    return parse(binding.inspectFascia(str(psbt), str(fasciaPath), json(entropy), num(maxFasciaSize),
      num(maxBundles), str(bitcoinNetwork)))
  },

  validateConsignment (consignmentPath, indexerConfig, evmRpcUrls, minConfirmations, options) {
    return parse(binding.validateConsignment(str(consignmentPath), json(indexerConfig), json(evmRpcUrls),
      json(minConfirmations), json(options)))
  }
}
