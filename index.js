/**
 * @utexo/rgb-lib-bare - JavaScript API over the rgb-lib C FFI
 * (https://github.com/UTEXO-Protocol/rgb-lib, bindings/c-ffi).
 *
 * The API follows the one of the official Node.js bindings
 * (https://github.com/RGB-Tools/rgb-lib-nodejs), extended to the current C FFI:
 *   - integers are BigInt, both as arguments and in the results (except for
 *     the bytes of byte arrays, which stay numbers); passing a number where an
 *     integer is expected throws
 *   - every argument is checked against its type before calling the C FFI, and
 *     every argument must be given: pass null for an optional one
 *   - `online` is the plain object returned by goOnline, `{ id }`
 *   - methods take their arguments in the order of the C FFI (`online` first
 *     where the operation needs one)
 * Results the C FFI returns as JSON are parsed; PSBTs, addresses, txids and
 * paths are returned as strings.
 */

const binding = require('./binding')

// ============================================================================
// Integers
// ============================================================================

// integers are BigInt, both as arguments and in the results
const integerRanges = {
  u8: [0n, 255n],
  u16: [0n, 65535n],
  u32: [0n, 4294967295n],
  u64: [0n, 18446744073709551615n],
  i8: [-128n, 127n],
  i16: [-32768n, 32767n],
  i32: [-2147483648n, 2147483647n],
  i64: [-9223372036854775808n, 9223372036854775807n]
}

function isIntegerType (type) {
  return type in integerRanges
}

function fitsIntegerType (value, type) {
  const [min, max] = integerRanges[type]
  return typeof value === 'bigint' && value >= min && value <= max
}

function checkInteger (value, type, name) {
  if (!fitsIntegerType(value, type)) {
    throw new TypeError(`${name} must be a BigInt in the ${type} range`)
  }
}

// ============================================================================
// Validation
// ============================================================================

function trueTypeOf (obj) {
  return Object.prototype.toString.call(obj).slice(8, -1).toLowerCase()
}

function validateArrayElements (array, expectedElementType, name) {
  array.forEach((item, index) => {
    if (isIntegerType(expectedElementType)) {
      checkInteger(item, expectedElementType, `${name}[${index}]`)
      return
    }
    const actualType = trueTypeOf(item)
    if (actualType !== expectedElementType) {
      throw new TypeError(`${name}[${index}] must be of type ${expectedElementType}, but got ${actualType}`)
    }
  })
}

// `expectedTypes` maps each name to a type: an integer type (u8 ... i64),
// string, boolean, object, array[<type>], or a union of plain types (string|object);
// a trailing `?` also allows null
function validateTypes (values, expectedTypes) {
  Object.keys(expectedTypes).forEach((key) => {
    if (!(key in values) || values[key] === undefined) {
      throw new TypeError(`${key} must be defined`)
    }
    const type = expectedTypes[key]
    const isOptional = type.endsWith('?')
    const val = values[key]
    const baseType = isOptional ? type.slice(0, -1) : type

    if (isOptional && val === null) return

    if (isIntegerType(baseType)) {
      if (!fitsIntegerType(val, baseType)) {
        throw new TypeError(`${key} must be a BigInt in the ${baseType} range${isOptional ? ' or null' : ''}`)
      }
      return
    }

    const actualType = trueTypeOf(val)
    if (baseType.includes('|')) {
      if (!baseType.split('|').includes(actualType)) {
        throw new TypeError(`${key} type must be ${baseType.split('|').join(' or ')}${isOptional ? ' or null' : ''}`)
      }
      return
    }
    const arrayMatch = baseType.match(/^array\[(.*)\]$/)
    if (arrayMatch) {
      if (actualType !== 'array') {
        throw new TypeError(`${key} must be an array${isOptional ? ' or null' : ''}`)
      }
      validateArrayElements(val, arrayMatch[1], key)
    } else if (actualType !== baseType) {
      throw new TypeError(`${key} type must be ${baseType}${isOptional ? ' or null' : ''}`)
    }
  })
}

function validateEnumValues (object, enumValidValues) {
  Object.keys(enumValidValues).forEach((key) => {
    const value = object[key]
    if (value === null || value === undefined) return
    const allowedValues = Object.values(enumValidValues[key])
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (!allowedValues.includes(item)) {
          throw new TypeError(`${key}[${index}] is invalid. Expected one of: ${allowedValues.join(', ')}`)
        }
      })
    } else if (!allowedValues.includes(value)) {
      throw new TypeError(`${key} is invalid. Expected one of: ${allowedValues.join(', ')}`)
    }
  })
}

// an assignment is either the name of a variant without value or an object with
// a single variant holding a u64 value
function validateAssignment (assignment, name) {
  if (typeof assignment === 'string') {
    if (!['NonFungible', 'LinkRight', 'MintRight', 'Any'].includes(assignment)) {
      throw new TypeError(`${name} must be NonFungible, LinkRight, MintRight or Any if a string`)
    }
    return
  }
  if (trueTypeOf(assignment) !== 'object') {
    throw new TypeError(`${name} must be a string or an object`)
  }
  const variants = Object.keys(assignment)
  if (variants.length !== 1 || !['Fungible', 'InflationRight'].includes(variants[0])) {
    throw new TypeError(`${name} must have a single Fungible or InflationRight key`)
  }
  checkInteger(assignment[variants[0]], 'u64', `${name}.${variants[0]}`)
}

