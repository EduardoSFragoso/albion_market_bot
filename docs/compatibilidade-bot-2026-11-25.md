# Compatibilidade do Worker do bot — 2026-11-25

Registro do Passo 0 do PR 13, consultado em **2026-12-22 UTC**.

## Fontes e regra de supported date

- [Compatibility dates — Cloudflare Workers](https://developers.cloudflare.com/workers/configuration/compatibility-dates/): a data escolhe quais mudanças de runtime são ativadas; ao atualizar, deve-se revisar as flags e testar o Worker. Datas antigas continuam suportadas.
- [Compatibility flags — Cloudflare Workers](https://developers.cloudflare.com/workers/configuration/compatibility-flags/): cada mudança tem uma data `Default as of`; a data de compatibilidade ativa todas as mudanças até ela, inclusive.
- [Cloudflare compatibility — workerd](https://workerd.dev/docs/cloudflare-compat/): uma data futura ou posterior à mais recente suportada pelo binário impede o startup.
- O workerd local instalado pelo Wrangler 4.175.0 é **2026-12-10** (`workerd --version`), portanto suporta `2026-11-25`. Não se deve escolher uma data posterior à suportada pelo workerd da versão instalada.

Dry-runs de `npx wrangler deploy --dry-run` com as duas datas terminaram com exit 0 e o mesmo bundle (`67,70 KiB`, gzip `16,71 KiB`). Bindings foram omitidos desta registro.

## Critério da lista

A tabela lista todas as **85 entradas** da história oficial com `Default as of` **depois de 2024-09-23 e até 2026-11-25**, mais o `nodejs_compat_v2`, que a doc explica ser ativado junto com `nodejs_compat` nessa data. Flags já padrão na data antiga, como `nodejs_zlib` (2024-09-23), não são novas no intervalo.

A avaliação considera o código real de `apps/bot/src`: TypeScript com imports ESM estáticos, `fetch` sem body iterável ou opção `cache`, `Request`/`Response`, leitura direta de `request.body.getReader()`, `TextEncoder`/`TextDecoder` UTF-8, `crypto.subtle` Ed25519, `URLSearchParams` e `Date.now`. Não há imports `node:*`, `require`, Python, containers, Durable Objects, Queue, RPC, WebSocket ou Workflows.

| Data | Flag que passa a ser padrão | Avaliação para o bot |
|---|---|---|
| 2024-09-26 | `set_tostring_tag` | Não lê `Symbol.toStringTag`. |
| 2024-10-14 | `handle_cross_request_promise_resolution` | Promises ficam no contexto da request; não resolve promise de outra request. |
| 2024-10-14 | `upper_case_all_http_methods` | Discord usa GET/POST maiúsculos; o smoke usa os mesmos métodos. |
| 2024-11-11 | `cache_option_enabled` | Os `fetch` não usam a opção `cache`. |
| 2024-12-02 | `disable_top_level_await_in_require` | Não há `require`. |
| 2024-12-16 | `fixup-transform-stream-backpressure` | Lê `request.body.getReader()` diretamente; não usa `TransformStream`. |
| 2025-04-01 | `assets_navigation_prefers_asset_serving` | Não há binding de assets. |
| 2025-04-01 | `nodejs_compat_populate_process_env` | Não usa `process.env`. |
| 2025-04-02 | `request_cf_overrides_cache_rules` | Não lê `request.cf` nem regras de cache. |
| 2025-05-01 | `urlpattern_standard` | Não usa `URLPattern`; usa strings e `URLSearchParams`. |
| 2025-05-05 | `enable_weak_ref` | Não usa `WeakRef` nem `FinalizationRegistry`. |
| 2025-05-19 | `cache_api_request_cf_overrides_cache_rules` | Não usa Cache API nem `request.cf`. |
| 2025-05-19 | `enable_navigator_language` | Não usa `navigator`. |
| 2025-06-01 | `allow_eval_during_startup` | Não usa `eval`. |
| 2025-06-16 | `bind_asynclocalstorage_snapshot_to_request` | Não usa AsyncLocalStorage. |
| 2025-06-16 | `throw_on_unrecognized_import_assertion` | Não há import assertions. |
| 2025-08-01 | `set_event_target_this` | Não usa `EventTarget`. |
| 2025-08-01 | `set_forwardable_email_full_headers` | Não há e-mail. |
| 2025-08-07 | `cache_no_cache_enabled` | Os `fetch` não usam `cache: no-cache`. |
| 2025-08-14 | `python_no_global_handlers` | Worker TypeScript, sem Python. |
| 2025-08-15 | `enable_nodejs_http_modules` | Não importa `node:http`/`node:https`. |
| 2025-08-15 | `expose_global_message_channel` | Não usa `MessageChannel`/`MessagePort`. |
| 2025-09-01 | `enable_nodejs_http2_module` | Não importa `node:http2`. |
| 2025-09-01 | `enable_nodejs_http_server_modules` | Não importa módulos de HTTP server do Node. |
| 2025-09-01 | `remove_nodejs_compat_eol` | Não usa APIs Node EOL; o bot não habilitava `nodejs_compat` antes. |
| 2025-09-01 | `remove_nodejs_compat_eol_v23` | Não usa APIs do Node 23 EOL. |
| 2025-09-01 | `strip_authorization_on_cross_origin_redirect` | Os `fetch` não enviam `Authorization`. |
| 2025-09-15 | `enable_nodejs_fs_module` | Não importa `node:fs`. |
| 2025-09-15 | `enable_nodejs_os_module` | Não importa `node:os`. |
| 2025-09-15 | `enable_nodejs_process_v2` | Não usa `process`. |
| 2025-09-20 | `enable_validate_workflow_entrypoint` | Não há Workflows. |
| 2025-09-21 | `enable_nodejs_console_module` | Não importa `node:console`. |
| 2025-10-01 | `enable_nodejs_vm_module` | Não importa `node:vm`. |
| 2025-11-17 | `enable_ctx_exports` | Exporta apenas `fetch` padrão; não usa `ctx.exports`. |
| 2025-12-03 | `enable_fast_jsg_struct` | Otimização interna, sem mudança de contrato de API. |
| 2025-12-04 | `enable_nodejs_cluster_module` | Não importa `node:cluster`. |
| 2025-12-04 | `enable_nodejs_domain_module` | Não importa `node:domain`. |
| 2025-12-04 | `enable_nodejs_punycode_module` | Não importa `node:punycode`. |
| 2025-12-04 | `enable_nodejs_trace_events_module` | Não importa `node:trace_events`. |
| 2025-12-04 | `enable_nodejs_wasi_module` | Não importa `node:wasi`. |
| 2026-01-13 | `strip_bom_in_read_all_text` | Não chama `stream.readAllText()`; usa `TextDecoder` diretamente. |
| 2026-01-15 | `fetch_iterable_type_support_override_adjustment` | Não há body iterável em `fetch`. |
| 2026-01-20 | `rpc_params_dup_stubs` | Não usa RPC. |
| 2026-01-22 | `require_returns_default_export` | Não há `require`. |
| 2026-01-29 | `enable_nodejs_dgram_module` | Não importa `node:dgram`. |
| 2026-01-29 | `enable_nodejs_inspector_module` | Não importa `node:inspector`. |
| 2026-01-29 | `enable_nodejs_sqlite_module` | Não importa `node:sqlite`. |
| 2026-01-29 | `enable_nodejs_stream_wrap_module` | Não importa `node:_stream_wrap`. |
| 2026-02-10 | `enable_nodejs_global_timers` | Não usa timers do Node; `Date.now` é o timer padrão do JS. |
| 2026-02-19 | `fetch_iterable_type_support` | `fetch` não recebe iterável; o followup envia string JSON. |
| 2026-02-24 | `delete_all_deletes_alarm` | Não há Durable Objects. |
| 2026-02-24 | `text_decoder_replace_surrogates` | O bot decodifica UTF-8; a flag trata UTF-16le. |
| 2026-03-03 | `text_decoder_cjk_decoder` | O bot usa UTF-8, sem override CJK/Big5. |
| 2026-03-03 | `unhandled_rejection_after_microtask_checkpoint` | As promise chains têm `catch`; não há listener de `unhandledrejection`. O smoke cobre os erros. |
| 2026-03-03 | `websocket_close_reason_byte_limit` | Não usa WebSocket. |
| 2026-03-12 | `queue_expose_error_codes` | Não usa Queue. |
| 2026-03-17 | `enable_global_performance_classes` | Não usa a API `performance`. |
| 2026-03-17 | `enable_nodejs_child_process_module` | Não importa `node:child_process`. |
| 2026-03-17 | `enable_nodejs_perf_hooks_module` | Não importa `node:perf_hooks`. |
| 2026-03-17 | `enable_nodejs_readline_module` | Não importa `node:readline`. |
| 2026-03-17 | `enable_nodejs_repl_module` | Não importa `node:repl`. |
| 2026-03-17 | `enable_nodejs_tty_module` | Não importa `node:tty`. |
| 2026-03-17 | `enable_nodejs_v8_module` | Não importa `node:v8`. |
| 2026-03-17 | `enable_nodejs_worker_threads_module` | Não importa `node:worker_threads`. |
| 2026-03-17 | `websocket_standard_binary_type` | Não usa WebSocket. |
| 2026-03-24 | `encoder_stream_spec_compliant_backpressure` | Não usa `TextEncoderStream`/`TextDecoderStream`. |
| 2026-03-24 | `writable_stream_spec_compliant_writer` | Não usa `WritableStream`. |
| 2026-04-01 | `containers_pid_namespace` | Não usa containers. |
| 2026-04-07 | `web_socket_auto_reply_to_close` | Não usa WebSocket. |
| 2026-04-21 | `enable_python_external_sdk` | Não usa Python. |
| 2026-04-21 | `enhanced_error_serialization` | `ApiError` é tratado no mesmo isolate; não há serialização entre isolates/RPC. |
| 2026-05-14 | `workflows_preserve_non_retryable_error_message` | Não há Workflows. |
| 2026-05-19 | `diagnostics_channel_has_subscribers_getter` | Não usa `diagnostics_channel`. |
| 2026-05-26 | `python_process_pth_files` | Não usa Python. |
| 2026-06-16 | `throw_on_not_implemented_tls_options` | Os `fetch` não usam opções TLS. |
| 2026-08-04 | `nodejs_compat` e `nodejs_compat_v2` | Ativa compatibilidade Node por padrão; o bot não importa `node:*` nem usa `process`/`Buffer`. O smoke antes/depois valida o carregamento e as respostas. |
| 2026-09-08 | `python_workers_314` | Não usa Python. |
| 2026-09-15 | `spec_compliant_dispatch_exceptions` | Não usa `dispatchEvent`. |
| 2026-10-01 | `durable_object_io_tasks_prevent_eviction` | Não há Durable Objects. |
| 2026-11-17 | `cache_option_preserves_cache_control` | Os `fetch` não usam a opção `cache`. |
| 2026-11-17 | `enable_request_signal` | Não lê `request.signal`. |
| 2026-11-17 | `new_module_registry` | Imports ESM estáticos, sem `require`, import attributes ou `import.meta`; o smoke valida a carga dos módulos. |
| 2026-11-17 | `pipe_to_backward_propagation` | Não usa `pipeTo`/`pipeThrough`. |
| 2026-11-19 | `python_shared_standard_library` | Não usa Python. |
| 2026-11-24 | `nodejs_process_version_24` | Não usa `process`. |

## Conclusão e prova runtime

Nenhuma flag altera uma API usada de forma válida pelo contrato do Discord identificado acima. Isso não é uma garantia para entradas fora do contrato; por isso o PR 13 executa o smoke real **antes e depois** da mudança, com PING assinado, assinatura inválida, timestamp antigo, cabeçalhos ausentes, JSON malformado, corpo de 1 MiB e 50 PINGs paralelos. As duas execuções passaram, e os dry-runs também passaram. O `apps/web/wrangler.toml` (Pages) permanece em `2024-09-23` e não foi alterado pelo PR 13.
