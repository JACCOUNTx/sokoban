// Remote level data so a shipped app can pick up new level sets without a store
// release. Only plain data crosses the wire (no code), which keeps this inside the
// Play / App Store update policies.
//
// Load order: src/levels.js (bundled baseline) -> this file -> src/game.js.
// The cached remote set is applied synchronously here, so game.js always sees a
// stable array. checkForUpdate() refreshes the cache for the next launch.
window.DSLevels = (function () {
  const cfg = (window.DS_CONFIG && window.DS_CONFIG.levels) || {};
  const CACHE_KEY = 'dragon-sokoban-levels-v1';
  const CHECK_KEY = 'dragon-sokoban-levels-checked';
  const MAX_LEVELS = 300;
  const MAX_SIDE = 40;
  const LEVEL_CHARS = /^[# .$*@+]*$/;
  const MOVE_CHARS = /^[UDLR]*$/;

  // FNV-1a over the parts that actually change gameplay. Used to detect a new set
  // and to invalidate per-level records that no longer refer to the same puzzle.
  function setIdOf(levels) {
    let h = 2166136261;
    const feed = (s) => {
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
    };
    feed(`n${levels.length};`);
    for (const lv of levels) {
      feed(`${lv.id}|${lv.tier}|${lv.boxes}|${lv.parMoves}|${lv.parPushes}|`);
      feed(lv.grid.join('/'));
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  // Per-level fingerprint: a saved star/best record is only valid while its
  // puzzle is unchanged, so adding levels at the end keeps existing progress.
  function signatureOf(lv) {
    let h = 2166136261;
    const feed = (s) => {
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
    };
    feed(`${lv.parMoves}|${lv.parPushes}|${lv.boxes}|`);
    feed(lv.grid.join('/'));
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  function normLevel(lv, index) {
    if (!lv || typeof lv !== 'object') return null;
    if (lv.id !== index + 1) return null;
    if (typeof lv.name !== 'string' || !lv.name || lv.name.length > 40) return null;

    const tier = Number(lv.tier);
    const boxes = Number(lv.boxes);
    const parMoves = Number(lv.parMoves);
    const parPushes = Number(lv.parPushes);
    if (!Number.isInteger(tier) || tier < 1 || tier > 40) return null;
    if (!Number.isInteger(boxes) || boxes < 1 || boxes > 8) return null;
    if (!Number.isInteger(parMoves) || parMoves < 1 || parMoves > 2000) return null;
    if (!Number.isInteger(parPushes) || parPushes < 1 || parPushes > 2000) return null;
    if (!Array.isArray(lv.grid) || lv.grid.length < 3 || lv.grid.length > MAX_SIDE) return null;

    const rows = [];
    let width = 0;
    let players = 0;
    let boxCount = 0;
    let goalCount = 0;
    for (const row of lv.grid) {
      if (typeof row !== 'string' || row.length > MAX_SIDE || !LEVEL_CHARS.test(row)) return null;
      width = Math.max(width, row.length);
      rows.push(row);
      for (const ch of row) {
        if (ch === '$' || ch === '*') boxCount += 1;
        if (ch === '.' || ch === '*' || ch === '+') goalCount += 1;
        if (ch === '@' || ch === '+') players += 1;
      }
    }
    if (width < 3 || players !== 1) return null;
    if (boxCount !== boxes || goalCount !== boxes) return null;
    // The renderer and move logic assume a sealed rectangular arena.
    for (const row of rows) {
      if (row.length !== width) return null;
      if (row[0] !== '#' || row[width - 1] !== '#') return null;
    }
    if (rows[0].split('').some((ch) => ch !== '#') || rows[rows.length - 1].split('').some((ch) => ch !== '#')) {
      return null;
    }

    const out = {
      id: lv.id,
      name: lv.name,
      tier,
      boxes,
      parMoves,
      parPushes,
      motif: typeof lv.motif === 'string' && lv.motif ? lv.motif.slice(0, 24) : 'remote',
      grid: rows,
    };
    // Optional tier display name so new tiers read correctly without an app update.
    if (typeof lv.tierName === 'string' && lv.tierName.trim()) out.tierName = lv.tierName.trim().slice(0, 12);
    if (typeof lv.solution === 'string' && lv.solution) {
      if (!MOVE_CHARS.test(lv.solution) || lv.solution.length !== parMoves) return null;
      out.solution = lv.solution;
    }
    return out;
  }

  function validate(payload) {
    if (!payload || typeof payload !== 'object') return null;
    const list = Array.isArray(payload.levels) ? payload.levels : null;
    if (!list || list.length < 5 || list.length > MAX_LEVELS) return null;
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const level = normLevel(list[i], i);
      if (!level) return null;
      out.push(level);
    }
    return out;
  }

  const store = (() => {
    try {
      if (typeof localStorage === 'undefined') return null;
      return localStorage;
    } catch (err) {
      return null;
    }
  })();

  function readCache() {
    if (!store) return null;
    try {
      const raw = store.getItem(CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      const levels = validate(parsed);
      if (!levels) return null;
      return { levels, setId: setIdOf(levels) };
    } catch (err) {
      return null;
    }
  }

  function writeCache(levels) {
    if (!store) return;
    try {
      store.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), levels }));
    } catch (err) {
      /* quota or private mode: keep running with the bundled set */
    }
  }

  const bundled = Array.isArray(window.DS_LEVELS) ? window.DS_LEVELS : [];
  let active = bundled;
  let source = 'bundled';
  const bundledId = bundled.length ? setIdOf(bundled) : '';
  let activeId = bundledId;

  const cached = readCache();
  if (cached && cached.setId !== bundledId) {
    active = cached.levels;
    activeId = cached.setId;
    source = 'cache';
    window.DS_LEVELS = cached.levels;
  }

  function fetchJson(url) {
    if (typeof fetch !== 'function') return Promise.reject(new Error('fetch unavailable'));
    const timeoutMs = Math.max(1500, Number(cfg.timeoutMs) || 6000);
    const hasAbort = typeof AbortController === 'function';
    const controller = hasAbort ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    const options = { cache: 'no-store', credentials: 'omit' };
    if (controller) options.signal = controller.signal;
    return fetch(url, options)
      .then((res) => {
        if (!res || !res.ok) throw new Error(`http ${res && res.status}`);
        return res.json();
      })
      .finally(() => {
        if (timer) clearTimeout(timer);
      });
  }

  let inFlight = null;
  function checkForUpdate() {
    if (inFlight) return inFlight;
    if (!cfg.url) return Promise.resolve({ updated: false, reason: 'disabled' });
    const minInterval = Number(cfg.minIntervalMs) || 0;
    if (minInterval && store) {
      try {
        const last = Number(store.getItem(CHECK_KEY)) || 0;
        if (Date.now() - last < minInterval) return Promise.resolve({ updated: false, reason: 'throttled' });
      } catch (err) {
        /* ignore */
      }
    }
    inFlight = fetchJson(cfg.url)
      .then((payload) => {
        if (store) {
          try {
            store.setItem(CHECK_KEY, String(Date.now()));
          } catch (err) {
            /* ignore */
          }
        }
        const levels = validate(payload);
        if (!levels) return { updated: false, reason: 'invalid' };
        const id = setIdOf(levels);
        if (id === activeId) return { updated: false, reason: 'current' };
        writeCache(levels);
        return { updated: true, setId: id, levels: levels.length };
      })
      .catch((err) => ({ updated: false, reason: 'network', error: String(err && err.message ? err.message : err) }))
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  }

  return {
    list: () => active,
    get activeSetId() {
      return activeId;
    },
    get source() {
      return source;
    },
    setIdOf,
    signatureOf,
    validate,
    checkForUpdate,
  };
})();
