// Shared Sokoban analysis used by the level generator and verifier.
// - push-optimal BFS (fast floor for puzzle density)
// - exact move-optimal A* (state = box layout + player cell)
// - dead-square / reverse-pull reachability checks

export const DIRS = [
  [-1, 0, 'U'],
  [1, 0, 'D'],
  [0, -1, 'L'],
  [0, 1, 'R'],
];
export const OPP = [1, 0, 3, 2];

export function parseGrid(grid) {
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
  goals.sort((a, b) => a - b);
  boxes.sort((a, b) => a - b);
  return { w, h, walls, goals, boxes, player };
}

export function neighbors(level) {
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

// Cells a box can still be pulled back to a goal from. Anything outside is a dead square.
export function liveCells(level, nb) {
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

// Reverse push distance from every cell to a specific goal (in pushes).
export function pushDistanceTo(level, nb, goal) {
  const dist = new Int16Array(level.w * level.h).fill(-1);
  const queue = [goal];
  dist[goal] = 0;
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
}

export function reachable(level, nb, player, boxSet) {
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

export function makeHeuristic(level, nb) {
  const goalDist = level.goals.map((g) => pushDistanceTo(level, nb, g));
  const cache = new Map();
  return function heuristic(boxes) {
    const key = boxes.join(',');
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const n = boxes.length;
    const cost = [];
    for (let i = 0; i < n; i++) {
      const row = [];
      for (let j = 0; j < n; j++) {
        const d = goalDist[j][boxes[i]];
        row.push(d < 0 ? 999 : d);
      }
      cost.push(row);
    }
    const value = minMatching(cost, n);
    cache.set(key, value);
    return value;
  };
}

class Heap {
  constructor() {
    this.v = [];
  }
  get size() {
    return this.v.length;
  }
  push(f, node) {
    const a = this.v;
    a.push({ f, node });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.v;
    const top = a[0].node;
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let best = i;
        if (l < a.length && a[l].f < a[best].f) best = l;
        if (r < a.length && a[r].f < a[best].f) best = r;
        if (best === i) break;
        [a[best], a[i]] = [a[i], a[best]];
        i = best;
      }
    }
    return top;
  }
}

export function bfsWalk(level, nb, from, to, boxSet) {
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

export function replay(level, nb, moves) {
  let player = level.player;
  const boxSet = new Set(level.boxes);
  for (const ch of moves) {
    const d = DIRS.findIndex((x) => x[2] === ch);
    if (d < 0) return false;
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
  const goals = new Set(level.goals);
  return [...boxSet].every((b) => goals.has(b)) && boxSet.size === level.goals.length;
}

export function makeContext(grid) {
  const level = parseGrid(grid);
  const nb = neighbors(level);
  const live = liveCells(level, nb);
  const goalSet = new Set(level.goals);
  return { level, nb, live, goalSet };
}

// Exact minimum pushes. Returns reconstructed move string and push count.
export function solvePushOptimal(ctx, maxNodes = 4_000_000) {
  const { level, nb, live, goalSet } = ctx;
  if (level.boxes.some((b) => !live[b])) return { solved: false, reason: 'dead-start' };
  if (level.boxes.every((b) => goalSet.has(b))) return { solved: true, pushes: 0, moves: 0, path: '', nodes: 1 };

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

// Exact minimum moves via A* over (box layout, player cell).
export function solveMoveOptimal(ctx, options = {}) {
  const { level, nb, live, goalSet } = ctx;
  const maxNodes = options.maxNodes || 2_000_000;
  const heuristic = options.heuristic || makeHeuristic(level, nb);
  if (level.boxes.some((b) => !live[b])) return { solved: false, reason: 'dead-start' };
  if (level.boxes.every((b) => goalSet.has(b))) {
    return { solved: true, pushes: 0, moves: 0, path: '', nodes: 1 };
  }

  const startKey = `${level.player}|${level.boxes.join(',')}`;
  const best = new Map([[startKey, 0]]);
  const parent = new Map();
  const heap = new Heap();
  heap.push(heuristic(level.boxes), { boxes: level.boxes.slice(), player: level.player, g: 0, pushes: 0, key: startKey });
  let nodes = 0;

  while (heap.size) {
    const st = heap.pop();
    if (best.get(st.key) !== st.g) continue;
    nodes += 1;
    if (nodes > maxNodes) return { solved: false, reason: 'node-cap', nodes };
    const boxSet = new Set(st.boxes);
    const dist = new Int16Array(level.w * level.h).fill(-1);
    const queue = new Int32Array(level.w * level.h);
    let head = 0;
    let tail = 0;
    dist[st.player] = 0;
    queue[tail++] = st.player;
    while (head < tail) {
      const cur = queue[head++];
      for (let d = 0; d < 4; d++) {
        const n = nb[cur * 4 + d];
        if (n < 0 || dist[n] !== -1 || boxSet.has(n)) continue;
        dist[n] = dist[cur] + 1;
        queue[tail++] = n;
      }
    }
    for (const b of st.boxes) {
      for (let d = 0; d < 4; d++) {
        const stand = nb[b * 4 + OPP[d]];
        if (stand < 0 || dist[stand] < 0) continue;
        const dest = nb[b * 4 + d];
        if (dest < 0 || boxSet.has(dest) || !live[dest]) continue;
        const boxes = st.boxes.filter((x) => x !== b).concat([dest]).sort((a, x) => a - x);
        const ng = st.g + dist[stand] + 1;
        const nKey = `${b}|${boxes.join(',')}`;
        const prev = best.get(nKey);
        if (prev !== undefined && prev <= ng) continue;
        best.set(nKey, ng);
        parent.set(nKey, { from: st.key, box: b, dest, stand, dir: d });
        if (boxes.every((x) => goalSet.has(x))) {
          const steps = [];
          let cur = nKey;
          while (cur) {
            const rec = parent.get(cur);
            if (!rec) break;
            steps.push(rec);
            cur = rec.from;
          }
          steps.reverse();
          let player = level.player;
          let curBoxes = level.boxes.slice();
          let moveStr = '';
          for (const s of steps) {
            const walk = bfsWalk(level, nb, player, s.stand, new Set(curBoxes));
            if (walk === null) return { solved: false, reason: 'walk-fail' };
            moveStr += walk + DIRS[s.dir][2];
            curBoxes = curBoxes.filter((x) => x !== s.box).concat([s.dest]).sort((a, x) => a - x);
            player = s.box;
          }
          return { solved: true, moves: ng, pushes: steps.length, path: moveStr, nodes };
        }
        heap.push(ng + heuristic(boxes), { boxes, player: b, g: ng, pushes: st.pushes + 1, key: nKey });
      }
    }
  }
  return { solved: false, reason: 'exhausted', nodes };
}

export function renderGrid(level, boxes, player) {
  const boxSet = new Set(boxes);
  const goalSet = new Set(level.goals);
  const rows = [];
  for (let r = 0; r < level.h; r++) {
    let line = '';
    for (let c = 0; c < level.w; c++) {
      const i = r * level.w + c;
      if (level.walls[i]) line += '#';
      else if (i === player) line += goalSet.has(i) ? '+' : '@';
      else if (boxSet.has(i)) line += goalSet.has(i) ? '*' : '$';
      else line += goalSet.has(i) ? '.' : ' ';
    }
    rows.push(line);
  }
  return rows;
}
