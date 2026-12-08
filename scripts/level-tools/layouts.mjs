// Structural map generator: builds a unique, connected arena per level out of
// hand-tuned motifs (pillars, spurs, rings, combs, chambers...), then places
// nests in recesses and scatters dragons by reverse-play (pulling boxes out of
// their nests). Every returned candidate is guaranteed to be forward-solvable.

import { DIRS, OPP, parseGrid, neighbors, liveCells, reachable } from './solver.mjs';

export function rng32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];
const ri = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

function makeGrid(w, h) {
  const walls = new Uint8Array(w * h).fill(0);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      if (r === 0 || c === 0 || r === h - 1 || c === w - 1) walls[r * w + c] = 1;
    }
  }
  return walls;
}

function fill(walls, w, h, r0, c0, r1, c1) {
  for (let r = Math.max(1, r0); r <= Math.min(h - 2, r1); r++) {
    for (let c = Math.max(1, c0); c <= Math.min(w - 2, c1); c++) walls[r * w + c] = 1;
  }
}

// Keep only the largest connected floor region so every level is fully usable.
function pruneComponents(walls, w, h) {
  const comp = new Int32Array(w * h).fill(-1);
  const sizes = [];
  for (let i = 0; i < w * h; i++) {
    if (walls[i] || comp[i] !== -1) continue;
    const id = sizes.length;
    const queue = [i];
    comp[i] = id;
    let size = 0;
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head];
      size += 1;
      const r = (cur / w) | 0;
      const c = cur % w;
      for (const [dr, dc] of DIRS) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nc < 0 || nr >= h || nc >= w) continue;
        const ni = nr * w + nc;
        if (walls[ni] || comp[ni] !== -1) continue;
        comp[ni] = id;
        queue.push(ni);
      }
    }
    sizes.push(size);
  }
  if (!sizes.length) return 0;
  let best = 0;
  for (let k = 1; k < sizes.length; k++) if (sizes[k] > sizes[best]) best = k;
  for (let i = 0; i < w * h; i++) if (!walls[i] && comp[i] !== best) walls[i] = 1;
  return sizes[best];
}

// Connect every remaining floor cell to the border ring? Not needed: islands are pruned.
function degreeOf(walls, w, h, i) {
  const r = (i / w) | 0;
  const c = i % w;
  let d = 0;
  for (const [dr, dc] of DIRS) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr < 0 || nc < 0 || nr >= h || nc >= w) continue;
    if (!walls[nr * w + nc]) d += 1;
  }
  return d;
}

export const MOTIFS = [
  'open',
  'pillars',
  'spurs',
  'divider',
  'ring',
  'snake',
  'comb',
  'stair',
  'cross',
  'pinch',
  'chambers',
];

function applyPillars(walls, w, h, rng, scale) {
  const count = 3 + Math.round(scale * 4) + ri(rng, 0, 2);
  for (let k = 0; k < count * 3 && k < 90; k++) {
    const r = ri(rng, 2, h - 4);
    const c = ri(rng, 2, w - 4);
    if (rng() < 0.5) fill(walls, w, h, r, c, r, c);
    else if (rng() < 0.5) fill(walls, w, h, r, c, r, c + 1);
    else fill(walls, w, h, r, c, r + 1, c);
  }
}

function applySpurs(walls, w, h, rng, scale) {
  const count = 3 + Math.round(scale * 3);
  for (let k = 0; k < count; k++) {
    const len = ri(rng, 2, 3 + Math.round(scale * 2));
    const side = Math.floor(rng() * 4);
    if (side === 0) {
      const c = ri(rng, 2, w - 3);
      fill(walls, w, h, 1, c, len, c);
    } else if (side === 1) {
      const c = ri(rng, 2, w - 3);
      fill(walls, w, h, h - 1 - len, c, h - 2, c);
    } else if (side === 2) {
      const r = ri(rng, 2, h - 3);
      fill(walls, w, h, r, 1, r, len);
    } else {
      const r = ri(rng, 2, h - 3);
      fill(walls, w, h, r, w - 1 - len, r, w - 2);
    }
  }
}

