/* 3K - KoroKaraoKe: theme ambience and exit bursts.
 *
 * One layer behind the lyrics with a light canvas (capped at 30 fps, drawn
 * at reduced resolution) plus CSS layers. Each theme gets its own scene:
 *   matrix  falling code rain            fire    embers and warm haze
 *   cosmic  faint twinkling stars        neon    tube haze that breathes
 *   elegant slow gold dust               soft    drifting bokeh
 *   aurora  moving colour ribbons (CSS)  retro   scanlines + horizon grid (CSS)
 *   glass   light sweep (CSS)            vinyl   turning grooves (CSS)
 *   hype    flash on each new line (CSS) clean / samay: nothing, on purpose
 * burst(theme, rects) throws particles from the words of a line that leaves.
 * Everything is transform/opacity or canvas fills: no live blur filters, so
 * an integrated graphics chip keeps up.
 */
(function initLyricVibeFX(root) {
  if (root.LyricVibeFX) return;

  const CANVAS_THEMES = new Set(['matrix', 'fire', 'cosmic', 'elegant', 'soft', 'neon']);
  const GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ0123456789:=*+<>';
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (s) => s[(Math.random() * s.length) | 0];

  let host = null, layer = null, canvas = null, ctx = null;
  let theme = '', running = false, raf = 0, lastFrame = 0;
  let W = 0, H = 0, scale = 0.75;
  let scene = null;        // per-theme state
  let sparks = [];         // exit bursts (all themes)
  let enabled = true;

  function mount(stage) {
    host = stage;
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'lvx-fx';
      layer.setAttribute('aria-hidden', 'true');
      canvas = document.createElement('canvas');
      canvas.className = 'lvx-fx-canvas';
      ctx = canvas.getContext('2d', { alpha: true });
      const css = document.createElement('div');
      css.className = 'lvx-fx-css';
      css.innerHTML = '<i class="lvx-fx-a"></i><i class="lvx-fx-b"></i><i class="lvx-fx-c"></i>';
      layer.append(css, canvas);
    }
    heal();
  }

  /* The lyrics code empties the stage in several places: put the layer back. */
  function heal() {
    if (host && layer && (layer.parentNode !== host || host.firstChild !== layer)) host.prepend(layer);
  }

  function resize() {
    const r = host ? host.getBoundingClientRect() : { width: innerWidth, height: innerHeight };
    const big = r.width * r.height > 1600 * 900;
    scale = big ? 0.6 : 0.75;
    const w = Math.max(1, Math.round(r.width * scale)), h = Math.max(1, Math.round(r.height * scale));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    W = w; H = h;
  }

  function setTheme(name) {
    theme = name || 'samay';
    if (layer) layer.dataset.fx = theme;
    scene = null;
    sparks = [];
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    update();
  }

  function setEnabled(on) { enabled = Boolean(on); update(); }

  function shouldRun() {
    return enabled && layer && layer.isConnected && CANVAS_THEMES.has(theme) && !document.hidden;
  }

  function update() {
    heal();
    if (layer) layer.classList.toggle('lvx-fx-off', !enabled);
    if (shouldRun() || sparks.length) { if (!running) { running = true; lastFrame = 0; raf = requestAnimationFrame(frame); } }
  }

  /* ── scenes ── */
  function makeScene() {
    resize();
    const s = { t: 0 };
    if (theme === 'matrix') {
      const size = Math.max(10, Math.round(16 * scale * (H / (720 * scale) > 1.2 ? 1.25 : 1)));
      s.size = size;
      s.cols = Array.from({ length: Math.ceil(W / size) }, () => ({ y: rand(-H, 0), v: rand(0.35, 1.0), len: (rand(8, 24) | 0), glyphs: [] }));
    } else if (theme === 'fire') {
      s.embers = Array.from({ length: 46 }, () => newEmber(true));
    } else if (theme === 'cosmic') {
      s.stars = Array.from({ length: Math.round((W * H) / 2600) }, () => ({ x: rand(0, W), y: rand(0, H), r: rand(0.3, 1.25) * scale * 1.6, p: rand(0, Math.PI * 2), sp: rand(0.4, 1.4), a: rand(0.25, 0.8) }));
      s.shoot = null; s.nextShoot = rand(6, 14);
    } else if (theme === 'elegant') {
      s.dust = Array.from({ length: 34 }, () => ({ x: rand(0, W), y: rand(0, H), r: rand(0.6, 1.8) * scale * 1.5, vx: rand(-0.08, 0.08), vy: rand(-0.18, -0.04), p: rand(0, 6.28) }));
    } else if (theme === 'soft') {
      s.bokeh = Array.from({ length: 16 }, () => ({ x: rand(0, W), y: rand(0, H), r: rand(24, 70) * scale, vx: rand(-0.12, 0.12), vy: rand(-0.1, 0.1), hue: pick([340, 350, 20, 280, 200]), a: rand(0.04, 0.1) }));
    } else if (theme === 'neon') {
      s.dots = Array.from({ length: 22 }, () => ({ x: rand(0, W), y: rand(H * 0.55, H), r: rand(0.8, 2) * scale * 1.5, v: rand(0.05, 0.2), c: Math.random() < 0.5 ? '0,255,234' : '255,45,120', p: rand(0, 6.28) }));
    }
    return s;
  }

  function newEmber(anywhere) {
    return { x: rand(0, W), y: anywhere ? rand(H * 0.3, H) : H + rand(0, 40), r: rand(0.7, 2.2) * scale * 1.5, vy: rand(0.35, 1.1), vx: rand(-0.25, 0.25), life: rand(0.6, 1), p: rand(0, 6.28), hue: rand(14, 42) };
  }

  function drawScene(dt) {
    const s = scene;
    s.t += dt;
    const k = dt * 60; // frames at 60 fps
    if (theme === 'matrix') {
      ctx.fillStyle = 'rgba(0,0,0,0.075)';
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      ctx.font = `${s.size}px monospace`;
      ctx.textBaseline = 'top';
      s.cols.forEach((c, i) => {
        c.y += c.v * k * (s.size / 6);
        const x = i * s.size;
        const head = Math.floor(c.y / s.size);
        if (head !== c.lastHead) {
          c.lastHead = head;
          ctx.fillStyle = 'rgba(200,255,210,0.8)';
          ctx.fillText(pick(GLYPHS), x, head * s.size);
          ctx.fillStyle = 'rgba(0,255,65,0.5)';
          ctx.fillText(pick(GLYPHS), x, (head - 1) * s.size);
        }
        if (c.y - c.len * s.size > H) { c.y = rand(-H * 0.5, 0); c.v = rand(0.35, 1.0); c.len = rand(8, 24) | 0; }
      });
    } else {
      ctx.clearRect(0, 0, W, H);
    }

    if (theme === 'fire') {
      ctx.globalCompositeOperation = 'lighter';
      s.embers.forEach((e, i) => {
        e.y -= e.vy * k; e.x += (e.vx + Math.sin(s.t * 1.7 + e.p) * 0.25) * k; e.life -= 0.0022 * k;
        if (e.y < -10 || e.life <= 0) { s.embers[i] = newEmber(false); return; }
        const a = Math.max(0, Math.min(1, e.life)) * (0.55 + 0.45 * Math.sin(s.t * 9 + e.p));
        const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.r * 4);
        g.addColorStop(0, `hsla(${e.hue + 20},100%,75%,${a})`);
        g.addColorStop(0.4, `hsla(${e.hue},100%,55%,${a * 0.5})`);
        g.addColorStop(1, `hsla(${e.hue},100%,40%,0)`);
        ctx.fillStyle = g;
        ctx.fillRect(e.x - e.r * 4, e.y - e.r * 4, e.r * 8, e.r * 8);
      });
      ctx.globalCompositeOperation = 'source-over';
    } else if (theme === 'cosmic') {
      s.stars.forEach((st) => {
        const a = st.a * (0.45 + 0.55 * Math.sin(s.t * st.sp + st.p));
        ctx.fillStyle = `rgba(235,225,255,${Math.max(0, a)})`;
        ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, 6.283); ctx.fill();
      });
      s.nextShoot -= dt;
      if (!s.shoot && s.nextShoot <= 0) { s.shoot = { x: rand(W * 0.1, W * 0.8), y: rand(0, H * 0.4), vx: rand(5, 8) * scale, vy: rand(1.5, 3) * scale, life: 1 }; s.nextShoot = rand(9, 18); }
      if (s.shoot) {
        const m = s.shoot; m.x += m.vx * k; m.y += m.vy * k; m.life -= 0.02 * k;
        const g = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * 14, m.y - m.vy * 14);
        g.addColorStop(0, `rgba(255,255,255,${0.5 * m.life})`); g.addColorStop(1, 'rgba(200,170,255,0)');
        ctx.strokeStyle = g; ctx.lineWidth = 1.4 * scale; ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(m.x - m.vx * 14, m.y - m.vy * 14); ctx.stroke();
        if (m.life <= 0) s.shoot = null;
      }
    } else if (theme === 'elegant') {
      s.dust.forEach((d) => {
        d.x += d.vx * k; d.y += d.vy * k;
        if (d.y < -5) { d.y = H + 5; d.x = rand(0, W); }
        const a = 0.25 + 0.25 * Math.sin(s.t * 1.3 + d.p);
        ctx.fillStyle = `rgba(232,200,140,${a})`;
        ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.283); ctx.fill();
      });
    } else if (theme === 'soft') {
      s.bokeh.forEach((b) => {
        b.x += b.vx * k; b.y += b.vy * k;
        if (b.x < -b.r) b.x = W + b.r; if (b.x > W + b.r) b.x = -b.r;
        if (b.y < -b.r) b.y = H + b.r; if (b.y > H + b.r) b.y = -b.r;
        const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
        g.addColorStop(0, `hsla(${b.hue},90%,80%,${b.a})`); g.addColorStop(0.8, `hsla(${b.hue},90%,70%,${b.a * 0.6})`); g.addColorStop(1, `hsla(${b.hue},90%,70%,0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.fill();
      });
    } else if (theme === 'neon') {
      ctx.globalCompositeOperation = 'lighter';
      s.dots.forEach((d) => {
        d.y -= d.v * k; if (d.y < H * 0.45) { d.y = H + 4; d.x = rand(0, W); }
        const a = 0.18 + 0.15 * Math.sin(s.t * 2 + d.p);
        const g = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.r * 5);
        g.addColorStop(0, `rgba(${d.c},${a})`); g.addColorStop(1, `rgba(${d.c},0)`);
        ctx.fillStyle = g; ctx.fillRect(d.x - d.r * 5, d.y - d.r * 5, d.r * 10, d.r * 10);
      });
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  /* ── exit bursts ── */
  function burst(name, rects) {
    if (!enabled || !layer || !rects || !rects.length) return;
    if (!['fire', 'matrix', 'cosmic', 'elegant', 'neon', 'aurora', 'hype'].includes(name)) return;
    if (!scene) scene = makeScene();
    const base = host.getBoundingClientRect();
    const budget = Math.min(140, rects.length * 16);
    for (let n = 0; n < budget; n++) {
      const r = rects[(Math.random() * rects.length) | 0];
      const x = (r.left - base.left + Math.random() * r.width) * scale;
      const y = (r.top - base.top + Math.random() * r.height) * scale;
      if (name === 'matrix') sparks.push({ kind: 'glyph', x, y, vx: 0, vy: rand(1.2, 3.2) * scale, ch: pick(GLYPHS), life: 1, decay: rand(0.012, 0.022), size: rand(12, 18) * scale });
      else if (name === 'fire') sparks.push({ kind: 'ember', x, y, vx: rand(-0.8, 0.8) * scale, vy: -rand(0.8, 2.6) * scale, life: 1, decay: rand(0.012, 0.025), r: rand(1, 2.6) * scale, hue: rand(12, 45) });
      else if (name === 'cosmic') sparks.push({ kind: 'star', x, y, vx: rand(-1.5, 1.5) * scale, vy: rand(-1.5, 1.5) * scale, life: 1, decay: rand(0.012, 0.02), r: rand(0.6, 1.6) * scale, c: '225,210,255' });
      else if (name === 'elegant') sparks.push({ kind: 'star', x, y, vx: rand(-0.6, 0.6) * scale, vy: -rand(0.2, 1.0) * scale, life: 1, decay: rand(0.01, 0.018), r: rand(0.6, 1.6) * scale, c: '240,205,140' });
      else if (name === 'neon') sparks.push({ kind: 'star', x, y, vx: rand(-2.5, 2.5) * scale, vy: rand(-1.2, 2.2) * scale, life: 1, decay: rand(0.03, 0.05), r: rand(0.8, 1.6) * scale, c: Math.random() < 0.5 ? '0,255,234' : '255,45,120' });
      else if (name === 'aurora') sparks.push({ kind: 'star', x, y, vx: rand(-1, 1) * scale, vy: -rand(0.3, 1.2) * scale, life: 1, decay: rand(0.012, 0.02), r: rand(0.8, 2) * scale, c: pick(['127,255,212', '120,180,255', '200,140,255']) });
      else if (name === 'hype') sparks.push({ kind: 'star', x, y, vx: rand(-5, 5) * scale, vy: rand(-5, 5) * scale, life: 1, decay: rand(0.03, 0.05), r: rand(1, 2.4) * scale, c: '255,255,255' });
    }
    if (sparks.length > 400) sparks.splice(0, sparks.length - 400);
    update();
  }

  function drawSparks(dt) {
    if (!sparks.length) return;
    const k = dt * 60;
    ctx.globalCompositeOperation = 'lighter';
    ctx.textBaseline = 'top';
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.x += p.vx * k; p.y += p.vy * k; p.life -= p.decay * k;
      if (p.kind === 'ember') { p.vx *= 0.985; p.vy *= 0.99; }
      if (p.life <= 0) { sparks.splice(i, 1); continue; }
      const a = p.life;
      if (p.kind === 'glyph') {
        ctx.font = `${p.size}px monospace`;
        ctx.fillStyle = `rgba(${p.life > 0.85 ? '200,255,210' : '0,255,65'},${a * 0.85})`;
        if (Math.random() < 0.15) p.ch = pick(GLYPHS);
        ctx.fillText(p.ch, p.x, p.y);
      } else if (p.kind === 'ember') {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 4);
        g.addColorStop(0, `hsla(${p.hue + 20},100%,75%,${a})`); g.addColorStop(1, `hsla(${p.hue},100%,45%,0)`);
        ctx.fillStyle = g; ctx.fillRect(p.x - p.r * 4, p.y - p.r * 4, p.r * 8, p.r * 8);
      } else {
        ctx.fillStyle = `rgba(${p.c},${a * 0.9})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function frame(now) {
    const live = shouldRun();
    if (!live && !sparks.length) {
      running = false;
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    raf = requestAnimationFrame(frame);
    if (lastFrame && now - lastFrame < 31) return;          // 30 fps is plenty
    const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 1 / 30;
    lastFrame = now;
    heal();
    const r = host.getBoundingClientRect();
    if (Math.abs(r.width * scale - W) > 2 || Math.abs(r.height * scale - H) > 2) scene = null;
    if (!scene) scene = makeScene();
    if (live) drawScene(dt); else ctx.clearRect(0, 0, W, H);
    drawSparks(dt);
  }

  document.addEventListener('visibilitychange', update);
  root.LyricVibeFX = { mount, setTheme, setEnabled, burst, heal };
})(typeof window !== 'undefined' ? window : globalThis);
