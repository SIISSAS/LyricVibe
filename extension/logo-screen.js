/* LyricVibe "MUSIC" screen for the TV: the bar's logo built from glowing
   particles (between singers / breaks). Uses the logo image uploaded from
   the laptop toolbar (chrome.storage.local lvxBarLogo); falls back to text. */
(function (root) {
  'use strict';

  const DEFAULT_TEXT = 'KKOROTEY';
  const LOGO_KEY = 'lvxBarLogo';
  const TEXT_KEY = 'lvxBarLogoText';

  let canvas, ctx, dpr = 1, W = 0, H = 0;
  let particles = [];
  let running = false, raf = 0, t0 = 0, cycleStart = 0;
  let logoImage = null, logoText = DEFAULT_TEXT;
  const CYCLE_MS = 14000;   // assemble → hold/breathe → burst → reassemble

  function init(container) {
    canvas = document.createElement('canvas');
    canvas.className = 'lw-logo-canvas';
    container.appendChild(canvas);
    ctx = canvas.getContext('2d');
    window.addEventListener('resize', () => { if (running) rebuild(); });
    try {
      chrome.storage.local.get([LOGO_KEY, TEXT_KEY], (r) => {
        if (r && r[TEXT_KEY]) logoText = String(r[TEXT_KEY]);
        if (r && r[LOGO_KEY]) loadImage(r[LOGO_KEY]); else if (running) rebuild();
      });
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (changes[TEXT_KEY]) logoText = String(changes[TEXT_KEY].newValue || DEFAULT_TEXT);
        if (changes[LOGO_KEY]) {
          if (changes[LOGO_KEY].newValue) loadImage(changes[LOGO_KEY].newValue);
          else { logoImage = null; if (running) rebuild(); }
        } else if (changes[TEXT_KEY] && running) rebuild();
      });
    } catch (_) {}
  }

  function loadImage(src) {
    const img = new Image();
    img.onload = () => { logoImage = img; if (running) rebuild(); };
    img.src = src;
  }

  /* Sample the logo into target points (with their colors) */
  function sampleTargets() {
    const off = document.createElement('canvas');
    const ow = Math.round(W * 0.7), oh = Math.round(H * 0.55);
    off.width = ow; off.height = oh;
    const o = off.getContext('2d');
    if (logoImage) {
      const s = Math.min(ow / logoImage.width, oh / logoImage.height);
      const w = logoImage.width * s, h = logoImage.height * s;
      o.drawImage(logoImage, (ow - w) / 2, (oh - h) / 2, w, h);
    } else {
      let size = oh * 0.6;
      o.font = `900 ${size}px "Unbounded", "Arial Black", Impact, sans-serif`;
      while (o.measureText(logoText).width > ow * 0.95 && size > 10) {
        size *= 0.92;
        o.font = `900 ${size}px "Unbounded", "Arial Black", Impact, sans-serif`;
      }
      const g = o.createLinearGradient(0, 0, ow, 0);
      g.addColorStop(0, '#ff3a7a'); g.addColorStop(0.5, '#ffd23f'); g.addColorStop(1, '#3ad7ff');
      o.fillStyle = g;
      o.textAlign = 'center';
      o.textBaseline = 'middle';
      o.fillText(logoText, ow / 2, oh / 2);
    }
    const data = o.getImageData(0, 0, ow, oh).data;
    const area = ow * oh;
    const step = Math.max(3, Math.round(Math.sqrt(area / 5200)));
    const pts = [];
    for (let y = 0; y < oh; y += step) {
      for (let x = 0; x < ow; x += step) {
        const i = (y * ow + x) * 4;
        const a = data[i + 3];
        if (a < 110) continue;
        let r = data[i], g = data[i + 1], b = data[i + 2];
        // very dark logo pixels would vanish on black: lift them
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (lum < 70) { r = 240; g = 240; b = 240; }
        pts.push({ x: x + (W - ow) / 2, y: y + (H - oh) / 2 - H * 0.04, c: `rgb(${r},${g},${b})` });
      }
    }
    return { pts, step };
  }

  function rebuild() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { pts, step } = sampleTargets();
    const size = Math.max(1.4, step * 0.55);
    particles = pts.map((p) => {
      const ang = Math.random() * Math.PI * 2;
      const dist = Math.max(W, H) * (0.6 + Math.random() * 0.6);
      return {
        tx: p.x, ty: p.y, c: p.c, s: size * (0.75 + Math.random() * 0.6),
        x: W / 2 + Math.cos(ang) * dist, y: H / 2 + Math.sin(ang) * dist,
        vx: 0, vy: 0, ph: Math.random() * Math.PI * 2
      };
    });
    cycleStart = performance.now();
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const t = (now - t0) / 1000;
    const phase = ((now - cycleStart) % CYCLE_MS) / CYCLE_MS; // 0..1
    const burst = phase > 0.82 && phase < 0.9;                // short explosion
    const free = phase >= 0.82 && phase < 0.93;

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(5, 4, 10, 0.28)';                   // motion trails
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';

    const cx = W / 2, cy = H / 2;
    for (const p of particles) {
      if (burst) {
        const dx = p.x - cx, dy = p.y - cy;
        const d = Math.hypot(dx, dy) || 1;
        p.vx += (dx / d) * 0.9 + (Math.random() - 0.5) * 0.6;
        p.vy += (dy / d) * 0.9 + (Math.random() - 0.5) * 0.6;
      } else if (!free) {
        // spring to target + gentle breathing wobble
        const wob = 2.2;
        const tx = p.tx + Math.sin(t * 1.3 + p.ph) * wob;
        const ty = p.ty + Math.cos(t * 1.1 + p.ph) * wob;
        p.vx += (tx - p.x) * 0.035;
        p.vy += (ty - p.y) * 0.035;
      }
      p.vx *= free ? 0.97 : 0.86;
      p.vy *= free ? 0.97 : 0.86;
      p.x += p.vx; p.y += p.vy;

      const tw = 0.65 + 0.35 * Math.sin(t * 3 + p.ph * 3);   // twinkle
      ctx.globalAlpha = tw;
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function start() {
    if (running || !canvas) return;
    running = true;
    t0 = performance.now();
    ctx.fillStyle = '#05040a';
    rebuild();
    ctx.fillRect(0, 0, W, H);
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  root.LyricVibeLogoScreen = { init, start, stop };
})(window);
