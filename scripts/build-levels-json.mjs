// Emits levels.json (served at the site root) so shipped apps can refresh level
// data without a store release. The payload is validated with the exact same
// rules the app uses at runtime, and optionally re-verified by the solver.
//
// Usage: node scripts/build-levels-json.mjs [--full] [--out=path]

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { makeContext, solvePushOptimal, solveMoveOptimal, replay } from './level-tools/solver.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FULL = process.argv.includes('--full');
const outArg = process.argv.find((arg) => arg.startsWith('--out='));
const OUT = path.join(ROOT, outArg ? outArg.split('=')[1] : 'levels.json');

function loadContext() {
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', 'levels.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'src', 'services', 'levelService.js'), 'utf8'), ctx);
  return ctx;
}

const ctx = loadContext();
const levels = ctx.window.DS_LEVELS;
const service = ctx.window.DSLevels;
if (!Array.isArray(levels) || !levels.length) throw new Error('src/levels.js did not define DS_LEVELS');

const payload = { levels };
const normalized = service.validate(payload);
if (!normalized) throw new Error('level data failed the client-side validation rules');
if (normalized.length !== levels.length) throw new Error('validation dropped levels');

let verified = 0;
for (const lv of normalized) {
  if (FULL) {
    const c = makeContext(lv.grid);
    const m = solveMoveOptimal(c, { maxNodes: 2_500_000 });
    if (!m.solved || m.moves !== lv.parMoves || !replay(c.level, c.nb, m.path)) {
      throw new Error(`level ${lv.id}: parMoves ${lv.parMoves} is not the exact optimum`);
    }
    const p = solvePushOptimal(c, 2_500_000);
    if (!p.solved || p.pushes !== lv.parPushes) {
      throw new Error(`level ${lv.id}: parPushes ${lv.parPushes} is not the exact optimum`);
    }
    verified += 1;
    continue;
  }
  if (lv.solution && lv.solution.length !== lv.parMoves) {
    throw new Error(`level ${lv.id}: solution length does not match parMoves`);
  }
  verified += 1;
}

const doc = {
  setId: service.setIdOf(normalized),
  version: 1,
  levels: normalized,
};
fs.writeFileSync(OUT, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
const size = (fs.statSync(OUT).size / 1024).toFixed(1);
console.log(
  `wrote ${path.relative(ROOT, OUT)} (${size} KB) setId=${doc.setId} levels=${doc.levels.length} ` +
    `checked=${verified}${FULL ? ' (exact solver)' : ''}`
);