// check the assignment and the integers of a recipient
function validateRecipient (recipient, name) {
  if (trueTypeOf(recipient) !== 'object') {
    throw new TypeError(`${name} must be an object`)
  }
  validateAssignment(recipient.assignment, `${name}.assignment`)
  const expiration = recipient.expirationTimestamp
  if (expiration !== null && expiration !== undefined) {
    checkInteger(expiration, 'u64', `${name}.expirationTimestamp`)
  }
  const witnessData = recipient.witnessData
  if (witnessData === null || witnessData === undefined) {
    return
  }
  checkInteger(witnessData.amountSat, 'u64', `${name}.witnessData.amountSat`)
  const blinding = witnessData.blinding
  if (blinding !== null && blinding !== undefined) {
    checkInteger(blinding, 'u64', `${name}.witnessData.blinding`)
  }
}

function validateRecipientMap (recipientMap) {
  Object.entries(recipientMap).forEach(([assetId, recipients]) => {
    if (!Array.isArray(recipients)) {
      throw new TypeError(`recipientMap.${assetId} must be an array`)
    }
    recipients.forEach((recipient, index) => {
      validateRecipient(recipient, `recipientMap.${assetId}[${index}]`)
    })
  })
}

function validateOnline (online, name = 'online') {
  if (trueTypeOf(online) !== 'object') {
    throw new TypeError(`${name} must be the object returned by goOnline`)
  }
  checkInteger(online.id, 'u64', `${name}.id`)
}

function validateOptionalOnline (online) {
  if (online !== null) validateOnline(online)
}

// ============================================================================
// Serialization
// ============================================================================

// whether a value of a result is a byte array: the data of an embedded media
// or the proof of a proof of reserves
function isByteArray (key, value, holder) {
  return Array.isArray(value) &&
    ((key === 'data' && 'mime' in holder) || (key === 'proof' && 'utxo' in holder))
}

// parse a JSON result, returning all the integers as BigInt, except for the
// bytes of byte arrays, which stay numbers
function parseJson (raw) {
  if (raw === null || raw === undefined) return null
  return JSON.parse(raw, function (key, value, context) {
    if (typeof value === 'number' && /^-?\d+$/.test(context.source)) {
      return BigInt(context.source)
    }
    if (isByteArray(key, value, this)) {
      return value.map(Number)
    }
    return value
  })
}

// serialize to JSON, writing BigInt values as numbers
function stringifyJson (value) {
  return JSON.stringify(value, (key, val) =>
    typeof val === 'bigint' ? JSON.rawJSON(val.toString()) : val)
}

// serialize to JSON, null staying null (an absent optional argument)
function stringifyOptionalJson (value) {
  return value === null ? null : stringifyJson(value)
}

// integers are passed to the C FFI as strings
function serializeInteger (value) {
  return value === null || value === undefined ? null : value.toString()
}

// lists of integers are passed to the C FFI as JSON arrays of strings
function serializeIntegers (values) {
  return stringifyJson(values.map(serializeInteger))
}

function parseOnline (raw) {
  const online = parseJson(raw)
  if (typeof online?.id !== 'bigint') {
    throw new Error('Invalid online object')
  }
  return { id: online.id }
}

function serializeOnline (online) {
  if (online === null || online === undefined) {
    return null
  }
  return `{"id":${online.id}}`
}

// ============================================================================
// Enums
// ============================================================================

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
  SignetCustom: 'SignetCustom',
  Regtest: 'Regtest'
})

const DatabaseType = Object.freeze({
  Sqlite: 'Sqlite'
})

const Encryption = Object.freeze({
  Required: 'Required',
  Unsupported: 'Unsupported',
  Optional: 'Optional'
})

const ReceiveAmountPolicy = Object.freeze({
  Whatever: 'Whatever',
  Exact: 'Exact',
  AtLeast: 'AtLeast'
})

const SyncKeychain = Object.freeze({
  Colored: 'Colored'
})

const SyncStrategy = Object.freeze({
  FullScan: 'FullScan',
  FullSync: 'FullSync',
  FastSync: 'FastSync'
})

const WitnessVersion = Object.freeze({
  SegWitV0: 'SegWitV0',
  Taproot: 'Taproot'
})

// ============================================================================
// Data objects
// ============================================================================

class SinglesigKeys {
  constructor (singlesigKeys) {
    validateTypes(singlesigKeys, {
      accountXpubVanilla: 'string',
      accountXpubColored: 'string',
      vanillaKeychain: 'u8?',
      masterFingerprint: 'string',
      mnemonic: 'string?',
      witnessVersion: 'string'
    })
    validateEnumValues(singlesigKeys, { witnessVersion: WitnessVersion })
    return singlesigKeys
  }
}

class WalletData {
  constructor (walletData) {
    validateTypes(walletData, {
      dataDir: 'string',
      bitcoinNetwork: 'string',
      databaseType: 'string',
      maxAllocationsPerUtxo: 'u32',
      supportedSchemas: 'array[string]'
    })
    validateEnumValues(walletData, {
      bitcoinNetwork: BitcoinNetwork,
      databaseType: DatabaseType,
      supportedSchemas: AssetSchema
    })
    return walletData
  }
}

