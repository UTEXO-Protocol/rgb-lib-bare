/**
 * @utexo/rgb-lib-bare - Bare native addon wrapping the rgb-lib C FFI
 * (https://github.com/UTEXO-Protocol/rgb-lib, bindings/c-ffi).
 *
 * Every rgblib_* function in rgblib.h has one wrapper here. The only native
 * handle is the Wallet; `online` is the JSON string returned by goOnline and
 * passed back as a plain string. Uses <bare.h> + <js.h>.
 */

#include <bare.h>
#include <js.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

extern "C" {
#include "rgblib.h"
}

// ============================================================================
// Wallet handle
// ============================================================================

static const uint32_t WALLET_MAGIC = 0x52474257; // "RGBW"

struct WalletRef {
  uint32_t magic;
  bool freed;
  struct COpaqueStruct opaque;
};

static void wallet_release(WalletRef *ref) {
  if (!ref->freed) {
    ref->freed = true;
    free_wallet(ref->opaque);
  }
}

static void wallet_finalize(js_env_t *env, void *data, void *hint) {
  WalletRef *ref = (WalletRef *) data;
  wallet_release(ref);
  free(ref);
}

/**
 * Return the WalletRef behind a JS value, or throw and return NULL when the
 * value is not a wallet handle or the wallet was freed.
 */
static WalletRef *wallet_from_js(js_env_t *env, js_value_t *value) {
  bool is_external = false;
  if (js_is_external(env, value, &is_external) != 0 || !is_external) {
    js_throw_type_error(env, NULL, "Expected a wallet handle");
    return NULL;
  }
  void *data = NULL;
  js_get_value_external(env, value, &data);
  WalletRef *ref = (WalletRef *) data;
  if (ref == NULL || ref->magic != WALLET_MAGIC) {
    js_throw_type_error(env, NULL, "Expected a wallet handle");
    return NULL;
  }
  if (ref->freed) {
    js_throw_error(env, NULL, "Wallet has been freed");
    return NULL;
  }
  return ref;
}

// ============================================================================
// Results
//
// Strings returned by the FFI (results and error messages) are allocated by
// Rust and must be released with free_string(), never with free().
// ============================================================================

static js_value_t *undefined_value(js_env_t *env) {
  js_value_t *result;
  js_get_undefined(env, &result);
  return result;
}

static js_value_t *throw_ffi_error(js_env_t *env, char *message) {
  js_throw_error(env, NULL, message ? message : "Unknown rgb-lib error");
  free_string(message);
  return NULL;
}

/** Ok: the result string (undefined for a unit result). Err: throw. */
static js_value_t *result_string(js_env_t *env, struct CResultString res) {
  if (res.result != Ok) return throw_ffi_error(env, res.inner);
  if (res.inner == NULL) return undefined_value(env);

  js_value_t *result = NULL;
  int err = js_create_string_utf8(env, (const utf8_t *) res.inner, strlen(res.inner), &result);
  free_string(res.inner);
  return err == 0 ? result : NULL;
}

/** Ok: a new wallet handle owning the Wallet. Err: throw. */
static js_value_t *result_wallet(js_env_t *env, struct CResult res) {
  if (res.result != Ok) return throw_ffi_error(env, (char *) res.inner.ptr);

  WalletRef *ref = (WalletRef *) malloc(sizeof(WalletRef));
  if (ref == NULL) {
    free_wallet(res.inner);
    js_throw_error(env, NULL, "Out of memory");
    return NULL;
  }
  ref->magic = WALLET_MAGIC;
  ref->freed = false;
  ref->opaque = res.inner;

  js_value_t *result = NULL;
  if (js_create_external(env, ref, wallet_finalize, NULL, &result) != 0) {
    wallet_release(ref);
    free(ref);
    return NULL;
  }
  return result;
}

/**
 * For FFI functions that return CResult around (): Ok holds a boxed unit,
 * which owns no memory, so there is nothing to release. Err: throw.
 */
static js_value_t *result_unit(js_env_t *env, struct CResult res) {
  if (res.result != Ok) return throw_ffi_error(env, (char *) res.inner.ptr);
  return undefined_value(env);
}

