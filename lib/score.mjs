// Long Tail Radar's scoring model: one sealed snapshot of Solana ecosystem tokens in,
// one ranked board out.
//
// The model is adapted from the token-radar / BLIP engine (see README, "Prior work").
// The original priced pre-token protocols by implied launch value:
//
//   implied = TVL x category multiple x growth x maturity
//
// Here every token already trades, so the same shape ranks traded Solana ecosystem
// tokens by a long-tail signal score instead:
//
//   liquidity multiple = clamp(turnover / peer median turnover, 0.05, 4)
//                        where turnover = 24h volume / market cap, and peers are the
//                        token's market-cap band (at least 3 samples, else the global
//                        median) — the analogue of the original category multiple.
//   momentum           = 1 + clamp(0.6 x change_7d + 0.4 x change_30d, -50, 100) / 100 x 0.6
//   maturity           = 0.55 + 0.45 x min(age_days, 1460) / 1460   (age unknown: 365)
//   score              = max(1, round(market_cap x liquidity multiple x momentum x maturity))
//
// The peer median is read off the snapshot itself, so the model measures each token
// against how the market actually trades its peers. No token name is ever
// special-cased: the same function scores every row, and the dashboard states the
// constants beside the board. The model never touches the network or the clock:
// same snapshot in, byte-identical board out.
//
// This module is pure: no Node imports, no fetch, no Date.now(). It runs unchanged
// in Node (scripts/build-board.mjs, test/score-check.mjs) and in the browser
// (public/index.html imports the same file).

/** The model's constants, as the dashboard states them. */
export const MODEL = {
  liquidity_floor: 0.05,
  liquidity_cap: 4,
  peer_min_samples: 3,
  momentum_weight: 0.6,
  momentum_floor: -50,
  momentum_cap: 100,
  blend_7d: 0.6,
  blend_30d: 0.4,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 365,
  // Market-cap bands for peer medians (USD): large >= 1e9, mid >= 1e8, else small.
  band_large_usd: 1_000_000_000,
  band_mid_usd: 100_000_000,
};