// ============================================================================
// Wallet
// ============================================================================

const fromHandle = Symbol('Wallet.fromHandle')

class Wallet {
  /**
   * @param {object} walletData WalletData (dataDir, bitcoinNetwork,
   *   databaseType, maxAllocationsPerUtxo, supportedSchemas,
   *   allowRecklessSchemas, ...)
   * @param {object} singlesigKeys SinglesigKeys (accountXpubVanilla,
   *   accountXpubColored, vanillaKeychain, masterFingerprint, mnemonic,
   *   witnessVersion)
   */
  constructor (walletData, singlesigKeys) {
    if (walletData === fromHandle) {
      this.wallet = singlesigKeys
      return
    }
    new WalletData(walletData) // eslint-disable-line no-new
    new SinglesigKeys(singlesigKeys) // eslint-disable-line no-new
    this.wallet = binding.newWallet(stringifyJson(walletData), stringifyJson(singlesigKeys))
  }

  /**
   * Loads an existing wallet.
   * @param {string} dataDir the same dataDir given to new Wallet()
   * @param {string} masterFingerprint
   * @param {string|null} mnemonic null for a watch-only wallet
   */
  static load (dataDir, masterFingerprint, mnemonic) {
    validateTypes({ dataDir, masterFingerprint, mnemonic },
      { dataDir: 'string', masterFingerprint: 'string', mnemonic: 'string?' })
    return new Wallet(fromHandle, binding.loadWallet(dataDir, masterFingerprint, mnemonic))
  }

  get _w () {
    if (!this.wallet) throw new Error('The wallet has been dropped')
    return this.wallet
  }

  /** Frees the native wallet. The object cannot be used afterwards. */
  drop () {
    if (this.wallet) {
      binding.freeWallet(this.wallet)
      this.wallet = null
    }
  }

  // ── Online session ────────────────────────────────────────────────────────

  /**
   * @param {object} onlineOptions OnlineOptions (indexerConfig,
   *   skipConsistencyCheck, vanillaSyncLookback, failedWitnessReceiveGraceSecs,
   *   proxyAuthKeys, evmChains: {} or { [chainId]: EvmChain })
   * @returns {{ id: bigint }}
   */
  goOnline (onlineOptions) {
    validateTypes({ onlineOptions }, { onlineOptions: 'object' })
    validateTypes(onlineOptions, {
      indexerConfig: 'object',
      skipConsistencyCheck: 'boolean',
      vanillaSyncLookback: 'u32',
      failedWitnessReceiveGraceSecs: 'u32',
      proxyAuthKeys: 'object',
      evmChains: 'object'
    })
    // evmChains maps EIP-155 chain ids to EvmChain objects; it may be empty
    Object.entries(onlineOptions.evmChains).forEach(([chainId, chain]) => {
      if (!/^\d+$/.test(chainId) || !fitsIntegerType(BigInt(chainId), 'u64')) {
        throw new TypeError(`evmChains key ${chainId} must be a chain id in the u64 range`)
      }
      validateTypes(chain, { rpcUrl: 'string', minMintLockBlocks: 'u64', maxMintLockBlocks: 'u64' })
    })
    return parseOnline(binding.goOnline(this._w, stringifyJson(onlineOptions)))
  }

  // ── Queries ───────────────────────────────────────────────────────────────

  getAddress () {
    return binding.getAddress(this._w)
  }

  getAssetBalance (assetId) {
    validateTypes({ assetId }, { assetId: 'string' })
    return parseJson(binding.getAssetBalance(this._w, assetId))
  }

  getAssetMetadata (assetId) {
    validateTypes({ assetId }, { assetId: 'string' })
    return parseJson(binding.getAssetMetadata(this._w, assetId))
  }

  /** `online` may be null to read the cached balance. */
  getBtcBalance (online, skipSync) {
    validateTypes({ skipSync }, { skipSync: 'boolean' })
    validateOptionalOnline(online)
    return parseJson(binding.getBtcBalance(this._w, serializeOnline(online), skipSync))
  }

  getFeeEstimation (online, blocks) {
    validateOnline(online)
    validateTypes({ blocks }, { blocks: 'u16' })
    return parseJson(binding.getFeeEstimation(this._w, serializeOnline(online), serializeInteger(blocks)))
  }

  /** The mints the transfer to `recipientId` pays, null if it pays none. */
  getReceivedMint (recipientId) {
    validateTypes({ recipientId }, { recipientId: 'string' })
    return parseJson(binding.getReceivedMint(this._w, recipientId))
  }

  /** @param {string[]} filterAssetSchemas empty for all schemas */
  listAssets (filterAssetSchemas) {
    validateTypes({ filterAssetSchemas }, { filterAssetSchemas: 'array[string]' })
    validateEnumValues({ filterAssetSchemas }, { filterAssetSchemas: AssetSchema })
    return parseJson(binding.listAssets(this._w, stringifyJson(filterAssetSchemas)))
  }

