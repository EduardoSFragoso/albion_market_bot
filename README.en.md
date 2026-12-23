# Albion Market Tools (website, Discord bot and personal app)

[Versão em português](README.md) | English version

Market tools for **Albion Online** — **Americas (west)** server:

- 🌐 **Website** (Cloudflare Pages):
  - Item search (PT-BR/EN, light/dark)
  - **Craft cost calculator** (resource return, taxes, buy mode, option to sell in the best city — Caerleon and Black Market off by default, opt-in)
  - **Profit/arbitrage** (including flipping to the Black Market)
  - **Opportunities** tab — mass FLIP scan (instant buy in one city → instant sell in another, any market item), with filters for tier, enchantment, category and quality (in-game names, with an "all" option), city scope (safe / all / Caerleon+Black Market only) — one scan covers the qualities and changing the filter afterwards is instant, with session cache — and a history card with a per-item chart
  - **Enchanting** tab — buy ready vs. craft at each level (.0–.3), with an expandable card of what to buy in each city
  - **Refining** tab — refining cost and profit per city, with RRR and station fee
  - **Journals** tab — worker journal profit with lootlist, cost and price of journals straight from the game client
  - **Transmutation** tab — transform resources at the Artifact Foundry (runes/souls/relics/enchanted stones) vs. buying ready, with the station owner's fee
  - **Faction** tab — how much silver 1,000 Favor is worth in the 6 cities' stores, with Bottled Energy as the conversion reference
  - **Smelting** tab — the cheapest path to runes, souls, relics and Avalonian Shards (combine 5×, silver + input or Siphoned Energy), plus the Antiquarian's Den trades (Crests/Favor) and war mounts, with live prices
  - **Gold price** pinned in the header (24h/7d variation and history on click)
  - **Island guide** (upgrade costs and materials, bonuses per city, archetypes with pros and cons)
