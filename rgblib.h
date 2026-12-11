#include <stdarg.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>


typedef enum CResultValue {
  Ok,
  Err,
} CResultValue;

typedef struct COpaqueStruct {
  const void *ptr;
  uint64_t ty;
} COpaqueStruct;

typedef struct CResult {
  enum CResultValue result;
  struct COpaqueStruct inner;
} CResult;

typedef struct CResultString {
  enum CResultValue result;
  char *inner;
} CResultString;

void free_string(char *ptr);

void free_wallet(struct COpaqueStruct obj);

struct CResult rgblib_backup(const struct COpaqueStruct *wallet,
                             const char *backup_path,
                             const char *password);

struct CResultString rgblib_backup_info(const struct COpaqueStruct *wallet);

struct CResultString rgblib_blind_receive(const struct COpaqueStruct *wallet,
                                          const char *online,
                                          const char *asset_id,
                                          const char *assignment,
                                          const char *receive_amount_policy,
                                          const char *expiration_timestamp,
                                          const char *transport_endpoints,
                                          const char *min_confirmations,
                                          const char *encryption,
                                          const char *quota);

struct CResultString rgblib_burn(const struct COpaqueStruct *wallet,
                                 const char *online,
                                 const char *asset_id,
                                 const char *amount,
                                 const char *burn_reason,
                                 const char *fee_rate,
                                 const char *min_confirmations);

struct CResultString rgblib_burn_begin(const struct COpaqueStruct *wallet,
                                       const char *online,
                                       const char *asset_id,
                                       const char *amount,
                                       const char *burn_reason,
                                       const char *fee_rate,
                                       const char *min_confirmations,
                                       bool dry_run);

struct CResultString rgblib_burn_end(const struct COpaqueStruct *wallet,
                                     const char *online,
                                     const char *signed_psbt);

struct CResultString rgblib_check_indexer_url(const char *indexer_url,
                                              const char *bitcoind_auth,
                                              const char *bitcoin_network);

struct CResultString rgblib_create_utxos(const struct COpaqueStruct *wallet,
                                         const char *online,
                                         bool up_to,
                                         const char *num,
                                         const char *size,
                                         const char *fee_rate,
                                         bool skip_sync);

struct CResultString rgblib_create_utxos_begin(const struct COpaqueStruct *wallet,
                                               const char *online,
                                               bool up_to,
                                               const char *num,
                                               const char *size,
                                               const char *fee_rate,
                                               bool skip_sync,
                                               bool dry_run);

struct CResultString rgblib_create_utxos_end(const struct COpaqueStruct *wallet,
                                             const char *online,
                                             const char *signed_psbt);

struct CResultString rgblib_delete_transfers(const struct COpaqueStruct *wallet,
                                             const char *batch_transfer_idx,
                                             bool no_asset_only);

struct CResultString rgblib_drain_to_begin(const struct COpaqueStruct *wallet,
                                           const char *online,
                                           const char *address,
                                           const char *fee_rate,
                                           bool dry_run);

struct CResultString rgblib_drain_to_end(const struct COpaqueStruct *wallet,
                                         const char *online,
                                         const char *signed_psbt);

struct CResultString rgblib_export_contract(const struct COpaqueStruct *wallet,
                                            const char *asset_id,
                                            const char *destination_dir);

struct CResultString rgblib_fail_transfers(const struct COpaqueStruct *wallet,
                                           const char *online,
                                           const char *batch_transfer_idx,
                                           bool no_asset_only,
                                           bool skip_sync);

struct CResultString rgblib_finalize_psbt(const struct COpaqueStruct *wallet,
                                          const char *signed_psbt);

struct CResultString rgblib_generate_keys(const char *bitcoin_network, const char *witness_version);

struct CResultString rgblib_get_address(const struct COpaqueStruct *wallet);

struct CResultString rgblib_get_asset_balance(const struct COpaqueStruct *wallet,
                                              const char *asset_id);