function applyDivider(walls, w, h, rng, scale) {
  const vertical = rng() < 0.5;
  if (vertical) {
    const c = ri(rng, Math.floor(w / 2) - 1, Math.floor(w / 2) + 1);
    const gap = ri(rng, 1, h - 3);
    const gap2 = rng() < 0.45 ? ri(rng, 1, h - 3) : gap;
    for (let r = 1; r < h - 1; r++) {
      if (Math.abs(r - gap) <= 0 || Math.abs(r - gap2) <= 0) continue;
      walls[r * w + c] = 1;
    }
    if (scale > 0.4 && w > 9) {
      const c2 = c + (rng() < 0.5 ? -2 : 2);
      if (c2 > 1 && c2 < w - 2) {
        const gap3 = ri(rng, 1, h - 3);
        for (let r = 1; r < h - 1; r++) if (Math.abs(r - gap3) > 1) walls[r * w + c2] = 1;
      }
    }
  } else {
    const r = ri(rng, Math.floor(h / 2) - 1, Math.floor(h / 2) + 1);
    const gap = ri(rng, 1, w - 3);
    for (let c = 1; c < w - 1; c++) if (c !== gap) walls[r * w + c] = 1;
  }
}

function applyRing(walls, w, h, rng, scale) {
  const top = ri(rng, 2, 3);
  const left = ri(rng, 2, 3 + Math.round(scale));
  const bottom = h - 1 - ri(rng, 2, 3);
  const right = w - 1 - ri(rng, 2, 3 + Math.round(scale));
  if (right - left < 3 || bottom - top < 3) return;
  for (let c = left; c <= right; c++) {
    walls[top * w + c] = 1;
    walls[bottom * w + c] = 1;
  }
  for (let r = top; r <= bottom; r++) {
    walls[r * w + left] = 1;
    walls[r * w + right] = 1;
  }
  const gaps = [[top, ri(rng, left + 1, right - 1)], [bottom, ri(rng, left + 1, right - 1)]];
  for (const [r, c] of gaps) walls[r * w + c] = 0;
  if (scale > 0.55) {
    const c = ri(rng, left + 1, right - 1);
    walls[top * w + c] = 0;
  }
}

function applySnake(walls, w, h, rng, scale) {
  const spacing = 3 + (rng() < 0.4 ? 1 : 0);
  let fromTop = rng() < 0.5;
  for (let c = 2; c < w - 2; c += spacing) {
    if (fromTop) fill(walls, w, h, 1, c, h - 2 - ri(rng, 2, 3), c);
    else fill(walls, w, h, 1 + ri(rng, 2, 3), c, h - 2, c);
    fromTop = !fromTop;
  }
  if (scale > 0.5) {
    const r = ri(rng, 2, h - 3);
    fill(walls, w, h, r, 1, r, ri(rng, 2, 3));
  }
}

function applyComb(walls, w, h, rng, scale) {
  const horizontal = rng() < 0.5;
  if (horizontal) {
    const rows = [];
    for (let r = 2; r < h - 2; r += 2) rows.push(r);
    for (const r of rows) {
      const len = ri(rng, Math.floor(w / 3), Math.floor((2 * w) / 3));
      if (rng() < 0.5) fill(walls, w, h, r, 1, r, len);
      else fill(walls, w, h, r, w - 1 - len, r, w - 2);
    }
  } else {
    for (let c = 2; c < w - 2; c += 2) {
      const len = ri(rng, Math.floor(h / 3), Math.floor((2 * h) / 3));
      if (rng() < 0.5) fill(walls, w, h, 1, c, len, c);
      else fill(walls, w, h, h - 1 - len, c, h - 2, c);
    }
  }
}

