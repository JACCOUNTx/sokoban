// Generates the 100-level campaign in src/levels.js.
//
// Levels 1-5 are hand-authored tutorials. Tiers 2-20 are generated in parallel:
// each level gets a structural motif (open arena, pillars, spurs, divider rooms,
// rings, stairs, crosses, chambers), nests are placed in reachable recesses, and
// dragons are scattered by reverse-play until the push-matching lower bound
// reaches the tier target. Every accepted layout is solved to move-optimality
// with A*, and parMoves / parPushes are taken from that exact solution.
//
// Usage: node scripts/generate-levels.mjs [--seed=N]

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { makeCandidate, rng32 } from './level-tools/layouts.mjs';
import { makeContext, solvePushOptimal, solveMoveOptimal, replay } from './level-tools/solver.mjs';
import { NAMES, BOX_TIERS } from './level-tools/names.mjs';
import { buildLevelsFile } from './level-tools/emit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src', 'levels.js');

const TUTORIALS = [
  { name: '初次推動', grid: ['#######', '#     #', '#@ $ .#', '#     #', '#######'] },
  { name: '轉角入巢', grid: ['#######', '#     #', '#  .  #', '#     #', '#@$   #', '#     #', '#######'] },
  { name: '繞牆而行', grid: ['########', '#      #', '#  #  .#', '#  #   #', '#@ $   #', '#      #', '########'] },
  { name: '窄廊迴轉', grid: ['########', '#  .   #', '#  ##  #', '#  $   #', '#  @   #', '#      #', '########'] },
  { name: '迂迴石壁', grid: ['#########', '#   .   #', '#  ###  #', '#   $   #', '#@      #', '#       #', '#########'] },
];

