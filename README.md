# Long Tail Radar

A transparent ranking of Solana ecosystem tokens by momentum, liquidity and maturity, built on the CoinGecko API for the **Long Tail: CoinGecko API Hackathon on Solana** (Superteam × CoinGecko), Analytics, Data & Media track.

The board answers a simple question: among the hundreds of tokens in the Solana ecosystem, which ones combine real market size with trading activity and staying power, and which are just large and quiet? Every number on the board comes from one public formula. No token is special-cased, and anyone can rerun the model on the same snapshot and get the same board, byte for byte.

**Live demo:** https://whenruq.github.io/long-tail-radar/ (2,000 Solana ecosystem tokens, data as of 2026-12-02)

## How it uses the CoinGecko API

- `GET /coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=N&price_change_percentage=7d,30d` — the token universe: price, market cap, 24h volume, and 7-day / 30-day price change for every Solana ecosystem token, paged until a short page.
- `GET /coins/{id}` (optional, `--enrich-age N`) — reads `genesis_date` so token age can feed the maturity factor for the N largest tokens.
- Authentication follows the official docs: Analyst/Lite/Pro plans use `https://pro-api.coingecko.com/api/v3` with the `x-cg-pro-api-key` header; the Demo plan uses `https://api.coingecko.com/api/v3` with `x-cg-demo-api-key`. The key is read from the `COINGECKO_API_KEY` environment variable only and is never committed (see `.env.example`).

## How it uses Solana

The universe is CoinGecko's `solana-ecosystem` category: tokens whose home chain is Solana. The radar is Solana-native by construction — it ranks the long tail of the Solana ecosystem (DeFi, infrastructure, memes, DePIN and everything between) against itself, band by band, instead of against the whole crypto market.

## The model

```
score = market cap × liquidity × momentum × maturity
```

- **Liquidity** — 24h turnover (volume ÷ market cap) measured against the median turnover of the token's market-cap band (large ≥ $1B, mid ≥ $100M, small below; at least 3 peers, else the global median), clamped to [0.05, 4].
- **Momentum** — blended 7d/30d price change (0.6·7d + 0.4·30d), clamped to [−50%, +100%], weighted ×0.6.
- **Maturity** — 0.55 → 1.00 over 1,460 days of token age (unknown age counts as 365 days).

The peer medians are read off the snapshot itself, so the model measures each token against how the market actually trades its peers. The model never touches the network or the clock: same snapshot in, identical board out. `lib/score.mjs` is pure and runs unchanged in Node and in the browser.

## Prior work (disclosure)

This project develops the scoring engine from **token-radar / BLIP** (https://github.com/Whenruq/token-radar-01, MIT), built earlier by the same author for make.fun's token launch radar bounty. The original model priced pre-token protocols from DefiLlama data (`implied = TVL × category multiple × growth × maturity`). During this hackathon the engine was reworked for traded tokens on CoinGecko data: the category multiple became a peer-turnover liquidity multiple per market-cap band, the growth factor became a blended 7d/30d momentum factor, and the data pipeline, snapshot format, dashboard and tests were written new for this entry. The constants that carried over (clamps, growth weight, maturity curve) are stated in `lib/score.mjs` and on the dashboard itself.

## Run it locally

Zero dependencies; Node 22+ is all you need.

```bash
npm test                                   # determinism + hand-computed score checks (offline, fixture)
npm run build                              # build the board from data/fixture-snapshot.json
npm run serve                              # preview at http://localhost:4173

COINGECKO_API_KEY=<key> npm run fetch      # pull a live snapshot from the CoinGecko API
npm run build                              # rebuild the board from the live snapshot
```

`public/` is fully static (one HTML file plus generated `data.js` / `board.json`), so it can be hosted as-is on GitHub Pages or any static host. `docs/` is a deploy copy of `public/` served by GitHub Pages from this repo (master branch, `/docs` path); after rebuilding the board, copy `public/index.html`, `public/data.js` and `public/board.json` into `docs/` to keep the live demo in sync.

## Layout

```
lib/score.mjs            pure scoring model (Node + browser)
lib/coingecko.mjs        CoinGecko API client (key from env only)
scripts/fetch-snapshot.mjs   seal a live snapshot to data/snapshot.json
scripts/build-board.mjs      snapshot -> public/board.json + public/data.js
scripts/serve.mjs            local static preview server
public/index.html            the dashboard (single file, phone-first, dark)
docs/                        deploy copy of public/ served by GitHub Pages
data/fixture-snapshot.json   sample data for offline tests (clearly marked fixture)
test/score-check.mjs         determinism, hand-computed score, clamp checks
```

## Live data status

Verified live on **2026-12-02** with a CoinGecko Demo API key (through the `custom.coingecko` connector helper, `~/workspace/custom-connectors/custom.coingecko/bin/coingecko.py`):

- `GET /ping` returned HTTP 200.
- `GET /coins/markets?category=solana-ecosystem` returned real token data; the category id was also confirmed against `/coins/categories/list` (858 categories).
- A full snapshot pull (8 pages × 250, the fetch cap) sealed **2,000 tokens** with positive market cap to `data/snapshot.json`, and `npm run build` produced a live 2,000-row board (top rows: Tether, USDC, Solana). The Demo key authenticates against `api.coingecko.com` with the `x-cg-demo-api-key` header, so set `COINGECKO_PLAN=demo` when fetching with it.
- Eight paged calls spaced 2.5 s apart completed without a 429; the category has at least 2,000 tokens, so the 8-page cap is the binding limit, not the rate limit.

Still unverified:

- The exact `/coins/{id}` response shape for `genesis_date` (the optional age-enrichment path is written from the documented shape and degrades to "age unknown" on any failure).
- Whether an Analyst-plan key authenticates against `pro-api.coingecko.com` with `x-cg-pro-api-key` (the code supports it via `COINGECKO_PLAN=pro`, but only the Demo plan has been exercised live).

## License

MIT. Scores are a reading aid, not financial advice.
