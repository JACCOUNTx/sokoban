// Replaces duplicate-par levels inside a tier so every 5-level group has a
// strictly increasing solver move count. Jobs run in parallel; results are
// merged once, then each tier is re-sorted and renamed in order.
//
// Usage: node scripts/fix-duplicates.mjs

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { makeCandidate, rng32 } from './level-tools/layouts.mjs';
import { makeContext, solvePushOptimal, solveMoveOptimal, replay } from './level-tools/solver.mjs';
import { NAMES } from './level-tools/names.mjs';
import { buildLevelsFile } from './level-tools/emit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'src', 'levels.js');

// id -> desired move count and push floor. The target sits between the
// neighbouring levels of the same tier so the replacement cannot collide.
const JOBS = [
  { id: 73, moves: 89, pushes: 33 },
  { id: 78, moves: 95, pushes: 35 },
  { id: 88, moves: 100, pushes: 37 },
  { id: 93, moves: 106, pushes: 39 },
];

function generateReplacement(job) {
  const started = Date.now();
  const motifs = ['ring', 'cross', 'pillars', 'spurs', 'stair'];
  for (let attempt = 1; attempt <= 320 && Date.now() - started < 240000; attempt++) {
    const rng = rng32((job.seed + attempt * 7919 + job.id * 131) >>> 0);
    const motif = motifs[Math.floor(attempt / 16) % motifs.length];
    const cand = makeCandidate(job.w, job.h, motif, rng, {
      boxes: job.boxes,
      targetPushes: job.pushes,
      maxPulls: job.pushes * 10 + 20,
      scale: 0.3 + (attempt % 5) * 0.08,
      density: job.density,
      cluster: false,
      minDist: job.boxes >= 3 ? 3 : 2,
      noise: 0.9,
      allowDeadEnd: true,
      minFloorRatio: 0.4,
      minLiveRatio: job.live,
    });
    if (!cand) continue;
    if (cand.potential < job.pushes || cand.potential > job.pushes + 3) continue;
    const ctx = makeContext(cand.grid);
    const m = solveMoveOptimal(ctx, { maxNodes: 1_000_000 });
    if (!m || !m.solved) continue;
    if (Math.abs(m.moves - job.moves) > 6) continue;
    if (job.forbidden.includes(m.moves)) continue;
    const p = solvePushOptimal(ctx, 1_200_000);
    if (!p.solved) continue;
    if (!replay(ctx.level, ctx.nb, m.path)) continue;
    return {
      ok: true,
      id: job.id,
      grid: cand.grid,
      parMoves: m.moves,
      parPushes: p.pushes,
      motif,
      attempts: attempt,
    };
  }
  return { ok: false, id: job.id, reason: 'no candidate within tolerance' };
}

if (!isMainThread) {
  try {
    parentPort.postMessage(generateReplacement(workerData.job));
  } catch (err) {
    parentPort.postMessage({ ok: false, id: workerData.job.id, reason: String(err) });
  }
} else {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(FILE, 'utf8'), ctx);
  const levels = ctx.window.DS_LEVELS || [];
  const byId = new Map(levels.map((lv) => [lv.id, lv]));

  const jobs = JOBS.map((job) => {
    const lv = byId.get(job.id);
    if (!lv) throw new Error(`level ${job.id} missing`);
    const w = Math.max(...lv.grid.map((row) => row.length));
    const h = lv.grid.length;
    const forbidden = levels
      .filter((x) => x.tier === lv.tier && x.id !== job.id)
      .map((x) => x.parMoves);
    return {
      ...job,
      w,
      h,
      boxes: lv.boxes,
      density: lv.boxes >= 4 ? 0.84 : lv.boxes === 3 ? 0.85 : 0.88,
      live: lv.boxes >= 4 ? 0.34 : lv.boxes === 3 ? 0.37 : 0.44,
      forbidden,
      seed: 20261207,
    };
  });

  const results = await new Promise((resolve) => {
    const out = new Array(jobs.length);
    const concurrency = 10;
    let next = 0;
    let done = 0;
    let active = 0;
    const launch = () => {
      while (active < concurrency && next < jobs.length) {
        const idx = next++;
        active += 1;
        const worker = new Worker(new URL(import.meta.url), { workerData: { job: jobs[idx] } });
        worker.on('message', (msg) => {
          out[idx] = msg;
          active -= 1;
          done += 1;
          if (done === jobs.length) resolve(out);
          else launch();
        });
        worker.on('error', (err) => {
          out[idx] = { ok: false, id: jobs[idx].id, reason: String(err) };
          active -= 1;
          done += 1;
          if (done === jobs.length) resolve(out);
          else launch();
        });
      }
    };
    launch();
  });

  const sigs = new Set(
    levels.map((lv) => lv.grid.map((row) => row.replace(/[^#]/g, '.')).join('|'))
  );
  let applied = 0;
  for (const result of results) {
    if (!result || !result.ok) {
      console.warn(`  skip #${result && result.id}: ${result && result.reason}`);
      continue;
    }
    const lv = byId.get(result.id);
    const oldSig = lv.grid.map((row) => row.replace(/[^#]/g, '.')).join('|');
    const newSig = result.grid.map((row) => row.replace(/[^#]/g, '.')).join('|');
    if (sigs.has(newSig) && newSig !== oldSig) {
      console.warn(`  skip #${result.id}: duplicate arena`);
      continue;
    }
    sigs.delete(oldSig);
    sigs.add(newSig);
    lv.grid = result.grid;
    lv.parMoves = result.parMoves;
    lv.parPushes = result.parPushes;
    lv.motif = result.motif;
    lv.solution = null;
    applied += 1;
  }

  // Re-sort each tier and rename in order so par values are strictly rising.
  const byTier = new Map();
  for (const lv of levels) {
    if (lv.tier === 1) continue;
    const list = byTier.get(lv.tier) || [];
    list.push(lv);
    byTier.set(lv.tier, list);
  }
  for (const [tier, list] of byTier) {
    list.sort((a, b) => a.parMoves - b.parMoves);
    list.forEach((lv, j) => {
      lv.id = (tier - 1) * 5 + j + 1;
      lv.name = NAMES[tier][j];
    });
  }
  const ordered = levels.sort((a, b) => a.id - b.id);
  fs.writeFileSync(FILE, buildLevelsFile(ordered), 'utf8');

  console.log(`applied ${applied}/${jobs.length} replacements`);
  for (const [tier, list] of [...byTier.entries()].sort((a, b) => a[0] - b[0])) {
    const moves = list.map((lv) => lv.parMoves);
    const strict = moves.every((m, i) => i === 0 || m > moves[i - 1]);
    console.log(`T${String(tier).padStart(2)} ${moves.join(',')} strict=${strict}`);
  }
}