// ============================================================================
// Arguments
//
// Args reads all arguments up front from a spec string, one character per
// argument:
//   'w'  wallet handle
//   's'  required string; numbers, bigints and booleans are converted with
//        String(); null, undefined or anything else is a TypeError
//   'o'  optional string: as 's', but null/undefined become NULL
//   'b'  boolean; null/undefined become false; anything else is a TypeError
// If any argument is invalid, `failed` is set and a JS exception is pending,
// so the caller returns before calling into rgb-lib.
//
// The split between 's' and 'o' follows the c-ffi: it reads required strings
// with CStr::from_ptr and no NULL check, so a NULL there would crash the
// process. Only the parameters the c-ffi reads with convert_optional_* or an
// is_null() check are 'o'.
// ============================================================================

#define MAX_ARGS 12

class Args {
public:
  bool failed = false;

  Args(js_env_t *env, js_callback_info_t *info, const char *spec) : env_(env) {
    count_ = strlen(spec);
    if (count_ > MAX_ARGS) {
      js_throw_error(env, NULL, "Too many arguments in binding spec");
      failed = true;
      return;
    }

    size_t argc = count_;
    js_value_t *argv[MAX_ARGS];
    if (js_get_callback_info(env, info, &argc, argv, NULL, NULL) != 0) {
      failed = true;
      return;
    }

    for (size_t i = 0; i < count_ && !failed; i++) {
      switch (spec[i]) {
      case 'w':
        wallet_ = wallet_from_js(env, argv[i]);
        if (wallet_ == NULL) failed = true;
        break;
      case 's':
        failed = !read_string(argv[i], i, false);
        break;
      case 'o':
        failed = !read_string(argv[i], i, true);
        break;
      case 'b':
        failed = !read_bool(argv[i], i);
        break;
      default:
        js_throw_error(env, NULL, "Invalid binding spec");
        failed = true;
      }
    }
  }

  ~Args() {
    for (size_t i = 0; i < MAX_ARGS; i++) free(strings_[i]);
  }

  Args(const Args &) = delete;
  Args &operator=(const Args &) = delete;

  const struct COpaqueStruct *w() const { return &wallet_->opaque; }
  const char *s(size_t i) const { return strings_[i]; }
  bool b(size_t i) const { return bools_[i]; }

private:
  js_env_t *env_;
  size_t count_ = 0;
  WalletRef *wallet_ = NULL;
  char *strings_[MAX_ARGS] = {NULL};
  bool bools_[MAX_ARGS] = {false};

  bool read_string(js_value_t *value, size_t i, bool optional) {
    js_value_type_t type;
    if (js_typeof(env_, value, &type) != 0) return false;
    if (type == js_null || type == js_undefined) {
      if (optional) return true;
      js_throw_type_errorf(env_, NULL, "Argument %zu is required", i);
      return false;
    }

    if (type == js_number || type == js_bigint || type == js_boolean) {
      if (js_coerce_to_string(env_, value, &value) != 0) return false;
    } else if (type != js_string) {
      js_throw_type_errorf(env_, NULL, "Argument %zu must be a string", i);
      return false;
    }

    size_t len = 0;
    if (js_get_value_string_utf8(env_, value, NULL, 0, &len) != 0) return false;
    char *buf = (char *) malloc(len + 1);
    if (buf == NULL) {
      js_throw_error(env_, NULL, "Out of memory");
      return false;
    }
    if (js_get_value_string_utf8(env_, value, (utf8_t *) buf, len + 1, NULL) != 0) {
      free(buf);
      return false;
    }
    buf[len] = '\0';
    strings_[i] = buf;
    return true;
  }

  bool read_bool(js_value_t *value, size_t i) {
    js_value_type_t type;
    if (js_typeof(env_, value, &type) != 0) return false;
    if (type == js_null || type == js_undefined) return true;
    if (type != js_boolean) {
      js_throw_type_errorf(env_, NULL, "Argument %zu must be a boolean", i);
      return false;
    }
    return js_get_value_bool(env_, value, &bools_[i]) == 0;
  }
};

// Declares a wrapper `fn_<name>` that reads arguments by `spec` and returns
// `call`, evaluated only when every argument is valid.
#define WRAP(name, spec, kind, call) \
  static js_value_t *fn_##name(js_env_t *env, js_callback_info_t *info) { \
    Args a(env, info, spec); \
    if (a.failed) return NULL; \
    return result_##kind(env, call); \
  }