// slot.moves = desired exact minimum moves, slot.pushes = push-matching floor.
const TIERS = [
  { tier: 2, w: 9, h: 7, boxes: 1, density: 0.9, live: 0.48, motifs: ['spurs', 'pillars', 'divider', 'ring', 'stair'],
    slots: [{ moves: 12, pushes: 6 }, { moves: 14, pushes: 7 }, { moves: 16, pushes: 8 }, { moves: 18, pushes: 9 }, { moves: 20, pushes: 10 }] },
  { tier: 3, w: 10, h: 8, boxes: 1, density: 0.9, live: 0.46, motifs: ['spurs', 'pillars', 'divider', 'ring', 'stair'],
    slots: [{ moves: 16, pushes: 7 }, { moves: 18, pushes: 8 }, { moves: 20, pushes: 9 }, { moves: 22, pushes: 10 }, { moves: 24, pushes: 11 }] },
  { tier: 4, w: 10, h: 8, boxes: 2, density: 0.88, live: 0.44, motifs: ['spurs', 'divider', 'ring', 'stair', 'cross'],
    slots: [{ moves: 22, pushes: 9 }, { moves: 26, pushes: 10 }, { moves: 30, pushes: 12 }, { moves: 34, pushes: 13 }, { moves: 38, pushes: 15 }] },
  { tier: 5, w: 11, h: 9, boxes: 2, density: 0.87, live: 0.43, motifs: ['spurs', 'divider', 'ring', 'stair', 'cross'],
    slots: [{ moves: 28, pushes: 11 }, { moves: 32, pushes: 12 }, { moves: 36, pushes: 14 }, { moves: 40, pushes: 16 }, { moves: 44, pushes: 17 }] },
  { tier: 6, w: 11, h: 9, boxes: 2, density: 0.86, live: 0.42, motifs: ['spurs', 'divider', 'ring', 'stair', 'cross'],
    slots: [{ moves: 35, pushes: 14 }, { moves: 39, pushes: 15 }, { moves: 43, pushes: 17 }, { moves: 47, pushes: 18 }, { moves: 51, pushes: 20 }] },
  { tier: 7, w: 12, h: 9, boxes: 2, density: 0.86, live: 0.42, motifs: ['spurs', 'divider', 'ring', 'stair', 'cross'],
    slots: [{ moves: 42, pushes: 17 }, { moves: 46, pushes: 18 }, { moves: 50, pushes: 20 }, { moves: 54, pushes: 22 }, { moves: 58, pushes: 23 }] },
  { tier: 8, w: 12, h: 9, boxes: 3, density: 0.85, live: 0.4, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 50, pushes: 18 }, { moves: 54, pushes: 19 }, { moves: 58, pushes: 21 }, { moves: 62, pushes: 22 }, { moves: 66, pushes: 23 }] },
  { tier: 9, w: 12, h: 9, boxes: 3, density: 0.85, live: 0.4, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 56, pushes: 20 }, { moves: 60, pushes: 21 }, { moves: 64, pushes: 23 }, { moves: 68, pushes: 24 }, { moves: 72, pushes: 26 }] },
  { tier: 10, w: 13, h: 10, boxes: 3, density: 0.84, live: 0.39, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 62, pushes: 22 }, { moves: 66, pushes: 23 }, { moves: 70, pushes: 25 }, { moves: 74, pushes: 26 }, { moves: 78, pushes: 28 }] },
  { tier: 11, w: 13, h: 10, boxes: 3, density: 0.84, live: 0.38, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 68, pushes: 24 }, { moves: 72, pushes: 25 }, { moves: 76, pushes: 27 }, { moves: 80, pushes: 28 }, { moves: 84, pushes: 30 }] },
  { tier: 12, w: 13, h: 10, boxes: 3, density: 0.84, live: 0.38, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 74, pushes: 26 }, { moves: 78, pushes: 27 }, { moves: 82, pushes: 29 }, { moves: 86, pushes: 30 }, { moves: 90, pushes: 32 }] },
  { tier: 13, w: 13, h: 10, boxes: 3, density: 0.83, live: 0.38, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 80, pushes: 28 }, { moves: 84, pushes: 29 }, { moves: 88, pushes: 31 }, { moves: 92, pushes: 32 }, { moves: 96, pushes: 34 }] },
  { tier: 14, w: 14, h: 11, boxes: 3, density: 0.85, live: 0.37, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 84, pushes: 30 }, { moves: 88, pushes: 31 }, { moves: 92, pushes: 33 }, { moves: 96, pushes: 34 }, { moves: 100, pushes: 36 }] },
  { tier: 15, w: 14, h: 11, boxes: 4, density: 0.84, live: 0.34, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 92, pushes: 32 }, { moves: 96, pushes: 33 }, { moves: 100, pushes: 35 }, { moves: 104, pushes: 36 }, { moves: 108, pushes: 38 }] },
  { tier: 16, w: 14, h: 11, boxes: 4, density: 0.84, live: 0.34, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 96, pushes: 33 }, { moves: 100, pushes: 35 }, { moves: 104, pushes: 36 }, { moves: 108, pushes: 38 }, { moves: 112, pushes: 39 }] },
  { tier: 17, w: 14, h: 11, boxes: 4, density: 0.84, live: 0.34, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 100, pushes: 35 }, { moves: 104, pushes: 36 }, { moves: 108, pushes: 38 }, { moves: 112, pushes: 39 }, { moves: 116, pushes: 41 }] },
  { tier: 18, w: 14, h: 11, boxes: 4, density: 0.84, live: 0.34, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 104, pushes: 36 }, { moves: 108, pushes: 38 }, { moves: 112, pushes: 39 }, { moves: 116, pushes: 41 }, { moves: 120, pushes: 42 }] },
  { tier: 19, w: 14, h: 11, boxes: 4, density: 0.84, live: 0.34, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 108, pushes: 38 }, { moves: 112, pushes: 39 }, { moves: 116, pushes: 41 }, { moves: 120, pushes: 42 }, { moves: 124, pushes: 44 }] },
  { tier: 20, w: 14, h: 11, boxes: 4, density: 0.84, live: 0.34, motifs: ['pillars', 'spurs', 'ring', 'stair', 'cross'],
    slots: [{ moves: 112, pushes: 39 }, { moves: 116, pushes: 41 }, { moves: 120, pushes: 42 }, { moves: 124, pushes: 44 }, { moves: 128, pushes: 46 }] },
];