  /**
   * @param {'AnyOrNone'|'None'|{ Id: string }} assetFilter
   * @param {null|'All'|{ Txid: string }|{ BatchTransfer: bigint }} scope null for all
   */
  listTransfers (assetFilter, scope) {
    validateTypes({ assetFilter, scope }, { assetFilter: 'string|object', scope: 'string|object?' })
    if (scope !== null && scope !== 'All') {
      validateTypes({ scope }, { scope: 'object' })
      const variants = Object.keys(scope)
      if (variants.length !== 1 || !['Txid', 'BatchTransfer'].includes(variants[0])) {
        throw new TypeError('scope must be null, All, or have a single Txid or BatchTransfer key')
      }
      if (variants[0] === 'Txid') validateTypes(scope, { Txid: 'string' })
      else checkInteger(scope.BatchTransfer, 'i32', 'scope.BatchTransfer')
    }
    if (typeof assetFilter === 'string') {
      if (!['AnyOrNone', 'None'].includes(assetFilter)) {
        throw new TypeError('assetFilter must be AnyOrNone or None if a string')
      }
    } else {
      validateTypes({ assetFilter }, { assetFilter: 'object' })
      validateTypes(assetFilter, { Id: 'string' })
    }
    return parseJson(binding.listTransfers(this._w, stringifyJson(assetFilter), stringifyOptionalJson(scope)))
  }

  listTransactions (online, skipSync) {
    validateOptionalOnline(online)
    validateTypes({ skipSync }, { skipSync: 'boolean' })
    return parseJson(binding.listTransactions(this._w, serializeOnline(online), skipSync))
  }

  listUnspents (online, settledOnly, skipSync) {
    validateOptionalOnline(online)
    validateTypes({ settledOnly, skipSync }, { settledOnly: 'boolean', skipSync: 'boolean' })
    return parseJson(binding.listUnspents(this._w, serializeOnline(online), settledOnly, skipSync))
  }

  /** @param {object} options SyncOptions ({ keychain, strategy }) */
  sync (online, options) {
    validateOnline(online)
    validateTypes({ options }, { options: 'object' })
    validateTypes(options, { keychain: 'string|object', strategy: 'string' })
    validateEnumValues(options, { strategy: SyncStrategy })
    if (trueTypeOf(options.keychain) === 'object') {
      validateTypes(options.keychain, { Vanilla: 'object' })
      validateTypes(options.keychain.Vanilla, { lookback: 'u32' })
    } else {
      validateEnumValues(options, { keychain: SyncKeychain })
    }
    return parseJson(binding.sync(this._w, serializeOnline(online), stringifyJson(options)))
  }

  /** @param {object[]} filter RefreshFilter list, empty for all */
  refresh (online, assetId, filter, skipSync) {
    validateOnline(online)
    validateTypes({ assetId, filter, skipSync }, { assetId: 'string?', filter: 'array[object]', skipSync: 'boolean' })
    return parseJson(binding.refresh(this._w, serializeOnline(online), assetId, stringifyJson(filter), skipSync))
  }

  deleteTransfers (batchTransferIdx, noAssetOnly) {
    validateTypes({ batchTransferIdx, noAssetOnly }, { batchTransferIdx: 'i32?', noAssetOnly: 'boolean' })
    return parseJson(binding.deleteTransfers(this._w, serializeInteger(batchTransferIdx), noAssetOnly))
  }

  failTransfers (online, batchTransferIdx, noAssetOnly, skipSync) {
    validateOnline(online)
    validateTypes({ batchTransferIdx, noAssetOnly, skipSync },
      { batchTransferIdx: 'i32?', noAssetOnly: 'boolean', skipSync: 'boolean' })
    return parseJson(binding.failTransfers(this._w, serializeOnline(online), serializeInteger(batchTransferIdx),
      noAssetOnly, skipSync))
  }

  // ── UTXOs ─────────────────────────────────────────────────────────────────

  createUtxos (online, upTo, num, size, feeRate, skipSync) {
    validateOnline(online)
    validateTypes({ upTo, num, size, feeRate, skipSync },
      { upTo: 'boolean', num: 'u8?', size: 'u32?', feeRate: 'u64', skipSync: 'boolean' })
    return parseJson(binding.createUtxos(this._w, serializeOnline(online), upTo, serializeInteger(num),
      serializeInteger(size), serializeInteger(feeRate), skipSync))
  }

  /** @returns {string} unsigned PSBT */
  createUtxosBegin (online, upTo, num, size, feeRate, skipSync, dryRun) {
    validateOnline(online)
    validateTypes({ upTo, num, size, feeRate, skipSync, dryRun },
      { upTo: 'boolean', num: 'u8?', size: 'u32?', feeRate: 'u64', skipSync: 'boolean', dryRun: 'boolean' })
    return binding.createUtxosBegin(this._w, serializeOnline(online), upTo, serializeInteger(num),
      serializeInteger(size), serializeInteger(feeRate), skipSync, dryRun)
  }

  createUtxosEnd (online, signedPsbt) {
    validateOnline(online)
    validateTypes({ signedPsbt }, { signedPsbt: 'string' })
    return parseJson(binding.createUtxosEnd(this._w, serializeOnline(online), signedPsbt))
  }

  /** @returns {string} unsigned PSBT */
  drainToBegin (online, address, feeRate, dryRun) {
    validateOnline(online)
    validateTypes({ address, feeRate, dryRun }, { address: 'string', feeRate: 'u64', dryRun: 'boolean' })
    return binding.drainToBegin(this._w, serializeOnline(online), address, serializeInteger(feeRate), dryRun)
  }

