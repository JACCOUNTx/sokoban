// Adds a canonical move-optimal solution string to every level. The game uses
// it for instant hints while the player is still on the canonical path; any
// deviation falls back to the on-demand solver.
//
// Usage: node scripts/add-solutions.mjs

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { makeContext, solveMoveOptimal, solvePushOptimal, replay } from './level-tools/solver.mjs';
import { buildLevelsFile } from './level-tools/emit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'src', 'levels.js');

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(FILE, 'utf8'), ctx);
const levels = ctx.window.DS_LEVELS || [];

let done = 0;
let kept = 0;
for (const lv of levels) {
  const c = makeContext(lv.grid);
  if (lv.solution && lv.solution.length === lv.parMoves && replay(c.level, c.nb, lv.solution)) {
    kept += 1;
    continue;
  }
  const m = solveMoveOptimal(c, { maxNodes: 2_500_000 });
  let solution = null;
  if (m.solved && replay(c.level, c.nb, m.path)) {
    solution = m.path;
  } else {
    const p = solvePushOptimal(c, 2_500_000);
    if (p.solved && replay(c.level, c.nb, p.path)) solution = p.path;
  }
  if (!solution) throw new Error(`no solution for level ${lv.id}`);
  if (solution.length < lv.parMoves) throw new Error(`solution shorter than par for level ${lv.id}`);
  lv.solution = solution;
  done += 1;
  console.log(`#${String(lv.id).padStart(3)} moves=${lv.parMoves} solution=${solution.length}`);
}

fs.writeFileSync(FILE, buildLevelsFile(levels), 'utf8');
console.log(`recomputed ${done} solutions, kept ${kept} canonical paths`);