function applyStair(walls, w, h, rng, scale) {
  const steps = 3 + Math.round(scale * 2);
  const horiz = rng() < 0.5;
  const startR = ri(rng, 2, Math.max(2, h - 4 - steps));
  const startC = ri(rng, 2, Math.max(2, w - 4 - steps));
  for (let k = 0; k < steps; k++) {
    if (horiz) fill(walls, w, h, startR + k, startC, startR + k, startC + k + 1);
    else fill(walls, w, h, startR, startC + k, startR + k + 1, startC + k);
  }
}

function applyCross(walls, w, h, rng, scale) {
  const midR = Math.floor(h / 2);
  const midC = Math.floor(w / 2);
  const arm = 1 + Math.round(scale * 2);
  fill(walls, w, h, midR - arm, midC, midR + arm, midC);
  fill(walls, w, h, midR, midC - arm, midR, midC + arm);
  const gapSide = Math.floor(rng() * 4);
  if (gapSide === 0) walls[(midR - arm) * w + midC] = 0;
  else if (gapSide === 1) walls[(midR + arm) * w + midC] = 0;
  else if (gapSide === 2) walls[midR * w + midC - arm] = 0;
  else walls[midR * w + midC + arm] = 0;
}

function applyPinch(walls, w, h, rng, scale) {
  const vertical = rng() < 0.5;
  if (vertical) {
    const c = ri(rng, 3, w - 4);
    const gap = ri(rng, 2, h - 3);
    fill(walls, w, h, 1, c, gap - 1, c);
    fill(walls, w, h, gap + 1, c, h - 2, c);
    if (scale > 0.5) fill(walls, w, h, gap, c - 2, gap, c - 2);
  } else {
    const r = ri(rng, 3, h - 4);
    const gap = ri(rng, 2, w - 3);
    fill(walls, w, h, r, 1, r, gap - 1);
    fill(walls, w, h, r, gap + 1, r, w - 2);
    if (scale > 0.5) fill(walls, w, h, r - 2, gap, r - 2, gap);
  }
}

function applyChambers(walls, w, h, rng, scale) {
  const x1 = ri(rng, Math.floor(w / 3), Math.floor(w / 3) + 1);
  const x2 = w - 1 - ri(rng, Math.floor(w / 3), Math.floor(w / 3) + 1);
  if (x2 - x1 < 3) return;
  const door1 = ri(rng, 2, h - 3);
  const door2 = ri(rng, 2, h - 3);
  for (let r = 1; r < h - 1; r++) {
    if (Math.abs(r - door1) > 0) walls[r * w + x1] = 1;
    if (Math.abs(r - door2) > 0) walls[r * w + x2] = 1;
  }
  if (scale > 0.45) {
    const gap = ri(rng, x1 + 1, x2 - 1);
    const r = ri(rng, 2, h - 3);
    for (let c = x1 + 1; c < x2; c++) if (c !== gap) walls[r * w + c] = 1;
  }
}

export function buildWalls(w, h, motif, rng, scale) {
  const walls = makeGrid(w, h);
  switch (motif) {
    case 'open':
      break;
    case 'pillars':
      applyPillars(walls, w, h, rng, scale);
      break;
    case 'spurs':
      applySpurs(walls, w, h, rng, scale);
      break;
    case 'divider':
      applyDivider(walls, w, h, rng, scale);
      break;
    case 'ring':
      applyRing(walls, w, h, rng, scale);
      break;
    case 'snake':
      applySnake(walls, w, h, rng, scale);
      break;
    case 'comb':
      applyComb(walls, w, h, rng, scale);
      break;
    case 'stair':
      applyStair(walls, w, h, rng, scale);
      break;
    case 'cross':
      applyCross(walls, w, h, rng, scale);
      break;
    case 'pinch':
      applyPinch(walls, w, h, rng, scale);
      break;
    case 'chambers':
      applyChambers(walls, w, h, rng, scale);
      break;
    default:
      throw new Error(`unknown motif ${motif}`);
  }
  // Sprinkle a few extra pillars so even the same motif never repeats exactly.
  const extras = ri(rng, 0, 1 + Math.round(scale * 2));
  for (let k = 0; k < extras; k++) {
    const r = ri(rng, 2, h - 3);
    const c = ri(rng, 2, w - 3);
    walls[r * w + c] = 1;
  }
  pruneComponents(walls, w, h);
  return walls;
}