  /** @returns {string} txid */
  drainToEnd (online, signedPsbt) {
    validateOnline(online)
    validateTypes({ signedPsbt }, { signedPsbt: 'string' })
    return binding.drainToEnd(this._w, serializeOnline(online), signedPsbt)
  }

  // ── Send ──────────────────────────────────────────────────────────────────

  /** @param {object} recipientMap { [assetId]: Recipient[] } */
  send (online, recipientMap, donation, feeRate, minConfirmations, expirationTimestamp, senderTransportEndpoint) {
    validateOnline(online)
    validateTypes({ recipientMap, donation, feeRate, minConfirmations, expirationTimestamp, senderTransportEndpoint }, {
      recipientMap: 'object',
      donation: 'boolean',
      feeRate: 'u64',
      minConfirmations: 'u8',
      expirationTimestamp: 'u64',
      senderTransportEndpoint: 'string?'
    })
    validateRecipientMap(recipientMap)
    return parseJson(binding.send(this._w, serializeOnline(online), stringifyJson(recipientMap), donation,
      serializeInteger(feeRate), serializeInteger(minConfirmations), serializeInteger(expirationTimestamp),
      senderTransportEndpoint))
  }

  sendBegin (online, recipientMap, donation, feeRate, minConfirmations, expirationTimestamp,
    senderTransportEndpoint, dryRun) {
    validateOnline(online)
    validateTypes({ recipientMap, donation, feeRate, minConfirmations, expirationTimestamp, senderTransportEndpoint, dryRun }, {
      recipientMap: 'object',
      donation: 'boolean',
      feeRate: 'u64',
      minConfirmations: 'u8',
      expirationTimestamp: 'u64',
      senderTransportEndpoint: 'string?',
      dryRun: 'boolean'
    })
    validateRecipientMap(recipientMap)
    return parseJson(binding.sendBegin(this._w, serializeOnline(online), stringifyJson(recipientMap), donation,
      serializeInteger(feeRate), serializeInteger(minConfirmations), serializeInteger(expirationTimestamp),
      senderTransportEndpoint, dryRun))
  }

  sendEnd (online, signedPsbt) {
    validateOnline(online)
    validateTypes({ signedPsbt }, { signedPsbt: 'string' })
    return parseJson(binding.sendEnd(this._w, serializeOnline(online), signedPsbt))
  }

  /** @returns {string} txid */
  sendBtc (online, address, amount, feeRate, skipSync) {
    validateOnline(online)
    validateTypes({ address, amount, feeRate, skipSync },
      { address: 'string', amount: 'u64', feeRate: 'u64', skipSync: 'boolean' })
    return binding.sendBtc(this._w, serializeOnline(online), address, serializeInteger(amount),
      serializeInteger(feeRate), skipSync)
  }

  /** @returns {string} unsigned PSBT */
  sendBtcBegin (online, address, amount, feeRate, skipSync, dryRun) {
    validateOnline(online)
    validateTypes({ address, amount, feeRate, skipSync, dryRun },
      { address: 'string', amount: 'u64', feeRate: 'u64', skipSync: 'boolean', dryRun: 'boolean' })
    return binding.sendBtcBegin(this._w, serializeOnline(online), address, serializeInteger(amount),
      serializeInteger(feeRate), skipSync, dryRun)
  }

  /** @returns {string} txid */
  sendBtcEnd (online, signedPsbt) {
    validateOnline(online)
    validateTypes({ signedPsbt }, { signedPsbt: 'string' })
    return binding.sendBtcEnd(this._w, serializeOnline(online), signedPsbt)
  }

  // ── Receive ───────────────────────────────────────────────────────────────

  /**
   * @param {object|null} online needed when transportEndpoints is not empty
   * @param assignment e.g. { Fungible: 100n }, 'Any', 'NonFungible'
   * @param {string} receiveAmountPolicy one of ReceiveAmountPolicy
   */
  blindReceive (online, assetId, assignment, receiveAmountPolicy, expirationTimestamp, transportEndpoints,
    minConfirmations, encryption, quota) {
    this._checkReceive(online, assetId, assignment, receiveAmountPolicy, expirationTimestamp, transportEndpoints,
      minConfirmations, encryption, quota)
    return parseJson(binding.blindReceive(this._w, serializeOnline(online), assetId, stringifyJson(assignment),
      stringifyJson(receiveAmountPolicy), serializeInteger(expirationTimestamp), stringifyJson(transportEndpoints),
      serializeInteger(minConfirmations), stringifyOptionalJson(encryption), serializeInteger(quota)))
  }

  witnessReceive (online, assetId, assignment, receiveAmountPolicy, expirationTimestamp, transportEndpoints,
    minConfirmations, encryption, quota, address) {
    this._checkReceive(online, assetId, assignment, receiveAmountPolicy, expirationTimestamp, transportEndpoints,
      minConfirmations, encryption, quota)
    validateTypes({ address }, { address: 'string?' })
    return parseJson(binding.witnessReceive(this._w, serializeOnline(online), assetId, stringifyJson(assignment),
      stringifyJson(receiveAmountPolicy), serializeInteger(expirationTimestamp), stringifyJson(transportEndpoints),
      serializeInteger(minConfirmations), stringifyOptionalJson(encryption), serializeInteger(quota), address))
  }