- 🤖 **Discord bot** (Cloudflare Workers, free tier): `/preco`, `/craft`, `/lucro`, `/encantamento`, `/oportunidades`, `/diarios`, `/transmutar`, `/fundicao` and `/faccao` answer using **the same site API**. `/craft` accepts selling in the best city (Caerleon/Black Market off by default, opt-in) and `/oportunidades` sorts by net profit (margin % option).
- 🖥️ **Personal app for Windows** (`desktop-client/`): PT-BR/EN interface, local file of the market orders observed during the game and sending of the same batch to the AODP.
- 📦 **`@albion/core`**: shared logic — client for the [Albion Online Data Project](https://www.albion-online-data.com) API, item/recipe database generated from the game dumps (`ao-data/ao-bin-dumps`), and the calculators.

```
albion_market_bot/
├── packages/core/        ← @albion/core: API, items, recipes, calculators
│   └── scripts/build-data.mjs   (generates items.json + recipes.json from the dumps)
├── apps/web/             ← site (Vite/React/Tailwind) + functions/api/* (Pages Functions)
├── apps/api-limiter/      ← internal rate limit Worker (no public endpoint)
├── apps/bot/             ← Discord bot (Cloudflare Worker + interactions webhook)
└── desktop-client/       ← personal Windows app: local file + upload to AODP
```

The personal app and its development flow are described in
[`desktop-client/README.md`](desktop-client/README.md). It stores locally
the market orders observed during the game and keeps sending the same
batches to the AODP; the interface can be switched between Portuguese and English.
App versions are published by the **Desktop release** GitHub Actions workflow,
with the prepare, build, verify-artifacts and publish jobs and approval in the
`release` Environment. `workflow_dispatch` accepts `modo=ensaio` (only compiles and
validates) or `modo=publicar` (publishes after approval); a `desktop-v*` tag push also
publishes. The portable ZIP carries a SHA-256 checksum and provenance attestation; the app
does not update itself.

## How it works

1. Prices come from the public **Albion Online Data Project** API (`west.albion-online-data.com`), fed by uploads from players running the [project client](https://github.com/ao-data/albiondata-client/releases).
2. Items and recipes come from the game's official dumps — the pipeline normalizes **PT-BR** names, enchantments (`.1`–`.4`) and materials (`T4_CLOTH_LEVEL1@1`, runes/souls/relics). Alternative routes keep their own ingredients, yield and silver; the calculation applies RRR respecting the return limits informed by the dump.
3. The site is hosted on Cloudflare Pages; `functions/api/*` proxy with cache and query the internal rate limit Worker before processing requests. The bot (Workers) queries these same URLs — no duplicated logic.

## Local development

```bash
npm install
npm run build:data   # generates packages/core/src/data/{items,recipes}.json (already generated in the repo)
npm run dev:web      # Vite interface at http://localhost:5173 (no Pages Functions/local API)
```

To use the API together with the site, also see the section below "To test the API locally with the site";
it starts the limiter Worker and the local Pages Functions.

TypeScript is single at the monorepo root (`7.0.2`); the workspaces consume the
same version. To validate changes locally (Node 24, as in CI):

```bash
npm run typecheck
npx tsc --noEmit -p packages/core/tsconfig.json
npm run test:bot
npm run test:api-cache
npm run test:api-rate-limit
npm run test:web-validation
npm run test:web-format
npm run build:api-limiter
npx tsx packages/core/test/sanity.ts
npm run build:web
```

Bot tests check signature, PING and the five-minute time window. Core tests cover
deduplication of simultaneous calls and the 256-entry cache limit; the web API tests
cover format and input limits, and the rate limiter tests cover blocking before the
AODP, trusted IP and `/rank` weight.

In PowerShell, if the local policy blocks `npm.ps1`/`npx.ps1`, use `npm.cmd` and
`npx.cmd` in the same commands.

To test the API locally together with the site:

```bash
# Terminal 1 — internal limiter Worker
cd apps/api-limiter && npm run dev
# Terminal 2 — Pages Functions + site
cd apps/web && npm run build && npx wrangler pages dev dist --service API_LIMITER=albion-market-api-limiter --port 8788
```

The limiter's `workers.dev` is disabled; the Pages Function calls it via Service Binding.
The initial limit is 60 units per minute per IP; `/api/rank` costs 10. The counter
is approximate per Cloudflare locale and shared IPs share the same quota.

## Site deploy (Cloudflare Pages)

1. Push the repository to GitHub.
2. In the Cloudflare dashboard: **Workers & Pages → Create → Pages → Connect to Git**.
3. Root directory: `apps/web`; build command: `npm ci --prefix ../.. && npm run build:web --prefix ../..`; output directory: `dist` (Node 24, as in CI).

**Note about the Pages Node:** the repository pins Node 24 in `engines.node` (`>=24`), in the
root and `apps/web/` `.node-version` files and in CI's `setup-node`. Build v3 does not read
`engines`; since this project's dashboard does not manage variables, the `.node-version`
files are the pinning channel. `engines` only produces an npm warning and does not replace
the file. Check the preview log to confirm the patch actually used in the build.
4. Done — the functions in `apps/web/functions` go along automatically.

Before enabling the new Pages version, publish the internal Worker once:
`cd apps/api-limiter && npm run deploy`. It has no public URL; the Pages Function
uses the `API_LIMITER` Service Binding. Pages starts calling it on the next deploy.

(Manual fallback — the normal path is the automatic deploy from the Git integration on merge
to `main`: `cd apps/web && npm run build && npx wrangler pages deploy dist`.)

## Bot deploy (Cloudflare Workers, free)

1. Create the app in the [Discord Developer Portal](https://discord.com/developers/applications):
   - Note the **Application ID** and **Public Key**.
   - Bot → **Reset Token** and copy the token.
   - *Installation / bot*: no intents needed (interactions only).
2. Configure the token and register the commands:

```bash
cd apps/bot
# local .dev.vars (not going to git): DISCORD_BOT_TOKEN=..., DISCORD_PUBLIC_KEY=..., DISCORD_APPLICATION_ID=..., SITE_URL=https://<your-site>.pages.dev
npm run register          # registers the bot commands with Discord (uses DISCORD_BOT_TOKEN from .dev.vars/env, only on this machine)
npm run deploy            # npx wrangler deploy
```

   The bot token is used **only** by `register-commands.mjs`, on the machine of whoever
   registers the commands — the Worker code does not read it.

3. In the Developer Portal → General Information, paste the **Public Key** (check against wrangler.toml) and:
   - **Interactions Endpoint URL**: `https://albion-market-bot.<your-subdomain>.workers.dev`

Workers deploy is automatic via GitHub Actions when there is a push to `main`
that affects `apps/bot` or `apps/api-limiter`: the **Deploy Workers** workflow uses the
`production` Environment with owner approval, in the order limiter → bot. Command
registration remains manual, with the token only on the registering machine.

To publish an update after a merge (register, Pages, Worker, rate limiter and verification), follow the **[deploy runbook](docs/deploy.md)**.

After that the bot answers `/preco T4_BAG`, `/craft item:T5_CLOTH`, `/lucro item:T6_MAIN_SWORD`, `/encantamento item:T4_BAG`, `/oportunidades tier_min:4 tier_max:5`, `/diarios tipo:ore tier:4`, `/transmutar recurso:ore tier_de:5 tier_para:6`, `/fundicao item:T4_RUNE_BENEFACTOR`, `/faccao` etc.

## Audits and security

- The **Security audit** workflow runs actionlint, zizmor, npm audit and govulncheck;
  it is informational and does not replace the mandatory CI checks.
- Dependabot covers root npm, desktop frontend npm, gomod and GitHub
  Actions; Wails updates are deliberate and must be tested in the app.
- The site uses security headers and blocking CSP; the API sends nosniff, restrictive CSP
  and the remaining headers. See [docs/cabecalhos-de-seguranca.md](docs/cabecalhos-de-seguranca.md).
- The December audit wrap-up is in
  [docs/auditoria-2026-12.md](docs/auditoria-2026-12.md).

## Known limitations

- Market data depends on **community scans**: very stagnant items appear without price or
  outdated (the dashboards warn when data is old, and the craft calculator uses fallback
  with the cheapest city with live data).
- The AODP API has throttle — the site and bot query with cache (60s on the site, 90s in the
  API client). The core cache holds up to 256 keys and shares identical simultaneous calls.
- The API rejects searches over 100 characters, more than 200 IDs per request, invalid market
  IDs or over 100 characters, cities outside the main cities and qualities outside 1–5.
- The station usage fee rate (variable per station) is **not** included in the craft model;
  the discount is manual (compare with the in-game cost).
- Bot on Workers: no *gateway*, so no proactive message/automatic alerts — it only answers
  slash commands.

## Roadmap

- [x] Guide to contributing scans with the community client (passive reading; manual execution on the user's machine, no own daemon): [docs/scan-daemon.md](docs/scan-daemon.md)
- [x] FLIP scan across multiple items (instant buy → instant sell, ScanAlbion-like) — Opportunities tab on the site + `/oportunidades` on the bot (city → city route per line)
- [x] Enchant profit comparing buying ready vs. crafting .0/.1/.2 — Enchanting tab on the site + `/encantamento` on the bot
- [x] App local file: filters by quality and compares the lowest historical price with Normal for the same item, location and order type.
- [x] Worker journals with lootlist and real cost from the game client — Journals tab on the site.
- [x] "Best city" in tabs with exit sale (Craft, Refining, Transmutation, Smelting, Journals): compares all cities and uses the best; Caerleon and Black Market stay out by default (risk), with opt-in.
- [x] Resource transmutation calculator (foundry) with the game client's fees — Transmutation tab on the site.
- [x] Artifact Foundry calculator (runes/souls/relics/shards): combine 5×, silver + input (NPC markup ×1.156) or Siphoned Energy — Smelting tab on the site. Includes the Antiquarian's Den trades (crests and spiders for Favor, Demon Crest also for 50× runes) and war mounts (mount base + materials + Siphoned Energy).
- [x] Journals, transmutation and smelting on the Discord bot — `/diarios`, `/transmutar` and `/fundicao` (same site API).
- [x] Faction stores — Faction tab on the site and `/faccao` on the bot: silver per 1,000 Favor of each item, with Bottled Energy (150 Favor) as reference.
- [ ] Local dungeon, damage, loot and gathering trackers — depend on masked real fixtures; plan in [docs/trackers-desktop-client.md](docs/trackers-desktop-client.md).

## Credits and licenses

- Game and market data: [Albion Online Data Project](https://www.albion-online-data.com) ([ao-data/ao-bin-dumps](https://github.com/ao-data/ao-bin-dumps)) and [Sandbox Interactive](https://albiononline.com).
- Inspired by [AlbionKit](https://www.albionkit.com/bot), [ScanAlbion](https://scanalbion.com) and [albion-discord-bot](https://github.com/matchatealeaf/albion-discord-bot).
- Fan project not affiliated with Sandbox Interactive. Albion Online is a trademark of Sandbox Interactive GmbH.
