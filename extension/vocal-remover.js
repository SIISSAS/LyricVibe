/* LyricVibe vocal reducer — real-time, runs in the music tab.
   Turns the lead vocal down (direct mode: mid/side filters, no delay) or
   removes a chosen part of it (spectral mode) while trying to keep the
   backing track: STFT center-channel extraction. For every frequency bin it
   measures how much the left and right channels agree (same level, same
   phase = mixed to the center, which is where lead vocals live) and removes
   that centered part, only inside the vocal band (bass, kick and the very
   top are left alone).
   Limits: it cannot tell a centered voice from other centered instruments
   (snare, centered synths), mono recordings lose everything centered, and
   backing vocals panned wide stay. DRM audio (Spotify) cannot be processed.
   Audio keeps playing from this computer's own output; only the routing
   inside the tab changes. */
(function (root) {
  'use strict';
  if (root.LyricVibeVocals) return; // already loaded in this tab

  const N = 2048;          // FFT size (~43 ms at 48 kHz)
  const H = N / 4;         // hop (75 % overlap)
  const BUFFER = 2048;     // ScriptProcessor block
  const RING = 1 << 15;

  /* ── radix-2 FFT (in place) ── */
  const bitrev = new Uint32Array(N);
  for (let i = 0, bits = Math.log2(N); i < N; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    bitrev[i] = r;
  }
  const cosT = new Float64Array(N / 2);
  const sinT = new Float64Array(N / 2);
  for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / N); sinT[i] = Math.sin(2 * Math.PI * i / N); }

  function fft(re, im, inverse) {
    for (let i = 0; i < N; i++) {
      const j = bitrev[i];
      if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1;
      const step = N / size;
      for (let start = 0; start < N; start += size) {
        for (let k = 0; k < half; k++) {
          const c = cosT[k * step];
          const s = inverse ? sinT[k * step] : -sinT[k * step];
          const a = start + k;
          const b = a + half;
          const tr = re[b] * c - im[b] * s;
          const ti = re[b] * s + im[b] * c;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
    if (inverse) for (let i = 0; i < N; i++) { re[i] /= N; im[i] /= N; }
  }

  const win = new Float64Array(N); // sqrt-Hann analysis + synthesis
  for (let i = 0; i < N; i++) win[i] = Math.sqrt(0.5 * (1 - Math.cos(2 * Math.PI * i / N)));
  const OLA_GAIN = 0.5;            // Hann summed at 75 % overlap = 2

  function createProcessor(ctx) {
    const sr = ctx.sampleRate;
    /* Per-bin weight, aimed at the voice only: bass and kick (< 150 Hz) are
       left alone, the voice band (250 Hz – 5 kHz) gets full removal, and
       cymbals / air above 8 kHz are mostly kept. */
    const band = new Float64Array(N / 2 + 1);
    for (let k = 0; k <= N / 2; k++) {
      const f = k * sr / N;
      let w;
      if (f < 150) w = 0;
      else if (f < 250) w = (f - 150) / 100;
      else if (f < 5000) w = 1;
      else if (f < 8000) w = 1 - 0.7 * (f - 5000) / 3000;
      else w = 0.3 - 0.15 * Math.min(1, (f - 8000) / 8000);
      band[k] = w;
    }
    const prevMag = new Float64Array(N / 2 + 1);   // for drum-hit detection
    const prevGain = new Float64Array(N / 2 + 1);  // time smoothing of the removal

    const inL = new Float32Array(RING), inR = new Float32Array(RING);
    const outL = new Float32Array(RING), outR = new Float32Array(RING);
    let inW = 0, sinceHop = 0, outW = 0, outR_ = 0, outAvail = 0;
    const accL = new Float64Array(N), accR = new Float64Array(N);
    const reL = new Float64Array(N), imL = new Float64Array(N);
    const reR = new Float64Array(N), imR = new Float64Array(N);
    const node = ctx.createScriptProcessor(BUFFER, 2, 2);
    node.amount = 0;

    function processHop() {
      const amount = node.amount;
      const start = (inW - N + RING) & (RING - 1);
      for (let i = 0; i < N; i++) {
        const idx = (start + i) & (RING - 1);
        reL[i] = inL[idx] * win[i]; imL[i] = 0;
        reR[i] = inR[idx] * win[i]; imR[i] = 0;
      }
      fft(reL, imL, false);
      fft(reR, imR, false);
      /* Drum hits (snare, kick click) are sudden broadband jumps of the
         centered energy; the voice changes smoothly. When this frame is much
         louder than the last one across many bins, remove less, so the drums
         keep their punch. */
      let up = 0, counted = 0;
      for (let k = 4; k <= N / 2; k += 2) {
        const m = Math.hypot(reL[k] + reR[k], imL[k] + imR[k]);
        if (m > 1e-6) { counted++; if (m > prevMag[k] * 2.2) up++; }
      }
      const transient = counted > 0 && up / counted > 0.35;
      for (let k = 0; k <= N / 2; k++) {
        const mk = Math.hypot(reL[k] + reR[k], imL[k] + imR[k]);
        prevMag[k] = 0.6 * prevMag[k] + 0.4 * mk;
      }
      for (let k = 0; k <= N / 2; k++) {
        const w = band[k] * amount;
        if (w <= 0) { prevGain[k] *= 0.5; continue; }
        const lr = reL[k], li = imL[k], rr = reR[k], ri = imR[k];
        const pl = lr * lr + li * li, pr = rr * rr + ri * ri;
        const denom = pl + pr;
        if (denom < 1e-12) continue;
        // similarity: 1 when L and R are equal (centered), 0 when unrelated/opposite
        let sim = 2 * (lr * rr + li * ri) / denom;
        if (sim < 0) sim = 0;
        sim = sim * sim * sim; // sharpen: only clearly-centered energy
        let target = w * sim * (transient ? 0.35 : 1);
        // smooth over time: fewer "watery" artifacts on sustained notes
        const g = prevGain[k] = 0.55 * prevGain[k] + 0.45 * target;
        if (g <= 1e-4) continue;
        const cr = 0.5 * (lr + rr) * g, ci = 0.5 * (li + ri) * g;
        reL[k] = lr - cr; imL[k] = li - ci;
        reR[k] = rr - cr; imR[k] = ri - ci;
        if (k > 0 && k < N / 2) { // keep the spectrum Hermitian (real output)
          const m = N - k;
          reL[m] = reL[k]; imL[m] = -imL[k];
          reR[m] = reR[k]; imR[m] = -imR[k];
        }
      }
      fft(reL, imL, true);
      fft(reR, imR, true);
      for (let i = 0; i < N; i++) {
        accL[i] += reL[i] * win[i] * OLA_GAIN;
        accR[i] += reR[i] * win[i] * OLA_GAIN;
      }
      for (let i = 0; i < H; i++) {
        outL[outW] = accL[i]; outR[outW] = accR[i];
        outW = (outW + 1) & (RING - 1);
      }
      outAvail += H;
      accL.copyWithin(0, H); accR.copyWithin(0, H);
      accL.fill(0, N - H); accR.fill(0, N - H);
    }

    node.onaudioprocess = (e) => {
      const a = e.inputBuffer.getChannelData(0);
      const b = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : a;
      const oa = e.outputBuffer.getChannelData(0);
      const ob = e.outputBuffer.getChannelData(1);
      for (let i = 0; i < a.length; i++) {
        inL[inW] = a[i]; inR[inW] = b[i];
        inW = (inW + 1) & (RING - 1);
        if (++sinceHop === H) { sinceHop = 0; processHop(); }
      }
      for (let i = 0; i < oa.length; i++) {
        if (outAvail > 0) {
          oa[i] = outL[outR_]; ob[i] = outR[outR_];
          outR_ = (outR_ + 1) & (RING - 1);
          outAvail--;
        } else { oa[i] = 0; ob[i] = 0; }
      }
    };
    node.latencyMs = ((N + BUFFER) / sr) * 1000;
    return node;
  }

  /* ── Graph: media → (processor | direct) → speakers ── */
  /* ── Direct mode: mid/side split, the voice band of the middle is turned
     down with two shelving filters. No FFT, no added delay, no "watery"
     sound; the cost is that everything centered in the voice band (snare,
     centered keys) goes down by the same amount. ── */
  function createDirect(ctx) {
    const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    // mono sources are up-mixed to both sides before splitting
    const input = g(1);
    input.channelCount = 2; input.channelCountMode = 'explicit'; input.channelInterpretation = 'speakers';
    const split = ctx.createChannelSplitter(2);
    input.connect(split);
    const midL = g(0.5), midR = g(0.5), sideL = g(0.5), sideR = g(-0.5);
    const mid = g(1), side = g(1), sideNeg = g(-1);
    const low = ctx.createBiquadFilter(); low.type = 'highshelf'; low.frequency.value = 220; low.gain.value = 0;
    const high = ctx.createBiquadFilter(); high.type = 'highshelf'; high.frequency.value = 5500; high.gain.value = 0;
    const merge = ctx.createChannelMerger(2);
    split.connect(midL, 0); split.connect(sideL, 0);
    split.connect(midR, 1); split.connect(sideR, 1);
    midL.connect(mid); midR.connect(mid); sideL.connect(side); sideR.connect(side);
    mid.connect(low); low.connect(high);
    high.connect(merge, 0, 0); high.connect(merge, 0, 1);
    side.connect(merge, 0, 0); side.connect(sideNeg); sideNeg.connect(merge, 0, 1);
    return {
      input,
      output: merge,
      latencyMs: 0,
      setDb(db) {
        const t = ctx.currentTime;
        low.gain.setTargetAtTime(-db, t, 0.03);          // whole voice band down
        high.gain.setTargetAtTime(db * 0.85, t, 0.03);   // cymbals / air mostly back
      }
    };
  }

  const graph = { ctx: null, source: null, media: null, proc: null, direct: null, mode: 'direct', amount: 0, active: false, an: null, master: null, normalize: true };

  /* ── Level matcher: everything that reaches the speakers goes through
     master.input → automatic gain → limiter. Two meters run all the time on
     a copy of the signal: the original song and the song with the voice
     turned down (KARAOKE's level, measured even while MUSIC plays). Each is
     roughly K-weighted and averaged over ~3 s, silence ignored. So at the
     MUSIC ↔ KARAOKE switch the right gain is already known and applied at
     once: both come out at the same level, without a jump. The limiter
     keeps boosted peaks from clipping. ── */
  const NORM_TARGET_DB = -19;   // weighted RMS, about -16 LUFS
  const NORM_MAX_UP = 12, NORM_MAX_DOWN = -10;
  const KAR_MAX_EXTRA = 2;      // dB KARAOKE may be raised above MUSIC's gain
  function createMaster(ctx) {
    const input = ctx.createGain();
    const makeup = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -2; limiter.knee.value = 2; limiter.ratio.value = 20;
    limiter.attack.value = 0.002; limiter.release.value = 0.12;
    input.connect(makeup); makeup.connect(limiter); limiter.connect(ctx.destination);
    const weighted = (src) => {
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 60; hp.Q.value = 0.5;
      const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 1500; shelf.gain.value = 4;
      const a = ctx.createAnalyser(); a.fftSize = 4096; a.smoothingTimeConstant = 0;
      src.connect(hp); hp.connect(shelf); shelf.connect(a);
      return a;
    };
    const tap = ctx.createGain();                   // the original song (fed from the source)
    const meterOrig = weighted(tap);
    const shadow = createDirect(ctx);               // KARAOKE's sound, for measuring only
    tap.connect(shadow.input);
    const meterKar = weighted(shadow.output);
    const out = ctx.createAnalyser(); out.fftSize = 4096; out.smoothingTimeConstant = 0;
    limiter.connect(out);
    const buf = new Float32Array(4096);
    const rms = (a) => { a.getFloatTimeDomainData(buf); let x = 0; for (let i = 0; i < buf.length; i++) x += buf[i] * buf[i]; return 10 * Math.log10(x / buf.length + 1e-12); };
    const m = { input, tap, shadow, makeup, limiter, pOrig: 0, pKar: 0, gainDb: 0, snapUntil: 0, timer: 0, inDb: -100, outDb: -100, karDb: 0 };
    const avg = (p, db) => { const v = Math.pow(10, db / 10); return p ? p + (v - p) * 0.035 : v; };   // ~3 s
    m.tick = () => {
      if (ctx.state !== 'running') return;
      const dbO = rms(meterOrig), dbK = rms(meterKar);
      m.outDb = rms(out);
      if (dbO > -50) { m.pOrig = avg(m.pOrig, dbO); m.pKar = avg(m.pKar, dbK); }   // silence / fades: keep
      const karaoke = graph.amount > 0;
      const p = karaoke ? m.pKar : m.pOrig;
      m.inDb = 10 * Math.log10(p + 1e-12);
      const snap = performance.now() < m.snapUntil;
      if (m.debug === undefined) { try { m.debug = root.localStorage && root.localStorage.getItem('lvxDebugLevel') === '1'; } catch (_) { m.debug = false; } }
      if (m.debug && root.document) root.document.documentElement.setAttribute('data-lvx-level', `${m.inDb.toFixed(1)} ${m.gainDb.toFixed(1)} ${m.outDb.toFixed(1)}`);
      if (!graph.normalize) { if (m.gainDb !== 0) { m.gainDb = 0; makeup.gain.setTargetAtTime(1, ctx.currentTime, 0.3); } return; }
      if (!p) return;
      const clamp = (g) => Math.max(NORM_MAX_DOWN, Math.min(NORM_MAX_UP, g));
      const gOrig = clamp(NORM_TARGET_DB - 10 * Math.log10(m.pOrig + 1e-12));
      // KARAOKE: even out the song, but give back at most KAR_MAX_EXTRA dB of
      // what the voice cut took away; more than that turns the voice back up.
      m.gainDb = karaoke ? Math.min(clamp(NORM_TARGET_DB - m.inDb), gOrig + KAR_MAX_EXTRA) : gOrig;
      makeup.gain.setTargetAtTime(Math.pow(10, m.gainDb / 20), ctx.currentTime, snap ? 0.03 : 1.2);
    };
    m.setKaraokeDb = (db) => { if (db > 0 && Math.abs(db - m.karDb) > 0.1) { m.karDb = db; shadow.setDb(db); m.pKar = 0; } };
    m.timer = setInterval(m.tick, 100);
    return m;
  }
  function out() {
    if (!graph.master) { graph.master = createMaster(graph.ctx); if (graph.karaokeDb > 0) graph.master.setKaraokeDb(graph.karaokeDb); }
    return graph.master.input;
  }

  /* ── Listening tap for the voice follower: reads the ORIGINAL signal (before
     any voice reduction) without changing what is heard. Three levels:
     centre in the voice band, sides in the voice band, centre full band. ── */
  function createAnalysis(ctx) {
    const g = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
    const input = g(1);
    input.channelCount = 2; input.channelCountMode = 'explicit'; input.channelInterpretation = 'speakers';
    const split = ctx.createChannelSplitter(2);
    input.connect(split);
    const mid = g(1), side = g(1), mL = g(0.5), mR = g(0.5), sL = g(0.5), sR = g(-0.5);
    split.connect(mL, 0); split.connect(sL, 0); split.connect(mR, 1); split.connect(sR, 1);
    mL.connect(mid); mR.connect(mid); sL.connect(side); sR.connect(side);
    const band = (src) => {
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 280; hp.Q.value = 0.7;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3400; lp.Q.value = 0.7;
      src.connect(hp); hp.connect(lp);
      return lp;
    };
    const mk = (src) => { const a = ctx.createAnalyser(); a.fftSize = 2048; a.smoothingTimeConstant = 0; src.connect(a); return a; };
    const aMidBand = mk(band(mid)), aSideBand = mk(band(side)), aMidFull = mk(mid);
    const buf = new Float32Array(2048);
    const rmsDb = (a) => {
      a.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      return 10 * Math.log10(sum / buf.length + 1e-12);
    };
    return { input, levels: () => ({ midBand: rmsDb(aMidBand), sideBand: rmsDb(aSideBand), midFull: rmsDb(aMidFull) }) };
  }
  function connectAnalysis() {
    if (!graph.source || !graph.ctx) return;
    if (!graph.an) graph.an = createAnalysis(graph.ctx);
    try { graph.source.connect(graph.an.input); } catch (_) {}
  }
  const amountToDb = (a) => (a > 0 ? -20 * Math.log10(Math.max(1e-3, 1 - a)) : 0);

  async function ensureContext() {
    if (!graph.ctx) graph.ctx = new (root.AudioContext || root.webkitAudioContext)({ latencyHint: 'playback' });
    if (graph.ctx.state !== 'running') await graph.ctx.resume();
    return graph.ctx.state === 'running';
  }

  function route() {
    if (!graph.source) return;
    try { graph.source.disconnect(); } catch (_) {}
    try { graph.proc && graph.proc.disconnect(); } catch (_) {}
    try { graph.direct && graph.direct.output.disconnect(); } catch (_) {}
    if (graph.amount > 0 && graph.mode === 'direct') {
      if (!graph.direct) graph.direct = createDirect(graph.ctx);
      graph.direct.setDb(amountToDb(graph.amount));
      graph.source.connect(graph.direct.input);
      graph.direct.output.connect(out());
      graph.active = true;
    } else if (graph.amount > 0) {
      if (!graph.proc) graph.proc = createProcessor(graph.ctx);
      graph.proc.amount = graph.amount;
      graph.source.connect(graph.proc);
      graph.proc.connect(out());
      graph.active = true;
    } else {
      graph.source.connect(out());
      graph.active = false;
    }
    if (graph.an) { try { graph.source.connect(graph.an.input); } catch (_) {} }
    if (graph.master) {
      try { graph.source.connect(graph.master.tap); } catch (_) {}
      if (graph.amount > 0) graph.master.setKaraokeDb(amountToDb(graph.amount));
    }
  }

  /** Must be called from a user gesture the first time (autoplay policy). */
  async function attach(media) {
    if (!media) return false;
    if (graph.media === media && graph.source) return true;
    if (!(await ensureContext())) return false;
    // A media element can be wired to Web Audio only once; keep its node.
    if (!media.__lvxSource) media.__lvxSource = graph.ctx.createMediaElementSource(media);
    if (graph.source && graph.source !== media.__lvxSource) { try { graph.source.disconnect(); } catch (_) {} }
    graph.source = media.__lvxSource;
    graph.media = media;
    route();
    return true;
  }

  async function setAmount(amount, media) {
    const before = graph.amount;
    graph.amount = Math.max(0, Math.min(1, Number(amount) || 0));
    if (graph.amount > 0 || graph.source) {
      const ok = await attach(media || graph.media);
      if (!ok) return false;
    }
    if (graph.proc) graph.proc.amount = graph.amount;
    route();
    // MUSIC ↔ KARAOKE: the other level is already measured, switch the gain with it
    if (graph.master && (before > 0) !== (graph.amount > 0)) { graph.master.snapUntil = performance.now() + 300; graph.master.tick(); }
    return true;
  }

  /** 'direct' (filters, no delay) or 'spectral' (FFT, more selective, ~90 ms). */
  function setMode(mode) {
    graph.mode = mode === 'spectral' ? 'spectral' : 'direct';
    route();
    return graph.mode;
  }

  root.LyricVibeVocals = {
    setAmount,
    /** Same level for MUSIC and KARAOKE (on by default). Attaches if needed. */
    async setNormalize(on, media) {
      graph.normalize = Boolean(on);
      if (graph.normalize && !graph.source && media) await attach(media);
      if (graph.master) graph.master.tick();
      return Boolean(graph.source);
    },
    get normalize() { return graph.normalize; },
    /** The KARAOKE voice level in dB, also while MUSIC plays (the level matcher measures it ahead). */
    setKaraokeLevel(db) { graph.karaokeDb = Number(db) || 0; if (graph.master && graph.karaokeDb > 0) graph.master.setKaraokeDb(graph.karaokeDb); },
    /** Level matcher state, for the log: input loudness, gain, output level (dB). */
    levelInfo() { const m = graph.master; return m ? { inDb: Math.round(m.inDb), gainDb: Math.round(m.gainDb * 10) / 10, outDb: Math.round(m.outDb) } : null; },
    setMode,
    attach,
    /** Start the listening tap (attaches to the media if needed). */
    async listen(media) {
      if (!(await attach(media || graph.media))) return false;
      connectAnalysis();
      return true;
    },
    /** Voice-band levels in dB of the original signal, or null if not listening. */
    voiceLevels() { return graph.an && graph.ctx && graph.ctx.state === 'running' ? graph.an.levels() : null; },
    get mode() { return graph.mode; },
    get amount() { return graph.amount; },
    get media() { return graph.media; },
    /** Extra delay the processed audio has, so lyrics can wait for it. */
    get latencyMs() { return graph.active && graph.mode === 'spectral' && graph.proc ? graph.proc.latencyMs : 0; }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
