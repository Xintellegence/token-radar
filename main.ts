// token-radar-01 entrypoint: read the sealed snapshot, price every pre-token protocol, write the board.
//
// Run it outside the grader with MAKEFUN_OUTPUT_DIR set in place of /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// The program writes five things into the output directory: board.json (the ranked rows), data.js (the
// same rows in the shape the page reads), a copy of dashboard/, a copy of screenshots/, and dossier.json
// built by the vendored library. It is deterministic: the same snapshot bytes give the same output bytes,
// because nothing here reads the clock, the network or the environment beyond the output path.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

/** Where this repository sits, so the dashboard and the screenshots are copied from beside main.ts. */
const root = fileURLToPath(new URL('.', import.meta.url));

/** The gate's own numbers: the dossier's text cap, and the caps a screenshot and the dashboard obey. */
const TEXT_MAX_BYTES = 65_536;
const SHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const SAFE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** Read `--flag value` (or `--flag=value`) out of argv, else the fallback. */
function flag(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  const spaced = args.indexOf(`--${name}`);
  if (spaced >= 0 && spaced + 1 < args.length) return args[spaced + 1]!;
  const joined = args.find((a) => a.startsWith(`--${name}=`));
  if (joined !== undefined) return joined.slice(name.length + 3);
  return fallback;
}

const inputPath = flag('input', '/input');
const snapshotPath = inputPath.endsWith('.json') ? inputPath : join(inputPath, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  process.stderr.write(`token radar: no snapshot at ${snapshotPath}; pass --input <snapshot.json|directory>\n`);
  process.exit(2);
}
const outputDir = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

// 1. The snapshot in, and the model's board out. A board the gate would refuse stops the run here,
//    before a single byte is written, so a broken run can never look like a finished one.
const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const refusal = boardIssue(board, snapshot);
if (refusal !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${refusal}\n`);
  process.exit(1);
}

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

/** Copy every regular file of `from` into `to`, skipping dotfiles, and return the names copied. */
function copyFlat(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const entry of readdirSync(from)) {
    if (entry.startsWith('.')) continue;
    const source = join(from, entry);
    if (!statSync(source).isFile()) continue;
    copyFileSync(source, join(to, entry));
    names.push(entry);
  }
  return names;
}

// 2. The page and its images travel with the entry: the scorer reads them from the output directory.
copyFlat(join(root, 'dashboard'), join(outputDir, 'dashboard'));
const shots = copyFlat(join(root, 'screenshots'), join(outputDir, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length}; the entry needs the board, a detail view and a filtered view\n`);
  process.exit(1);
}
const badName = shots.find((name) => !SAFE_NAME.test(name));
if (badName !== undefined) {
  process.stderr.write(`token radar: screenshots/${badName}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
  process.exit(1);
}

// 3. The dossier last, because it is built from everything above and the scorer rebuilds it byte for byte.
writeFileSync(
  join(outputDir, 'dossier.json'),
  buildDossier(outputDir, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SHOT_CAPS, dashboard: DASHBOARD_CAPS }),
);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols read, ${snapshot.watchlist.length} on the watchlist, ` +
    `${board.length} rows ranked (${radar.early_size} below the floor, ${radar.live_size} live set aside)\n` +
    `token radar: top row ${board[0]!.name} at $${board[0]!.implied_value_usd}; output in ${outputDir}\n`,
);
