// Replaces one level with a freshly generated arena that hits a target optimal
// move count. Used to smooth difficulty outliers after the main generation run.
//
// Usage: node scripts/replace-level.mjs --id=60 --moves=93 --pushes=31

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { makeCandidate, rng32 } from './level-tools/layouts.mjs';
import { makeContext, solvePushOptimal, solveMoveOptimal, replay } from './level-tools/solver.mjs';
import { buildLevelsFile } from './level-tools/emit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'src', 'levels.js');

const args = new Map();
for (const arg of process.argv.slice(2)) {
  const m = /^--([^=]+)=(.+)$/.exec(arg);
  if (m) args.set(m[1], m[2]);
}
const targetId = Number(args.get('id'));
const targetMoves = Number(args.get('moves'));
const targetPushes = Number(args.get('pushes'));
if (!targetId || !targetMoves || !targetPushes) {
  console.error('usage: node scripts/replace-level.mjs --id=60 --moves=93 --pushes=31');
  process.exit(1);
}

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(FILE, 'utf8'), ctx);
const levels = ctx.window.DS_LEVELS || [];
const index = levels.findIndex((lv) => lv.id === targetId);
if (index < 0) throw new Error(`level ${targetId} not found`);
const old = levels[index];
const w = Math.max(...old.grid.map((row) => row.length));
const h = old.grid.length;
const boxes = old.boxes;
const density = boxes >= 4 ? 0.84 : boxes === 3 ? 0.85 : 0.88;
const live = boxes >= 4 ? 0.34 : boxes === 3 ? 0.37 : 0.44;
const motifs = ['ring', 'cross', 'pillars', 'spurs', 'stair'];
const otherSigs = new Set(
  levels.filter((lv) => lv.id !== targetId).map((lv) => lv.grid.map((row) => row.replace(/[^#]/g, '.')).join('|'))
);

const started = Date.now();
let chosen = null;
for (let attempt = 1; attempt <= 260 && Date.now() - started < 300000 && !chosen; attempt++) {
  const rng = rng32((Number(args.get('seed') || 20261207) + attempt * 7919 + targetId * 131) >>> 0);
  const motif = motifs[Math.floor(attempt / 18) % motifs.length];
  const cand = makeCandidate(w, h, motif, rng, {
    boxes,
    targetPushes,
    maxPulls: targetPushes * 10 + 20,
    scale: 0.3 + (attempt % 5) * 0.08,
    density,
    cluster: false,
    minDist: boxes >= 3 ? 3 : 2,
    noise: 0.9,
    allowDeadEnd: true,
    minFloorRatio: 0.4,
    minLiveRatio: live,
  });
  if (!cand) continue;
  if (cand.potential < targetPushes || cand.potential > targetPushes + 3) continue;
  const sig = cand.grid.map((row) => row.replace(/[^#]/g, '.')).join('|');
  if (otherSigs.has(sig)) continue;

  const ctx2 = makeContext(cand.grid);
  const m = solveMoveOptimal(ctx2, { maxNodes: 1_000_000 });
  if (!m.solved || Math.abs(m.moves - targetMoves) > 4) continue;
  const p = solvePushOptimal(ctx2, 1_200_000);
  if (!p.solved) continue;
  if (!replay(ctx2.level, ctx2.nb, m.path)) continue;
  chosen = {
    grid: cand.grid,
    parMoves: m.moves,
    parPushes: p.pushes,
    motif,
    boxes,
    attempts: attempt,
  };
}

if (!chosen) {
  console.error(`no replacement found for #${targetId} (target ${targetMoves} moves / ${targetPushes} pushes)`);
  process.exit(1);
}

levels[index] = {
  ...old,
  grid: chosen.grid,
  parMoves: chosen.parMoves,
  parPushes: chosen.parPushes,
  motif: chosen.motif,
};
fs.writeFileSync(FILE, buildLevelsFile(levels), 'utf8');
console.log(
  `replaced #${targetId}: moves ${old.parMoves} -> ${chosen.parMoves}, pushes ${old.parPushes} -> ${chosen.parPushes}, ` +
    `motif ${chosen.motif}, attempts ${chosen.attempts}\n${chosen.grid.join('\n')}`
);
