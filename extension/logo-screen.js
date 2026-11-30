/* LyricVibe "MUSIC" screen for the TV (between singers / breaks).
   The Korotey circular logo assembles from particles, then the crisp logo
   fades in (exact shapes and fonts), holds, and bursts back into particles.
   Every cycle it changes color palette: only the colors change, never the
   artwork. The neon and cable versions of the logo are interleaved. A logo uploaded from the laptop toolbar (lvxBarLogo) replaces it
   and is shown with its own colors. */
(function (root) {
  'use strict';

  const LOGO_SRC = 'logos/korotey-circular.png';
  const EXTRA_SRC = { neon: 'logos/korotey-neon.png', cable: 'logos/korotey-cable.png' };
  const LOGO_KEY = 'lvxBarLogo';
  const CYCLE_MS = 15000;

  /* Original colors of the circular logo and the palettes to rotate.
     ring = orange ring + sound bars, disc = grey disc, text = lettering. */
  const ORIGINAL = { ring: [232, 78, 27], disc: [83, 83, 83], text: [255, 255, 255] };
  const PALETTES = [
    { name: 'Original', ring: [232, 78, 27], disc: [83, 83, 83], text: [255, 255, 255] },
    { name: 'Neon cyan', ring: [25, 211, 255], disc: [20, 33, 61], text: [255, 255, 255] },
    { name: 'Fuchsia', ring: [255, 45, 135], disc: [43, 20, 51], text: [255, 255, 255] },
    { name: 'Acid green', ring: [61, 255, 139], disc: [15, 42, 30], text: [242, 255, 247] },
    { name: 'Gold', ring: [255, 193, 46], disc: [42, 42, 42], text: [255, 255, 255] },
    { name: 'Violet', ring: [164, 107, 255], disc: [28, 18, 54], text: [255, 255, 255] }
  ];
  const BLACK = [0, 0, 0];

  let canvas, ctx, dpr = 1, W = 0, H = 0;
  let particles = [];
  let running = false, raf = 0, t0 = 0, cycleStart = 0, lastCycle = -1;
  let baseImage = null, custom = null;
  let variants = [];        // recolored circular logo, one per palette
  let extras = {};          // neon / cable canvases
  let slides = [];          // rotation order
  let current = null;       // canvas currently shown
  let rect = { x: 0, y: 0, w: 0, h: 0 };

  /* ── Recolor: each pixel is read as a blend between the two nearest
     original colors (keeps anti-aliasing and drop shadows) and rebuilt
     with the palette's colors. Shapes and fonts are untouched. ── */
  function recolor(img, pal) {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    if (pal === PALETTES[0]) return c;
    const id = x.getImageData(0, 0, c.width, c.height);
    const d = id.data;
    const from = [ORIGINAL.ring, ORIGINAL.disc, ORIGINAL.text, BLACK];
    const to = [pal.ring, pal.disc, pal.text, BLACK];
    for (let i = 0; i < d.length; i += 4) {
      const p = [d[i], d[i + 1], d[i + 2]];
      // two nearest anchors
      let a = 0, b = 1, da = Infinity, db = Infinity;
      for (let k = 0; k < 4; k++) {
        const f = from[k];
        const dist = (p[0] - f[0]) ** 2 + (p[1] - f[1]) ** 2 + (p[2] - f[2]) ** 2;
        if (dist < da) { db = da; b = a; da = dist; a = k; } else if (dist < db) { db = dist; b = k; }
      }
      const A = from[a], B = from[b];
      const ab = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
      const len = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1;
      let t = ((p[0] - A[0]) * ab[0] + (p[1] - A[1]) * ab[1] + (p[2] - A[2]) * ab[2]) / len;
      t = Math.max(0, Math.min(1, t));
      for (let k = 0; k < 3; k++) d[i + k] = Math.round(to[a][k] + (to[b][k] - to[a][k]) * t);
    }
    x.putImageData(id, 0, 0);
    return c;
  }

  function toCanvas(img) {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d').drawImage(img, 0, 0);
    return c;
  }

  /* Circular logo is the main one: 2 palettes, neon, 2 palettes, cable… */
  function buildSlides() {
    slides = [];
    const extraOrder = [extras.neon, extras.cable].filter(Boolean);
    variants.forEach((v, i) => {
      slides.push(v);
      if (i % 2 === 1 && extraOrder.length) slides.push(extraOrder[((i - 1) / 2) % extraOrder.length]);
    });
    if (!slides.length) slides = extraOrder.slice();
  }

  function buildVariants() {
    variants = baseImage ? PALETTES.map((pal) => recolor(baseImage, pal)) : [];
    buildSlides();
  }

  function init(container) {
    canvas = document.createElement('canvas');
    canvas.className = 'lw-logo-canvas';
    container.appendChild(canvas);
    ctx = canvas.getContext('2d');
    window.addEventListener('resize', () => { if (running) rebuild(); });
    const img = new Image();
    img.onload = () => { baseImage = img; buildVariants(); if (running) rebuild(); };
    img.src = LOGO_SRC;
    Object.entries(EXTRA_SRC).forEach(([key, src]) => {
      const e = new Image();
      e.onload = () => { extras[key] = toCanvas(e); buildSlides(); };
      e.src = src;
    });
    try {
      chrome.storage.local.get(LOGO_KEY, (r) => { if (r && r[LOGO_KEY]) loadCustom(r[LOGO_KEY]); });
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[LOGO_KEY]) return;
        if (changes[LOGO_KEY].newValue) loadCustom(changes[LOGO_KEY].newValue);
        else { custom = null; if (running) rebuild(); }
      });
    } catch (_) {}
  }

  function loadCustom(src) {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      custom = c;
      if (running) rebuild();
    };
    img.src = src;
  }

  function pickCanvas(cycle) {
    if (custom) return custom;
    if (!slides.length) return null;
    return slides[((cycle % slides.length) + slides.length) % slides.length];
  }

  /* Particle targets from the logo, skipping its solid background */
  function sampleTargets(src) {
    const maxW = W * 0.62, maxH = H * 0.78;
    const s = Math.min(maxW / src.width, maxH / src.height);
    rect = { w: src.width * s, h: src.height * s };
    rect.x = (W - rect.w) / 2;
    rect.y = (H - rect.h) / 2 - H * 0.03;
    const ow = Math.max(1, Math.round(rect.w)), oh = Math.max(1, Math.round(rect.h));
    const off = document.createElement('canvas');
    off.width = ow; off.height = oh;
    const o = off.getContext('2d');
    o.drawImage(src, 0, 0, ow, oh);
    const data = o.getImageData(0, 0, ow, oh).data;
    const corner = (x, y) => { const i = (y * ow + x) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; };
    const cs = [corner(1, 1), corner(ow - 2, 1), corner(1, oh - 2), corner(ow - 2, oh - 2)];
    const bg = cs.every((c) => c[3] > 200) ? [0, 1, 2].map((k) => cs.reduce((a, c) => a + c[k], 0) / 4) : null;
    const step = Math.max(3, Math.round(Math.sqrt((ow * oh) / 7000)));
    const pts = [];
    for (let y = 0; y < oh; y += step) {
      for (let x = 0; x < ow; x += step) {
        const i = (y * ow + x) * 4;
        if (data[i + 3] < 110) continue;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (bg && Math.hypot(r - bg[0], g - bg[1], b - bg[2]) < 70) continue;
        pts.push({ x: rect.x + x, y: rect.y + y, c: `rgb(${r},${g},${b})` });
      }
    }
    return { pts, step };
  }

  function retarget(src, scatter) {
    const { pts, step } = sampleTargets(src);
    const size = Math.max(1.3, step * 0.46);
    for (let i = 0; i < pts.length; i++) {
      let p = particles[i];
      if (!p || scatter) {
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.max(W, H) * (0.6 + Math.random() * 0.6);
        p = { x: W / 2 + Math.cos(ang) * dist, y: H / 2 + Math.sin(ang) * dist, vx: 0, vy: 0, ph: Math.random() * Math.PI * 2 };
        particles[i] = p;
      }
      p.tx = pts[i].x; p.ty = pts[i].y; p.c = pts[i].c; p.s = size * (0.8 + Math.random() * 0.5);
    }
    particles.length = pts.length;
  }

  function rebuild() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cycleStart = performance.now();
    lastCycle = 0;
    current = pickCanvas(0);
    particles = [];
    if (current) retarget(current, true);
  }

  /* Timeline per cycle (0..1):
     0.00–0.22 particles fly in · 0.22–0.32 crisp logo fades in
     0.32–0.74 logo holds (breathing glow) · 0.74–0.80 logo dissolves
     0.80–0.88 burst · then next palette re-assembles */
  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const elapsed = now - cycleStart;
    const cycle = Math.floor(elapsed / CYCLE_MS + 0.2); // switch palette as the burst starts
    const phase = (elapsed % CYCLE_MS) / CYCLE_MS;
    if (cycle !== lastCycle) {
      lastCycle = cycle;
      const next = pickCanvas(cycle);
      if (next && next !== current) { current = next; retarget(current, false); }
    }
    const t = (now - t0) / 1000;
    const burst = phase >= 0.8 && phase < 0.88;
    const free = phase >= 0.8 && phase < 0.93;

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(5, 4, 10, 0.3)';
    ctx.fillRect(0, 0, W, H);

    // crisp logo opacity
    let logoAlpha = 0;
    if (phase >= 0.22 && phase < 0.32) logoAlpha = (phase - 0.22) / 0.1;
    else if (phase >= 0.32 && phase < 0.74) logoAlpha = 1;
    else if (phase >= 0.74 && phase < 0.8) logoAlpha = 1 - (phase - 0.74) / 0.06;
    const particleAlpha = 1 - logoAlpha * 0.92;

    const cx = W / 2, cy = H / 2;
    for (const p of particles) {
      if (burst) {
        const dx = p.x - cx, dy = p.y - cy;
        const d = Math.hypot(dx, dy) || 1;
        p.vx += (dx / d) * 0.9 + (Math.random() - 0.5) * 0.6;
        p.vy += (dy / d) * 0.9 + (Math.random() - 0.5) * 0.6;
      } else if (!free) {
        const tx = p.tx + Math.sin(t * 1.3 + p.ph) * 1.6;
        const ty = p.ty + Math.cos(t * 1.1 + p.ph) * 1.6;
        p.vx += (tx - p.x) * 0.035;
        p.vy += (ty - p.y) * 0.035;
      }
      p.vx *= free ? 0.97 : 0.86;
      p.vy *= free ? 0.97 : 0.86;
      p.x += p.vx; p.y += p.vy;
      if (particleAlpha <= 0.02) continue;
      ctx.globalAlpha = particleAlpha * (0.7 + 0.3 * Math.sin(t * 3 + p.ph * 3));
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.s, 0, Math.PI * 2);
      ctx.fill();
    }

    if (current && logoAlpha > 0) {
      const pulse = 1 + 0.012 * Math.sin(t * 2.2);
      const w = rect.w * pulse, h = rect.h * pulse;
      ctx.globalAlpha = logoAlpha;
      ctx.drawImage(current, rect.x - (w - rect.w) / 2, rect.y - (h - rect.h) / 2, w, h);
    }
    ctx.globalAlpha = 1;
  }

  function start() {
    if (running || !canvas) return;
    running = true;
    t0 = performance.now();
    rebuild();
    ctx.fillStyle = '#05040a';
    ctx.fillRect(0, 0, W, H);
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  root.LyricVibeLogoScreen = { init, start, stop, palettes: PALETTES.map((p) => p.name) };
})(window);
