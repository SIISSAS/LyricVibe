/* LyricVibe floating lyrics window.
   Renders karaoke-style lyrics for one music tab in its own window, so it can
   be dragged to a second monitor (HDMI, projector, TV). This page never plays
   audio: sound keeps coming from the music tab, routed by the OS. */
// content.js (loaded right after this file) runs in REMOTE mode here: the same
// themes and animations as the music tab, driven by the tab's clock.
window.__LVX_REMOTE = true;

(function lyricsWindow() {
  'use strict';

  const BOUNDS_KEY = 'lvxWindowBounds';
  const SCALE_KEY = 'lvxWindowScale';
  const MODE_KEY = 'lvxWindowMode'; // 'theme' (plugin animations) | 'karaoke'
  const MAX_EXTRAPOLATE_MS = 1500;  // don't run ahead if clock messages stop
  const MAX_LINE_FILL_MS = 8000;    // long held notes / instrumental gaps
  const COUNTDOWN_MS = 3000;        // dots before a line after a long gap
  const MIN_GAP_FOR_COUNTDOWN_MS = 4500;

  const tabId = Number(new URLSearchParams(location.search).get('tab'));

  const el = {
    title: document.getElementById('lw-title'),
    prev: document.getElementById('lw-prev'),
    current: document.getElementById('lw-current'),
    next: document.getElementById('lw-next'),
    next2: document.getElementById('lw-next2'),
    status: document.getElementById('lw-status'),
    countdown: document.getElementById('lw-countdown'),
    dots: [...document.querySelectorAll('#lw-countdown i')],
    progress: document.getElementById('lw-progress'),
    bg: document.getElementById('lw-bg'),
    cover: document.getElementById('lw-cover'),
    quality: document.getElementById('lw-quality'),
    qualityLabel: document.getElementById('lw-quality-label'),
    qualityReason: document.getElementById('lw-quality-reason')
  };

  const state = {
    lines: [],
    durationMs: 0,
    clock: null,          // { lyricMs, mediaMs, paused, rate, at }
    renderedIndex: -2,
    words: [],            // [{ span, start, end }] for the current line
    scale: 1,
    port: null,
    reconnectTimer: 0,
    mode: 'theme',
    lastPayload: null,
    trackKey: '',
    screen: 'lyrics',
    lastResync: 0,
    blankSince: 0
  };

  const overlay = () => window.__lyricVibeOverlay || null;

  /* ── Connection to the music tab ── */
  function connect() {
    clearTimeout(state.reconnectTimer);
    if (!Number.isInteger(tabId)) {
      showStatus('No music tab linked. Open this window from 3K (W).');
      return;
    }
    let port;
    try {
      port = chrome.tabs.connect(tabId, { name: 'lvx-window' });
    } catch (_) {
      scheduleReconnect();
      return;
    }
    state.port = port;
    port.onMessage.addListener(onMessage);
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError; // tab reloaded or overlay re-injected
      state.port = null;
      state.clock = null;
      showStatus('Waiting for the music tab… (start 3K there)');
      scheduleReconnect();
    });
  }

  function scheduleReconnect() {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = setTimeout(connect, 2000);
  }

  function onMessage(message) {
    if (!message || !message.type) return;
    if (message.type === 'track') {
      state.trackKey = message.key || '';
      state.blankSince = 0;
      state.lines = Array.isArray(message.lines) ? message.lines : [];
      state.durationMs = Number(message.durationMs) || 0;
      state.renderedIndex = -2;
      el.title.textContent = message.title || '';
      document.getElementById('lw-nowplaying').textContent = message.title ? `♪  ${message.title}` : '';
      state.lastPayload = message.payload || null;
      const ov = overlay();
      if (ov && state.lastPayload && state.lines.length) {
        try { ov.startTrack(state.lastPayload); } catch (_) {}
      }
      document.title = message.title ? `${message.title} — 3K` : '3K - KoroKaraoKe';
      showStatus(state.lines.length ? '' : 'No lyrics for this song');
      if (message.artworkUrl) setArtwork(message.artworkUrl);
      setQuality(message.quality || null);
    } else if (message.type === 'art') {
      setArtwork(message.url);
    } else if (message.type === 'quality') {
      setQuality(message.quality || null);
    } else if (message.type === 'clock') {
      state.clock = {
        lyricMs: Number(message.lyricMs) || 0,
        mediaMs: Number(message.mediaMs) || 0,
        paused: Boolean(message.paused),
        rate: Number(message.rate) || 1,
        at: performance.now()
      };
      checkInStep(message);
    } else if (message.type === 'screen') {
      setScreen(message.screen);
    } else if (message.type === 'control') {
      if (message.action === 'mode') setMode(state.mode === 'theme' ? 'karaoke' : 'theme');
      if (message.action === 'bigger') setScale(state.scale + 0.1);
      if (message.action === 'smaller') setScale(state.scale - 0.1);
      if (message.action === 'fullscreen') toggleFullscreen();
      if (message.action === 'close') {
        try { chrome.windows.getCurrent((win) => { if (win) chrome.windows.remove(win.id); }); } catch (_) { window.close(); }
      }
    } else if (message.type === 'status') {
      wlog('status received: ' + (message.text || ''));
      const ov = overlay();
      if (ov) { try { ov.clear(); } catch (_) {} }
      state.lines = [];
      state.renderedIndex = -2;
      clearLines();
      showStatus(message.text || '');
    }
  }

  /* ── Rendering ── */
  function nowLyricMs() {
    const c = state.clock;
    if (!c) return null;
    if (c.paused) return c.lyricMs;
    const elapsed = Math.min(performance.now() - c.at, MAX_EXTRAPOLATE_MS);
    return c.lyricMs + elapsed * c.rate;
  }

  function findIndex(ms) {
    const lines = state.lines;
    if (!lines.length || ms < lines[0].time) return -1;
    let lo = 0;
    let hi = lines.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lines[mid].time <= ms) lo = mid + 1; else hi = mid - 1;
    }
    return hi;
  }

  // LRC only says when a line starts, so estimate when singing ends: the gap
  // to the next line, capped by a typical pace (~2.6 words/s) so a line held
  // over an instrumental break doesn't crawl for many seconds.
  function lineEnd(line) {
    const span = Math.max(300, (line.nextTime || line.time + 4000) - line.time);
    const words = line.text.split(/\s+/).filter(Boolean).length;
    const paced = 500 + words * 380;
    return line.time + Math.min(span * 0.9, paced, MAX_LINE_FILL_MS);
  }

  function buildWords(line) {
    el.current.textContent = '';
    state.words = [];
    if (!line) return;
    const parts = line.text.split(/(\s+)/);
    const total = parts.reduce((n, p) => n + (p.trim() ? p.length : 0), 0) || 1;
    const start = line.time;
    const dur = lineEnd(line) - start;
    let acc = 0;
    parts.forEach((part) => {
      if (!part.trim()) {
        el.current.appendChild(document.createTextNode(part));
        return;
      }
      const span = document.createElement('span');
      span.className = 'lw-word';
      span.textContent = part;
      el.current.appendChild(span);
      const wStart = start + (acc / total) * dur;
      acc += part.length;
      const wEnd = start + (acc / total) * dur;
      state.words.push({ span, start: wStart, end: wEnd });
    });
  }

  function setText(node, line) {
    node.textContent = line ? line.text : '';
  }

  function clearLines() {
    [el.prev, el.current, el.next, el.next2].forEach((n) => { n.textContent = ''; });
    state.words = [];
    el.countdown.classList.remove('lw-show');
  }

  /* Frames stop when this window is covered or minimized (one screen, YouTube
     Music on top): a timer keeps the karaoke view moving anyway. */
  let lastRenderAt = 0;
  function render() {
    requestAnimationFrame(render);
    safeRender();
  }
  function safeRender() {
    lastRenderAt = performance.now();
    try { renderFrame(); } catch (e) { window.__lvxLoopError = 'karaoke view: ' + String(e && e.message || e); }
  }
  setInterval(() => { if (performance.now() - lastRenderAt > 300) safeRender(); }, 150);
  function renderFrame() {
    const ms = nowLyricMs();
    if (state.clock && state.durationMs > 0) {
      el.progress.style.width = `${Math.min(100, Math.max(0, (state.clock.mediaMs / state.durationMs) * 100)).toFixed(2)}%`;
    }
    if (ms === null || !state.lines.length) return;

    const lines = state.lines;
    const index = findIndex(ms);

    if (index !== state.renderedIndex) {
      state.renderedIndex = index;
      setText(el.prev, lines[index - 1]);
      buildWords(lines[index]);
      setText(el.next, lines[index + 1]);
      setText(el.next2, lines[index + 2]);
      if (index < 0) {
        // Before the first line: preview what's coming
        setText(el.next, lines[0]);
        setText(el.next2, lines[1]);
      }
    }

    state.words.forEach((w) => {
      const p = ms <= w.start ? 0 : ms >= w.end ? 100 : ((ms - w.start) / (w.end - w.start)) * 100;
      w.span.style.setProperty('--p', `${p.toFixed(1)}%`);
    });

    // Countdown dots before a line that follows a long silence (or the first line)
    const upcoming = lines[index + 1];
    const current = lines[index];
    let showCountdown = false;
    if (upcoming) {
      const gapStart = current ? lineEnd(current) : 0;
      const gap = upcoming.time - gapStart;
      const remaining = upcoming.time - ms;
      if (gap >= MIN_GAP_FOR_COUNTDOWN_MS && ms >= gapStart && remaining > 0 && remaining <= COUNTDOWN_MS) {
        showCountdown = true;
        const lit = Math.ceil(remaining / 1000); // 3, 2, 1
        el.dots.forEach((dot, i) => dot.classList.toggle('lw-off', i >= lit));
      }
    }
    el.countdown.classList.toggle('lw-show', showCountdown);
  }

  function showStatus(text) {
    el.status.textContent = text || '';
    document.body.classList.toggle('lw-has-status', Boolean(text));
    document.documentElement.classList.toggle('lw-has-status', Boolean(text));
  }

  /* Self-heal: the clock carries what the tab is showing. If this window has
     another song, no lines, a stale screen, or a blank stage while a line
     should be up, ask the tab for everything again (like a seek used to). */
  function wlog(text) {
    try { state.port && state.port.postMessage({ type: 'log', text }); } catch (_) {}
  }

  // what the TV window goes through, for the Shift+D log (HDMI drops)
  let viewLogAt = 0;
  const logView = (why) => {
    const now = performance.now();
    if (now - viewLogAt < 400 && why === 'resize') return;
    viewLogAt = now;
    wlog(`view ${why}: ${innerWidth}x${innerHeight} screen ${screen.width}x${screen.height} at ${screenLeft},${screenTop} full=${Boolean(document.fullscreenElement) || (innerHeight === screen.height)} hidden=${document.hidden}`);
  };
  window.addEventListener('resize', () => logView('resize'));
  document.addEventListener('visibilitychange', () => logView('visibility'));
  document.addEventListener('fullscreenchange', () => logView('fullscreen'));

  function requestResync(why) {
    const now = performance.now();
    if (!state.port || now - state.lastResync < 3000) return;
    state.lastResync = now;
    window.__lvxResyncs = (window.__lvxResyncs || 0) + 1;
    try { state.port.postMessage({ type: 'resync', why: why || '' }); } catch (_) {}
  }

  function checkInStep(message) {
    const n = Number(message.n) || 0;
    if (message.screen && message.screen !== state.screen) { setScreen(message.screen); }
    if (n > 0 && (n !== state.lines.length || (message.key || '') !== state.trackKey ||
        document.body.classList.contains('lw-has-status'))) {
      requestResync(`out of step: tab ${n} lines "${message.key}", window ${state.lines.length} lines "${state.trackKey}", status=${document.body.classList.contains('lw-has-status')}`);
      return;
    }
    if (state.mode !== 'theme' || state.screen === 'logo' || !state.lines.length || message.paused) {
      state.blankSince = 0;
      return;
    }
    // A line should be on screen right now (well inside its start)
    const ms = nowLyricMs();
    const i = findIndex(ms);
    const line = state.lines[i];
    const shouldShow = line && ms - line.time > 400 && ms < lineEnd(line);
    const rootEl = document.getElementById('lvx-root');
    const stage = rootEl && rootEl.querySelector('.lvx-stage');
    const visible = rootEl && getComputedStyle(rootEl).display !== 'none' && stage && stage.textContent.trim();
    if (visible) { state.blankSince = 0; return; }
    if (!shouldShow) return; // a gap between lines: blank is normal, keep counting only while a line is due
    if (!state.blankSince) { state.blankSince = performance.now(); return; }
    if (performance.now() - state.blankSince > 1500) {
      state.blankSince = 0;
      window.__lvxHeals = (window.__lvxHeals || 0) + 1;
      wlog(`blank stage healed: loopErr=${window.__lvxLoopError || "-"} rafHidden=${document.hidden} ms=${Math.round(ms)} line#${i} "${(line.text || '').slice(0, 30)}" root=${rootEl ? getComputedStyle(rootEl).display + '/' + getComputedStyle(rootEl).visibility : 'none'} html="${document.documentElement.className}" body="${document.body.className}" stageText=${stage ? stage.textContent.length : -1} stageVis=${stage ? getComputedStyle(stage).visibility + '/' + getComputedStyle(stage).opacity : '-'}`);
      setScreen(state.screen); // re-apply the screen classes too
      const ov = overlay();
      if (ov && state.lastPayload) {
        try { ov.clear(); ov.startTrack(state.lastPayload); } catch (_) {}
      }
      requestResync('blank stage');
    }
  }

  /* 'lyrics' (someone is singing) or 'logo' (music between singers) */
  function setScreen(screen) {
    state.screen = screen === 'logo' ? 'logo' : 'lyrics';
    const logo = screen === 'logo';
    document.body.classList.toggle('lw-screen-logo', logo);
    document.documentElement.classList.toggle('lw-screen-logo', logo); // the lyrics renderer lives outside <body>
    const L = window.LyricVibeLogoScreen;
    if (L) { if (logo) L.start(); else L.stop(); }
  }

  function setMode(mode, persist = true) {
    state.mode = mode === 'karaoke' ? 'karaoke' : 'theme';
    document.body.classList.toggle('lw-mode-theme', state.mode === 'theme');
    document.body.classList.toggle('lw-mode-karaoke', state.mode === 'karaoke');
    document.documentElement.classList.toggle('lw-mode-karaoke', state.mode === 'karaoke'); // #lvx-root lives outside <body>
    if (persist) {
      try { chrome.storage.local.set({ [MODE_KEY]: state.mode }); } catch (_) {}
    }
  }

  /* ── Cover art background ── */
  let artUrl = '';
  function setArtwork(url) {
    if (!url || url === artUrl) return;
    const img = new Image();
    img.onload = () => {
      artUrl = url;
      el.bg.style.backgroundImage = `url("${url.replace(/"/g, '%22')}")`;
      el.bg.classList.add('lw-has-art');
      el.cover.src = url;
      el.cover.hidden = false;
    };
    img.src = url;
  }

  /* ── Karaoke check badge ── */
  function setQuality(q) {
    if (!q || !q.level) {
      el.quality.hidden = true;
      return;
    }
    el.quality.hidden = false;
    el.quality.dataset.level = q.level;
    el.qualityLabel.textContent = q.label || '';
    el.qualityReason.textContent = Array.isArray(q.reasons) ? q.reasons.join(' · ') : '';
    el.quality.title = el.qualityReason.textContent;
  }

  /* ── Controls ── */
  function setScale(value, persist = true) {
    state.scale = Math.min(2, Math.max(0.5, Math.round(value * 10) / 10));
    document.documentElement.style.setProperty('--lw-scale', String(state.scale));
    const ov = overlay();
    if (ov) { try { ov.setFontScale(state.scale); } catch (_) {} }
    if (persist) {
      try { chrome.storage.local.set({ [SCALE_KEY]: state.scale }); } catch (_) {}
    }
  }

  // Window-level fullscreen (same as F11): fills the screen the window is on.
  function toggleFullscreen() {
    try {
      chrome.windows.getCurrent((win) => {
        if (!win) return;
        chrome.windows.update(win.id, { state: win.state === 'fullscreen' ? 'normal' : 'fullscreen' });
      });
    } catch (_) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  }

  // No buttons on the TV: everything is driven from the laptop toolbar.
  // (Keyboard shortcuts stay as a fallback if someone is at the TV.)

  document.addEventListener('keydown', (event) => {
    if (event.key === 'f' || event.key === 'F') { event.preventDefault(); toggleFullscreen(); }
    if (event.key === 'm' || event.key === 'M') { event.preventDefault(); setMode(state.mode === 'theme' ? 'karaoke' : 'theme'); }
    if (event.key === '+' || event.key === '=') { event.preventDefault(); setScale(state.scale + 0.1); }
    if (event.key === '-' || event.key === '_') { event.preventDefault(); setScale(state.scale - 0.1); }
  });

  /* Hide the toolbar and cursor when the mouse is idle (clean TV output) */
  let idleTimer = 0;
  function wake() {
    document.body.classList.remove('lw-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => document.body.classList.add('lw-idle'), 2500);
  }
  document.addEventListener('mousemove', wake);
  wake();

  /* Remember where the window lives (e.g. on the second monitor) */
  let lastBounds = '';
  function saveBounds() {
    if (document.fullscreenElement) return;
    try {
      chrome.windows.getCurrent((win) => {
        if (!win || win.state !== 'normal') return;
        storeBounds({ left: win.left, top: win.top, width: win.width, height: win.height });
      });
    } catch (_) {}
  }
  function storeBounds(bounds) {
    const key = JSON.stringify(bounds);
    if (key === lastBounds) return;
    lastBounds = key;
    try { chrome.storage.local.set({ [BOUNDS_KEY]: bounds }); } catch (_) {}
  }
  setInterval(saveBounds, 1000);
  window.addEventListener('beforeunload', saveBounds);

  try {
    chrome.storage.local.get(SCALE_KEY, (result) => {
      const saved = result && result[SCALE_KEY];
      if (Number.isFinite(saved)) setScale(saved, false);
    });
  } catch (_) {}

  // The window follows the theme chosen in the music tab (T there)
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.lvxTheme && changes.lvxTheme.newValue) {
        const ov = overlay();
        if (ov) ov.applyTheme(changes.lvxTheme.newValue);
      }
    });
  } catch (_) {}

  setMode('theme', false);
  try {
    chrome.storage.local.get(MODE_KEY, (result) => {
      if (result && result[MODE_KEY]) setMode(result[MODE_KEY], false);
    });
  } catch (_) {}

  showStatus('Connecting to the music tab…');
  // content.js loads after this file: hook it up, then connect to the tab
  if (window.LyricVibeLogoScreen) window.LyricVibeLogoScreen.init(document.getElementById('lw-logo'));
  window.addEventListener('load', () => {
    const ov = overlay();
    if (ov) {
      ov.setRemoteClock(nowLyricMs);
      ov.setFontScale(state.scale);
    }
    connect();
  });
  requestAnimationFrame(render);
})();