/** The model's version label: the dashboard names it beside the board. */
export const MODEL_VERSION = 'longtail-1';

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const round4 = (n) => Math.round(n * 1e4) / 1e4;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf, genesisDate) {
  if (genesisDate === null || genesisDate === undefined) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${genesisDate}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The market-cap band a token falls in: 'large' | 'mid' | 'small'. */
export function bandOf(marketCapUsd, model = MODEL) {
  if (marketCapUsd >= model.band_large_usd) return 'large';
  if (marketCapUsd >= model.band_mid_usd) return 'mid';
  return 'small';
}

/** A token's 24h turnover: volume over market cap; null when either figure is unusable. */
export function turnoverOf(token) {
  if (!(token.market_cap_usd > 0) || !(token.volume_24h_usd >= 0)) return null;
  return token.volume_24h_usd / token.market_cap_usd;
}

/** The median of a non-empty list of numbers. */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Peer turnover medians from the snapshot itself: one global median plus one per
 * market-cap band with at least `peer_min_samples` samples. Mirrors the original
 * model's category multiples.
 */
export function peerTurnovers(snapshot, model = MODEL) {
  const all = [];
  const grouped = new Map();
  for (const t of snapshot.tokens) {
    const turnover = turnoverOf(t);
    if (turnover === null) continue;
    all.push(turnover);
    const band = bandOf(t.market_cap_usd, model);
    const list = grouped.get(band) ?? [];
    list.push(turnover);
    grouped.set(band, list);
  }
  const global = all.length > 0 ? median(all) : 0;
  const byBand = new Map();
  for (const [band, values] of grouped) {
    if (values.length >= model.peer_min_samples) {
      byBand.set(band, { band, samples: values.length, median_turnover: round4(median(values)) });
    }
  }
  return { global: round4(global), byBand };
}

/** The peer median one token is measured against: its band's median where supported. */
export function peerFor(token, peers, model = MODEL) {
  const band = bandOf(token.market_cap_usd, model);
  const entry = peers.byBand.get(band);
  if (entry !== undefined) return { peer: entry.median_turnover, source: 'band', band };
  return { peer: peers.global, source: 'global', band };
}

/** The multipliers and the score one token gets under `model`. */
export function scoreToken(token, asOf, peers, model = MODEL) {
  const age = ageDays(asOf, token.genesis_date);
  const turnover = turnoverOf(token);
  const { peer, source, band } = peerFor(token, peers, model);
  const rawLiquidity = turnover !== null && peer > 0 ? turnover / peer : 1;
  const liquidityMult = Math.min(model.liquidity_cap, Math.max(model.liquidity_floor, rawLiquidity));

  const blended = model.blend_7d * finite(token.change_7d_pct, 0) + model.blend_30d * finite(token.change_30d_pct, 0);
  const momentumPct = Math.min(model.momentum_cap, Math.max(model.momentum_floor, blended));
  const momentumMult = 1 + (momentumPct / 100) * model.momentum_weight;

  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;

  const score = Math.max(1, Math.round(token.market_cap_usd * liquidityMult * momentumMult * maturityMult));
  return {
    score,
    turnover,
    peer_turnover: peer,
    peer_source: source,
    band,
    liquidity_multiplier: round4(liquidityMult),
    momentum_pct: round4(momentumPct),
    momentum_multiplier: round4(momentumMult),
    maturity_multiplier: round4(maturityMult),
    age_days: age,
  };
}

/**
 * A 0-100 signal score for the dashboard's at-a-glance bar: scale (log market cap),
 * momentum (blended 7d/30d change), endurance (age) and liquidity (turnover vs peers).
 * Rank stays by score; the signal is a reading aid, never a second ranking.
 */
export function signalScore(token, scored, model = MODEL) {
  const scalePart = Math.min(1, Math.max(0, (Math.log10(Math.max(token.market_cap_usd, 1)) - 6) / (Math.log10(3e10) - 6)));
  const momentum = Math.min(60, Math.max(-30, scored.momentum_pct));
  const momentumPart = (momentum + 30) / 90;
  const agePart = Math.min(scored.age_days ?? model.unknown_age_days, model.maturity_days) / model.maturity_days;
  const liquidityPart = Math.min(1, Math.max(0, (Math.log10(Math.max(scored.liquidity_multiplier, model.liquidity_floor)) - Math.log10(model.liquidity_floor)) / (Math.log10(model.liquidity_cap) - Math.log10(model.liquidity_floor))));
  return Math.round(100 * (0.4 * scalePart + 0.25 * momentumPart + 0.2 * agePart + 0.15 * liquidityPart));
}

/** The ranked board: every token in the snapshot with a usable market cap, strongest first. */
export function buildBoard(snapshot, model = MODEL) {
  const peers = peerTurnovers(snapshot, model);
  const scored = snapshot.tokens
    .filter((t) => t.market_cap_usd > 0)
    .map((t) => ({ t, s: scoreToken(t, snapshot.as_of, peers, model) }));
  scored.sort((a, b) => b.s.score - a.s.score || (a.t.id < b.t.id ? -1 : a.t.id > b.t.id ? 1 : 0));
  return scored.map(({ t, s }, i) => ({
    rank: i + 1,
    id: t.id,
    symbol: t.symbol,
    name: t.name,
    price_usd: t.price_usd,
    market_cap_usd: t.market_cap_usd,
    volume_24h_usd: t.volume_24h_usd,
    change_7d_pct: t.change_7d_pct,
    change_30d_pct: t.change_30d_pct,
    genesis_date: t.genesis_date,
    age_days: s.age_days,
    band: s.band,
    turnover: s.turnover === null ? null : round4(s.turnover),
    score: s.score,
    signal_score: signalScore(t, s, model),
    model: {
      peer_turnover: s.peer_turnover,
      peer_source: s.peer_source,
      liquidity_multiplier: s.liquidity_multiplier,
      momentum_pct: s.momentum_pct,
      momentum_multiplier: s.momentum_multiplier,
      maturity_multiplier: s.maturity_multiplier,
      age_days: s.age_days,
    },
  }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot, model = MODEL) {
  const peers = peerTurnovers(snapshot, model);
  const board = buildBoard(snapshot, model);
  return {
    as_of: snapshot.as_of,
    source: snapshot.source,
    fixture: snapshot.fixture === true,
    model,
    model_version: MODEL_VERSION,
    global_peer_turnover: peers.global,
    bands: [...peers.byBand.values()].sort((a, b) => b.samples - a.samples),
    scanned: snapshot.tokens.length,
    board_size: board.length,
    total_score: board.reduce((sum, r) => sum + r.score, 0),
    rows: board,
  };
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot is not a JSON object');
  const o = raw;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot has no source');
  if (!Array.isArray(o.tokens)) throw new SnapshotError('snapshot has no tokens array');
  const tokens = o.tokens.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot token ${i} is not an object`);
    const t = v;
    if (typeof t.id !== 'string' || typeof t.name !== 'string' || typeof t.market_cap_usd !== 'number' || !Number.isFinite(t.market_cap_usd)) {
      throw new SnapshotError(`snapshot token ${i} lacks an id, a name or a market cap`);
    }
    return {
      id: t.id,
      symbol: typeof t.symbol === 'string' ? t.symbol : '',
      name: t.name,
      price_usd: typeof t.price_usd === 'number' && Number.isFinite(t.price_usd) ? t.price_usd : null,
      market_cap_usd: t.market_cap_usd,
      volume_24h_usd: typeof t.volume_24h_usd === 'number' && Number.isFinite(t.volume_24h_usd) ? t.volume_24h_usd : null,
      change_7d_pct: typeof t.change_7d_pct === 'number' && Number.isFinite(t.change_7d_pct) ? t.change_7d_pct : null,
      change_30d_pct: typeof t.change_30d_pct === 'number' && Number.isFinite(t.change_30d_pct) ? t.change_30d_pct : null,
      genesis_date: typeof t.genesis_date === 'string' ? t.genesis_date : null,
    };
  });
  return { as_of: o.as_of, source: o.source, fixture: o.fixture === true, tokens };
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar) {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
