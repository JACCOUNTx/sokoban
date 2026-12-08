#!/usr/bin/env node
// Verifies the whole 1-100 campaign:
//   * parses every grid exactly like src/game.js
//   * proves solvability with an exact move-optimal A* and an exact push-optimal BFS
//   * replays the reconstructed move string to confirm the end state
//   * confirms parMoves / parPushes are exactly the solver optima
//   * rejects dead starts, thin levels and duplicate arenas
//   * prints per-tier difficulty ranges + pass rate
// Exit code 1 when any level fails so it can gate a release.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  makeContext,
  solvePushOptimal,
  solveMoveOptimal,
  replay,
} from './level-tools/solver.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS_FILE = path.join(ROOT, 'src', 'levels.js');
const MIN_TRIVIAL_PUSHES = 5;
const VERBOSE = process.argv.includes('--verbose');

function loadLevels() {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(LEVELS_FILE, 'utf8'), ctx);
  return ctx.window.DS_LEVELS || [];
}

const levels = loadLevels();
if (levels.length !== 100) {
  console.error(`expected 100 levels, found ${levels.length}`);
  process.exit(1);
}

const started = Date.now();
const rows = [];
const arenas = new Map();
let pass = 0;
let fail = 0;

for (const data of levels) {
  const ctx = makeContext(data.grid);
  const { level } = ctx;
  const problems = [];

  if (level.boxes.length !== data.boxes) problems.push(`boxes ${level.boxes.length} != ${data.boxes}`);
  if (level.goals.length !== level.boxes.length) problems.push(`goals ${level.goals.length} != boxes ${level.boxes.length}`);
  if (level.player < 0) problems.push('no player');

  const sig = data.grid.map((row) => row.replace(/[^#]/g, '.')).join('|');
  if (arenas.has(sig)) problems.push(`duplicate arena with #${arenas.get(sig)}`);
  else arenas.set(sig, data.id);

  const m = solveMoveOptimal(ctx, { maxNodes: 2_500_000 });
  if (!m.solved) {
    problems.push(`move-solve ${m.reason || 'failed'}`);
  } else if (!replay(level, ctx.nb, m.path)) {
    problems.push('replay mismatch');
  }

  const p = solvePushOptimal(ctx, 2_500_000);
  if (!p.solved) problems.push(`push-solve ${p.reason || 'failed'}`);

  if (m.solved && data.parMoves !== m.moves) problems.push(`parMoves ${data.parMoves} != ${m.moves}`);
  if (p.solved && data.parPushes !== p.pushes) problems.push(`parPushes ${data.parPushes} != ${p.pushes}`);
  if (p.solved && data.id > 5 && p.pushes < MIN_TRIVIAL_PUSHES) problems.push(`thin: only ${p.pushes} pushes`);

  const ok = problems.length === 0;
  if (ok) pass += 1;
  else fail += 1;

  rows.push({
    id: data.id,
    tier: data.tier || Math.ceil(data.id / 5),
    boxes: data.boxes,
    motif: data.motif || 'tutorial',
    moves: m.solved ? m.moves : Infinity,
    pushes: p.solved ? p.pushes : Infinity,
    par: `${data.parMoves}/${data.parPushes}`,
    ok,
  });

  if (!ok) console.error(`  FAIL #${data.id} ${data.name}: ${problems.join('; ')}`);
  else if (VERBOSE) {
    console.log(
      `  #${String(data.id).padStart(3)} tier ${String(data.tier).padStart(2)} boxes ${data.boxes} ` +
        `moves ${m.moves} pushes ${p.pushes} motif ${data.motif || 'tutorial'}`
    );
  }
}

const groups = new Map();
for (const row of rows) {
  const g = groups.get(row.tier) || { tier: row.tier, rows: [] };
  g.rows.push(row);
  groups.set(row.tier, g);
}

console.log('\n group   levels   dragons  solverMoves(min-max)  avg   pushes(min-max)  pass');
for (const [tier, g] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
  const list = g.rows.sort((a, b) => a.id - b.id);
  const moves = list.map((r) => r.moves).filter(Number.isFinite);
  const pushes = list.map((r) => r.pushes).filter(Number.isFinite);
  const passed = list.filter((r) => r.ok).length;
  const ids = list.length ? `${list[0].id}-${list[list.length - 1].id}` : '-';
  const dragons = [...new Set(list.map((r) => r.boxes))].join('/');
  const avg = moves.length ? (moves.reduce((s, x) => s + x, 0) / moves.length).toFixed(1) : '-';
  console.log(
    `  ${String(tier).padStart(2)}     ${ids.padStart(7)}   ${dragons.padEnd(7)}  ` +
      `${`${Math.min(...moves)}-${Math.max(...moves)}`.padStart(18)}  ${avg.padStart(5)}  ` +
      `${`${Math.min(...pushes)}-${Math.max(...pushes)}`.padStart(15)}  ${passed}/${list.length}`
  );
}

const uniqueMotifs = new Set(rows.map((r) => r.motif));
console.log(
  `\nlevels=${levels.length}  pass=${pass}  fail=${fail}  motifs=${uniqueMotifs.size}  ` +
    `${((Date.now() - started) / 1000).toFixed(1)}s`
);
process.exit(fail === 0 ? 0 : 1);
