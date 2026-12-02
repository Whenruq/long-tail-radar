// Model checks for Long Tail Radar. Run: node test/score-check.mjs
//
// 1. Determinism: the fixture snapshot scored twice must produce byte-identical
//    JSON (the model never touches the network or the clock).
// 2. One hand-computed score: a tiny synthetic snapshot where every input is
//    chosen so the arithmetic can be done by hand, checked against the model.
// 3. Clamps: extreme turnover and extreme momentum must hit the model's floors
//    and caps, not run past them.

import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSnapshot, buildRadar, buildBoard, scoreToken, peerTurnovers, MODEL } from '../lib/score.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
let failures = 0;

function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}

// --- 1. Determinism on the bundled fixture -----------------------------------
const fixtureText = readFileSync(`${root}/data/fixture-snapshot.json`, 'utf8');
const run1 = JSON.stringify(buildRadar(parseSnapshot(fixtureText)));
const run2 = JSON.stringify(buildRadar(parseSnapshot(fixtureText)));
check('determinism: fixture scored twice is byte-identical', run1 === run2);

const board = buildBoard(parseSnapshot(fixtureText));
check('fixture board covers every fixture token', board.length === 15, `${board.length} rows`);
check(
  'fixture board is sorted by score, ranks 1..n',
  board.every((r, i) => r.rank === i + 1 && (i === 0 || board[i - 1].score >= r.score)),
);

// --- 2. Hand-computed score ---------------------------------------------------
// Synthetic snapshot, as_of 2026-12-02:
//   A: mcap 200,000,000, volume 20,000,000 -> turnover 0.10 (mid band)
//   B: mcap 300,000,000, volume 15,000,000 -> turnover 0.05 (mid band)
//   C: mcap 100,000,000, volume 30,000,000 -> turnover 0.30 (mid band)
//   D: mcap  50,000,000, volume  5,000,000 -> turnover 0.10 (small band)
// Mid band median turnover = median(0.10, 0.05, 0.30) = 0.10 (3 samples, band used).
// Token A by hand:
//   liquidity multiple = clamp(0.10 / 0.10, 0.05, 4) = 1
//   momentum blend     = 0.6*10 + 0.4*20 = 14 -> 1 + 0.14*0.6 = 1.084
//   age                = 2024-12-02 -> 2026-12-02 = 730 days
//   maturity           = 0.55 + 0.45 * 730/1460 = 0.55 + 0.225 = 0.775
//   score              = round(200,000,000 * 1 * 1.084 * 0.775)
//                      = round(200,000,000 * 0.8401) = 168,020,000
const synthetic = {
  as_of: '2026-12-02',
  source: 'synthetic hand-check',
  fixture: true,
  tokens: [
    { id: 'a', symbol: 'A', name: 'Token A', price_usd: 1, market_cap_usd: 200_000_000, volume_24h_usd: 20_000_000, change_7d_pct: 10, change_30d_pct: 20, genesis_date: '2024-12-02' },
    { id: 'b', symbol: 'B', name: 'Token B', price_usd: 1, market_cap_usd: 300_000_000, volume_24h_usd: 15_000_000, change_7d_pct: 0, change_30d_pct: 0, genesis_date: null },
    { id: 'c', symbol: 'C', name: 'Token C', price_usd: 1, market_cap_usd: 100_000_000, volume_24h_usd: 30_000_000, change_7d_pct: 0, change_30d_pct: 0, genesis_date: null },
    { id: 'd', symbol: 'D', name: 'Token D', price_usd: 1, market_cap_usd: 50_000_000, volume_24h_usd: 5_000_000, change_7d_pct: 0, change_30d_pct: 0, genesis_date: null },
  ],
};
const peers = peerTurnovers(synthetic);
const scoredA = scoreToken(synthetic.tokens[0], synthetic.as_of, peers);
check('hand-check: mid band median turnover is 0.1', peers.byBand.get('mid')?.median_turnover === 0.1);
check('hand-check: token A age is 730 days', scoredA.age_days === 730, `got ${scoredA.age_days}`);
check('hand-check: token A liquidity multiple is 1', scoredA.liquidity_multiplier === 1);
check('hand-check: token A momentum multiplier is 1.084', scoredA.momentum_multiplier === 1.084);
check('hand-check: token A maturity multiplier is 0.775', scoredA.maturity_multiplier === 0.775);
check('hand-check: token A score is 168,020,000', scoredA.score === 168_020_000, `got ${scoredA.score}`);

// --- 3. Clamps -----------------------------------------------------------------
// Token E turns over 100x its peers and fell 90% in a week: liquidity must cap at
// MODEL.liquidity_cap and momentum must floor at MODEL.momentum_floor.
const extreme = {
  as_of: '2026-12-02',
  source: 'synthetic clamps',
  fixture: true,
  tokens: [
    { id: 'e', symbol: 'E', name: 'Token E', price_usd: 1, market_cap_usd: 10_000_000, volume_24h_usd: 100_000_000, change_7d_pct: -90, change_30d_pct: -90, genesis_date: '2026-12-01' },
    { id: 'f', symbol: 'F', name: 'Token F', price_usd: 1, market_cap_usd: 10_000_000, volume_24h_usd: 100_000, change_7d_pct: 0, change_30d_pct: 0, genesis_date: null },
    { id: 'g', symbol: 'G', name: 'Token G', price_usd: 1, market_cap_usd: 10_000_000, volume_24h_usd: 100_000, change_7d_pct: 0, change_30d_pct: 0, genesis_date: null },
    { id: 'h', symbol: 'H', name: 'Token H', price_usd: 1, market_cap_usd: 10_000_000, volume_24h_usd: 100_000, change_7d_pct: 0, change_30d_pct: 0, genesis_date: null },
  ],
};
const scoredE = scoreToken(extreme.tokens[0], extreme.as_of, peerTurnovers(extreme));
check('clamp: liquidity multiple caps at 4', scoredE.liquidity_multiplier === MODEL.liquidity_cap, `got ${scoredE.liquidity_multiplier}`);
check('clamp: momentum floors at -50%', scoredE.momentum_pct === MODEL.momentum_floor, `got ${scoredE.momentum_pct}`);
check('clamp: momentum multiplier is 0.7 at the floor', scoredE.momentum_multiplier === 0.7, `got ${scoredE.momentum_multiplier}`);

console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