// ============================================================================
// Keys and wallet construction
// ============================================================================

// generateKeys(bitcoinNetwork, witnessVersion)
WRAP(generate_keys, "ss", string, rgblib_generate_keys(a.s(0), a.s(1)))
// restoreKeys(bitcoinNetwork, mnemonic, witnessVersion)
WRAP(restore_keys, "sss", string, rgblib_restore_keys(a.s(0), a.s(1), a.s(2)))
// newWallet(walletDataJson, keysJson)
WRAP(new_wallet, "ss", wallet, rgblib_new_wallet(a.s(0), a.s(1)))
// loadWallet(dataDir, masterFingerprint, mnemonic)
WRAP(load_wallet, "sso", wallet, rgblib_load_wallet(a.s(0), a.s(1), a.s(2)))
// goOnline(wallet, onlineOptionsJson) -> online JSON
WRAP(go_online, "ws", string, rgblib_go_online(a.w(), a.s(1)))

// ============================================================================
// Wallet queries
// ============================================================================

WRAP(get_address, "w", string, rgblib_get_address(a.w()))
WRAP(get_asset_balance, "ws", string, rgblib_get_asset_balance(a.w(), a.s(1)))
WRAP(get_asset_metadata, "ws", string, rgblib_get_asset_metadata(a.w(), a.s(1)))
// getBtcBalance(wallet, online, skipSync); online may be null
WRAP(get_btc_balance, "wob", string, rgblib_get_btc_balance(a.w(), a.s(1), a.b(2)))
WRAP(get_fee_estimation, "wss", string, rgblib_get_fee_estimation(a.w(), a.s(1), a.s(2)))
WRAP(get_received_mint, "ws", string, rgblib_get_received_mint(a.w(), a.s(1)))
// listAssets(wallet, filterAssetSchemasJson)
WRAP(list_assets, "ws", string, rgblib_list_assets(a.w(), a.s(1)))
// listTransfers(wallet, assetFilterJson, scopeJson)
WRAP(list_transfers, "wso", string, rgblib_list_transfers(a.w(), a.s(1), a.s(2)))
WRAP(list_transactions, "wob", string, rgblib_list_transactions(a.w(), a.s(1), a.b(2)))
// listUnspents(wallet, online, settledOnly, skipSync)
WRAP(list_unspents, "wobb", string, rgblib_list_unspents(a.w(), a.s(1), a.b(2), a.b(3)))
// sync(wallet, online, syncOptionsJson)
WRAP(sync, "wss", string, rgblib_sync(a.w(), a.s(1), a.s(2)))
// refresh(wallet, online, assetId, filterJson, skipSync)
WRAP(refresh, "wsosb", string, rgblib_refresh(a.w(), a.s(1), a.s(2), a.s(3), a.b(4)))
WRAP(delete_transfers, "wob", string, rgblib_delete_transfers(a.w(), a.s(1), a.b(2)))
// failTransfers(wallet, online, batchTransferIdx, noAssetOnly, skipSync)
WRAP(fail_transfers, "wsobb", string, rgblib_fail_transfers(a.w(), a.s(1), a.s(2), a.b(3), a.b(4)))

// ============================================================================
// UTXOs
// ============================================================================

// createUtxos(wallet, online, upTo, num, size, feeRate, skipSync)
WRAP(create_utxos, "wsboosb", string, rgblib_create_utxos(a.w(), a.s(1), a.b(2), a.s(3), a.s(4), a.s(5), a.b(6)))
// createUtxosBegin(wallet, online, upTo, num, size, feeRate, skipSync, dryRun)
WRAP(create_utxos_begin, "wsboosbb", string, rgblib_create_utxos_begin(a.w(), a.s(1), a.b(2), a.s(3), a.s(4), a.s(5), a.b(6), a.b(7)))
WRAP(create_utxos_end, "wss", string, rgblib_create_utxos_end(a.w(), a.s(1), a.s(2)))
// drainToBegin(wallet, online, address, feeRate, dryRun)
WRAP(drain_to_begin, "wsssb", string, rgblib_drain_to_begin(a.w(), a.s(1), a.s(2), a.s(3), a.b(4)))
WRAP(drain_to_end, "wss", string, rgblib_drain_to_end(a.w(), a.s(1), a.s(2)))

