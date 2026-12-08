// Re-distributes the generated levels inside each dragon-count block so every
// 5-level tier is strictly easier than the next tier of the same dragon count.
// Tier 1 (tutorials) is untouched.
//
// Usage: node scripts/rebalance-levels.mjs

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { NAMES, BOX_TIERS } from './level-tools/names.mjs';
import { buildLevelsFile } from './level-tools/emit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'src', 'levels.js');

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(FILE, 'utf8'), ctx);
const levels = ctx.window.DS_LEVELS || [];
if (levels.length !== 100) throw new Error(`expected 100 levels, found ${levels.length}`);

const tutorial = levels.filter((lv) => lv.tier === 1 && lv.motif === 'tutorial');
const rest = levels.filter((lv) => lv.motif !== 'tutorial');
if (tutorial.length !== 5) throw new Error('tutorial block is not 5 levels');

const expected = { 1: 10, 2: 20, 3: 35, 4: 30 };
const out = [];
for (let boxes = 1; boxes <= 4; boxes++) {
  const block = rest.filter((lv) => lv.boxes === boxes).sort((a, b) => a.parMoves - b.parMoves);
  if (block.length !== expected[boxes]) {
    throw new Error(`boxes=${boxes}: expected ${expected[boxes]} levels, found ${block.length}`);
  }
  const tiers = BOX_TIERS[boxes];
  const perTier = block.length / tiers.length;
  if (!Number.isInteger(perTier)) throw new Error(`boxes=${boxes}: uneven tier split`);
  tiers.forEach((tier, ti) => {
    for (let j = 0; j < perTier; j++) {
      const lv = block[ti * perTier + j];
      out.push({
        ...lv,
        id: (tier - 1) * 5 + j + 1,
        tier,
        name: NAMES[tier][j],
      });
    }
  });
}

const all = [...tutorial.map((lv, i) => ({ ...lv, id: i + 1, tier: 1, name: NAMES[1][i] })), ...out].sort(
  (a, b) => a.id - b.id
);

for (let i = 0; i < all.length; i++) {
  if (all[i].id !== i + 1) throw new Error(`id mismatch at ${i + 1}`);
}

fs.writeFileSync(FILE, buildLevelsFile(all), 'utf8');

const groups = new Map();
for (const lv of all) {
  const g = groups.get(lv.tier) || [];
  g.push(lv);
  groups.set(lv.tier, g);
}
console.log(' tier  levels   dragons  moves           avg');
for (const [tier, list] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
  const moves = list.map((lv) => lv.parMoves);
  const avg = (moves.reduce((s, x) => s + x, 0) / moves.length).toFixed(1);
  console.log(
    `  ${String(tier).padStart(2)}    ${`${list[0].id}-${list[list.length - 1].id}`.padStart(7)}   ` +
      `${String(list[0].boxes).padEnd(7)}  ${`${Math.min(...moves)}-${Math.max(...moves)}`.padStart(13)}   ${avg}`
  );
}
