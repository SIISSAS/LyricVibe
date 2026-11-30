/* LyricVibe vocal reducer — real-time, runs in the music tab.
   Removes a chosen percentage of the lead vocal while trying to keep the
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
    // Per-bin weight: 0 under ~90 Hz (bass/kick), full 180 Hz – 9 kHz, easing to 0.4 at 16 kHz
    const band = new Float64Array(N / 2 + 1);
    for (let k = 0; k <= N / 2; k++) {
      const f = k * sr / N;
      let w;
      if (f < 90) w = 0;
      else if (f < 180) w = (f - 90) / 90;
      else if (f < 9000) w = 1;
      else if (f < 16000) w = 1 - 0.6 * (f - 9000) / 7000;
      else w = 0.4;
      band[k] = w;
    }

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
      for (let k = 0; k <= N / 2; k++) {
        const w = band[k] * amount;
        if (w <= 0) continue;
        const lr = reL[k], li = imL[k], rr = reR[k], ri = imR[k];
        const pl = lr * lr + li * li, pr = rr * rr + ri * ri;
        const denom = pl + pr;
        if (denom < 1e-12) continue;
        // similarity: 1 when L and R are equal (centered), 0 when unrelated/opposite
        let sim = 2 * (lr * rr + li * ri) / denom;
        if (sim <= 0) continue;
        sim = sim * sim * sim; // sharpen: only clearly-centered energy
        const g = w * sim;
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
  const graph = { ctx: null, source: null, media: null, proc: null, amount: 0, active: false };

  async function ensureContext() {
    if (!graph.ctx) graph.ctx = new (root.AudioContext || root.webkitAudioContext)({ latencyHint: 'playback' });
    if (graph.ctx.state !== 'running') await graph.ctx.resume();
    return graph.ctx.state === 'running';
  }

  function route() {
    if (!graph.source) return;
    try { graph.source.disconnect(); } catch (_) {}
    try { graph.proc && graph.proc.disconnect(); } catch (_) {}
    if (graph.amount > 0) {
      if (!graph.proc) graph.proc = createProcessor(graph.ctx);
      graph.proc.amount = graph.amount;
      graph.source.connect(graph.proc);
      graph.proc.connect(graph.ctx.destination);
      graph.active = true;
    } else {
      graph.source.connect(graph.ctx.destination);
      graph.active = false;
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
    graph.amount = Math.max(0, Math.min(1, Number(amount) || 0));
    if (graph.amount > 0 || graph.source) {
      const ok = await attach(media || graph.media);
      if (!ok) return false;
    }
    if (graph.proc) graph.proc.amount = graph.amount;
    route();
    return true;
  }

  root.LyricVibeVocals = {
    setAmount,
    attach,
    get amount() { return graph.amount; },
    get media() { return graph.media; },
    /** Extra delay the processed audio has, so lyrics can wait for it. */
    get latencyMs() { return graph.active && graph.proc ? graph.proc.latencyMs : 0; }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