// Add rocky clusters until the arena reaches the requested floor ratio. Keeps
// the level readable (open enough to manoeuvre) while cutting solver branching.
export function densify(walls, w, h, targetRatio, rng) {
  const interior = (w - 2) * (h - 2);
  const target = Math.floor(interior * targetRatio);
  const countFloor = () => {
    let n = 0;
    for (let i = 0; i < walls.length; i++) if (!walls[i]) n += 1;
    return n;
  };
  const connectedFloors = () => {
    let start = -1;
    for (let i = 0; i < walls.length; i++) if (!walls[i]) { start = i; break; }
    if (start < 0) return 0;
    const seen = new Uint8Array(walls.length);
    const queue = [start];
    seen[start] = 1;
    let n = 1;
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head];
      const r = (cur / w) | 0;
      const c = cur % w;
      for (const [dr, dc] of DIRS) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nc < 0 || nr >= h || nc >= w) continue;
        const ni = nr * w + nc;
        if (walls[ni] || seen[ni]) continue;
        seen[ni] = 1;
        n += 1;
        queue.push(ni);
      }
    }
    return n;
  };
  const wallBlob = (start) => {
    const seen = new Uint8Array(walls.length);
    const queue = [start];
    seen[start] = 1;
    let n = 1;
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head];
      const r = (cur / w) | 0;
      const c = cur % w;
      for (const [dr, dc] of DIRS) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nc < 0 || nr >= h || nc >= w) continue;
        const ni = nr * w + nc;
        if (!walls[ni] || seen[ni]) continue;
        seen[ni] = 1;
        n += 1;
        queue.push(ni);
      }
    }
    return n;
  };

  let floor = countFloor();
  let guard = 0;
  while (floor > target && guard++ < interior * 6) {
    const r = ri(rng, 2, h - 3);
    const c = ri(rng, 2, w - 3);
    if (walls[r * w + c]) continue;
    const cells = [r * w + c];
    if (rng() < 0.45) {
      const dr = rng() < 0.5 ? 1 : -1;
      const dc = rng() < 0.5 ? 1 : -1;
      if (rng() < 0.5 && r + dr > 1 && r + dr < h - 2) cells.push((r + dr) * w + c);
      else if (c + dc > 1 && c + dc < w - 2) cells.push(r * w + c + dc);
    }
    if (cells.some((i) => walls[i])) continue;
    for (const i of cells) walls[i] = 1;
    if (wallBlob(cells[0]) > 7 || connectedFloors() !== floor - cells.length) {
      for (const i of cells) walls[i] = 0;
      continue;
    }
    floor -= cells.length;
  }
  return floor / interior;
}

export function wallsToRows(walls, w, h) {  const rows = [];
  for (let r = 0; r < h; r++) {
    let line = '';
    for (let c = 0; c < w; c++) line += walls[r * w + c] ? '#' : ' ';
    rows.push(line);
  }
  return rows;
}

