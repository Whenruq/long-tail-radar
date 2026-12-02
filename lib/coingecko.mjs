// CoinGecko API client for Long Tail Radar: zero-dependency, key from the environment only.
//
// Endpoints used (CoinGecko API v3, per the public documentation at docs.coingecko.com):
//   GET /coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc
//       &per_page=250&page=N&price_change_percentage=7d,30d
//   GET /coins/{id}            (optional age enrichment: reads `genesis_date`)
//   GET /coins/categories/list (used by hand to confirm the category id; not called here)
//
// Authentication (docs.coingecko.com/reference/authentication):
//   Analyst / Lite / Pro plans: base https://pro-api.coingecko.com/api/v3,
//     header `x-cg-pro-api-key`.
//   Demo plan: base https://api.coingecko.com/api/v3, header `x-cg-demo-api-key`.
// The plan is chosen with COINGECKO_PLAN=pro|demo (default pro, the hackathon's free
// Analyst claim). The key itself is read from COINGECKO_API_KEY and is never written
// to any file this project commits; see .env.example.

export const CATEGORY_ID = 'solana-ecosystem';

const PLANS = {
  pro: { base: 'https://pro-api.coingecko.com/api/v3', header: 'x-cg-pro-api-key' },
  demo: { base: 'https://api.coingecko.com/api/v3', header: 'x-cg-demo-api-key' },
};

/** Client configuration from the environment; throws a plain Error when the key is absent. */
export function configFromEnv(env = process.env) {
  const key = env.COINGECKO_API_KEY;
  if (!key) {
    throw new Error(
      'COINGECKO_API_KEY is not set. Claim the free Analyst access, then run: COINGECKO_API_KEY=<key> node scripts/fetch-snapshot.mjs',
    );
  }
  const plan = (env.COINGECKO_PLAN ?? 'pro').toLowerCase();
  if (!PLANS[plan]) throw new Error(`COINGECKO_PLAN must be "pro" or "demo", got "${plan}"`);
  return { key, plan, ...PLANS[plan] };
}

/** The /coins/markets URL for one page of Solana ecosystem tokens. */
export function marketsUrl(config, page, perPage = 250) {
  const params = new URLSearchParams({
    vs_currency: 'usd',
    category: CATEGORY_ID,
    order: 'market_cap_desc',
    per_page: String(perPage),
    page: String(page),
    price_change_percentage: '7d,30d',
  });
  return `${config.base}/coins/markets?${params}`;
}

/** One GET against the API; returns parsed JSON or throws with the HTTP status. */
async function getJson(config, url, fetchImpl = fetch) {
  const res = await fetchImpl(url, { headers: { accept: 'application/json', [config.header]: config.key } });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`CoinGecko HTTP ${res.status} for ${url.split('?')[0]}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

/** A finite number or null. */
function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * One /coins/markets row normalized into the snapshot's token shape.
 * Field names follow the documented response: id, symbol, name, current_price,
 * market_cap, total_volume, price_change_percentage_7d_in_currency,
 * price_change_percentage_30d_in_currency.
 */
export function normalizeMarketRow(row) {
  return {
    id: row.id,
    symbol: typeof row.symbol === 'string' ? row.symbol.toUpperCase() : '',
    name: row.name,
    price_usd: num(row.current_price),
    market_cap_usd: num(row.market_cap),
    volume_24h_usd: num(row.total_volume),
    change_7d_pct: num(row.price_change_percentage_7d_in_currency),
    change_30d_pct: num(row.price_change_percentage_30d_in_currency),
    genesis_date: null,
  };
}

/**
 * Every Solana ecosystem token from /coins/markets, paged until a short page.
 * `maxPages` bounds the work (250 rows per page). Rows without a market cap are
 * dropped here; the scoring model only ranks tokens it can measure.
 */
export async function fetchSolanaMarkets(config, { maxPages = 8, fetchImpl = fetch } = {}) {
  const tokens = [];
  for (let page = 1; page <= maxPages; page++) {
    const rows = await getJson(config, marketsUrl(config, page), fetchImpl);
    if (!Array.isArray(rows)) throw new Error('CoinGecko /coins/markets did not return an array');
    for (const row of rows) {
      const token = normalizeMarketRow(row);
      if (token.market_cap_usd !== null && token.market_cap_usd > 0) tokens.push(token);
    }
    if (rows.length < 250) break;
  }
  return tokens;
}

/**
 * Optional age enrichment: GET /coins/{id} and read `genesis_date`.
 * One request per token, so callers should bound it (the fetch script enriches
 * only the largest tokens by market cap). Failures leave genesis_date null,
 * which the model already handles with its unknown-age constant.
 * NOTE: written from the documented response shape; not yet verified against a
 * live Analyst key (see README, "What still needs a live key").
 */
export async function fetchGenesisDate(config, id, fetchImpl = fetch) {
  try {
    const body = await getJson(config, `${config.base}/coins/${encodeURIComponent(id)}`, fetchImpl);
    return typeof body?.genesis_date === 'string' ? body.genesis_date : null;
  } catch {
    return null;
  }
}
