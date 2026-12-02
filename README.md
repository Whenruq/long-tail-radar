# Long Tail Radar

A transparent ranking of Solana ecosystem tokens by momentum, liquidity and maturity, built on the CoinGecko API for the **Long Tail: CoinGecko API Hackathon on Solana** (Superteam × CoinGecko), Analytics, Data & Media track.

The board answers a simple question: among the hundreds of tokens in the Solana ecosystem, which ones combine real market size with trading activity and staying power, and which are just large and quiet? Every number on the board comes from one public formula. No token is special-cased, and anyone can rerun the model on the same snapshot and get the same board, byte for byte.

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

`public/` is fully static (one HTML file plus generated `data.js` / `board.json`), so it can be hosted as-is on GitHub Pages or any static host.

## Layout

```
lib/score.mjs            pure scoring model (Node + browser)
lib/coingecko.mjs        CoinGecko API client (key from env only)
scripts/fetch-snapshot.mjs   seal a live snapshot to data/snapshot.json
scripts/build-board.mjs      snapshot -> public/board.json + public/data.js
scripts/serve.mjs            local static preview server
public/index.html            the dashboard (single file, phone-first, dark)
data/fixture-snapshot.json   sample data for offline tests (clearly marked fixture)
test/score-check.mjs         determinism, hand-computed score, clamp checks
```

## What still needs a live key

The code is written against the public CoinGecko API documentation and the category id `solana-ecosystem` was confirmed against `/coins/categories/list`. Still to verify once the hackathon's free Analyst key is claimed:

- That the claimed key authenticates against `pro-api.coingecko.com` with `x-cg-pro-api-key` (if the claim issues a Demo key instead, set `COINGECKO_PLAN=demo`).
- The exact `/coins/{id}` response shape for `genesis_date` on the Analyst plan (the enrichment path is written from the documented shape and degrades to "age unknown" on any failure).
- Live rate limits and page counts for the full Solana ecosystem category.

## License

MIT. Scores are a reading aid, not financial advice.
