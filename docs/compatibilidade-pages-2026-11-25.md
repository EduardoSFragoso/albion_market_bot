# Compatibilidade das Pages Functions — 2026-11-25

Registro do Passo 0 e do PR 17, consultado em **2026-12-24 UTC**.

## Fontes e regra de supported date

- [Configuration — Cloudflare Pages](https://developers.cloudflare.com/pages/functions/wrangler-configuration/): as Pages Functions aceitam `compatibility_date` no Wrangler.
- [Compatibility dates — Cloudflare Workers](https://developers.cloudflare.com/workers/configuration/compatibility-dates/): a data seleciona as mudanças de runtime ativadas até ela.
- [Compatibility flags — Cloudflare Workers](https://developers.cloudflare.com/workers/configuration/compatibility-flags/): a história oficial informa o `Default as of` de cada flag.
- [Cloudflare compatibility — workerd](https://workerd.dev/docs/cloudflare-compat/): data futura ou posterior à mais recente suportada pelo binário impede o startup.

O Wrangler instalado é **4.176.0** e o workerd é **2026-12-16** (`workerd --version`); portanto suporta `2026-11-25`. A data não foi escolhida com base no número da versão do Wrangler, mas no binário real.

## Prova com a data antiga

Com `apps/web/wrangler.toml` em `2024-09-23`, o site foi compilado e os processos foram subidos com:

```
cd apps/api-limiter && npx wrangler dev --local --port <A> --ip 127.0.0.1
cd apps/web && npx wrangler pages dev dist --port <B> --ip 127.0.0.1 --service API_LIMITER=albion-market-api-limiter
```

Resultados observados no workerd local:

| Requisição | Status | Contrato observado |
|---|---:|---|
| `/api/search?q=T4_BAG` | 200 | JSON com `results`; cache público de sucesso; os quatro cabeçalhos de segurança da API |
| `/api/xyz` | 404 | `cache-control: no-store`; os quatro cabeçalhos de segurança |
| `/api/prices` | 400 | `cache-control: no-store`; os quatro cabeçalhos de segurança |
| `/` | 200 | página estática e cabeçalhos de `_headers` aplicados pelo `pages dev` |

`Access-Control-Allow-Origin: *` vem da plataforma local, não de uma mudança no código. A busca usa o índice gerado no core e não chama o AODP.

`npx wrangler pages functions build` terminou com exit 0 com `2024-09-23` e, usando `--compatibility-date 2026-11-25`, também terminou com exit 0. O build isoladamente não valida uma data futura: o mutante M8 com `2099-01-01` compilou, mas o smoke recusou a data no startup.

## Critério da lista

A tabela abaixo contém todas as **85 entradas** da história oficial com `Default as of` **depois de 2024-09-23 e até 2026-11-25**. Além delas, a documentação explica que, para datas a partir de `2026-08-04`, Workers e Pages ativam `nodejs_compat` **e `nodejs_compat_v2`** por padrão; essa ativação automática é avaliada na linha `nodejs_compat`.

O inventário considerado foi o código real de `apps/web/functions/api/[[route]].ts`, `apps/web/api-validation.ts` e os imports de `packages/core`: URL/URLSearchParams, Request/Response, JSON, fetch de saída, service binding, `AbortSignal.timeout`, Date e imports ESM/JSON estáticos. Não há imports `node:*`, `require`, Python, containers, Durable Objects, Queue, RPC, WebSocket, Workflows, Cache API, streams ou `request.cf` no fonte. O cache do core é um `Map` em memória, não a Cache API.

| Data | Flag que passa a ser padrão | Avaliação para as Pages Functions |
|---|---|---|
| 2024-09-26 | `set_tostring_tag` | Não lê `Symbol.toStringTag`. |
| 2024-10-14 | `handle_cross_request_promise_resolution` | O core compartilha promises de chamada concorrente; um probe temporário com o `api.ts` real e fetch fictício retornou 200 nos dois requests paralelos nas duas datas, com uma chamada e sem aviso. |
| 2024-10-14 | `upper_case_all_http_methods` | GET e POST são enviados em maiúsculo; o smoke usa os mesmos métodos. |
| 2024-11-11 | `cache_option_enabled` | Os fetchs não usam a opção `cache`; o Map em memória não é Cache API. |
| 2024-12-02 | `disable_top_level_await_in_require` | Não há `require`. |
| 2024-12-16 | `fixup-transform-stream-backpressure` | Não há `TransformStream`; as respostas são JSON. |
| 2025-04-01 | `nodejs_compat_populate_process_env` | Não lê `process.env`. |
| 2025-04-01 | `assets_navigation_prefers_asset_serving` | O Pages tem assets; a navegação `/` continua 200 com `_headers`, enquanto `/api/*` permanecem nas Functions. |
| 2025-04-02 | `request_cf_overrides_cache_rules` | Não lê `request.cf` nem regras de cache. |
| 2025-05-01 | `urlpattern_standard` | Não usa `URLPattern`; usa strings, `URL` e `URLSearchParams`. |
| 2025-05-05 | `enable_weak_ref` | Não usa `WeakRef` nem `FinalizationRegistry`. |
| 2025-05-19 | `cache_api_request_cf_overrides_cache_rules` | Não usa Cache API nem `request.cf`. |
| 2025-05-19 | `enable_navigator_language` | Não usa `navigator`. |
| 2025-06-01 | `allow_eval_during_startup` | Não há `eval` no fonte nem carregamento dinâmico. |
| 2025-06-16 | `bind_asynclocalstorage_snapshot_to_request` | Não usa AsyncLocalStorage. |
| 2025-06-16 | `throw_on_unrecognized_import_assertion` | Não há import assertions. |
| 2025-08-01 | `set_forwardable_email_full_headers` | Não há e-mail. |
| 2025-08-01 | `set_event_target_this` | Não registra handlers de `EventTarget` no fonte. |
| 2025-08-07 | `cache_no_cache_enabled` | Os fetchs não usam `cache: no-cache`. |
| 2025-08-14 | `python_no_global_handlers` | Worker/Pages TypeScript, sem Python. |
| 2025-08-15 | `enable_nodejs_http_modules` | Não importa `node:http`/`node:https`; o service binding usa `Fetcher.fetch`. |
| 2025-08-15 | `expose_global_message_channel` | Não usa `MessageChannel`/`MessagePort`. |
| 2025-09-01 | `enable_nodejs_http_server_modules` | Não importa módulos de HTTP server do Node. |
| 2025-09-01 | `enable_nodejs_http2_module` | Não importa `node:http2`. |
| 2025-09-01 | `remove_nodejs_compat_eol_v23` | Não usa APIs do Node 23 EOL. |
| 2025-09-01 | `remove_nodejs_compat_eol` | Não usa APIs Node EOL; o fonte não importa `node:*`. |
| 2025-09-01 | `strip_authorization_on_cross_origin_redirect` | Os fetchs não enviam `Authorization`. |
| 2025-09-15 | `enable_nodejs_fs_module` | Não importa `node:fs`. |
| 2025-09-15 | `enable_nodejs_os_module` | Não importa `node:os`. |
| 2025-09-15 | `enable_nodejs_process_v2` | Não usa `process`. |
| 2025-09-20 | `enable_validate_workflow_entrypoint` | Não há Workflows. |
| 2025-09-21 | `enable_nodejs_console_module` | Não importa `node:console`; o `console.error` global no catch não é esse módulo. |
| 2025-10-01 | `enable_nodejs_vm_module` | Não importa `node:vm`. |
| 2025-11-17 | `enable_ctx_exports` | Exporta o `onRequest` padrão das Pages Functions, não `ctx.exports`. |
| 2025-12-03 | `enable_fast_jsg_struct` | Otimização interna; os contratos JSON são verificados pelo smoke. |
| 2025-12-04 | `enable_nodejs_cluster_module` | Não importa `node:cluster`. |
| 2025-12-04 | `enable_nodejs_domain_module` | Não importa `node:domain`. |
| 2025-12-04 | `enable_nodejs_punycode_module` | Não importa `node:punycode`. |
| 2025-12-04 | `enable_nodejs_trace_events_module` | Não importa `node:trace_events`. |
| 2025-12-04 | `enable_nodejs_wasi_module` | Não importa `node:wasi`. |
| 2026-01-13 | `strip_bom_in_read_all_text` | Não chama `stream.readAllText()`; usa `Response.json()` e `JSON.stringify`. |
| 2026-01-15 | `fetch_iterable_type_support_override_adjustment` | Os fetchs não têm body iterável. |
| 2026-01-20 | `rpc_params_dup_stubs` | Não usa RPC. |
| 2026-01-22 | `require_returns_default_export` | Não há `require`. |
| 2026-01-29 | `enable_nodejs_stream_wrap_module` | Não importa `node:_stream_wrap`. |
| 2026-01-29 | `enable_nodejs_dgram_module` | Não importa `node:dgram`. |
| 2026-01-29 | `enable_nodejs_inspector_module` | Não importa `node:inspector`. |
| 2026-01-29 | `enable_nodejs_sqlite_module` | Não importa `node:sqlite`. |
| 2026-02-10 | `enable_nodejs_global_timers` | Não usa timers do Node; `AbortSignal.timeout` é a API padrão de abort do fetch de saída. |
| 2026-02-19 | `fetch_iterable_type_support` | O fetch de saída é GET sem body; o service binding POST não envia body. |
| 2026-02-24 | `delete_all_deletes_alarm` | Não há Durable Objects. |
| 2026-02-24 | `text_decoder_replace_surrogates` | Não há `TextDecoder` direto nem UTF-16le; o JSON é UTF-8. |
| 2026-03-03 | `text_decoder_cjk_decoder` | Não há override CJK/Big5 nem `TextDecoder` direto. |
| 2026-03-03 | `unhandled_rejection_after_microtask_checkpoint` | Os awaits da Function estão dentro de try/catch; não há listener de `unhandledrejection`. |
| 2026-03-03 | `websocket_close_reason_byte_limit` | Não usa WebSocket. |
| 2026-03-12 | `queue_expose_error_codes` | Não usa Queue. |
| 2026-03-17 | `enable_nodejs_child_process_module` | Não importa `node:child_process`. |
| 2026-03-17 | `enable_nodejs_perf_hooks_module` | Não importa `node:perf_hooks`. |
| 2026-03-17 | `enable_nodejs_readline_module` | Não importa `node:readline`. |
| 2026-03-17 | `enable_nodejs_repl_module` | Não importa `node:repl`. |
| 2026-03-17 | `enable_nodejs_tty_module` | Não importa `node:tty`. |
| 2026-03-17 | `enable_nodejs_v8_module` | Não importa `node:v8`. |
| 2026-03-17 | `enable_nodejs_worker_threads_module` | Não importa `node:worker_threads`. |
| 2026-03-17 | `enable_global_performance_classes` | Não usa a API `performance` no fonte. |
| 2026-03-17 | `websocket_standard_binary_type` | Não usa WebSocket. |
| 2026-03-24 | `encoder_stream_spec_compliant_backpressure` | Não usa `TextEncoderStream`/`TextDecoderStream`. |
| 2026-03-24 | `writable_stream_spec_compliant_writer` | Não usa `WritableStream`. |
| 2026-04-01 | `containers_pid_namespace` | Não usa containers. |
| 2026-04-07 | `web_socket_auto_reply_to_close` | Não usa WebSocket. |
| 2026-04-21 | `enable_python_external_sdk` | Não usa Python. |
| 2026-04-21 | `enhanced_error_serialization` | Erros são capturados e convertidos em 502/503; nenhum campo serializado é inspecionado. |
| 2026-05-14 | `workflows_preserve_non_retryable_error_message` | Não há Workflows. |
| 2026-05-19 | `diagnostics_channel_has_subscribers_getter` | Não usa `diagnostics_channel`. |
| 2026-05-26 | `python_process_pth_files` | Não usa Python. |
| 2026-06-16 | `throw_on_not_implemented_tls_options` | Os fetchs não usam opções TLS. |
| 2026-08-04 | `nodejs_compat` | Ativa `nodejs_compat` e `nodejs_compat_v2` por padrão no Pages; o fonte não importa `node:*` nem usa `process`/`Buffer`, e o smoke carrega o bundle nas duas datas. |
| 2026-09-08 | `python_workers_314` | Não usa Python. |
| 2026-09-15 | `spec_compliant_dispatch_exceptions` | Não usa `dispatchEvent`. |
| 2026-10-01 | `durable_object_io_tasks_prevent_eviction` | Não há Durable Objects. |
| 2026-11-17 | `pipe_to_backward_propagation` | Não usa `pipeTo`/`pipeThrough`. |
| 2026-11-17 | `enable_request_signal` | Não lê `request.signal`; o `AbortSignal.timeout` usado no fetch de saída não é o signal da requisição entrante. |
| 2026-11-17 | `new_module_registry` | Os imports ESM/JSON são estáticos e são bundled pelo Wrangler; não há `require`, import attributes ou `import.meta` no fonte. O smoke valida a carga nas duas datas. |
| 2026-11-17 | `cache_option_preserves_cache_control` | Os fetchs não usam a opção `cache`; o cache em memória não é Cache API. |
| 2026-11-19 | `python_shared_standard_library` | Não usa Python. |
| 2026-11-24 | `nodejs_process_version_24` | Não usa `process`. |

## Prova runtime antes e depois

O script `scripts/ci/pages-runtime-smoke.mjs` subiu o limitador e duas Pages dev em portas efêmeras, com estados locais isolados, e sempre mata as árvores de processo e verifica as portas. Ele não chama o AODP: busca válida usa o índice local; os demais casos são erros, carga local ou binding inexistente.

As execuções com `2024-09-23` e `2026-11-25` terminaram com exit 0 e verificaram:

- `/api/search?q=T4_BAG` → 200, `results` e os quatro cabeçalhos de segurança;
- rota desconhecida → 404 com `no-store`;
- `/api/prices` sem itens → 400 com `no-store`;
- query de 10.000 caracteres e lista de 300 itens → 400/414, sem travar; a busca seguinte continua 200;
- 100 buscas paralelas → somente 200 ou 429, nunca 5xx;
- 429 real do limitador local → `no-store` e `retry-after: 60`;
- binding inexistente → 503 com `no-store` (fail-closed);
- `/` → 200 com os cabeçalhos de `_headers` aplicados pelo `pages dev`.

O teste `scripts/ci/compatibility-dates.test.mjs` leu os arquivos reais e passou com as três datas iguais a `2026-11-25`; antes da troca, falhou somente no `apps/web/wrangler.toml`.

## Conclusão

Nenhuma flag altera de forma adversa uma API usada dentro do contrato identificado. A flag de promises foi especificamente exercitada porque o core deduplica chamadas concorrentes entre requests; o probe nas duas datas preservou o resultado e a deduplicação. A mudança foi feita somente depois do smoke com a data antiga, das mutações de runtime e da revisão acima.