struct CResultString rgblib_get_asset_metadata(const struct COpaqueStruct *wallet,
                                               const char *asset_id);

struct CResultString rgblib_get_btc_balance(const struct COpaqueStruct *wallet,
                                            const char *online,
                                            bool skip_sync);

struct CResultString rgblib_get_fee_estimation(const struct COpaqueStruct *wallet,
                                               const char *online,
                                               const char *blocks);

struct CResultString rgblib_get_received_mint(const struct COpaqueStruct *wallet,
                                              const char *recipient_id);

struct CResultString rgblib_go_online(const struct COpaqueStruct *wallet,
                                      const char *online_options);

struct CResult rgblib_import_contract(const struct COpaqueStruct *wallet,
                                      const char *contract_path,
                                      const char *media_file_paths);

struct CResultString rgblib_inflate(const struct COpaqueStruct *wallet,
                                    const char *online,
                                    const char *asset_id,
                                    const char *inflation_amounts,
                                    const char *fee_rate,
                                    const char *min_confirmations);

struct CResultString rgblib_inflate_begin(const struct COpaqueStruct *wallet,
                                          const char *online,
                                          const char *asset_id,
                                          const char *inflation_amounts,
                                          const char *fee_rate,
                                          const char *min_confirmations,
                                          bool dry_run);

struct CResultString rgblib_inflate_end(const struct COpaqueStruct *wallet,
                                        const char *online,
                                        const char *signed_psbt);

struct CResultString rgblib_inspect_consignment(const char *consignment_path,
                                                const char *bundle_filter);

struct CResultString rgblib_inspect_fascia(const char *psbt,
                                           const char *fascia_path,
                                           const char *entropy,
                                           const char *max_fascia_size,
                                           const char *max_bundles,
                                           const char *bitcoin_network,
                                           const char *asset_schemas);

struct CResultString rgblib_invoice_data(const char *invoice_string);

struct CResultString rgblib_issue_asset_bfa(const struct COpaqueStruct *wallet,
                                            const char *ticker,
                                            const char *name,
                                            const char *precision,
                                            const char *mint_rights,
                                            const char *chain_id,
                                            const char *contract_address,
                                            const char *reject_list_address,
                                            bool link_right,
                                            const char *linked_from_contract,
                                            bool skip_contract_checks);

struct CResultString rgblib_issue_asset_cfa(const struct COpaqueStruct *wallet,
                                            const char *name,
                                            const char *details,
                                            const char *precision,
                                            const char *amounts,
                                            const char *file_path);

struct CResultString rgblib_issue_asset_ifa(const struct COpaqueStruct *wallet,
                                            const char *ticker,
                                            const char *name,
                                            const char *precision,
                                            const char *amounts,
                                            const char *inflation_amounts,
                                            const char *reject_list_url,
                                            bool link_right,
                                            const char *linked_from_contract,
                                            bool skip_contract_checks);

struct CResultString rgblib_issue_asset_nia(const struct COpaqueStruct *wallet,
                                            const char *ticker,
                                            const char *name,
                                            const char *precision,
                                            const char *amounts);

struct CResultString rgblib_issue_asset_uda(const struct COpaqueStruct *wallet,
                                            const char *ticker,
                                            const char *name,
                                            const char *details,
                                            const char *precision,
                                            const char *media_file_path,
                                            const char *attachments_file_paths);

struct CResultString rgblib_link(const struct COpaqueStruct *wallet,
                                 const char *online,
                                 const char *asset_id,
                                 const char *linked_to_contract,
                                 const char *fee_rate,
                                 const char *min_confirmations,
                                 bool skip_contract_checks);

struct CResultString rgblib_link_begin(const struct COpaqueStruct *wallet,
                                       const char *online,
                                       const char *asset_id,
                                       const char *linked_to_contract,
                                       const char *fee_rate,
                                       const char *min_confirmations,
                                       bool skip_contract_checks,
                                       bool dry_run);

struct CResultString rgblib_link_end(const struct COpaqueStruct *wallet,
                                     const char *online,
                                     const char *signed_psbt);

