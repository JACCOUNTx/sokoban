// Background music, synthesised with Web Audio so the app ships no audio assets
// (nothing to license, nothing to download, nothing to buffer). The loop is a
// gentle 4-bar pentatonic progression in A minor.
//
// Rules it follows: starts only after a user gesture (mobile autoplay policy),
// pauses when the tab/app is hidden, and ducks while a rewarded ad is showing.
window.DSAudio = (function () {
  const PREF_KEY = 'dragon-sokoban-audio-v1';
  const BPM = 92;
  const BEAT = 60 / BPM;
  const BAR = BEAT * 4;
  const MASTER_VOLUME = 0.13;
  const LOOKAHEAD_S = 0.9;

  const SEMITONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const hz = (note, octave) => {
    const name = note[0];
    const sharp = note[1] === '#' ? 1 : 0;
    return 440 * Math.pow(2, (SEMITONE[name] + sharp + (octave - 4) * 12 - 9) / 12);
  };

  // [bass, pad triad, melody eighths (null = rest)]
  const BARS = [
    { bass: ['A', 2], pad: [['A', 3], ['C', 4], ['E', 4]], melody: [['A', 4], ['C', 5], ['E', 5], ['C', 5], ['D', 5], ['C', 5], ['A', 4], null] },
    { bass: ['F', 2], pad: [['F', 3], ['A', 3], ['C', 4]], melody: [['A', 4], ['C', 5], ['F', 5], ['E', 5], ['C', 5], ['A', 4], ['C', 5], null] },
    { bass: ['C', 3], pad: [['C', 4], ['E', 4], ['G', 4]], melody: [['G', 4], ['C', 5], ['E', 5], ['G', 5], ['E', 5], ['D', 5], ['C', 5], null] },
    { bass: ['G', 2], pad: [['G', 3], ['B', 3], ['D', 4]], melody: [['B', 4], ['D', 5], ['G', 5], ['D', 5], ['B', 4], ['G', 4], ['A', 4], null] },
  ];

  let ctx = null;
  let master = null;
  let timer = null;
  let nextBarAt = 0;
  let barIndex = 0;
  let started = false;
  let enabled = readPref();
  let adHold = false;
  const listeners = new Set();

  function readPref() {
    try {
      const raw = localStorage.getItem(PREF_KEY);
      if (!raw) return true;
      const parsed = JSON.parse(raw);
      return parsed && parsed.music !== false;
    } catch (err) {
      return true;
    }
  }

  function writePref() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({ music: enabled }));
    } catch (err) {
      /* private mode: preference lasts for the session only */
    }
  }

  function emit() {
    for (const fn of listeners) {
      try {
        fn(enabled);
      } catch (err) {
        /* a broken listener must not stop audio */
      }
    }
  }

  function AudioCtor() {
    return window.AudioContext || window.webkitAudioContext || null;
  }

  function targetGain() {
    if (!enabled || adHold) return 0;
    return MASTER_VOLUME;
  }

  function ensureContext() {
    if (ctx) return ctx;
    const Ctor = AudioCtor();
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = 0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 5200;
      master.connect(filter);
      filter.connect(ctx.destination);
    } catch (err) {
      ctx = null;
      master = null;
    }
    return ctx;
  }

  function voice(freq, at, dur, type, peak, attack) {
    if (!ctx || !master) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const a = Math.max(0.01, attack);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + a);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }

  function scheduleBar(at) {
    const bar = BARS[barIndex % BARS.length];
    barIndex += 1;
    voice(hz(bar.bass[0], bar.bass[1]), at, BAR * 0.95, 'triangle', 0.16, 0.08);
    for (const [note, octave] of bar.pad) {
      voice(hz(note, octave), at, BAR * 0.98, 'triangle', 0.045, 0.35);
    }
    bar.melody.forEach((entry, i) => {
      if (!entry) return;
      const start = at + (i * BEAT) / 2;
      voice(hz(entry[0], entry[1]), start, BEAT * 1.6, 'sine', 0.09, 0.02);
    });
  }

  function tick() {
    if (!ctx || !started) return;
    while (nextBarAt < ctx.currentTime + LOOKAHEAD_S) {
      scheduleBar(nextBarAt);
      nextBarAt += BAR;
    }
  }

  function setGain(value) {
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
    master.gain.exponentialRampToValueAtTime(Math.max(0.0001, value), now + 0.5);
  }

  function startLoop() {
    if (started) return;
    if (!ensureContext()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    started = true;
    barIndex = 0;
    nextBarAt = ctx.currentTime + 0.1;
    timer = setInterval(tick, 200);
    tick();
    setGain(targetGain());
  }

  function stopLoop() {
    started = false;
    if (timer) clearInterval(timer);
    timer = null;
  }

  function startFromGesture() {
    if (!enabled || started) return;
    startLoop();
  }

  function setEnabled(next) {
    const value = !!next;
    if (value === enabled) {
      if (value) startLoop();
      return;
    }
    enabled = value;
    writePref();
    if (enabled) startLoop();
    setGain(targetGain());
    if (!enabled) {
      // 淡出後停止排程，避免靜音時仍在背景合成音符
      setTimeout(() => {
        if (!enabled) stopLoop();
      }, 700);
    }
    emit();
  }

  function toggle() {
    setEnabled(!enabled);
    return enabled;
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  // Rewarded ads and interstitials play their own audio: silence the loop, then
  // restore it without touching the user's preference.
  function duck() {
    adHold = true;
    setGain(0);
  }

  function unduck() {
    adHold = false;
    setGain(targetGain());
  }

  if (typeof document !== 'undefined' && document.addEventListener) {
    const kick = () => startFromGesture();
    document.addEventListener('pointerdown', kick, { passive: true });
    document.addEventListener('keydown', kick);
    document.addEventListener('touchstart', kick, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) ctx.suspend().catch(() => {});
      else if (started) ctx.resume().catch(() => {});
    });
  }

  return {
    get enabled() {
      return enabled;
    },
    get playing() {
      return started;
    },
    start: startFromGesture,
    setEnabled,
    toggle,
    onChange,
    duck,
    unduck,
  };
})();