// Choose nest cells in recesses / corridor nooks. `strict` makes them deeper.
export function chooseGoals(walls, w, h, count, rng, opts = {}) {
  const level = { w, h, walls, goals: [], boxes: [], player: 0 };
  const nb = neighbors(level);
  const enterable = (i) => {
    for (let d = 0; d < 4; d++) {
      const prev = nb[i * 4 + OPP[d]];
      if (prev < 0) continue;
      if (nb[prev * 4 + OPP[d]] < 0) continue;
      return true;
    }
    return false;
  };
  const liveCache = new Map();
  const liveSizeOf = (i) => {
    const hit = liveCache.get(i);
    if (hit !== undefined) return hit;
    const probe = { w, h, walls, goals: [i], boxes: [], player: 0 };
    const live = liveCells(probe, nb);
    let n = 0;
    for (let k = 0; k < live.length; k++) n += live[k];
    liveCache.set(i, n);
    return n;
  };
  const cand = [];
  let floorTotal = 0;
  for (let i = 0; i < walls.length; i++) if (!walls[i]) floorTotal += 1;
  for (let r = 1; r < h - 1; r++) {
    for (let c = 1; c < w - 1; c++) {
      const i = r * w + c;
      if (walls[i]) continue;
      if (!enterable(i)) continue;
      const deg = degreeOf(walls, w, h, i);
      if (deg === 0) continue;
      let wallN = 0;
      for (const [dr, dc] of DIRS) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nc < 0 || nr >= h || nc >= w) continue;
        if (walls[nr * w + nc]) wallN += 1;
      }
      let score = wallN * 2 + (4 - Math.min(4, deg)) * 2;
      if (deg === 1) score += opts.strict ? 5 : -2;
      if (deg === 2) score += opts.strict ? 2 : 1;
      if (deg >= 3) score -= 1;
      // push the goals away from the exact border to keep the art readable
      score += Math.min(r - 1, h - 2 - r, c - 1, w - 2 - c) * 0.2;
      const liveN = liveSizeOf(i);
      const liveFloor = floorTotal * (opts.minLiveRatio || 0.36);
      if (liveN < Math.max(6, count * 3, liveFloor)) continue;
      score += Math.min(20, liveN * 0.6);
      cand.push({ i, r, c, deg, liveN, score: score + rng() * 1.5 });
    }
  }
  cand.sort((a, b) => b.score - a.score);
  const minDist = opts.minDist || 3;
  const goals = [];
  const chosen = new Set();
  const clean = (cell, pass) =>
    !chosen.has(cell.i) &&
    !goals.some((g) => Math.abs(g.r - cell.r) + Math.abs(g.c - cell.c) < pass) &&
    !goals.some((g) => Math.abs(g.r - cell.r) + Math.abs(g.c - cell.c) === 1);

  if (opts.cluster) {
    // Late-game dens: nests sit together in one roomy chamber while dragons are
    // dragged to the far side, which forces long hauls and entry-order puzzles.
    const plazas = cand.filter((cell) => cell.deg >= 3);
    const openness = (cell, radius) => {
      let n = 0;
      for (const other of cand) {
        if (Math.abs(other.r - cell.r) + Math.abs(other.c - cell.c) <= radius) n += 1;
      }
      return n;
    };
    const ranked = (plazas.length ? plazas : cand)
      .map((cell) => ({ cell, open: openness(cell, opts.clusterRadius || 4) }))
      .sort((a, b) => b.open - a.open);
    const anchor = pick(rng, ranked.slice(0, Math.max(1, Math.ceil(ranked.length * 0.2))).map((x) => x.cell));
    for (let radius = opts.clusterRadius || 4; radius <= 10 && goals.length < count; radius += 2) {
      const minDeg = count >= 3 ? 3 : 2;
      const pool = cand
        .filter((cell) => Math.abs(cell.r - anchor.r) + Math.abs(cell.c - anchor.c) <= radius)
        .filter((cell) => cell.deg >= minDeg)
        .sort((a, b) => b.score - a.score);
      for (const cell of pool) {
        if (goals.length >= count) break;
        if (clean(cell, 2)) {
          goals.push(cell);
          chosen.add(cell.i);
        }
      }
    }
  } else {
    for (const pass of [minDist, Math.max(2, minDist - 1), 1]) {
      for (const cell of cand) {
        if (goals.length >= count) break;
        if (clean(cell, pass)) {
          goals.push(cell);
          chosen.add(cell.i);
        }
      }
      if (goals.length >= count) break;
    }
  }
  if (goals.length < count) return null;

  // The whole nest set must leave enough box-live floor for the puzzle to breathe.
  const probe = { w, h, walls, goals: goals.map((g) => g.i), boxes: [], player: 0 };
  const live = liveCells(probe, nb);
  let liveCount = 0;
  let floors = 0;
  for (let i = 0; i < live.length; i++) {
    if (!walls[i]) floors += 1;
    if (live[i]) liveCount += 1;
  }
  if (liveCount < Math.max(count * 5, Math.floor(floors * 0.34))) return null;
  if (goals.some((g) => !live[g.i])) return null;
  if (floorTotal < count * 8) return null;
  return goals;
}