// ============================================================================
// Send and receive
// ============================================================================

// send(wallet, online, recipientMapJson, donation, feeRate, minConfirmations,
//      expirationTimestamp, senderTransportEndpoint)
WRAP(send, "wssbssso", string, rgblib_send(a.w(), a.s(1), a.s(2), a.b(3), a.s(4), a.s(5), a.s(6), a.s(7)))
// sendBegin(..same as send.., dryRun)
WRAP(send_begin, "wssbsssob", string, rgblib_send_begin(a.w(), a.s(1), a.s(2), a.b(3), a.s(4), a.s(5), a.s(6), a.s(7), a.b(8)))
WRAP(send_end, "wss", string, rgblib_send_end(a.w(), a.s(1), a.s(2)))
// sendBtc(wallet, online, address, amount, feeRate, skipSync)
WRAP(send_btc, "wssssb", string, rgblib_send_btc(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.b(5)))
// sendBtcBegin(..same as sendBtc.., dryRun)
WRAP(send_btc_begin, "wssssbb", string, rgblib_send_btc_begin(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.b(5), a.b(6)))
WRAP(send_btc_end, "wss", string, rgblib_send_btc_end(a.w(), a.s(1), a.s(2)))
// blindReceive(wallet, online, assetId, assignmentJson, receiveAmountPolicyJson,
//              expirationTimestamp, transportEndpointsJson, minConfirmations,
//              encryptionJson, quota)
WRAP(blind_receive, "woosssssoo", string, rgblib_blind_receive(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5), a.s(6), a.s(7), a.s(8), a.s(9)))
// witnessReceive(..same as blindReceive.., address)
WRAP(witness_receive, "woosssssooo", string, rgblib_witness_receive(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5), a.s(6), a.s(7), a.s(8), a.s(9), a.s(10)))

// ============================================================================
// Issuance, inflation, burn, mint, link
// ============================================================================

// issueAssetNia(wallet, ticker, name, precision, amountsJson)
WRAP(issue_asset_nia, "wssss", string, rgblib_issue_asset_nia(a.w(), a.s(1), a.s(2), a.s(3), a.s(4)))
// issueAssetCfa(wallet, name, details, precision, amountsJson, filePath)
WRAP(issue_asset_cfa, "wsosso", string, rgblib_issue_asset_cfa(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5)))
// issueAssetUda(wallet, ticker, name, details, precision, mediaFilePath,
//               attachmentsFilePathsJson)
WRAP(issue_asset_uda, "wssosos", string, rgblib_issue_asset_uda(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5), a.s(6)))
// issueAssetIfa(wallet, ticker, name, precision, amountsJson,
//               inflationAmountsJson, rejectListUrl, linkRight,
//               linkedFromContract, skipContractChecks)
WRAP(issue_asset_ifa, "wsssssobob", string, rgblib_issue_asset_ifa(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5), a.s(6), a.b(7), a.s(8), a.b(9)))
// issueAssetBfa(wallet, ticker, name, precision, mintRightsJson, chainId,
//               contractAddress, rejectListAddress, linkRight,
//               linkedFromContract, skipContractChecks)
WRAP(issue_asset_bfa, "wssssssobob", string, rgblib_issue_asset_bfa(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5), a.s(6), a.s(7), a.b(8), a.s(9), a.b(10)))
// inflate(wallet, online, assetId, inflationAmountsJson, feeRate, minConfirmations)
WRAP(inflate, "wsssss", string, rgblib_inflate(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5)))
WRAP(inflate_begin, "wsssssb", string, rgblib_inflate_begin(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5), a.b(6)))
WRAP(inflate_end, "wss", string, rgblib_inflate_end(a.w(), a.s(1), a.s(2)))
// burn(wallet, online, assetId, amount, burnReason, feeRate, minConfirmations)
WRAP(burn, "wsssoss", string, rgblib_burn(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5), a.s(6)))
WRAP(burn_begin, "wsssossb", string, rgblib_burn_begin(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5), a.s(6), a.b(7)))
WRAP(burn_end, "wss", string, rgblib_burn_end(a.w(), a.s(1), a.s(2)))
// mintBegin(wallet, online, assetId, recipient, beforeBlock, feeRate,
//           minConfirmations, senderTransportEndpoint)
WRAP(mint_begin, "wsssssss", string, rgblib_mint_begin(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5), a.s(6), a.s(7)))
WRAP(mint_end, "wss", string, rgblib_mint_end(a.w(), a.s(1), a.s(2)))
// link(wallet, online, assetId, linkedToContract, feeRate, minConfirmations,
//      skipContractChecks)
WRAP(link, "wsssssb", string, rgblib_link(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5), a.b(6)))
WRAP(link_begin, "wsssssbb", string, rgblib_link_begin(a.w(), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5), a.b(6), a.b(7)))
WRAP(link_end, "wss", string, rgblib_link_end(a.w(), a.s(1), a.s(2)))