function hashSeed(...parts) {
  let h = 2166136261;
  for (const part of parts) {
    const s = String(part);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
  }
  return h >>> 0;
}

function boxCountOf(grid) {
  let n = 0;
  for (const row of grid) for (const ch of row) if (ch === '$' || ch === '*') n += 1;
  return n;
}

function generateOne(spec, slotIndex, usedMoves, baseSeed) {
  const slot = spec.slots[slotIndex];
  const started = Date.now();
  const maxAttempts = spec.tier >= 15 ? 260 : 200;
  const budgetMs = spec.tier >= 15 ? 150000 : 90000;
  let fallback = null;
  let attempts = 0;

  while (attempts < maxAttempts && Date.now() - started < budgetMs) {
    attempts += 1;
    const seed = hashSeed(baseSeed, spec.tier, slotIndex, attempts);
    const rng = rng32(seed);
    const motif = spec.motifs[(slotIndex + Math.floor(attempts / 30)) % spec.motifs.length];
    const cluster = spec.boxes >= 3 && attempts % 7 === 0;
    const density = Math.max(0.72, spec.density - (attempts % 4) * 0.015);
    const scale = 0.3 + (attempts % 5) * 0.08;
    const cand = makeCandidate(spec.w, spec.h, motif, rng, {
      boxes: spec.boxes,
      targetPushes: slot.pushes,
      maxPulls: slot.pushes * 9 + 20,
      scale,
      density,
      cluster,
      clusterRadius: 4,
      minDist: spec.boxes >= 3 ? 3 : 2,
      noise: 0.9,
      allowDeadEnd: true,
      minFloorRatio: 0.4,
      minLiveRatio: spec.live,
    });
    if (!cand) continue;
    if (cand.potential < slot.pushes || cand.potential > slot.pushes + 3) continue;

    const ctx = makeContext(cand.grid);
    const m = solveMoveOptimal(ctx, { maxNodes: 900_000 });
    if (!m.solved || !replay(ctx.level, ctx.nb, m.path)) continue;
    if (boxCountOf(cand.grid) !== spec.boxes) continue;

    const result = {
      grid: cand.grid,
      boxes: spec.boxes,
      parMoves: m.moves,
      parPushes: m.pushes,
      motif,
      attempts,
      ms: Date.now() - started,
    };
    if (usedMoves.has(m.moves)) continue;
    const delta = m.moves - slot.moves;
    if (delta >= -4 && delta <= 10) {
      const p = solvePushOptimal(ctx, 1_200_000);
      if (p.solved) {
        result.parPushes = p.pushes;
        return result;
      }
    }
    if (!fallback || Math.abs(m.moves - slot.moves) < Math.abs(fallback.parMoves - slot.moves)) {
      fallback = result;
    }
  }

  if (fallback) {
    const ctx = makeContext(fallback.grid);
    const p = solvePushOptimal(ctx, 1_200_000);
    if (p.solved) fallback.parPushes = p.pushes;
    return fallback;
  }
  throw new Error(`tier ${spec.tier} slot ${slotIndex + 1}: no solved level after ${attempts} attempts`);
}

function generateTier(spec, baseSeed) {
  const usedMoves = new Set();
  const levels = [];
  for (let i = 0; i < spec.slots.length; i++) {
    const level = generateOne(spec, i, usedMoves, baseSeed);
    usedMoves.add(level.parMoves);
    levels.push(level);
    console.log(
      `tier ${String(spec.tier).padStart(2)} slot ${i + 1}: moves=${level.parMoves} pushes=${level.parPushes} ` +
        `motif=${level.motif} attempts=${level.attempts} ${(level.ms / 1000).toFixed(1)}s`
    );
  }
  return { tier: spec.tier, boxes: spec.boxes, levels };
}