function boxSetHas(boxSet, i) {
  return boxSet.has(i);
}

function minMatching(cost, n) {
  const size = 1 << n;
  const dp = new Float64Array(size).fill(Infinity);
  dp[0] = 0;
  for (let mask = 0; mask < size; mask++) {
    if (dp[mask] === Infinity) continue;
    let k = 0;
    for (let m = mask; m; m &= m - 1) k++;
    if (k >= n) continue;
    for (let j = 0; j < n; j++) {
      if (mask & (1 << j)) continue;
      const nm = mask | (1 << j);
      const v = dp[mask] + cost[k][j];
      if (v < dp[nm]) dp[nm] = v;
    }
  }
  return dp[size - 1];
}

// Reverse-play: drag dragons out of their nests. Guarantees a forward solution.
// Stops once the push-matching lower bound reaches `targetPushes`, so the
// resulting level cannot be solved with fewer pushes than the tier demands.
export function reversePlay(walls, w, h, goals, rng, opts) {
  const targetPushes = Math.max(1, opts.targetPushes || 4);
  const maxPulls = opts.maxPulls || targetPushes * 4 + 16;
  const boxes = goals.map((g) => g.i);
  const goalSet = new Set(boxes);
  const level = { w, h, walls, goals: [...goalSet], boxes: boxes.slice(), player: 0 };
  const nb = neighbors(level);
  const live = liveCells(level, nb);

  // Start the explorer in the cell farthest from every nest.
  let player = -1;
  let best = -1;
  for (let i = 0; i < w * h; i++) {
    if (walls[i] || goalSet.has(i)) continue;
    let d = Infinity;
    for (const g of goalSet) {
      const gr = (g / w) | 0;
      const gc = g % w;
      const r = (i / w) | 0;
      const c = i % w;
      d = Math.min(d, Math.abs(gr - r) + Math.abs(gc - c));
    }
    if (d > best) {
      best = d;
      player = i;
    }
  }
  if (player < 0) return null;

  const boxList = boxes.slice();
  const boxSet = () => new Set(boxList);
  const goalDist = goals.map((g) => {
    const dist = new Int16Array(w * h).fill(-1);
    const queue = [g.i];
    dist[g.i] = 0;
    for (let head = 0; head < queue.length; head++) {
      const b = queue[head];
      for (let d = 0; d < 4; d++) {
        const prev = nb[b * 4 + OPP[d]];
        if (prev < 0) continue;
        if (nb[prev * 4 + OPP[d]] < 0) continue;
        if (dist[prev] !== -1) continue;
        dist[prev] = dist[b] + 1;
        queue.push(prev);
      }
    }
    return dist;
  });

  const potentialOf = (list) => {
    const n = list.length;
    const cost = [];
    for (let i = 0; i < n; i++) {
      const row = [];
      for (let j = 0; j < n; j++) {
        const d = goalDist[j][list[i]];
        row.push(d < 0 ? 999 : d);
      }
      cost.push(row);
    }
    return minMatching(cost, n);
  };

  let potential = potentialOf(boxList);
  let history = [];
  let pulls = 0;
  let lastGain = 0;
  while (potential < targetPushes) {
    if (pulls >= maxPulls) break;
    if (pulls - lastGain > (opts.stagnation || 40)) break;
    const bs = boxSet();
    const reach = new Set(reachable(level, nb, player, bs));
    const actions = [];
    for (let bi = 0; bi < boxList.length; bi++) {
      const b = boxList[bi];
      const br = (b / w) | 0;
      const bc = b % w;
      for (let d = 0; d < 4; d++) {
        const sr = br + DIRS[d][0];
        const sc = bc + DIRS[d][1];
        const tr = br + 2 * DIRS[d][0];
        const tc = bc + 2 * DIRS[d][1];
        if (sr <= 0 || sc <= 0 || sr >= h - 1 || sc >= w - 1) continue;
        if (tr <= 0 || tc <= 0 || tr >= h - 1 || tc >= w - 1) continue;
        const s = sr * w + sc;
        const t = tr * w + tc;
        if (walls[s] || walls[t] || bs.has(s) || bs.has(t)) continue;
        if (!live[s]) continue;
        if (!reach.has(s)) continue;
        if (goalSet.has(s)) continue; // never park a dragon back on a nest
        boxList[bi] = s;
        const next = potentialOf(boxList);
        boxList[bi] = b;
        const delta = next - potential;
        let score = delta * 6;
        if (delta > 0) score += 3;
        if (degreeOf(walls, w, h, s) === 1 && !opts.allowDeadEnd) score -= 2;
        // avoid shuffling the same dragon back and forth
        const last = history[history.length - 1];
        if (last && last.bi === bi && last.dir === d) score -= 8;
        if (history.slice(-4).some((h2) => h2.bi === bi && h2.dir === d)) score -= 3;
        if (history.length && last.bi === bi) score -= 1;
        score += rng() * (opts.noise || 1.2);
        actions.push({ bi, b, s, t, d, score, next });
      }
    }
    if (!actions.length) break;
    const positive = actions.filter((a) => a.next >= potential);
    const pool = positive.length ? positive : actions;
    pool.sort((a, b) => b.score - a.score);
    const act = pick(rng, pool.slice(0, 3));
    boxList[act.bi] = act.s;
    player = act.t;
    pulls += 1;
    if (act.next > potential) lastGain = pulls;
    potential = act.next;
    history.push({ bi: act.bi, dir: act.d });
    if (history.length > 8) history = history.slice(-8);
  }

  if (potential < targetPushes) return null;
  if (boxList.some((b) => goalSet.has(b))) return null;
  if (new Set(boxList).size !== boxList.length) return null;
  if (walls[player]) return null;
  if (boxList.some((b) => !live[b])) return null;
  return { boxes: boxList.slice(), player, pulls, potential };
}

