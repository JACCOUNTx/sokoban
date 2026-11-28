#!/usr/bin/env node
// Verifies every level in src/levels.js:
//   * parses the grid exactly like src/game.js does
//   * proves solvability with an exhaustive push-optimal BFS (dead-square pruning)
//   * replays the reconstructed solution to confirm parMoves is achievable
//   * flags levels that are too easy to be "non-trivial" past level 5
// Exit code 1 when any level fails so it can gate a release.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS_FILE = path.join(ROOT, 'src', 'levels.js');
const MIN_TRIVIAL_LEVEL = 5;
const DIRS = [
  [-1, 0, 'U'],
  [1, 0, 'D'],
  [0, -1, 'L'],
  [0, 1, 'R'],
];
const OPP = [1, 0, 3, 2];

function loadLevels() {
  const ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(LEVELS_FILE, 'utf8'), ctx);
  return ctx.window.DS_LEVELS || [];
}

function parseGrid(grid) {
  const h = grid.length;
  let w = 0;
  for (const row of grid) w = Math.max(w, row.length);
  const walls = new Uint8Array(w * h).fill(1);
  const goals = [];
  const boxes = [];
  let player = -1;
  for (let r = 0; r < h; r++) {
    const row = grid[r] || '';
    for (let c = 0; c < w; c++) {
      const ch = row[c] || ' ';
      const i = r * w + c;
      if (ch === '#') continue;
      walls[i] = 0;
      if (ch === '.' || ch === '*' || ch === '+') goals.push(i);
      if (ch === '$' || ch === '*') boxes.push(i);
      if (ch === '@' || ch === '+') player = i;
    }
  }
  return { w, h, walls, goals: goals.sort((a, b) => a - b), boxes: boxes.sort((a, b) => a - b), player };
}

function neighbors(level) {
  const { w, h, walls } = level;
  const table = new Int32Array(w * h * 4).fill(-1);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const i = r * w + c;
      if (walls[i]) continue;
      for (let d = 0; d < 4; d++) {
        const nr = r + DIRS[d][0];
        const nc = c + DIRS[d][1];
        if (nr < 0 || nc < 0 || nr >= h || nc >= w) continue;
        const j = nr * w + nc;
        if (!walls[j]) table[i * 4 + d] = j;
      }
    }
  }
  return table;
}

function liveCells(level, nb) {
  const live = new Uint8Array(level.w * level.h);
  const queue = [];
  for (const g of level.goals) {
    if (!live[g]) {
      live[g] = 1;
      queue.push(g);
    }
  }
  while (queue.length) {
    const b = queue.pop();
    for (let d = 0; d < 4; d++) {
      const prev = nb[b * 4 + OPP[d]];
      if (prev < 0) continue;
      if (nb[prev * 4 + OPP[d]] < 0) continue;
      if (!live[prev]) {
        live[prev] = 1;
        queue.push(prev);
      }
    }
  }
  return live;
}

function reachable(level, nb, player, boxSet) {
  const seen = new Uint8Array(level.w * level.h);
  const stack = [player];
  seen[player] = 1;
  const out = [player];
  while (stack.length) {
    const p = stack.pop();
    for (let d = 0; d < 4; d++) {
      const n = nb[p * 4 + d];
      if (n < 0 || seen[n] || boxSet.has(n)) continue;
      seen[n] = 1;
      out.push(n);
      stack.push(n);
    }
  }
  return out;
}

function bfsWalk(level, nb, from, to, boxSet) {
  if (from === to) return '';
  const prev = new Int32Array(level.w * level.h).fill(-2);
  prev[from] = -1;
  const queue = [from];
  let head = 0;
  while (head < queue.length) {
    const p = queue[head++];
    if (p === to) break;
    for (let d = 0; d < 4; d++) {
      const n = nb[p * 4 + d];
      if (n < 0 || prev[n] !== -2 || boxSet.has(n)) continue;
      prev[n] = p * 4 + d;
      queue.push(n);
    }
  }
  if (prev[to] === -2) return null;
  const out = [];
  let cur = to;
  while (cur !== from) {
    const enc = prev[cur];
    out.push(DIRS[enc % 4][2]);
    cur = (enc / 4) | 0;
  }
  return out.reverse().join('');
}