// ============================================================================
// PSBT
// ============================================================================

WRAP(sign_psbt, "ws", string, rgblib_sign_psbt(a.w(), a.s(1)))
WRAP(finalize_psbt, "ws", string, rgblib_finalize_psbt(a.w(), a.s(1)))

// ============================================================================
// Backup and contracts
// ============================================================================

// backup(wallet, backupPath, password)
WRAP(backup, "wss", unit, rgblib_backup(a.w(), a.s(1), a.s(2)))
WRAP(backup_info, "w", string, rgblib_backup_info(a.w()))
// restoreBackup(backupPath, password, targetDir)
WRAP(restore_backup, "sss", unit, rgblib_restore_backup(a.s(0), a.s(1), a.s(2)))
// importContract(wallet, contractPath, mediaFilePathsJson)
WRAP(import_contract, "wss", unit, rgblib_import_contract(a.w(), a.s(1), a.s(2)))
// exportContract(wallet, assetId, destinationDir)
WRAP(export_contract, "wss", string, rgblib_export_contract(a.w(), a.s(1), a.s(2)))

// ============================================================================
// Wallet-free helpers
// ============================================================================

WRAP(invoice_data, "s", string, rgblib_invoice_data(a.s(0)))
// checkIndexerUrl(indexerUrl, bitcoindAuthJson, bitcoinNetwork)
WRAP(check_indexer_url, "sos", string, rgblib_check_indexer_url(a.s(0), a.s(1), a.s(2)))
// inspectConsignment(consignmentPath, bundleFilterJson)
WRAP(inspect_consignment, "ss", string, rgblib_inspect_consignment(a.s(0), a.s(1)))
// inspectFascia(psbt, fasciaPath, entropy, maxFasciaSize, maxBundles, bitcoinNetwork)
WRAP(inspect_fascia, "ssossso", string, rgblib_inspect_fascia(a.s(0), a.s(1), a.s(2), a.s(3), a.s(4), a.s(5), a.s(6)))
// validateConsignment(consignmentPath, indexerConfigJson, evmRpcUrlsJson,
//                     minConfirmations, validationOptionsJson)
WRAP(validate_consignment, "sssos", string, rgblib_validate_consignment(a.s(0), a.s(1), a.s(2), a.s(3), a.s(4)))

// ============================================================================
// Explicit free
// ============================================================================

// freeWallet(wallet): frees the native wallet now instead of at GC. Later
// calls with this handle throw. Freeing twice is a no-op.
static js_value_t *fn_free_wallet(js_env_t *env, js_callback_info_t *info) {
  size_t argc = 1;
  js_value_t *argv[1];
  if (js_get_callback_info(env, info, &argc, argv, NULL, NULL) != 0) return NULL;

  bool is_external = false;
  if (js_is_external(env, argv[0], &is_external) != 0 || !is_external) {
    js_throw_type_error(env, NULL, "Expected a wallet handle");
    return NULL;
  }
  void *data = NULL;
  js_get_value_external(env, argv[0], &data);
  WalletRef *ref = (WalletRef *) data;
  if (ref == NULL || ref->magic != WALLET_MAGIC) {
    js_throw_type_error(env, NULL, "Expected a wallet handle");
    return NULL;
  }
  wallet_release(ref);
  return undefined_value(env);
}