// Render a candidate to the text format used by levels.js.
export function stateToGrid(walls, w, h, goals, boxes, player) {
  const goalSet = new Set(goals.map((g) => (typeof g === 'number' ? g : g.i)));
  const boxSet = new Set(boxes);
  const rows = [];
  for (let r = 0; r < h; r++) {
    let line = '';
    for (let c = 0; c < w; c++) {
      const i = r * w + c;
      if (walls[i]) line += '#';
      else if (i === player) line += goalSet.has(i) ? '+' : '@';
      else if (boxSet.has(i)) line += goalSet.has(i) ? '*' : '$';
      else line += goalSet.has(i) ? '.' : ' ';
    }
    rows.push(line);
  }
  return rows;
}

export function makeCandidate(w, h, motif, rng, opts) {
  const walls = buildWalls(w, h, motif, rng, opts.scale);
  if (opts.density) densify(walls, w, h, opts.density, rng);
  let floor = 0;
  for (let i = 0; i < walls.length; i++) if (!walls[i]) floor += 1;
  const ratio = floor / ((w - 2) * (h - 2));
  if (ratio < (opts.minFloorRatio || 0.45)) return null;
  if (ratio > 0.92) return null;
  const goals = chooseGoals(walls, w, h, opts.boxes, rng, {
    strict: opts.strict,
    minDist: opts.minDist || 3,
    cluster: opts.cluster,
    clusterRadius: opts.clusterRadius,
    minLiveRatio: opts.minLiveRatio,
  });
  if (!goals) return null;
  const state = reversePlay(walls, w, h, goals, rng, opts);
  if (!state) return null;
  const grid = stateToGrid(walls, w, h, goals, state.boxes, state.player);
  return { grid, walls, goals, boxes: state.boxes, player: state.player, pulls: state.pulls, potential: state.potential };
}