  _checkReceive (online, assetId, assignment, receiveAmountPolicy, expirationTimestamp, transportEndpoints,
    minConfirmations, encryption, quota) {
    validateOptionalOnline(online)
    validateTypes({ assetId, assignment, receiveAmountPolicy, expirationTimestamp, transportEndpoints, minConfirmations, encryption, quota }, {
      assetId: 'string?',
      receiveAmountPolicy: 'string',
      expirationTimestamp: 'u64',
      transportEndpoints: 'array[string]',
      minConfirmations: 'u8',
      encryption: 'string?',
      quota: 'u32?'
    })
    validateAssignment(assignment, 'assignment')
    validateEnumValues({ receiveAmountPolicy, encryption },
      { receiveAmountPolicy: ReceiveAmountPolicy, encryption: Encryption })
  }

  // ── Issuance ──────────────────────────────────────────────────────────────

  issueAssetNIA (ticker, name, precision, amounts) {
    validateTypes({ ticker, name, precision, amounts },
      { ticker: 'string', name: 'string', precision: 'u8', amounts: 'array[u64]' })
    return parseJson(binding.issueAssetNia(this._w, ticker, name, serializeInteger(precision),
      serializeIntegers(amounts)))
  }

  issueAssetCFA (name, details, precision, amounts, filePath) {
    validateTypes({ name, details, precision, amounts, filePath },
      { name: 'string', details: 'string?', precision: 'u8', amounts: 'array[u64]', filePath: 'string?' })
    return parseJson(binding.issueAssetCfa(this._w, name, details, serializeInteger(precision),
      serializeIntegers(amounts), filePath))
  }

  issueAssetUDA (ticker, name, details, precision, mediaFilePath, attachmentsFilePaths) {
    validateTypes({ ticker, name, details, precision, mediaFilePath, attachmentsFilePaths }, {
      ticker: 'string',
      name: 'string',
      details: 'string?',
      precision: 'u8',
      mediaFilePath: 'string?',
      attachmentsFilePaths: 'array[string]'
    })
    return parseJson(binding.issueAssetUda(this._w, ticker, name, details, serializeInteger(precision),
      mediaFilePath, stringifyJson(attachmentsFilePaths)))
  }

  issueAssetIFA (ticker, name, precision, amounts, inflationAmounts, rejectListUrl, linkRight,
    linkedFromContract, skipContractChecks) {
    validateTypes({ ticker, name, precision, amounts, inflationAmounts, rejectListUrl, linkRight, linkedFromContract, skipContractChecks }, {
      ticker: 'string',
      name: 'string',
      precision: 'u8',
      amounts: 'array[u64]',
      inflationAmounts: 'array[u64]',
      rejectListUrl: 'string?',
      linkRight: 'boolean',
      linkedFromContract: 'string?',
      skipContractChecks: 'boolean'
    })
    return parseJson(binding.issueAssetIfa(this._w, ticker, name, serializeInteger(precision),
      serializeIntegers(amounts), serializeIntegers(inflationAmounts), rejectListUrl, linkRight,
      linkedFromContract, skipContractChecks))
  }

  issueAssetBFA (ticker, name, precision, mintRights, chainId, contractAddress, rejectListAddress, linkRight,
    linkedFromContract, skipContractChecks) {
    validateTypes({ ticker, name, precision, mintRights, chainId, contractAddress, rejectListAddress, linkRight, linkedFromContract, skipContractChecks }, {
      ticker: 'string',
      name: 'string',
      precision: 'u8',
      mintRights: 'u8',
      chainId: 'u64',
      contractAddress: 'string',
      rejectListAddress: 'string?',
      linkRight: 'boolean',
      linkedFromContract: 'string?',
      skipContractChecks: 'boolean'
    })
    return parseJson(binding.issueAssetBfa(this._w, ticker, name, serializeInteger(precision),
      serializeInteger(mintRights), serializeInteger(chainId), contractAddress, rejectListAddress, linkRight,
      linkedFromContract, skipContractChecks))
  }

  // ── Inflation, burn, mint, link ───────────────────────────────────────────

  inflate (online, assetId, inflationAmounts, feeRate, minConfirmations) {
    this._checkInflate(online, assetId, inflationAmounts, feeRate, minConfirmations)
    return parseJson(binding.inflate(this._w, serializeOnline(online), assetId, serializeIntegers(inflationAmounts),
      serializeInteger(feeRate), serializeInteger(minConfirmations)))
  }

  inflateBegin (online, assetId, inflationAmounts, feeRate, minConfirmations, dryRun) {
    this._checkInflate(online, assetId, inflationAmounts, feeRate, minConfirmations)
    validateTypes({ dryRun }, { dryRun: 'boolean' })
    return parseJson(binding.inflateBegin(this._w, serializeOnline(online), assetId,
      serializeIntegers(inflationAmounts), serializeInteger(feeRate), serializeInteger(minConfirmations), dryRun))
  }

  inflateEnd (online, signedPsbt) {
    validateOnline(online)
    validateTypes({ signedPsbt }, { signedPsbt: 'string' })
    return parseJson(binding.inflateEnd(this._w, serializeOnline(online), signedPsbt))
  }