struct CResultString rgblib_list_assets(const struct COpaqueStruct *wallet,
                                        const char *filter_asset_schemas);

struct CResultString rgblib_list_transactions(const struct COpaqueStruct *wallet,
                                              const char *online,
                                              bool skip_sync);

struct CResultString rgblib_list_transfers(const struct COpaqueStruct *wallet,
                                           const char *asset_filter,
                                           const char *scope);

struct CResultString rgblib_list_unspents(const struct COpaqueStruct *wallet,
                                          const char *online,
                                          bool settled_only,
                                          bool skip_sync);

struct CResult rgblib_load_wallet(const char *data_dir,
                                  const char *master_fingerprint,
                                  const char *mnemonic);

struct CResultString rgblib_mint_begin(const struct COpaqueStruct *wallet,
                                       const char *online,
                                       const char *asset_id,
                                       const char *recipient,
                                       const char *before_block,
                                       const char *fee_rate,
                                       const char *min_confirmations,
                                       const char *sender_transport_endpoint);

struct CResultString rgblib_mint_end(const struct COpaqueStruct *wallet,
                                     const char *online,
                                     const char *signed_psbt);

struct CResult rgblib_new_wallet(const char *wallet_data, const char *keys);

struct CResultString rgblib_refresh(const struct COpaqueStruct *wallet,
                                    const char *online,
                                    const char *asset_id,
                                    const char *filter,
                                    bool skip_sync);

struct CResult rgblib_restore_backup(const char *backup_path,
                                     const char *password,
                                     const char *target_dir);

struct CResultString rgblib_restore_keys(const char *bitcoin_network,
                                         const char *mnemonic,
                                         const char *witness_version);

struct CResultString rgblib_send(const struct COpaqueStruct *wallet,
                                 const char *online,
                                 const char *recipient_map,
                                 bool donation,
                                 const char *fee_rate,
                                 const char *min_confirmations,
                                 const char *expiration_timestamp,
                                 const char *sender_transport_endpoint);

struct CResultString rgblib_send_begin(const struct COpaqueStruct *wallet,
                                       const char *online,
                                       const char *recipient_map,
                                       bool donation,
                                       const char *fee_rate,
                                       const char *min_confirmations,
                                       const char *expiration_timestamp,
                                       const char *sender_transport_endpoint,
                                       bool dry_run);

struct CResultString rgblib_send_btc(const struct COpaqueStruct *wallet,
                                     const char *online,
                                     const char *address,
                                     const char *amount,
                                     const char *fee_rate,
                                     bool skip_sync);

struct CResultString rgblib_send_btc_begin(const struct COpaqueStruct *wallet,
                                           const char *online,
                                           const char *address,
                                           const char *amount,
                                           const char *fee_rate,
                                           bool skip_sync,
                                           bool dry_run);

struct CResultString rgblib_send_btc_end(const struct COpaqueStruct *wallet,
                                         const char *online,
                                         const char *signed_psbt);

struct CResultString rgblib_send_end(const struct COpaqueStruct *wallet,
                                     const char *online,
                                     const char *signed_psbt);

struct CResultString rgblib_sign_psbt(const struct COpaqueStruct *wallet,
                                      const char *unsigned_psbt);

struct CResultString rgblib_sync(const struct COpaqueStruct *wallet,
                                 const char *online,
                                 const char *options);

struct CResultString rgblib_validate_consignment(const char *consignment_path,
                                                 const char *indexer_config,
                                                 const char *evm_rpc_urls,
                                                 const char *min_confirmations,
                                                 const char *options);

struct CResultString rgblib_witness_receive(const struct COpaqueStruct *wallet,
                                            const char *online,
                                            const char *asset_id,
                                            const char *assignment,
                                            const char *receive_amount_policy,
                                            const char *expiration_timestamp,
                                            const char *transport_endpoints,
                                            const char *min_confirmations,
                                            const char *encryption,
                                            const char *quota,
                                            const char *address);