if (!isMainThread) {
  try {
    parentPort.postMessage({ ok: true, result: generateTier(workerData.spec, workerData.baseSeed) });
  } catch (err) {
    parentPort.postMessage({ ok: false, error: String(err && err.stack ? err.stack : err) });
  }
} else {
  const seedArg = process.argv.find((arg) => arg.startsWith('--seed='));
  const baseSeed = Number(seedArg ? seedArg.split('=')[1] : 20261207) >>> 0;

  const runWorkers = (jobs) =>
    new Promise((resolve, reject) => {
      const out = new Array(jobs.length);
      const concurrency = Math.max(1, Math.min(12, (os.cpus() || []).length - 1));
      let next = 0;
      let active = 0;
      let done = 0;
      let failed = false;
      const launch = () => {
        while (!failed && active < concurrency && next < jobs.length) {
          const idx = next++;
          active += 1;
          const worker = new Worker(new URL(import.meta.url), { workerData: { spec: jobs[idx], baseSeed } });
          let settled = false;
          const finish = (value, error) => {
            if (settled) return;
            settled = true;
            active -= 1;
            done += 1;
            if (error) {
              failed = true;
              reject(error);
              return;
            }
            out[idx] = value;
            if (done === jobs.length) resolve(out);
            else launch();
          };
          worker.on('message', (msg) => {
            if (msg && msg.ok) finish(msg.result);
            else finish(null, new Error(msg && msg.error ? msg.error : 'worker failed'));
          });
          worker.on('error', (err) => finish(null, err));
        }
      };
      launch();
    });

  const main = async () => {
    const started = Date.now();
    console.log(`generating ${TIERS.length} tiers with seed ${baseSeed}...`);
    const tierResults = await runWorkers(TIERS);

    const tutorials = TUTORIALS.map((t) => {
      const ctx = makeContext(t.grid);
      const p = solvePushOptimal(ctx);
      const m = solveMoveOptimal(ctx);
      if (!p.solved || !m.solved) throw new Error(`tutorial ${t.name} is unsolvable`);
      return { ...t, grid: t.grid, boxes: 1, parMoves: m.moves, parPushes: p.pushes, motif: 'tutorial' };
    });

    // Distribute each dragon-count block across its tiers by exact move count.
    const byBoxes = new Map();
    for (const result of tierResults) {
      for (const lv of result.levels) {
        const list = byBoxes.get(result.boxes) || [];
        list.push(lv);
        byBoxes.set(result.boxes, list);
      }
    }
    const generated = [];
    for (let boxes = 1; boxes <= 4; boxes++) {
      const block = (byBoxes.get(boxes) || []).sort((a, b) => a.parMoves - b.parMoves);
      const tiers = BOX_TIERS[boxes];
      const perTier = block.length / tiers.length;
      tiers.forEach((tier, ti) => {
        for (let j = 0; j < perTier; j++) {
          const lv = block[ti * perTier + j];
          generated.push({ ...lv, id: (tier - 1) * 5 + j + 1, tier, boxes, name: NAMES[tier][j] });
        }
      });
    }

    const levels = [
      ...tutorials.map((lv, i) => ({ ...lv, id: i + 1, tier: 1, name: NAMES[1][i] })),
      ...generated,
    ].sort((a, b) => a.id - b.id);
    if (levels.length !== 100) throw new Error(`expected 100 levels, produced ${levels.length}`);

    const seen = new Map();
    for (const lv of levels) {
      const sig = lv.grid.map((row) => row.replace(/[^#]/g, '.')).join('|');
      if (seen.has(sig)) throw new Error(`duplicate arena: level ${lv.id} matches ${seen.get(sig)}`);
      seen.set(sig, lv.id);
      const boxes = lv.grid.join('').split('').filter((ch) => ch === '$' || ch === '*').length;
      if (boxes !== lv.boxes) throw new Error(`level ${lv.id} box count mismatch`);
    }

    fs.writeFileSync(OUT, buildLevelsFile(levels), 'utf8');
    console.log(`wrote 100 levels to ${path.relative(ROOT, OUT)} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    console.log('Run node scripts/add-solutions.mjs to attach canonical hint paths.');
  };

  main().catch((err) => {
    console.error(err && err.stack ? err.stack : err);
    process.exit(1);
  });
}