  _checkInflate (online, assetId, inflationAmounts, feeRate, minConfirmations) {
    validateOnline(online)
    validateTypes({ assetId, inflationAmounts, feeRate, minConfirmations },
      { assetId: 'string', inflationAmounts: 'array[u64]', feeRate: 'u64', minConfirmations: 'u8' })
  }

  /** @param {string|null} burnReason 32 bytes, in hex */
  burn (online, assetId, amount, burnReason, feeRate, minConfirmations) {
    this._checkBurn(online, assetId, amount, burnReason, feeRate, minConfirmations)
    return parseJson(binding.burn(this._w, serializeOnline(online), assetId, serializeInteger(amount), burnReason,
      serializeInteger(feeRate), serializeInteger(minConfirmations)))
  }

  burnBegin (online, assetId, amount, burnReason, feeRate, minConfirmations, dryRun) {
    this._checkBurn(online, assetId, amount, burnReason, feeRate, minConfirmations)
    validateTypes({ dryRun }, { dryRun: 'boolean' })
    return parseJson(binding.burnBegin(this._w, serializeOnline(online), assetId, serializeInteger(amount),
      burnReason, serializeInteger(feeRate), serializeInteger(minConfirmations), dryRun))
  }

  burnEnd (online, signedPsbt) {
    validateOnline(online)
    validateTypes({ signedPsbt }, { signedPsbt: 'string' })
    return parseJson(binding.burnEnd(this._w, serializeOnline(online), signedPsbt))
  }

  _checkBurn (online, assetId, amount, burnReason, feeRate, minConfirmations) {
    validateOnline(online)
    validateTypes({ assetId, amount, burnReason, feeRate, minConfirmations },
      { assetId: 'string', amount: 'u64', burnReason: 'string?', feeRate: 'u64', minConfirmations: 'u8' })
  }

  /**
   * @param {object} recipient the mint's Recipient
   * @param {string} senderTransportEndpoint the proxy the consignment is posted to
   */
  mintBegin (online, assetId, recipient, beforeBlock, feeRate, minConfirmations, senderTransportEndpoint) {
    validateOnline(online)
    validateTypes({ assetId, recipient, beforeBlock, feeRate, minConfirmations, senderTransportEndpoint }, {
      assetId: 'string',
      recipient: 'object',
      beforeBlock: 'u64',
      feeRate: 'u64',
      minConfirmations: 'u8',
      senderTransportEndpoint: 'string'
    })
    validateRecipient(recipient, 'recipient')
    return parseJson(binding.mintBegin(this._w, serializeOnline(online), assetId, stringifyJson(recipient),
      serializeInteger(beforeBlock), serializeInteger(feeRate), serializeInteger(minConfirmations),
      senderTransportEndpoint))
  }

  mintEnd (online, signedPsbt) {
    validateOnline(online)
    validateTypes({ signedPsbt }, { signedPsbt: 'string' })
    return parseJson(binding.mintEnd(this._w, serializeOnline(online), signedPsbt))
  }

  link (online, assetId, linkedToContract, feeRate, minConfirmations, skipContractChecks) {
    this._checkLink(online, assetId, linkedToContract, feeRate, minConfirmations, skipContractChecks)
    return parseJson(binding.link(this._w, serializeOnline(online), assetId, linkedToContract,
      serializeInteger(feeRate), serializeInteger(minConfirmations), skipContractChecks))
  }

  linkBegin (online, assetId, linkedToContract, feeRate, minConfirmations, skipContractChecks, dryRun) {
    this._checkLink(online, assetId, linkedToContract, feeRate, minConfirmations, skipContractChecks)
    validateTypes({ dryRun }, { dryRun: 'boolean' })
    return parseJson(binding.linkBegin(this._w, serializeOnline(online), assetId, linkedToContract,
      serializeInteger(feeRate), serializeInteger(minConfirmations), skipContractChecks, dryRun))
  }

  linkEnd (online, signedPsbt) {
    validateOnline(online)
    validateTypes({ signedPsbt }, { signedPsbt: 'string' })
    return parseJson(binding.linkEnd(this._w, serializeOnline(online), signedPsbt))
  }

  _checkLink (online, assetId, linkedToContract, feeRate, minConfirmations, skipContractChecks) {
    validateOnline(online)
    validateTypes({ assetId, linkedToContract, feeRate, minConfirmations, skipContractChecks }, {
      assetId: 'string',
      linkedToContract: 'string',
      feeRate: 'u64',
      minConfirmations: 'u8',
      skipContractChecks: 'boolean'
    })
  }

  // ── PSBT ──────────────────────────────────────────────────────────────────

  /** Signs with the wallet's mnemonic. @returns {string} signed PSBT */
  signPsbt (psbt) {
    validateTypes({ psbt }, { psbt: 'string' })
    return binding.signPsbt(this._w, psbt)
  }

  /** @returns {string} finalized PSBT */
  finalizePsbt (psbt) {
    validateTypes({ psbt }, { psbt: 'string' })
    return binding.finalizePsbt(this._w, psbt)
  }

  // ── Backup and contracts ──────────────────────────────────────────────────