// ============================================================================
// Module exports
// ============================================================================

static int set_fn(js_env_t *env, js_value_t *exports, const char *name,
                  js_value_t *(*fn)(js_env_t *, js_callback_info_t *)) {
  js_value_t *js_fn;
  int err = js_create_function(env, name, strlen(name), fn, NULL, &js_fn);
  if (err != 0) return err;
  return js_set_named_property(env, exports, name, js_fn);
}

static js_value_t *
rgb_lib_bare_exports(js_env_t *env, js_value_t *exports) {
  struct {
    const char *name;
    js_value_t *(*fn)(js_env_t *, js_callback_info_t *);
  } fns[] = {
    // Keys and wallet construction
    {"generateKeys", fn_generate_keys},
    {"restoreKeys", fn_restore_keys},
    {"newWallet", fn_new_wallet},
    {"loadWallet", fn_load_wallet},
    {"goOnline", fn_go_online},
    {"freeWallet", fn_free_wallet},

    // Wallet queries
    {"getAddress", fn_get_address},
    {"getAssetBalance", fn_get_asset_balance},
    {"getAssetMetadata", fn_get_asset_metadata},
    {"getBtcBalance", fn_get_btc_balance},
    {"getFeeEstimation", fn_get_fee_estimation},
    {"getReceivedMint", fn_get_received_mint},
    {"listAssets", fn_list_assets},
    {"listTransfers", fn_list_transfers},
    {"listTransactions", fn_list_transactions},
    {"listUnspents", fn_list_unspents},
    {"sync", fn_sync},
    {"refresh", fn_refresh},
    {"deleteTransfers", fn_delete_transfers},
    {"failTransfers", fn_fail_transfers},

    // UTXOs
    {"createUtxos", fn_create_utxos},
    {"createUtxosBegin", fn_create_utxos_begin},
    {"createUtxosEnd", fn_create_utxos_end},
    {"drainToBegin", fn_drain_to_begin},
    {"drainToEnd", fn_drain_to_end},

    // Send and receive
    {"send", fn_send},
    {"sendBegin", fn_send_begin},
    {"sendEnd", fn_send_end},
    {"sendBtc", fn_send_btc},
    {"sendBtcBegin", fn_send_btc_begin},
    {"sendBtcEnd", fn_send_btc_end},
    {"blindReceive", fn_blind_receive},
    {"witnessReceive", fn_witness_receive},

    // Issuance, inflation, burn, mint, link
    {"issueAssetNia", fn_issue_asset_nia},
    {"issueAssetCfa", fn_issue_asset_cfa},
    {"issueAssetUda", fn_issue_asset_uda},
    {"issueAssetIfa", fn_issue_asset_ifa},
    {"issueAssetBfa", fn_issue_asset_bfa},
    {"inflate", fn_inflate},
    {"inflateBegin", fn_inflate_begin},
    {"inflateEnd", fn_inflate_end},
    {"burn", fn_burn},
    {"burnBegin", fn_burn_begin},
    {"burnEnd", fn_burn_end},
    {"mintBegin", fn_mint_begin},
    {"mintEnd", fn_mint_end},
    {"link", fn_link},
    {"linkBegin", fn_link_begin},
    {"linkEnd", fn_link_end},

    // PSBT
    {"signPsbt", fn_sign_psbt},
    {"finalizePsbt", fn_finalize_psbt},

    // Backup and contracts
    {"backup", fn_backup},
    {"backupInfo", fn_backup_info},
    {"restoreBackup", fn_restore_backup},
    {"importContract", fn_import_contract},
    {"exportContract", fn_export_contract},

    // Wallet-free helpers
    {"invoiceData", fn_invoice_data},
    {"checkIndexerUrl", fn_check_indexer_url},
    {"inspectConsignment", fn_inspect_consignment},
    {"inspectFascia", fn_inspect_fascia},
    {"validateConsignment", fn_validate_consignment},
  };

  for (size_t i = 0; i < sizeof(fns) / sizeof(fns[0]); i++) {
    if (set_fn(env, exports, fns[i].name, fns[i].fn) != 0) return NULL;
  }

  return exports;
}

BARE_MODULE(rgb_lib_bare, rgb_lib_bare_exports)