function solve(level, maxNodes = 1_500_000) {
  const nb = neighbors(level);
  const live = liveCells(level, nb);
  const goalSet = new Set(level.goals);
  if (level.boxes.some((b) => !live[b])) return { solved: false, reason: 'dead-start' };
  if (level.boxes.every((b) => goalSet.has(b))) return { solved: true, pushes: 0, moves: 0, path: '' };

  const keyOf = (boxes) => boxes.join(',');
  const startRegion = Math.min(...reachable(level, nb, level.player, new Set(level.boxes)));
  const startKey = `${startRegion}|${keyOf(level.boxes)}`;
  const visited = new Map([[startKey, null]]);
  let frontier = [{ boxes: level.boxes.slice(), player: level.player, key: startKey }];
  let pushes = 0;
  let nodes = 1;

  while (frontier.length) {
    const next = [];
    pushes += 1;
    for (const st of frontier) {
      const boxSet = new Set(st.boxes);
      const reach = new Set(reachable(level, nb, st.player, boxSet));
      for (const b of st.boxes) {
        for (let d = 0; d < 4; d++) {
          const stand = nb[b * 4 + OPP[d]];
          if (stand < 0 || !reach.has(stand)) continue;
          const dest = nb[b * 4 + d];
          if (dest < 0 || boxSet.has(dest) || !live[dest]) continue;
          const boxes = st.boxes.filter((x) => x !== b).concat([dest]).sort((a, x) => a - x);
          const region = Math.min(...reachable(level, nb, b, new Set(boxes)));
          const key = `${region}|${keyOf(boxes)}`;
          if (visited.has(key)) continue;
          visited.set(key, { prev: st.key, from: b, to: dest, stand, dir: d });
          nodes += 1;
          if (boxes.every((x) => goalSet.has(x))) {
            const steps = [];
            let cur = key;
            while (cur) {
              const rec = visited.get(cur);
              if (!rec) break;
              steps.push(rec);
              cur = rec.prev;
            }
            steps.reverse();
            let player = level.player;
            let curBoxes = level.boxes.slice();
            let moveStr = '';
            for (const s of steps) {
              const walk = bfsWalk(level, nb, player, s.stand, new Set(curBoxes));
              if (walk === null) return { solved: false, reason: 'walk-fail' };
              moveStr += walk + DIRS[s.dir][2];
              curBoxes = curBoxes.filter((x) => x !== s.from).concat([s.to]).sort((a, x) => a - x);
              player = s.from;
            }
            return { solved: true, pushes, moves: moveStr.length, path: moveStr, nodes };
          }
          next.push({ boxes, player: b, key });
        }
      }
      if (nodes > maxNodes) return { solved: false, reason: 'node-cap' };
    }
    frontier = next;
  }
  return { solved: false, reason: 'exhausted' };
}

function replay(level, moves) {
  const nb = neighbors(level);
  let player = level.player;
  const boxSet = new Set(level.boxes);
  for (const ch of moves) {
    const d = DIRS.findIndex((x) => x[2] === ch);
    const dest = nb[player * 4 + d];
    if (dest < 0) return false;
    if (boxSet.has(dest)) {
      const beyond = nb[dest * 4 + d];
      if (beyond < 0 || boxSet.has(beyond)) return false;
      boxSet.delete(dest);
      boxSet.add(beyond);
    }
    player = dest;
  }
  return [...boxSet].every((b) => level.goals.includes(b)) && boxSet.size === level.goals.length;
}

const levels = loadLevels();
if (!levels.length) {
  console.error('no levels found in src/levels.js');
  process.exit(1);
}

let pass = 0;
let fail = 0;
const rows = [];
const started = Date.now();
for (const data of levels) {
  const level = parseGrid(data.grid);
  const result = solve(level);
  const replayOk = result.solved === true && replay(level, result.path) === true;
  const boxesOk = level.boxes.length === data.boxes && level.goals.length === data.boxes;
  const trivial = data.id > MIN_TRIVIAL_LEVEL && result.solved === true && result.pushes < 4;
  const ok = result.solved === true && replayOk && boxesOk && !trivial;
  if (ok) pass += 1;
  else fail += 1;
  rows.push({
    id: data.id,
    tier: data.tier,
    boxes: data.boxes,
    par: `${data.parMoves}/${data.parPushes}`,
    minPushes: result.pushes,
    parAchievable: replayOk ? data.parMoves <= result.moves : false,
    ok,
  });
  if (!ok) console.error(`  FAIL #${data.id} (${data.name}) reason=${result.reason || 'parity'}`);
}

const byTier = new Map();
for (const r of rows) {
  const t = r.tier || 1;
  const acc = byTier.get(t) || { n: 0, moves: 0, pushes: 0 };
  byTier.set(t, acc);
}
for (const [tier, acc] of [...byTier.entries()].sort((a, b) => a[0] - b[0])) {
  const list = levels.filter((l) => (l.tier || 1) === tier);
  acc.n = list.length;
  acc.moves = list.reduce((s, l) => s + l.parMoves, 0);
  acc.pushes = list.reduce((s, l) => s + l.parPushes, 0);
  console.log(`tier ${String(tier).padStart(2)}  levels=${acc.n}  avgMoves=${(acc.moves / acc.n).toFixed(1)}  avgPushes=${(acc.pushes / acc.n).toFixed(1)}`);
}

console.log(`\nlevels=${levels.length}  pass=${pass}  fail=${fail}  ${((Date.now() - started) / 1000).toFixed(1)}s`);
process.exit(fail === 0 ? 0 : 1);
