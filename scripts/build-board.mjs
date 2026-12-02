// Build the dashboard dataset from a snapshot: data/snapshot.json when present,
// else the bundled fixture (data/fixture-snapshot.json) so the page always renders.
//
//   node scripts/build-board.mjs [snapshot-path]
//
// Writes public/board.json and public/data.js (window.RADAR), both from the same
// pure model in lib/score.mjs. Deterministic: same snapshot in, same files out.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSnapshot, buildRadar, dataScript } from '../lib/score.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

function main() {
  const arg = process.argv[2];
  const path = arg ?? (existsSync(`${root}/data/snapshot.json`) ? `${root}/data/snapshot.json` : `${root}/data/fixture-snapshot.json`);
  const snapshot = parseSnapshot(readFileSync(path, 'utf8'));
  const radar = buildRadar(snapshot);
  writeFileSync(`${root}/public/board.json`, `${JSON.stringify(radar, null, 2)}\n`);
  writeFileSync(`${root}/public/data.js`, dataScript(radar));
  console.log(
    `built public/board.json + public/data.js from ${path.replace(`${root}/`, '')}: ` +
      `${radar.board_size} rows, as_of ${radar.as_of}${radar.fixture ? ' (FIXTURE)' : ''}`,
  );
}

main();
