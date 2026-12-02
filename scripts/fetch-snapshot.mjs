// Fetch a fresh Solana ecosystem snapshot from the CoinGecko API and seal it to
// data/snapshot.json. The API key comes from the environment only:
//
//   COINGECKO_API_KEY=<key> node scripts/fetch-snapshot.mjs [--enrich-age N]
//
// --enrich-age N additionally calls /coins/{id} for the N largest tokens to fill
// genesis_date (token age). Off by default: one request per token.

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configFromEnv, fetchSolanaMarkets, fetchGenesisDate, CATEGORY_ID } from '../lib/coingecko.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

function enrichCount(argv) {
  const i = argv.indexOf('--enrich-age');
  if (i === -1) return 0;
  const n = Number(argv[i + 1]);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

async function main() {
  const config = configFromEnv();
  const tokens = await fetchSolanaMarkets(config);
  const enrich = enrichCount(process.argv.slice(2));
  if (enrich > 0) {
    const largest = [...tokens].sort((a, b) => b.market_cap_usd - a.market_cap_usd).slice(0, enrich);
    for (const token of largest) {
      token.genesis_date = await fetchGenesisDate(config, token.id);
    }
  }
  const snapshot = {
    as_of: new Date().toISOString().slice(0, 10),
    source: `CoinGecko API /coins/markets category=${CATEGORY_ID} (plan: ${config.plan})`,
    fixture: false,
    tokens,
  };
  mkdirSync(`${root}/data`, { recursive: true });
  writeFileSync(`${root}/data/snapshot.json`, `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`wrote data/snapshot.json: ${tokens.length} tokens, as_of ${snapshot.as_of}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