  backup (backupPath, password) {
    validateTypes({ backupPath, password }, { backupPath: 'string', password: 'string' })
    binding.backup(this._w, backupPath, password)
  }

  backupInfo () {
    return parseJson(binding.backupInfo(this._w))
  }

  importContract (contractPath, mediaFilePaths) {
    validateTypes({ contractPath, mediaFilePaths }, { contractPath: 'string', mediaFilePaths: 'array[string]' })
    binding.importContract(this._w, contractPath, stringifyJson(mediaFilePaths))
  }

  /** @returns {string} path of the exported contract */
  exportContract (assetId, destinationDir) {
    validateTypes({ assetId, destinationDir }, { assetId: 'string', destinationDir: 'string' })
    return binding.exportContract(this._w, assetId, destinationDir)
  }
}

// ============================================================================
// Module functions
// ============================================================================

function generateKeys (bitcoinNetwork, witnessVersion) {
  validateTypes({ bitcoinNetwork, witnessVersion }, { bitcoinNetwork: 'string', witnessVersion: 'string' })
  validateEnumValues({ bitcoinNetwork, witnessVersion },
    { bitcoinNetwork: BitcoinNetwork, witnessVersion: WitnessVersion })
  return parseJson(binding.generateKeys(bitcoinNetwork, witnessVersion))
}

function restoreKeys (bitcoinNetwork, mnemonic, witnessVersion) {
  validateTypes({ bitcoinNetwork, mnemonic, witnessVersion },
    { bitcoinNetwork: 'string', mnemonic: 'string', witnessVersion: 'string' })
  validateEnumValues({ bitcoinNetwork, witnessVersion },
    { bitcoinNetwork: BitcoinNetwork, witnessVersion: WitnessVersion })
  return parseJson(binding.restoreKeys(bitcoinNetwork, mnemonic, witnessVersion))
}

function restoreBackup (backupPath, password, targetDir) {
  validateTypes({ backupPath, password, targetDir },
    { backupPath: 'string', password: 'string', targetDir: 'string' })
  binding.restoreBackup(backupPath, password, targetDir)
}

function invoiceData (invoiceString) {
  validateTypes({ invoiceString }, { invoiceString: 'string' })
  return parseJson(binding.invoiceData(invoiceString))
}

/** @param {object|null} bitcoindAuth only for a bitcoind indexer */
function checkIndexerUrl (indexerUrl, bitcoindAuth, bitcoinNetwork) {
  validateTypes({ indexerUrl, bitcoindAuth, bitcoinNetwork },
    { indexerUrl: 'string', bitcoindAuth: 'object?', bitcoinNetwork: 'string' })
  validateEnumValues({ bitcoinNetwork }, { bitcoinNetwork: BitcoinNetwork })
  return parseJson(binding.checkIndexerUrl(indexerUrl, stringifyOptionalJson(bitcoindAuth), bitcoinNetwork))
}

function inspectConsignment (consignmentPath, bundleFilter) {
  validateTypes({ consignmentPath, bundleFilter }, { consignmentPath: 'string' })
  return parseJson(binding.inspectConsignment(consignmentPath, stringifyJson(bundleFilter)))
}

function inspectFascia (psbt, fasciaPath, entropy, maxFasciaSize, maxBundles, bitcoinNetwork, assetSchemas) {
  validateTypes({ psbt, fasciaPath, entropy, maxFasciaSize, maxBundles, bitcoinNetwork, assetSchemas }, {
    psbt: 'string',
    fasciaPath: 'string',
    entropy: 'u64?',
    maxFasciaSize: 'u64',
    maxBundles: 'u32',
    bitcoinNetwork: 'string',
    assetSchemas: 'object?'
  })
  validateEnumValues({ bitcoinNetwork, assetSchemas: assetSchemas && Object.values(assetSchemas) },
    { bitcoinNetwork: BitcoinNetwork, assetSchemas: AssetSchema })
  return parseJson(binding.inspectFascia(psbt, fasciaPath, serializeInteger(entropy), serializeInteger(maxFasciaSize),
    serializeInteger(maxBundles), bitcoinNetwork, stringifyOptionalJson(assetSchemas)))
}

function validateConsignment (consignmentPath, indexerConfig, evmRpcUrls, minConfirmations, options) {
  validateTypes({ consignmentPath, indexerConfig, evmRpcUrls, minConfirmations, options }, {
    consignmentPath: 'string',
    indexerConfig: 'object',
    evmRpcUrls: 'object',
    minConfirmations: 'u8?',
    options: 'object'
  })
  return parseJson(binding.validateConsignment(consignmentPath, stringifyJson(indexerConfig),
    stringifyJson(evmRpcUrls), serializeInteger(minConfirmations), stringifyJson(options)))
}

// ============================================================================
// Module exports
// ============================================================================

module.exports = {
  Wallet,
  WalletData,
  SinglesigKeys,

  AssetSchema,
  BitcoinNetwork,
  DatabaseType,
  Encryption,
  ReceiveAmountPolicy,
  SyncKeychain,
  SyncStrategy,
  WitnessVersion,

  generateKeys,
  restoreKeys,
  restoreBackup,
  invoiceData,
  checkIndexerUrl,
  inspectConsignment,
  inspectFascia,
  validateConsignment
}
