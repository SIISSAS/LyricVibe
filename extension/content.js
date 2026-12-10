(function initLyricVibeOverlay() {
  /* ══════════════════════════════════════
     CONSTANTS & CONFIG
     ══════════════════════════════════════ */
  const DEFAULT_SYNC_OFFSET_MS = -80;
  const SYNC_NUDGE_MS = 250;      // one click; Shift = 1 s; hold to repeat
  const SYNC_NUDGE_BIG_MS = 1000;
  const THEMES = ['samay', 'flow', 'fire', 'neon', 'glass', 'hype', 'soft', 'clean', 'retro', 'elegant', 'aurora', 'matrix', 'vinyl', 'cosmic'];
  const THEME_LABELS = {
    flow: 'FLOW', samay: 'SAMAY', hype: 'HYPE', soft: 'SOFT', neon: 'NEON',
    clean: 'CLEAN', retro: 'RETRO', glass: 'GLASS', fire: 'FIRE', elegant: 'ELEGANT',
    aurora: 'AURORA', matrix: 'MATRIX', vinyl: 'VINYL', cosmic: 'COSMIC'
  };
  const ANIMATIONS = ['slam', 'fade-up', 'scale-pop', 'slide-left', 'slide-right', 'blur-in', 'glitch', 'typewriter', 'shatter', 'wave'];

  const SETUP_OPENERS = new Set([
    'after', 'although', 'and', 'as', 'before', 'because', 'but', 'even',
    'if', 'i', 'just', 'maybe', 'my', 'now', 'once', 'she', 'since', 'so',
    'still', 'that', 'the', 'then', 'they', 'though', 'till', 'until',
    'when', 'while', 'with', 'you'
  ]);
  const TAG_OPENERS = new Set(['is', 'are', 'was', 'were', 'not', 'no', 'never', 'only', 'all']);

  /* REMOTE mode: this same renderer also runs inside the floating lyrics
     window (lyrics-window.html), driven by the music tab's clock, so every
     theme and animation looks the same on the second screen. */
  const REMOTE = window.__LVX_REMOTE === true;

  /* Diagnostics: a short event log of the tab and the floating window.
     Shift+D copies it so it can be pasted to whoever is fixing a problem. */
  const diag = [];
  function dlog(...parts) {
    if (REMOTE) return;
    const d = new Date();
    const ts = d.toTimeString().slice(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0');
    diag.push(ts + ' ' + parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' '));
    if (diag.length > 400) diag.shift();
  }
  function copyDiag() {
    const text = ['3K-KoroKaraoKe ' + (chrome.runtime.getManifest ? chrome.runtime.getManifest().version : '') + ' · ' + navigator.userAgent, ...diag].join('\n');
    const done = () => setHud('Diagnóstico copiado: pegalo en el chat');
    try { navigator.clipboard.writeText(text).then(done, fallback); } catch (_) { fallback(); }
    function fallback() {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (_) { setHud('No se pudo copiar el diagnóstico', true); }
      ta.remove();
    }
  }

  /* If overlay already exists, just show it */
  if (window.__lyricVibeOverlay && window.__lyricVibeOverlay.show) {
    /* Only reuse the old overlay if its extension context is still alive.
       After an extension reload/update the old content script survives with a
       DEAD chrome.runtime: it can't answer LV_GET_HINTS, so song detection
       silently breaks until the page is refreshed. Detect that zombie and
       replace it instead of returning early. */
    const lvxOld = window.__lyricVibeOverlay;
    var lvxOldAlive = false; // var: hoisted so it's visible after this block
    try { lvxOldAlive = typeof lvxOld.ping === 'function' ? lvxOld.ping() : false; } catch (_) {}
    if (!lvxOldAlive) {
      try { if (typeof lvxOld.hide === 'function') lvxOld.hide(); } catch (_) {}
      try { const lvxEl = document.getElementById('lvx-root'); if (lvxEl) lvxEl.remove(); } catch (_) {}
      window.__lyricVibeOverlay = null;
      // (zombie replaced — fall through to full re-initialization below)
    }
    if (lvxOldAlive) {
      window.__lyricVibeOverlay.show();
      return;
    }
  }
  if (window.__lvxNeverTrue) { // no-op guard: absorbs a leftover legacy return statement
    return;
  }

  /* ══════════════════════════════════════
     STATE
     ══════════════════════════════════════ */
  const state = {
    active: false,
    lines: [],
    currentIndex: -1,
    currentMoment: null,
    revealTimers: [],
    rafId: 0,
    hudTimer: 0,
    trackTitle: '',
    lyricSource: '',
    syncOffsetMs: DEFAULT_SYNC_OFFSET_MS,
    fallbackStartMs: 0,
    fallbackMediaStartMs: 0,
    theme: 'samay',
    // Sync tracking for auto-adjustment
    lastMediaTime: 0,
    lastWallTime: 0,
    mediaDriftSamples: [],
    playbackRate: 1,
    // Real-time auto-calibration
    timingErrors: [],        // recent render timing errors vs LRC timestamp
    autoCalibrated: false,   // true after first calibration pass
    baseOffsetMs: DEFAULT_SYNC_OFFSET_MS, // original computed offset
    detectedSyncOffsetMs: DEFAULT_SYNC_OFFSET_MS, // genre/tempo-aware baseline for Auto Sync
    syncPreferenceVersion: 0, // prevents stale stored offsets from overriding an Auto Sync reset
    // Spotify-specific: polling for time from DOM
    spotifyPollInterval: 0,
    spotifyCurrentTimeMs: 0,
    spotifyLastPollWall: 0,
    spotifyPauseDetected: false,
    spotifyNullCount: 0,       // count of consecutive null time reads
    spotifyLastGoodWall: 0,    // last wall time when we got a non-null read
    isSpotify: false,
    // New: user preferences & track context
    fontScale: 1,              // user font size multiplier (+/- keys)
    liteMode: false,           // see-through mode (B key)
    trackKey: '',              // cache key for per-song offset memory
    trackDurationMs: 0,        // for the progress bar
    offsetWasRestored: false,  // true if offset loaded from per-song memory
    errorShown: false,         // true when error screen is up (observer stays active)
    quality: null,             // { level, label, reasons, auto, mark } — is this track singable?
    artworkUrl: '',            // cover art of the current track (for the lyrics window)
    screenMode: 'karaoke'      // 'karaoke' (lyrics on) | 'music' (logo, original voice)
  };

  /* ══════════════════════════════════════
     DOM CONSTRUCTION
     ══════════════════════════════════════ */
  /* A copy injected by an older or reloaded version of the extension lives in
     another isolated world, so the check above can't see it: its overlay
     stays in the page, darkens it and shows a second toolbar. Remove it. */
  if (!REMOTE) {
    document.querySelectorAll('#lvx-root').forEach((el) => { try { el.remove(); } catch (_) {} });
  }

  const root = document.createElement('div');
  root.id = 'lvx-root';
  // Lyrics must never go through Chrome's page translator (it turned "ME" into "YO")
  root.setAttribute('translate', 'no');
  root.classList.add('notranslate');
  /* Only the live copy carries this mark; content.css hides any #lvx-root
     without it. The old copy re-attaches its overlay whenever it updates its
     HUD, so it is also removed again each time it comes back. */
  root.setAttribute('data-lvx-live', '');
  if (!REMOTE) {
    try {
      new MutationObserver(() => {
        document.querySelectorAll('#lvx-root:not([data-lvx-live])').forEach((el) => { try { el.remove(); } catch (_) {} });
      }).observe(document.documentElement, { childList: true });
    } catch (_) {}
  }
  if (REMOTE) root.classList.add('lvx-remote');

  const stage = document.createElement('div');
  stage.className = 'lvx-stage';

  const hud = document.createElement('div');
  hud.className = 'lvx-hud';

  const hudLabel = document.createElement('span');
  hudLabel.className = 'lvx-hud-label';
  hudLabel.textContent = 'LYRICVIBE';

  const hudText = document.createElement('span');
  hudText.className = 'lvx-hud-text';
  hudText.textContent = 'Listo';

  const stopButton = document.createElement('button');
  stopButton.className = 'lvx-stop';
  stopButton.textContent = '✕';
  stopButton.title = 'Detener 3K (Esc)';
  stopButton.addEventListener('click', () => {
    try { chrome.runtime?.sendMessage({ type: 'LV_CONTENT_STOP' }).catch(() => {}); } catch (_) {}
    teardown();
  });

  /* Lyrics style: a drop-down list, so any style is one pick away
     (T / Shift+T still step through them). */
  const themeButton = document.createElement('select');
  themeButton.className = 'lvx-theme-btn lvx-theme-select';
  themeButton.title = 'Estilo de la letra (T siguiente · Shift+T anterior)';
  THEMES.forEach((t) => {
    const o = document.createElement('option');
    o.value = t;
    o.textContent = `✦ ${THEME_LABELS[t] || t.toUpperCase()}`;
    themeButton.appendChild(o);
  });
  themeButton.value = 'samay';
  themeButton.addEventListener('change', () => {
    applyTheme(themeButton.value);
    setHud(`Estilo: ${THEME_LABELS[themeButton.value]}`, false, false);
    themeButton.blur();
  });
  // keys typed while the list is focused must not trigger the shortcuts
  themeButton.addEventListener('keydown', (e) => e.stopPropagation());

  const syncEarlier = document.createElement('button');
  syncEarlier.className = 'lvx-sync-btn';
  syncEarlier.textContent = '◀ ANTES';
  syncEarlier.title = 'La letra llega tarde: mostrarla antes. Clic = 0,25 s · Shift+clic = 1 s · mantener apretado repite ([)';
  holdToRepeat(syncEarlier, (big) => nudgeSync(-(big ? SYNC_NUDGE_BIG_MS : SYNC_NUDGE_MS)));

  const syncLater = document.createElement('button');
  syncLater.className = 'lvx-sync-btn';
  syncLater.textContent = 'DESPUÉS ▶';
  syncLater.title = 'La letra se adelanta: mostrarla después. Clic = 0,25 s · Shift+clic = 1 s · mantener apretado repite (])';
  holdToRepeat(syncLater, (big) => nudgeSync(big ? SYNC_NUDGE_BIG_MS : SYNC_NUDGE_MS));

  function holdToRepeat(btn, fn) {
    let delay = 0, timer = 0;
    const stop = () => { clearTimeout(delay); clearInterval(timer); delay = timer = 0; };
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      fn(e.shiftKey);
      stop();
      delay = setTimeout(() => { timer = setInterval(() => fn(e.shiftKey), 180); }, 450);
    });
    ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach((ev) => btn.addEventListener(ev, stop));
    btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(e.shiftKey); } });
  }

  /* How far the lyrics are moved right now (− = shown earlier, + = later) */
  const offsetBadge = document.createElement('span');
  offsetBadge.className = 'lvx-offset-badge';
  offsetBadge.textContent = '0,00 s';
  offsetBadge.title = 'Corrimiento de la letra en este tema: − = antes, + = después';
  let lastBadgeMs = null;
  function paintOffsetBadge() {
    if (state.manualLines) { if (offsetBadge.textContent !== 'MANUAL') { offsetBadge.textContent = 'MANUAL'; offsetBadge.dataset.dir = ''; lastBadgeMs = null; } return; }
    if (state.followMode) { if (offsetBadge.textContent !== 'SIGUE VOZ') { offsetBadge.textContent = 'SIGUE VOZ'; offsetBadge.dataset.dir = ''; lastBadgeMs = null; } return; }
    const ms = Math.round(state.syncOffsetMs || 0);
    if (ms === lastBadgeMs) return;
    lastBadgeMs = ms;
    const sec = (Math.abs(ms) / 1000).toFixed(2).replace('.', ',');
    offsetBadge.textContent = ms === 0 ? '0,00 s' : `${ms < 0 ? '−' : '+'}${sec} s`;
    offsetBadge.dataset.dir = ms < 0 ? 'early' : ms > 0 ? 'late' : '';
  }
  setInterval(paintOffsetBadge, 300);

  const quickSyncButton = document.createElement('button');
  quickSyncButton.className = 'lvx-quick-sync-btn';
  quickSyncButton.textContent = '⟳ AUTO';
  quickSyncButton.title = 'Sincronía automática: borra el ajuste manual y recalibra este tema';
  quickSyncButton.addEventListener('click', () => quickSyncLyrics());

  /* Line by line, by ear: ▲ back to the previous line, ▼ on to the next one.
     Made for untimed lyrics (YouTube Music text without times); works with
     timed lyrics too. */
  const lineUpBtn = document.createElement('button');
  lineUpBtn.className = 'lvx-sync-btn lvx-line-btn';
  lineUpBtn.textContent = '▲ LÍNEA';
  lineUpBtn.title = 'Volver a la línea anterior (la letra se adelantó)';
  lineUpBtn.addEventListener('pointerdown', (e) => { if (e.button === 0) { e.preventDefault(); stepLine(-1); } });
  const lineDownBtn = document.createElement('button');
  lineDownBtn.className = 'lvx-sync-btn lvx-line-btn';
  lineDownBtn.textContent = '▼ LÍNEA';
  lineDownBtn.title = 'Pasar a la línea siguiente (la letra quedó atrás)';
  lineDownBtn.addEventListener('pointerdown', (e) => { if (e.button === 0) { e.preventDefault(); stepLine(1); } });

  const helpButton = document.createElement('button');
  helpButton.className = 'lvx-help-btn';
  helpButton.textContent = '?';
  helpButton.title = 'Atajos de teclado (? o H)';
  helpButton.addEventListener('click', () => toggleShortcutsPanel());

  const windowButton = document.createElement('button');
  windowButton.className = 'lvx-window-btn';
  windowButton.textContent = '⧉ VENTANA';
  windowButton.classList.add('lvx-win-main');
  windowButton.title = 'Abrir la letra en una ventana flotante para la TV o segunda pantalla (W)';
  const upNextBtn = document.createElement('button');
  upNextBtn.className = 'lvx-sync-btn lvx-upnext-btn';
  upNextBtn.textContent = '☰ LISTA';
  const paintUpNextBtn = () => {
    upNextBtn.classList.toggle('lvx-upnext-off', Boolean(state.upNextHidden));
    upNextBtn.title = state.upNextHidden ? 'Mostrar la lista de próximos temas' : 'Ocultar la lista de próximos temas';
  };
  upNextBtn.addEventListener('click', () => {
    state.upNextHidden = !state.upNextHidden;
    try { chrome.storage.local.set({ lvxUpNextHidden: state.upNextHidden }); } catch (_) {}
    paintUpNextBtn();
    upNext.hidden = state.upNextHidden || !state.upcoming.length;
  });
  try {
    chrome.storage.local.get('lvxUpNextHidden', (res) => {
      state.upNextHidden = Boolean(res && res.lvxUpNextHidden);
      paintUpNextBtn();
      if (state.upNextHidden) upNext.hidden = true;
    });
  } catch (_) { paintUpNextBtn(); }
  windowButton.addEventListener('click', () => openLyricsWindow());

  const qualityButton = document.createElement('button');
  qualityButton.className = 'lvx-quality-btn';
  qualityButton.hidden = true;
  qualityButton.title = 'Control de karaoke de este tema. Clic para marcarlo verificado / malo (K)';
  qualityButton.addEventListener('click', () => cycleQualityMark());

  /* Second-screen controls: shown only while the lyrics window is open, so
     the operator drives the TV from the laptop. */
  const remoteControls = document.createElement('div');
  remoteControls.className = 'lvx-remote-controls';
  const makeRemoteBtn = (label, title, action) => {
    const b = document.createElement('button');
    b.className = 'lvx-remote-btn';
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', () => windowBridgeBroadcast({ type: 'control', action }));
    return b;
  };
  const remoteLabel = document.createElement('span');
  remoteLabel.className = 'lvx-remote-label';
  remoteLabel.textContent = 'TV';
  remoteControls.append(
    remoteLabel,
    makeRemoteBtn('VISTA', 'Alterna la TV entre el estilo del plugin y la vista karaoke', 'mode'),
    makeRemoteBtn('A−', 'Letra más chica en la TV', 'smaller'),
    makeRemoteBtn('A+', 'Letra más grande en la TV', 'bigger'),
    makeRemoteBtn('⛶', 'Pantalla completa sí/no en la TV', 'fullscreen'),
    makeRemoteBtn('✕ TV', 'Cerrar la ventana de letra en la TV', 'close')
  );
  const logoInput = document.createElement('input');
  logoInput.type = 'file';
  logoInput.accept = 'image/*';
  logoInput.style.display = 'none';
  logoInput.addEventListener('change', () => {
    const file = logoInput.files && logoInput.files[0];
    if (file) saveBarLogo(file);
    logoInput.value = '';
  });
  const logoBtn = document.createElement('button');
  logoBtn.className = 'lvx-remote-btn';
  logoBtn.textContent = 'LOGO';
  logoBtn.title = 'Cargar el logo del bar para el modo MÚSICA (mejor PNG con fondo transparente)';
  logoBtn.addEventListener('click', () => logoInput.click());
  const logoResetBtn = document.createElement('button');
  logoResetBtn.className = 'lvx-remote-btn';
  logoResetBtn.textContent = '↺';
  logoResetBtn.title = 'Volver a los logos de Korotey incluidos (rotando)';
  logoResetBtn.addEventListener('click', () => {
    try { chrome.storage.local.remove('lvxBarLogo'); } catch (_) {}
    setHud('MUSIC mode: built-in Korotey logos');
  });
  // LOGO / ↺ buttons removed: the MUSIC scene (dinosaur runner) is enough
  void logoBtn; void logoResetBtn;

  function saveBarLogo(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 900;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        try {
          chrome.storage.local.set({ lvxBarLogo: c.toDataURL('image/png') });
          setHud('Bar logo saved — it shows on the TV in MUSIC mode');
        } catch (_) {
          setHud('Could not save the logo', true);
        }
      };
      img.onerror = () => setHud('That file is not an image', true);
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  /* Text size + see-through for the in-tab lyrics (hidden while the TV shows them) */
  const localControls = document.createElement('div');
  localControls.className = 'lvx-local-controls';
  const makeLocalBtn = (label, title, fn) => {
    const b = document.createElement('button');
    b.className = 'lvx-sync-btn';
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', fn);
    return b;
  };
  localControls.append(
    makeLocalBtn('A−', 'Letra más chica (-)', () => setFontScale(state.fontScale - 0.1)),
    makeLocalBtn('A+', 'Letra más grande (+)', () => setFontScale(state.fontScale + 0.1)),
  );
  const lyricsHereBtn = makeLocalBtn('👁 LETRA ACÁ', 'Mostrar también la letra sobre esta página (la oscurece). Apagado = la página queda clara', () => setLyricsHere(!state.lyricsHere));
  localControls.prepend(lyricsHereBtn);

  function setLyricsHere(on, persist = true) {
    state.lyricsHere = Boolean(on);
    root.classList.toggle('lvx-panel-only', !state.lyricsHere);
    lyricsHereBtn.classList.toggle('lvx-on', state.lyricsHere);
    if (persist) { try { chrome.storage.local.set({ lvxLyricsHere: state.lyricsHere }); } catch (_) {} }
    state.currentIndex = -999;
  }

  /* Vocal reducer (YouTube / YouTube Music): % of the lead voice removed,
     processed in this tab; audio keeps coming out of this computer. */
  const Vocals = window.LyricVibeVocals || null;
  const vocalControls = document.createElement('div');
  vocalControls.className = 'lvx-vocal-controls';
  const vocalLabel = document.createElement('span');
  vocalLabel.className = 'lvx-vocal-label';
  vocalLabel.textContent = 'VOZ ORIGINAL';
  /* The singer keeps hearing the original voice as a guide: the slider is an
     attenuation in dB (0 = original, max -24 dB), never a full removal. */
  const VOCAL_MAX_DB = 24;
  const dbToAmount = (db) => (db > 0 ? 1 - Math.pow(10, -db / 20) : 0);
  const vocalSlider = document.createElement('input');
  vocalSlider.type = 'range';
  vocalSlider.min = '0';
  vocalSlider.max = String(VOCAL_MAX_DB);
  vocalSlider.step = '1';
  vocalSlider.value = '0';
  vocalSlider.className = 'lvx-vocal-slider';
  vocalSlider.title = 'Cuánto se baja la voz principal (0 dB = tema original)';
  const vocalPresets = [0, 6, 9, 12].map((v) => {
    const b = document.createElement('button');
    b.className = 'lvx-vocal-preset';
    b.textContent = v === 0 ? 'NO' : `−${v} dB`;
    b.title = v === 0 ? 'Voz original'
      : v === 6 ? 'Voz guía, se escucha clara'
      : v === 9 ? 'Voz guía, se destaca el cantante (recomendado)'
      : 'Voz guía suave';
    b.addEventListener('click', () => { vocalSlider.value = String(v); applyVocalAmount(); });
    return b;
  });
  const vocalDb = () => Math.max(0, Math.min(VOCAL_MAX_DB, Number(vocalSlider.value) || 0));
  const vocalText = () => (vocalDb() > 0 ? `VOZ −${vocalDb()} dB` : 'VOZ ORIGINAL');
  /* DIRECT = filters, no delay, no "watery" sound; SPECTRAL = FFT method,
     more selective but ~90 ms late and can sound metallic. */
  let vocalMode = 'direct';
  try { if (localStorage.getItem('lvxVocalMode') === 'spectral') vocalMode = 'spectral'; } catch (_) {}
  const vocalModeBtn = document.createElement('button');
  vocalModeBtn.className = 'lvx-vocal-preset lvx-vocal-mode';
  const paintVocalMode = () => {
    vocalModeBtn.textContent = vocalMode === 'direct' ? 'DIRECTO' : 'ESPECTRAL';
    vocalModeBtn.title = vocalMode === 'direct'
      ? 'Directo: sin demora y sonido natural; el redoblante centrado también baja un poco. Clic para ESPECTRAL.'
      : 'Espectral: más selectivo, ~90 ms de demora, puede sonar metálico. Clic para DIRECTO.';
  };
  paintVocalMode();
  if (Vocals && Vocals.setMode) Vocals.setMode(vocalMode);
  vocalModeBtn.addEventListener('click', () => {
    vocalMode = vocalMode === 'direct' ? 'spectral' : 'direct';
    try { localStorage.setItem('lvxVocalMode', vocalMode); } catch (_) {}
    paintVocalMode();
    if (Vocals && Vocals.setMode) Vocals.setMode(vocalMode);
    applyVocalAmount();
  });
  vocalSlider.addEventListener('input', () => applyVocalAmount());
  /* Same level in MUSIC and KARAOKE: automatic gain + limiter on the output. */
  let normalizeOn = true;
  try { if (localStorage.getItem('lvxNormalize') === 'off') normalizeOn = false; } catch (_) {}
  const normBtn = document.createElement('button');
  normBtn.className = 'lvx-vocal-preset lvx-vocal-norm';
  const paintNorm = () => {
    normBtn.textContent = normalizeOn ? 'NIVEL PAREJO ✓' : 'NIVEL PAREJO ✗';
    normBtn.classList.toggle('lvx-mode-active', normalizeOn);
    normBtn.title = normalizeOn
      ? 'MÚSICA y KARAOKE salen al mismo volumen (ajuste automático + limitador). Clic para apagar.'
      : 'Apagado: el volumen cambia entre MÚSICA y KARAOKE. Clic para encender.';
  };
  paintNorm();
  const applyNormalize = async () => {
    if (!Vocals || !Vocals.setNormalize) return;
    await Vocals.setNormalize(normalizeOn, getMedia());
  };
  normBtn.addEventListener('click', () => {
    normalizeOn = !normalizeOn;
    try { localStorage.setItem('lvxNormalize', normalizeOn ? 'on' : 'off'); } catch (_) {}
    paintNorm();
    applyNormalize();
    setHud(normalizeOn ? 'Nivel parejo: MÚSICA y KARAOKE al mismo volumen' : 'Nivel parejo apagado');
  });
  vocalControls.append(vocalLabel, normBtn, vocalSlider, ...vocalPresets, vocalModeBtn);
  const vocalSupported = Boolean(Vocals) && location.hostname.includes('youtube.com');
  if (!vocalSupported) vocalControls.style.display = 'none';
  /* The chosen voice level is remembered: restore it when the plugin opens.
     Audio can only start after a click on the page, so it is applied again
     on the first click or key press. */
  if (vocalSupported && !REMOTE) {
    // the level matcher needs the audio routed through the page: on the first click
    const normFirst = () => {
      document.removeEventListener('pointerdown', normFirst, true);
      document.removeEventListener('keydown', normFirst, true);
      applyNormalize();
    };
    document.addEventListener('pointerdown', normFirst, true);
    document.addEventListener('keydown', normFirst, true);
    if (Vocals && Vocals.setNormalize) Vocals.setNormalize(normalizeOn, null);
    try {
      chrome.storage.local.get('lvxVocalDb', (res) => {
        const db = Number(res && res.lvxVocalDb);
        if (!Number.isFinite(db) || db <= 0) return;
        vocalSlider.value = String(Math.min(VOCAL_MAX_DB, db));
        applyVocalAmount();
        const again = () => {
          document.removeEventListener('pointerdown', again, true);
          document.removeEventListener('keydown', again, true);
          if (vocalDb() > 0) applyVocalAmount();
        };
        document.addEventListener('pointerdown', again, true);
        document.addEventListener('keydown', again, true);
      });
    } catch (_) {}
  }

  /* ── Voice follower (untimed lyrics only) ──
     YouTube Music's untimed lyrics have no timing. Instead of a fixed pace,
     listen to the voice band of the original song: the first line waits for
     the voice, each new sung phrase moves to the next line, and during
     instrumental parts the lyrics hold. It drives the lyric clock (through
     the sync offset), so the TV window follows by itself. Approximate. */
  const VF = { listening: false, ready: false, x: 0, hist: [], active: false, onSince: 0, offSince: 0, lastEnd: 0, onsets: 0 };
  // state.followBias: what ANTES / DESPUÉS added while following the voice
  function followSetLyric(mediaMs, lyricMs) { state.syncOffsetMs = mediaMs - lyricMs + (state.followBias || 0); }

  /* ▲ / ▼: put the lyrics on the previous / next line right now. */
  function stepLine(dir) {
    const L = state.lines;
    if (!state.active || !L.length || REMOTE) { setHud('No hay letra cargada', true); return; }
    if (state.manualLines) {
      state.manualIndex = Math.max(0, Math.min(L.length - 1, (state.manualIndex || 0) + dir));
      manualHold();
      state.currentIndex = -999;
      state._flowLastIndex = -999;
      dlog('line-step', 'manual', dir > 0 ? 'next' : 'previous', 'to', state.manualIndex + 1, 'of', L.length);
      setHud(`Línea ${state.manualIndex + 1} de ${L.length}${dir > 0 ? ' ▼' : ' ▲'}`);
      return;
    }
    const mediaMs = getMediaTimeMs();
    const i = findActiveIndex(mediaMs - state.syncOffsetMs);
    const target = Math.max(0, Math.min(L.length - 1, (i < 0 ? -1 : i) + dir));
    const lyricMs = L[target].time + 1;
    const keepBias = state.followBias || 0;
    state.syncOffsetMs = mediaMs - lyricMs + keepBias;
    if (state.followMode) { state.followStarted = true; state.followFrozen = false; VF.manualAt = performance.now(); }
    state.autoCalibrated = true;
    state.timingErrors = [];
    state.currentIndex = -999;
    state._flowLastIndex = -999;
    dlog('line-step', dir > 0 ? 'next' : 'previous', 'to', target + 1, 'of', L.length);
    setHud(`Línea ${target + 1} de ${L.length}${dir > 0 ? ' ▼' : ' ▲'}`);
  }
  /* Untimed lyrics are manual: the lyric clock is pinned to the line the
     operator chose with ▲ / ▼ and never moves on by itself. */
  function manualHold() {
    const L = state.lines;
    if (!state.manualLines || !state.active || !L.length) return;
    const idx = Math.max(0, Math.min(L.length - 1, state.manualIndex || 0));
    state.syncOffsetMs = getMediaTimeMs() - (L[idx].time + 1);
  }
  if (!REMOTE) setInterval(manualHold, 40);
  function followOnVoiceStart(gapMs) {
    VF.onsets += 1;
    const L = state.lines;
    const mediaMs = getMediaTimeMs();
    const lyric = mediaMs - state.syncOffsetMs;
    if (!state.followStarted) { state.followStarted = true; followSetLyric(mediaMs, L[0].time + 1); dlog('follower', 'voice starts, line 0'); return; }
    dlog('follower', 'onset', 'gap', Math.round(gapMs), 'media', Math.round(mediaMs), 'frozen', Boolean(state.followFrozen));
    if (gapMs < 300) return;                       // a breath inside the phrase
    if (VF.manualAt && performance.now() - VF.manualAt < 1500) return; // the operator just placed the line
    const i = findActiveIndex(lyric);
    const cur = L[Math.max(0, i)], next = L[i + 1];
    if (!cur || !next) return;
    const est = Math.max(1200, next.time - cur.time);
    if (state.followFrozen || lyric - cur.time > est * 0.4) {
      followSetLyric(mediaMs, next.time + 1);
      state.currentIndex = -999;
    }
  }
  function followTick() {
    if (REMOTE || !state.followMode || !state.active || !state.lines.length || state.screenMode === 'music' || !Vocals) {
      state.followFrozen = false;
      return;
    }
    const media = getMedia();
    if (!media || media.paused) return;
    if (!VF.listening) {
      VF.listening = true;
      Vocals.listen(media).then((ok) => { dlog('follower', ok ? 'listening' : 'cannot listen (click the page once)'); if (!ok) setTimeout(() => { VF.listening = false; }, 3000); });
      return;
    }
    const lv = Vocals.voiceLevels();
    if (!lv) return;
    const now = performance.now();
    const c = Math.max(-10, Math.min(30, lv.midBand - lv.sideBand));
    const raw = c * 0.5 + (lv.midBand - lv.midFull);
    // smooth (~200 ms) so drum hits and bass pulses do not count as voice
    VF.x = VF.ready ? VF.x + (raw - VF.x) * 0.4 : raw;
    VF.ready = true;
    VF.hist.push(VF.x);
    if (VF.hist.length > 400) VF.hist.shift();            // last 20 s
    if (VF.hist.length < 40) return;                      // learn for 2 s first
    const sorted = VF.hist.slice().sort((p, q) => p - q);
    const base = sorted[Math.floor(sorted.length * 0.1)];   // the quiet (no voice) level
    const top = sorted[Math.floor(sorted.length * 0.95)];
    const spread = Math.max(8, top - base);
    const loud = lv.midBand > -55;
    if (window.__lvxFollowDebug && (VF.dbg = (VF.dbg || 0) + 1) % 10 === 0) dlog('fdbg', Math.round(getMediaTimeMs()), 'x', VF.x.toFixed(1), 'base', base.toFixed(1), 'top', top.toFixed(1), 'mb', lv.midBand.toFixed(1), 'sb', lv.sideBand.toFixed(1), 'mf', lv.midFull.toFixed(1), 'act', VF.active);
    const hi = loud && VF.x > base + spread * 0.5;
    const lo = !loud || VF.x < base + spread * 0.35;
    if (!VF.active) {
      if (hi) { if (!VF.onSince) VF.onSince = now; if (now - VF.onSince > 150) { VF.active = true; VF.offSince = 0; followOnVoiceStart(VF.lastEnd ? now - VF.lastEnd : 1e9); } }
      else VF.onSince = 0;
    } else if (lo) { if (!VF.offSince) VF.offSince = now; if (now - VF.offSince > 250) { VF.active = false; VF.onSince = 0; VF.lastEnd = now - 250; } }
    else VF.offSince = 0;

    // hold the lyrics: before the voice starts, and during long silences
    const L = state.lines;
    const mediaMs = getMediaTimeMs();
    const lyric = mediaMs - state.syncOffsetMs;
    if (!state.followStarted) { followSetLyric(mediaMs, L[0].time + 1); state.followFrozen = true; return; }
    const i = findActiveIndex(lyric);
    const next = L[i + 1];
    const silentFor = VF.active ? 0 : (VF.lastEnd ? now - VF.lastEnd : 0);
    if (next && silentFor > 1200 && lyric > next.time - 60) { followSetLyric(mediaMs, next.time - 60); state.followFrozen = true; }
    else state.followFrozen = false;
  }
  if (!REMOTE) setInterval(followTick, 50);

  function setScreenMode(mode) {
    state.screenMode = mode === 'music' ? 'music' : 'karaoke';
    dlog('screen', state.screenMode);
    if (Vocals && Vocals.levelInfo) setTimeout(() => { const li = Vocals.levelInfo(); if (li) dlog('level', state.screenMode, 'in', li.inDb, 'gain', li.gainDb, 'out', li.outDb); }, 4000);
    const music = state.screenMode === 'music';
    root.classList.toggle('lvx-music', music);
    karaokeBtn.classList.toggle('lvx-mode-active', !music);
    musicBtn.classList.toggle('lvx-mode-active', music);
    vocalSlider.disabled = music;
    vocalPresets.forEach((b) => { b.disabled = music; });
    vocalModeBtn.disabled = music;
    if (!music && state.active && state.lines.length) windowBridgeBroadcast(windowTrackPayload());
    windowBridgeBroadcast({ type: 'screen', screen: music ? 'logo' : 'lyrics' });
    if (Vocals && vocalSupported) {
      // MUSIC = original song; KARAOKE = back to the voice level chosen for singing
      Vocals.setAmount(music ? 0 : dbToAmount(vocalDb()), getMedia());
    }
    vocalLabel.textContent = music ? 'VOZ ORIGINAL' : vocalText();
    setHud(music ? 'MÚSICA: tema original, escena en la TV' : 'KARAOKE: letra en pantalla, voz al nivel elegido');
    state.currentIndex = -999;
  }

  async function applyVocalAmount() {
    if (Vocals && Vocals.setKaraokeLevel) Vocals.setKaraokeLevel(vocalDb());
    if (state.screenMode === 'music') return;
    const db = vocalDb();
    try { chrome.storage.local.set({ lvxVocalDb: db }); } catch (_) {}
    vocalLabel.textContent = vocalText();
    vocalControls.classList.toggle('lvx-vocal-on', db > 0);
    if (!Vocals) return;
    const ok = await Vocals.setAmount(dbToAmount(db), getMedia());
    if (!ok && db > 0) setHud('El reductor de voz no pudo arrancar en este reproductor', true);
    else if (db > 0) setHud(vocalMode === 'direct' ? `Voz guía −${db} dB · directo, sin demora` : `Voz guía −${db} dB · espectral, letra atrasada ${Math.round(Vocals.latencyMs)} ms para coincidir`);
    else setHud('Voz original');
    state.currentIndex = -999;
  }

  /* If the player swaps its media element, re-attach the reducer */
  if (vocalSupported) {
    setInterval(() => {
      const m = getMedia();
      if (Vocals.amount > 0 && m && m !== Vocals.media) Vocals.attach(m);
    }, 2000);
  }

  /* KARAOKE / MUSIC switch — the operator's main control.
     KARAOKE: someone sings → animated lyrics + chosen voice reduction.
     MUSIC: breaks / next singer getting ready → original song, no lyrics,
     the bar's animated logo on the TV. */
  const modeSwitch = document.createElement('div');
  modeSwitch.className = 'lvx-mode-switch';
  const karaokeBtn = document.createElement('button');
  karaokeBtn.className = 'lvx-mode-btn lvx-mode-karaoke';
  karaokeBtn.textContent = '🎤 KARAOKE';
  karaokeBtn.title = 'Alguien canta: muestra la letra y baja la voz';
  karaokeBtn.addEventListener('click', () => setScreenMode('karaoke'));
  const musicBtn = document.createElement('button');
  musicBtn.className = 'lvx-mode-btn lvx-mode-music';
  musicBtn.textContent = '♪ MÚSICA';
  musicBtn.title = 'Pausa / próximo cantante: tema original, sin letra, escena en la TV';
  musicBtn.addEventListener('click', () => setScreenMode('music'));
  modeSwitch.append(karaokeBtn, musicBtn);
  karaokeBtn.classList.add('lvx-mode-active');

  /* Floating control panel: drag it anywhere, minimize it, and it never
     darkens the page (in-tab lyrics are off unless LYRICS HERE is on). */
  const dragHandle = document.createElement('span');
  dragHandle.className = 'lvx-drag';
  dragHandle.textContent = '⠿';
  dragHandle.title = 'Arrastrar para mover el panel';
  const minButton = document.createElement('button');
  minButton.className = 'lvx-min-btn';
  minButton.textContent = '▾';
  minButton.title = 'Achicar / agrandar el panel';
  minButton.addEventListener('click', () => {
    const min = !dock.classList.contains('lvx-dock-min');
    dock.classList.toggle('lvx-dock-min', min);
    minButton.textContent = min ? '▸' : '▾';
    try { chrome.storage.local.set({ lvxDockMin: min }); } catch (_) {}
  });

  /* Two fixed layouts built from the same buttons (CSS grid decides where
     each one goes): A = wide, three columns (timing | voice | TV screen);
     D = narrow column on one side, so YouTube Music stays visible.
     Every cell has a fixed size, so nothing moves when a label changes. */
  const cellLabel = (text) => { const l = document.createElement('span'); l.className = 'lvx-cell-label'; l.textContent = text; return l; };
  const panelTitle = document.createElement('span');
  panelTitle.className = 'lvx-panel-title';
  panelTitle.textContent = 'CONTROL KARAOKE';
  const topBar = document.createElement('div');
  topBar.className = 'lvx-top';
  topBar.append(dragHandle, minButton, panelTitle, modeSwitch, qualityButton, helpButton, stopButton);
  quickSyncButton.textContent = '⟳ AUTO';
  const syncCell = document.createElement('div');
  syncCell.className = 'lvx-cell lvx-sync-cell';
  syncCell.append(cellLabel('SINCRO DE LETRA'), syncEarlier, offsetBadge, syncLater, lineUpBtn, quickSyncButton, lineDownBtn);
  vocalControls.classList.add('lvx-cell');
  const tvCell = document.createElement('div');
  tvCell.className = 'lvx-cell lvx-tv-cell';
  tvCell.append(cellLabel('PANTALLA TV'), remoteControls, localControls, themeButton);
  const layoutBtn = document.createElement('button');
  layoutBtn.className = 'lvx-sync-btn lvx-layout-btn';
  const foot = document.createElement('div');
  foot.className = 'lvx-foot';
  /* Panel see-through: 40 % (very transparent) … 100 % (solid) */
  const alphaBox = document.createElement('label');
  alphaBox.className = 'lvx-alpha';
  alphaBox.title = 'Transparencia del panel y de la lista';
  const alphaText = document.createElement('span');
  alphaText.textContent = 'OPACIDAD';
  const alphaSlider = document.createElement('input');
  alphaSlider.type = 'range'; alphaSlider.min = '40'; alphaSlider.max = '100'; alphaSlider.step = '5'; alphaSlider.value = '95';
  alphaSlider.className = 'lvx-alpha-slider';
  const setPanelAlpha = (v, persist = true) => {
    const n = Math.max(40, Math.min(100, Number(v) || 95));
    alphaSlider.value = String(n);
    root.style.setProperty('--lvx-pa', String(n / 100));
    if (persist) { try { chrome.storage.local.set({ lvxPanelAlpha: n }); } catch (_) {} }
  };
  alphaSlider.addEventListener('input', () => setPanelAlpha(alphaSlider.value));
  alphaBox.append(alphaText, alphaSlider);
  foot.append(hudLabel, hudText, alphaBox, upNextBtn, layoutBtn);
  hud.append(topBar, syncCell, vocalControls, windowButton, tvCell, foot);

  let panelLayout = 'a';
  function setPanelLayout(layout, persist = true) {
    panelLayout = layout === 'd' ? 'd' : 'a';
    hud.classList.toggle('lvx-lay-a', panelLayout === 'a');
    hud.classList.toggle('lvx-lay-d', panelLayout === 'd');
    dock.classList.toggle('lvx-dock-d', panelLayout === 'd');
    layoutBtn.textContent = panelLayout === 'a' ? '⇆ LATERAL' : '⇆ ANCHO';
    layoutBtn.title = panelLayout === 'a'
      ? 'Pasar el panel a una columna angosta al costado (no tapa YouTube Music)'
      : 'Pasar el panel a tres columnas anchas';
    if (persist) { try { chrome.storage.local.set({ lvxPanelLayout: panelLayout }); } catch (_) {} }
    dlog('layout', panelLayout);
    if (typeof fitPanel === 'function') fitPanel();
  }
  layoutBtn.addEventListener('click', () => setPanelLayout(panelLayout === 'a' ? 'd' : 'a'));
  hud.classList.add('lvx-lay-a');
  layoutBtn.textContent = '⇆ LATERAL';
  layoutBtn.title = 'Pasar el panel a una columna angosta al costado (no tapa YouTube Music)';

  /* Up next: karaoke check of the following tracks in the queue/playlist,
     looked up ahead of time (also pre-loads their lyrics for instant start). */
  const upNext = document.createElement('div');
  upNext.className = 'lvx-upnext';
  upNext.hidden = true;

  /* Next-line preview (bottom center) */
  const preview = document.createElement('div');
  preview.className = 'lvx-preview';

  /* Song progress bar (bottom edge) */
  const progress = document.createElement('div');
  progress.className = 'lvx-progress';
  const progressFill = document.createElement('div');
  progressFill.className = 'lvx-progress-fill';
  progress.appendChild(progressFill);

  /* Keyboard shortcuts help panel */
  let shortcutsAutoHideTimer = 0;
  const shortcutsPanel = document.createElement('div');
  shortcutsPanel.className = 'lvx-shortcuts-panel';
  shortcutsPanel.innerHTML = [
    '<div class="lvx-shortcuts-header">',
    '  <span class="lvx-shortcuts-title">ATAJOS DE TECLADO</span>',
    '  <button class="lvx-shortcuts-close">✕</button>',
    '</div>',
    '<div class="lvx-shortcuts-grid">',
    '  <div class="lvx-shortcut-row">',
    '    <span class="lvx-key-badge">T</span><span class="lvx-shortcut-sep">/</span><span class="lvx-key-badge">Shift+T</span>',
    '    <span class="lvx-shortcut-desc">Cambiar estilo adelante / atrás</span>',
    '  </div>',
    '  <div class="lvx-shortcut-row">',
    '    <span class="lvx-key-badge">[</span><span class="lvx-shortcut-sep">/</span><span class="lvx-key-badge">]</span>',
    '    <span class="lvx-shortcut-desc">Adelantar / atrasar la letra</span>',
    '  </div>',
    '  <div class="lvx-shortcut-row">',
    '    <span class="lvx-key-badge">⟳ SYNC</span>',
    '    <span class="lvx-shortcut-desc">Borrar el ajuste manual y recalibrar este tema</span>',
    '  </div>',
    '  <div class="lvx-shortcut-row">',
    '    <span class="lvx-key-badge">+</span><span class="lvx-shortcut-sep">/</span><span class="lvx-key-badge">−</span>',
    '    <span class="lvx-shortcut-desc">Agrandar / achicar la letra</span>',
    '  </div>',
    '  <div class="lvx-shortcut-row">',
    '    <span class="lvx-key-badge">B</span>',
    '    <span class="lvx-shortcut-desc">Modo transparente sí/no</span>',
    '  </div>',
    '  <div class="lvx-shortcut-row">',
    '    <span class="lvx-key-badge">K</span>',
    '    <span class="lvx-shortcut-desc">Marcar este tema: verificado → malo → automático</span>',
    '  </div>',
    '  <div class="lvx-shortcut-row">',
    '    <span class="lvx-key-badge">W</span>',
    '    <span class="lvx-shortcut-desc">Abrir la letra en ventana flotante (TV)</span>',
    '  </div>',
    '  <div class="lvx-shortcut-row">',
    '    <span class="lvx-key-badge">Esc</span>',
    '    <span class="lvx-shortcut-desc">Cerrar 3K</span>',
    '  </div>',
    '  <div class="lvx-shortcut-row">',
    '    <span class="lvx-key-badge">?</span><span class="lvx-shortcut-sep">/</span><span class="lvx-key-badge">H</span>',
    '    <span class="lvx-shortcut-desc">Mostrar / ocultar este panel</span>',
    '  </div>',
    '  <div class="lvx-shortcut-row">',
    '    <span class="lvx-key-badge">Shift+D</span>',
    '    <span class="lvx-shortcut-desc">Copiar diagnóstico (para reportar un problema)</span>',
    '  </div>',
    '</div>',
    '<div class="lvx-shortcuts-footer">Sync offsets are remembered per song</div>',
  ].join('\n');
  shortcutsPanel.querySelector('.lvx-shortcuts-close').addEventListener('click', () => toggleShortcutsPanel(false));

  const dock = document.createElement('div');
  dock.className = 'lvx-dock';
  dock.append(hud);
  upNext.classList.add('lvx-upnext-free');
  if (!REMOTE) root.classList.add('lvx-panel-only');
  root.append(stage, preview, progress, dock, upNext, shortcutsPanel);

  /* Theme ambience (fx.js): runs only where the lyrics are on screen —
     the TV window, or this tab when no window is open — in KARAOKE mode. */
  var FX = window.LyricVibeFX || null; // var: functions above may run before this line
  if (FX) {
    FX.mount(stage);
    FX.setTheme(state.theme);
    const fxSync = () => {
      const visible = (REMOTE || !root.classList.contains('lvx-windowed')) && root.classList.contains('lvx-active') &&
        !root.classList.contains('lvx-music') && !root.classList.contains('lvx-lite') &&
        !document.documentElement.classList.contains('lw-mode-karaoke') && !document.documentElement.classList.contains('lw-screen-logo');
      FX.setEnabled(visible);
    };
    setInterval(fxSync, 700);
    setTimeout(fxSync, 50);

    /* Guard for slow graphics: if the screen drops below ~40 frames per
       second for 3 s while the effects run, switch to light effects (no
       ambience animation, no glow filters; the 3D exits stay). */
    let fxFrames = 0, fxSlowSecs = 0;
    const fxCount = () => { fxFrames++; if (!root.classList.contains('lvx-fx-low')) requestAnimationFrame(fxCount); };
    requestAnimationFrame(fxCount);
    const fxWatch = setInterval(() => {
      const watching = !document.hidden && root.classList.contains('lvx-active') && !root.classList.contains('lvx-music') &&
        (REMOTE || !root.classList.contains('lvx-windowed')) && !['samay', 'clean', 'flow'].includes(state.theme);
      const fps = fxFrames; fxFrames = 0;
      if (!watching || fps === 0 || window.__lvxFxNoGuard) { fxSlowSecs = 0; return; }   // fps 0: window covered, frames paused on purpose
      fxSlowSecs = fps < 40 ? fxSlowSecs + 1 : 0;
      if (fxSlowSecs >= 3) {
        root.classList.add('lvx-fx-low');
        clearInterval(fxWatch);
        dlog('fx', 'light effects on: ' + fps + ' fps with ' + state.theme);
      }
    }, 1000);
  }
  document.documentElement.appendChild(root);

  /* The up-next list is its own floating box: drag it by its title bar and
     park it beside the panel. Its place is remembered. */
  let upNextPos = null;
  function placeUpNext(x, y) {
    if (x === undefined) {
      if (upNextPos) { x = upNextPos.x; y = upNextPos.y; } else {
        const d = dock.getBoundingClientRect();
        x = d.right + 10; y = d.top;
        if (x + 300 > window.innerWidth) { x = d.left; y = d.top - 200; }
      }
    }
    const w = upNext.offsetWidth || 340, h = upNext.offsetHeight || 120;
    x = clamp(x, 0, Math.max(0, window.innerWidth - w));
    y = clamp(y, 0, Math.max(0, window.innerHeight - h));
    upNext.style.left = `${x}px`;
    upNext.style.top = `${y}px`;
    return { x, y };
  }
  (() => {
    let drag = null;
    upNext.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('.lvx-upnext-head')) return;
      const r = upNext.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      upNext.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    upNext.addEventListener('pointermove', (e) => { if (drag) placeUpNext(e.clientX - drag.dx, e.clientY - drag.dy); });
    upNext.addEventListener('pointerup', (e) => {
      if (!drag) return;
      upNextPos = placeUpNext(e.clientX - drag.dx, e.clientY - drag.dy);
      drag = null;
      try { chrome.storage.local.set({ lvxUpNextPos: upNextPos }); } catch (_) {}
    });
    try {
      chrome.storage.local.get(['lvxUpNextPos', 'lvxPanelAlpha'], (r) => {
        if (r && r.lvxUpNextPos && Number.isFinite(r.lvxUpNextPos.x)) upNextPos = r.lvxUpNextPos;
        setPanelAlpha(r && r.lvxPanelAlpha ? r.lvxPanelAlpha : 95, false);
        placeUpNext();
      });
    } catch (_) {}
  })();
  const placeUpNextDefault = () => placeUpNext();
  window.addEventListener('resize', placeUpNextDefault);

  /* The panel is drawn at one fixed size and scaled down as a whole on a
     narrow window, so its rows never re-flow and buttons keep their place. */
  const PANEL_W = 780;     // layout A: fixed design width
  const PANEL_D_H = 640;   // layout D: about its full height
  function fitPanel() {
    const z = panelLayout === 'd'
      ? Math.min(1, (window.innerHeight - 16) / PANEL_D_H)
      : Math.min(1, (window.innerWidth - 24) / PANEL_W);
    const zoom = String(Math.max(0.55, Math.round(z * 100) / 100));
    hud.style.zoom = zoom;
    // keep the whole panel on screen after a resize or a layout change
    requestAnimationFrame(() => {
      const r = dock.getBoundingClientRect();
      if (r.right > window.innerWidth) dock.style.left = `${Math.max(0, window.innerWidth - r.width - 8)}px`;
      if (r.bottom > window.innerHeight) {
        dock.style.top = `${Math.max(0, window.innerHeight - r.height - 8)}px`;
        dock.style.bottom = 'auto';
      } else if (r.top < 0) {
        dock.style.top = '8px';
        dock.style.bottom = 'auto';
      }
      if (!upNextPos) placeUpNext();
    });
  }
  window.addEventListener('resize', fitPanel);
  fitPanel();
  try {
    chrome.storage.local.get('lvxPanelLayout', (res) => { setPanelLayout(res && res.lvxPanelLayout === 'a' ? 'a' : 'd', false); });
  } catch (_) {}
  setTimeout(placeUpNextDefault, 500);

  /* Dragging the panel */
  (() => {
    let drag = null;
    const place = (x, y) => {
      const r = dock.getBoundingClientRect();
      x = clamp(x, 0, Math.max(0, window.innerWidth - r.width));
      y = clamp(y, 0, Math.max(0, window.innerHeight - r.height));
      dock.style.left = `${x}px`;
      dock.style.top = `${y}px`;
      dock.style.bottom = 'auto';
      if (!upNextPos) placeUpNext();
      return { x, y };
    };
    dragHandle.addEventListener('pointerdown', (e) => {
      const r = dock.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      dragHandle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    dragHandle.addEventListener('pointermove', (e) => { if (drag) place(e.clientX - drag.dx, e.clientY - drag.dy); });
    dragHandle.addEventListener('pointerup', (e) => {
      if (!drag) return;
      const pos = place(e.clientX - drag.dx, e.clientY - drag.dy);
      drag = null;
      try { chrome.storage.local.set({ lvxDockPos: pos }); } catch (_) {}
    });
    try {
      chrome.storage.local.get(['lvxDockPos', 'lvxDockMin', 'lvxLyricsHere'], (r) => {
        if (r && r.lvxDockPos && Number.isFinite(r.lvxDockPos.x)) requestAnimationFrame(() => place(r.lvxDockPos.x, r.lvxDockPos.y));
        if (r && r.lvxDockMin) minButton.click();
        if (r && r.lvxLyricsHere && !REMOTE) setLyricsHere(true, false);
      });
    } catch (_) {}
  })();

  window.__lyricVibeOverlay = {
    // Health check: returns false once this script's extension context dies
    // (extension reloaded/updated), so the next injection knows to replace us.
    ping() {
      try { return Boolean(chrome && chrome.runtime && chrome.runtime.id); }
      catch (_) { return false; }
    },
    show,
    hide: teardown,
    hints: getPageHints,
    // Used by the floating window (REMOTE mode)
    startTrack: (payload) => startTrack(payload),
    applyTheme: (name) => { if (THEMES.includes(name)) applyTheme(name); },
    setFontScale: (scale) => setFontScale(scale),
    setRemoteClock: (fn) => { state.remoteClock = typeof fn === 'function' ? fn : null; },
    clear: () => {
      cancelLoop();
      clearRevealTimers();
      flowTeardown();
      state.active = false;
      state.lines = [];
      state.manualLines = false;
      state.currentIndex = -1;
      state.currentMoment = null;
      stage.textContent = '';
      preview.textContent = '';
    }
  };

  setHud('Listo. Poné un tema y tocá 3K.', false, true);

  /* Load saved preferences (theme, font scale, lite mode) */
  try {
    chrome.storage.local.get(['lvxTheme', 'lvxFontScale', 'lvxLiteMode', 'lvxAutoFlowPrev'], (result) => {
      if (result && result.lvxTheme && THEMES.includes(result.lvxTheme)) {
        applyTheme(result.lvxTheme, true);
      }
      if (!REMOTE && result && result.lvxAutoFlowPrev && THEMES.includes(result.lvxAutoFlowPrev)) state.autoFlowPrev = result.lvxAutoFlowPrev;
      if (result && Number.isFinite(result.lvxFontScale)) {
        if (!REMOTE) state.fontScale = clamp(result.lvxFontScale, 0.6, 1.6);
      }
      if (result && result.lvxLiteMode) {
        state.liteMode = true;
        root.classList.add('lvx-lite');
      }
    });
  } catch (_) {}

  /* Detect if we're on Spotify */
  state.isSpotify = location.hostname.includes('spotify.com');

  /* Universal track-change observer: auto-refresh when song changes
     on ANY supported platform (YouTube Music, SoundCloud, Spotify, etc.) */
  if (!REMOTE) setupTrackChangeObserver();
  if (!REMOTE && location.hostname.includes('music.youtube.com')) startLyricsWatchdog();

  /* Lyrics watchdog (YouTube Music): when a new song has been playing for a
     few seconds and the lyrics shown still belong to no song or to the
     previous one, ask for them again (what a manual seek used to fix).
     At most two retries per song. */
  function pageTrackKey() {
    const h = getPageHints();
    const t = (h.track || '').trim().toLowerCase();
    return t ? `${t}|${(h.artist || '').trim().toLowerCase()}` : '';
  }
  function startLyricsWatchdog() {
    let retryKey = '', retries = 0, lastRetryAt = 0;
    setInterval(() => {
      const listening = state.active || state.errorShown;
      const media = getMedia();
      if (!listening || !media || media.paused || state.screenMode === 'music') return;
      if ((media.currentTime || 0) - ytmTimeOffsetMs(media) / 1000 < 3) return;
      const key = pageTrackKey();
      if (!key) return;
      // lyrics are loaded for this song: make sure the tab loop is running
      if (state.active && state.lines.length && state.startedForPageKey === key) {
        if (!state.rafId && !state.errorShown) startLoop();
        return;
      }
      if (key !== retryKey) { retryKey = key; retries = 0; }
      if (retries >= 3 || performance.now() - lastRetryAt < 5000) return;
      retries += 1;
      lastRetryAt = performance.now();
      dlog('watchdog', 'no lyrics for', key, 'shown:', state.startedForPageKey || '-', 'active', state.active, 'retry', retries);
      try { chrome.runtime?.sendMessage({ type: 'LV_TRACK_CHANGED', prevKey: '' }).catch(() => {}); } catch (_) {}
    }, 2000);
  }

  /* ══════════════════════════════════════
     MESSAGE LISTENER
     ══════════════════════════════════════ */
  if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return; // extension context invalidated

  /* ── YouTube Music timed lyrics ──
     The same synced lyrics YouTube Music highlights while a song plays
     (licensed from LyricFind / Musixmatch, good coverage in Spanish).
     Read through its internal API, the way ytmusicapi does: /next gives the
     lyrics browseId, /browse with the Android Music client returns
     timedLyricsData. Undocumented: if it changes this returns '' and the
     plugin falls back to untimed lyrics. */
  const ytmTimedCache = new Map();
  const ytmPlainCache = new Map();   // untimed lyrics text from the same /browse answer
  function ytmVideoId() {
    // the player's own id first (playlist pages have no ?v= in the address)
    const fromPlayer = document.documentElement.getAttribute('data-lvx-vid') || '';
    if (fromPlayer) return fromPlayer;
    try { return new URL(location.href).searchParams.get('v') || ''; } catch (_) { return ''; }
  }
  function findKey(obj, key, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 40) return undefined;
    if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
    for (const v of Object.values(obj)) {
      const r = findKey(v, key, depth + 1);
      if (r !== undefined) return r;
    }
    return undefined;
  }
  function msToLrc(ms) {
    const m = Math.floor(ms / 60000), sec = (ms % 60000) / 1000;
    return `[${String(m).padStart(2, '0')}:${sec.toFixed(2).padStart(5, '0')}]`;
  }
  async function ytmApi(endpoint, body) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const res = await fetch(`https://music.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false`, {
        method: 'POST', credentials: 'omit', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      return res.ok ? await res.json() : null;
    } finally { clearTimeout(timer); }
  }
  let ytmLyricsInfo = '';   // what the last lookup found, for the diagnostic log
  async function readYouTubeMusicTimedLyrics() {
    if (!location.hostname.includes('music.youtube.com')) return '';
    const videoId = ytmVideoId();
    if (!videoId) { ytmLyricsInfo = 'no video id'; return ''; }
    if (ytmTimedCache.has(videoId)) return ytmTimedCache.get(videoId);
    let lrc = '';
    let failed = false;
    try {
      const next = await ytmApi('next', { videoId, context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20241106.01.00', hl: 'es' } } });
      if (!next) { failed = true; ytmLyricsInfo = 'next: no answer'; }
      const match = next && JSON.stringify(next).match(/"(MPLYt[A-Za-z0-9_-]+)"/);
      if (next && !match) ytmLyricsInfo = 'YouTube Music has no lyrics for this video';
      if (match) {
        const browse = await ytmApi('browse', { browseId: match[1], context: { client: { clientName: 'ANDROID_MUSIC', clientVersion: '7.21.50', hl: 'es' } } });
        const readPlain = (obj) => {
          const shelf = findKey(obj, 'musicDescriptionShelfRenderer');
          const runs = shelf && shelf.description && shelf.description.runs;
          return Array.isArray(runs) ? runs.map((r) => r && r.text || '').join('').trim() : '';
        };
        let plain = readPlain(browse);
        const timed = findKey(browse, 'timedLyricsData');
        if (Array.isArray(timed) && timed.length > 2) {
          lrc = timed.map((l) => {
            const start = Number(l && l.cueRange && l.cueRange.startTimeMilliseconds);
            const text = (l && l.lyricLine || '').replace(/♪/g, '').trim();
            return Number.isFinite(start) ? `${msToLrc(start)}${text}` : '';
          }).filter(Boolean).join('\n');
        }
        if (!plain && !lrc) {
          // the web client returns the untimed text (the one in the Lyrics tab)
          const web = await ytmApi('browse', { browseId: match[1], context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20241106.01.00', hl: 'es' } } });
          if (!web && !browse) failed = true;
          plain = readPlain(web);
        }
        if (plain) ytmPlainCache.set(videoId, plain);
        ytmLyricsInfo = lrc ? 'timed' : plain ? 'untimed text' : (failed ? 'browse: no answer' : 'no lyrics text');
      }
    } catch (e) { failed = true; lrc = ''; ytmLyricsInfo = 'error ' + String(e && e.message || e).slice(0, 60); }
    if (!failed) ytmTimedCache.set(videoId, lrc);   // network failures are retried
    return lrc;
  }
  function startYtmLyrics(lrc, plainText) {
    const hints = getPageHints();
    startTrack({
      ok: true,
      track: { title: hints.track || '', artist: hints.artist || '', durationMs: hints.duration ? hints.duration * 1000 : 0, playOffsetMs: (hints.currentTime || 0) * 1000 },
      lyrics: { synced: lrc || '', plain: plainText || '', provider: 'youtube-music' },
      match: {},
      hints,
      __ytmTried: true
    });
  }

  /* ── YouTube Music's own lyrics (Lyrics tab), used when LRCLIB and
     lyrics.ovh have nothing. They have no timing, so they scroll with an
     estimated pace. The tab only loads its text when opened, so it is
     opened for a moment and the previous tab is selected again. ── */
  let lastYtmLyrics = { key: '', text: '' };
  async function readYouTubeMusicLyrics() {
    const sel = 'ytmusic-player-page ytmusic-description-shelf-renderer .description, ytmusic-player-page ytmusic-description-shelf-renderer yt-formatted-string.non-expandable';
    const read = () => { const el = document.querySelector(sel); return el ? el.textContent.trim() : ''; };
    const hints = getPageHints();
    const key = `${hints.artist || ''}|${hints.track || ''}`;
    const tabs = [...document.querySelectorAll('ytmusic-player-page tp-yt-paper-tab')];
    const lyricsTab = tabs[1];
    if (!lyricsTab || lyricsTab.getAttribute('aria-disabled') === 'true' || lyricsTab.hasAttribute('disabled')) return '';
    const prev = tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0];
    const before = read();
    if (prev !== lyricsTab) lyricsTab.click();
    let text = '';
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 100));
      text = read();
      if (text && (text !== before || i > 15)) break;
    }
    if (prev && prev !== lyricsTab) { try { prev.click(); } catch (_) {} }
    // Never reuse the previous song's text for a different song
    if (!text || (text === lastYtmLyrics.text && key !== lastYtmLyrics.key)) return '';
    lastYtmLyrics = { key, text };
    return text;
  }

  /* ── Is it the right song? ──
     LRCLIB is matched by title/artist and can return another song with the
     same name (even in another language). YouTube Music's own lyrics belong
     to the exact video, so they are the reference: timed YTM lyrics always
     win; untimed YTM lyrics are compared word by word with what was found. */
  function lyricWords(text) {
    return new Set(String(text || '')
      .replace(/\[[0-9:.]+\]/g, ' ')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9ñ]+/)
      .filter((w) => w.length >= 4));
  }
  function lyricSimilarity(a, b) {
    const A = lyricWords(a), B = lyricWords(b);
    if (A.size < 8 || B.size < 8) return null;   // too short to judge
    let common = 0;
    A.forEach((w) => { if (B.has(w)) common += 1; });
    return common / Math.min(A.size, B.size);
  }
  const LYRIC_MATCH_MIN = 0.35;
  async function verifyAgainstYouTubeMusic(payload) {
    await new Promise((r) => setTimeout(r, 700));   // let the player publish the new video id
    if (state.lastPayload !== payload) return;
    const videoId = ytmVideoId();
    const lyrics = payload.lyrics || {};
    const lrc = await readYouTubeMusicTimedLyrics();
    if (ytmVideoId() !== videoId || state.lastPayload !== payload) return;
    if (lrc) {
      dlog('lyrics-check', 'YouTube Music timed lyrics replace', lyrics.provider || '?');
      startYtmLyrics(lrc, ytmPlainCache.get(videoId) || '');
      return;
    }
    let reference = ytmPlainCache.get(videoId) || '';
    if (!reference && !ytmTimedCache.has(videoId) && !payload.__ytmRetried) {
      // the lookup failed (slow or no connection): try once more in a few seconds
      dlog('lyrics-check', 'YouTube Music lookup failed:', ytmLyricsInfo, '— retry in 5 s');
      payload.__ytmRetried = true;
      setTimeout(() => { if (state.lastPayload === payload) verifyAgainstYouTubeMusic(payload).catch(() => {}); }, 5000);
      return;
    }
    if (!reference) {
      // only if the Lyrics tab is already open: never switch tabs on the operator
      const el = document.querySelector('ytmusic-player-page ytmusic-description-shelf-renderer .description, ytmusic-player-page ytmusic-description-shelf-renderer yt-formatted-string.non-expandable');
      const tabs = [...document.querySelectorAll('ytmusic-player-page tp-yt-paper-tab')];
      if (el && tabs[1] && tabs[1].getAttribute('aria-selected') === 'true') reference = el.textContent.trim();
    }
    if (!reference) { dlog('lyrics-check', 'nothing to compare with:', ytmLyricsInfo); return; }
    if (ytmVideoId() !== videoId || state.lastPayload !== payload) return;
    const sim = lyricSimilarity(reference, lyrics.synced || lyrics.plain || '');
    dlog('lyrics-check', 'similarity', sim === null ? 'n/a' : sim.toFixed(2));
    if (sim !== null && sim < LYRIC_MATCH_MIN) {
      startYtmLyrics('', reference);
      setHud('La letra encontrada era de otra canción: uso la de YouTube Music (sin tiempos)', false, true);
    }
  }

  function onRuntimeMessage(message, sender, sendResponse) {
    if (!message || !message.type) return;

    if (message.type === 'LV_DIAG') { dlog('SW', String(message.text || '').slice(0, 300)); return; }
    if (message.type === 'LV_GET_HINTS') {
      sendResponse(getPageHints());
      return true;
    }

    if (message.type && message.type.startsWith('LV_') && !['LV_UPCOMING', 'LV_GET_HINTS'].includes(message.type)) dlog('msg', message.type, (message.text || message.message || '').slice(0, 80));
    if (message.type === 'LV_STATUS') {
      cancelLoop();
      clearRevealTimers();
      stage.textContent = '';
      preview.textContent = '';
      progressFill.style.width = '0%';
      state.errorShown = true; // Ensure observer stays active while status is shown
      setHud(message.text || 'Working...');
      setQuality(null);
      windowBridgeStatus(message.text || 'Working...');
    }

    if (message.type === 'LV_STATUS_WARNING') {
      cancelLoop();
      clearRevealTimers();
      stage.textContent = '';
      preview.textContent = '';
      progressFill.style.width = '0%';
      state.errorShown = true; // Ensure observer stays active while status is shown
      setHud(message.text || 'Service busy...', false, true, true);
      windowBridgeStatus(message.text || 'Service busy...');
    }

    if (message.type === 'LV_ERROR' && !message.__ytmTried && location.hostname.includes('music.youtube.com')) {
      // No lyrics from LRCLIB / lyrics.ovh: try the lyrics YouTube Music shows
      // in its own Lyrics tab before giving up.
      const original = message;
      readYouTubeMusicTimedLyrics()
        .then((lrc) => lrc || readYouTubeMusicLyrics().then((text) => (text ? { plain: text } : '')))
        .then((found) => {
        if (found) {
          if (typeof found === 'string') startYtmLyrics(found, '');
          else startYtmLyrics('', found.plain);
        } else {
          onRuntimeMessage(Object.assign({}, original, { __ytmTried: true }));
        }
      }).catch(() => onRuntimeMessage(Object.assign({}, original, { __ytmTried: true })));
      return;
    }

    if (message.type === 'LV_ERROR') {
      // Soft teardown: stop playback loop but KEEP overlay open and
      // KEEP the observer active so it can auto-recover on the next track.
      clearRevealTimers();
      cancelLoop();
      stopSpotifyPolling();
      state.currentIndex = -1;
      state.currentMoment = null;
      state.errorShown = true; // observer stays active to catch next song

      show();
      const errorMsg = message.text || 'Lyrics not available';
      stage.innerHTML = '';
      const errorDiv = document.createElement('div');
      errorDiv.className = 'lvx-not-available';
      errorDiv.textContent = errorMsg;
      stage.appendChild(errorDiv);
      progressFill.style.width = '0%';
      preview.textContent = '';
      root.classList.add('lvx-active');
      setHud(`${errorMsg}  ·  Se reintenta en el próximo tema`, true, true);
      setQuality({ level: 'bad', label: 'SIN LETRA', reasons: [errorMsg], auto: null, mark: '' });
      windowBridgeStatus(errorMsg);
    }

    if (message.type === 'LV_API_ERROR') {
      // API is down/degraded — show clear message with retry button
      clearRevealTimers();
      cancelLoop();
      stopSpotifyPolling();
      state.currentIndex = -1;
      state.currentMoment = null;
      state.errorShown = true;

      show();
      const errorMsg = message.text || 'Lyrics service is temporarily unavailable';
      stage.innerHTML = '';
      const errorDiv = document.createElement('div');
      errorDiv.className = 'lvx-not-available lvx-api-error';
      errorDiv.innerHTML = '';

      const msgSpan = document.createElement('div');
      msgSpan.className = 'lvx-api-error-msg';
      msgSpan.textContent = errorMsg;
      errorDiv.appendChild(msgSpan);

      if (message.canRetry) {
        const retryBtn = document.createElement('button');
        retryBtn.className = 'lvx-retry-btn';
        retryBtn.textContent = '↻ REINTENTAR';
        retryBtn.addEventListener('click', () => {
          try { chrome.runtime?.sendMessage({ type: 'LV_RETRY' }).catch(() => {}); } catch (_) {}
          stage.textContent = '';
          setHud('Reintentando...', false, false, true);
        });
        errorDiv.appendChild(retryBtn);
      }

      stage.appendChild(errorDiv);
      progressFill.style.width = '0%';
      preview.textContent = '';
      root.classList.add('lvx-active');
      setHud(`${errorMsg}`, true, true, true);
      windowBridgeStatus(errorMsg);
    }

    if (message.type === 'LV_TRACK') {
      startTrack(message.payload);
      setTimeout(() => checkUpcoming(true), 1500);
    }

    if (message.type === 'LV_UPCOMING') {
      renderUpNext(message.items);
    }

    if (message.type === 'LV_STOP') {
      teardown();
    }
  }
  if (!REMOTE) chrome.runtime.onMessage.addListener(onRuntimeMessage);

  if (!REMOTE) document.addEventListener('keydown', handleKeys, true);
  window.addEventListener('resize', () => {
    if (state.currentMoment) fitMoment(state.currentMoment);
    if (state.theme === 'flow') flowFitAllSlots();
  });

  /* ══════════════════════════════════════
     FLOATING WINDOW BRIDGE
     The floating lyrics window (lyrics-window.html) connects to this tab with
     chrome.tabs.connect. We send it the parsed lyrics once per track and a
     lightweight clock every 200 ms. Audio never moves: it keeps playing from
     this tab, so the window can sit on any monitor.
     ══════════════════════════════════════ */
  const windowPorts = new Set();
  let windowClockTimer = 0;
  let windowClockTicks = 0;

  if (!REMOTE) chrome.runtime.onConnect.addListener((port) => {
    if (!port || port.name !== 'lvx-window') return;
    windowPorts.add(port);
    dlog('window-connected');
    root.classList.add('lvx-windowed'); // lyrics live on the other screen: free the player here
    hud.classList.remove('lvx-dim');
    port.onDisconnect.addListener(() => {
      windowPorts.delete(port);
      dlog('window-disconnected');
      if (!windowPorts.size) {
        stopWindowClock();
        root.classList.remove('lvx-windowed');
        state.currentIndex = -999; // redraw the in-tab lyrics
      }
    });
    if (state.active && state.lines.length) {
      windowBridgeSend(port, windowTrackPayload());
    } else {
      windowBridgeSend(port, { type: 'status', text: state.errorShown ? 'Lyrics not available' : 'Waiting for a song…' });
    }
    if (state.quality) windowBridgeSend(port, { type: 'quality', quality: state.quality });
    windowBridgeSend(port, { type: 'screen', screen: state.screenMode === 'music' ? 'logo' : 'lyrics' });
    if (state.artworkUrl) windowBridgeSend(port, { type: 'art', url: state.artworkUrl });
    // The window asks for everything again when it notices it fell out of step
    port.onMessage.addListener((msg) => {
      if (msg && msg.type === 'log') { dlog('WIN', String(msg.text || '').slice(0, 300)); return; }
      if (!msg || msg.type !== 'resync') return;
      dlog('resync-request', msg.why || '');
      if (state.active && state.lines.length) windowBridgeSend(port, windowTrackPayload());
      if (state.quality) windowBridgeSend(port, { type: 'quality', quality: state.quality });
      windowBridgeSend(port, { type: 'screen', screen: state.screenMode === 'music' ? 'logo' : 'lyrics' });
    });
    startWindowClock();
  });

  function windowTrackPayload() {
    return {
      type: 'track',
      key: state.trackKey || state.trackTitle || '',
      title: state.trackTitle,
      source: state.lyricSource,
      durationMs: state.trackDurationMs,
      artworkUrl: state.artworkUrl,
      quality: state.quality,
      payload: state.lastPayload,
      lines: state.lines.map((line) => ({ time: line.time, nextTime: line.nextTime, text: line.text }))
    };
  }

  function windowBridgeSend(port, message) {
    try { port.postMessage(message); } catch (_) { windowPorts.delete(port); }
  }

  function windowBridgeBroadcast(message) {
    windowPorts.forEach((port) => windowBridgeSend(port, message));
  }

  function windowBridgeStatus(text) {
    dlog('win-status', text);
    if (windowPorts.size) windowBridgeBroadcast({ type: 'status', text });
  }

  function isPlaybackPaused() {
    if (state.isSpotify) return Boolean(state.spotifyPauseDetected);
    const media = getMedia();
    return Boolean(media && media.paused);
  }

  function startWindowClock() {
    if (windowClockTimer) return;
    windowClockTimer = setInterval(() => {
      if (!windowPorts.size) { stopWindowClock(); return; }
      if ((windowClockTicks++ % 5) === 0) refreshArtwork();
      if (!state.active || !state.lines.length) return;
      const mediaMs = getMediaTimeMs();
      windowBridgeBroadcast({
        type: 'clock',
        lyricMs: mediaMs - state.syncOffsetMs,
        mediaMs,
        paused: isPlaybackPaused() || Boolean(state.followFrozen) || Boolean(state.manualLines),
        rate: state.playbackRate || 1,
        n: state.lines.length,
        key: state.trackKey || state.trackTitle || '',
        screen: state.screenMode === 'music' ? 'logo' : 'lyrics'
      });
    }, 200);
  }

  function stopWindowClock() {
    clearInterval(windowClockTimer);
    windowClockTimer = 0;
  }

  /* ── Cover art (background of the lyrics window) ── */
  function upscaleArtwork(url) {
    // YouTube Music / Google thumbnails come as =w60-h60...; ask for a big one
    return String(url || '').replace(/=w\d+-h\d+[^/]*$/, '=w1200-h1200-l90-rj');
  }

  function getArtworkUrl() {
    try {
      const md = navigator.mediaSession && navigator.mediaSession.metadata;
      const art = md && md.artwork ? [...md.artwork] : [];
      if (art.length) {
        const size = (a) => Math.max(0, ...String(a.sizes || '').split(/\s+/).map((s) => parseInt(s, 10) || 0));
        art.sort((a, b) => size(b) - size(a));
        if (art[0].src) return upscaleArtwork(art[0].src);
      }
    } catch (_) {}
    try {
      const sel = [
        'ytmusic-player-bar img.image',
        '[data-testid="now-playing-widget"] img',
        '[data-testid="cover-art-image"]'
      ];
      for (const q of sel) {
        const img = document.querySelector(q);
        if (img && img.src && /^https?:/.test(img.src)) return upscaleArtwork(img.src);
      }
      const sc = document.querySelector('.playbackSoundBadge__avatar span[style*="background-image"]');
      const m = sc && sc.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/);
      if (m) return m[1].replace(/-t\d+x\d+\./, '-t500x500.');
    } catch (_) {}
    try {
      const v = new URL(location.href).searchParams.get('v');
      if (v && location.hostname.includes('youtube.com')) return `https://i.ytimg.com/vi/${encodeURIComponent(v)}/hqdefault.jpg`;
    } catch (_) {}
    const og = document.querySelector('meta[property="og:image"]');
    return og && og.content ? og.content : '';
  }

  function refreshArtwork() {
    const url = getArtworkUrl();
    if (url && url !== state.artworkUrl) {
      state.artworkUrl = url;
      windowBridgeBroadcast({ type: 'art', url });
    }
  }

  /* ── Karaoke check: is this track singable with these lyrics? ──
     good = synced lyrics that match the song; warn = probably fine but the
     version/duration differs; bad = no timing, wrong version, no lyrics.
     The operator can override it per song (K): verified or broken. */
  /* Karaoke check lives in quality.js (shared with the service worker, which
     also pre-checks upcoming playlist tracks). */
  const Quality = window.LyricVibeQuality || null;
  function assessLyricQuality(payload) {
    if (!Quality) return { level: 'warn', label: 'REVISAR SINCRO', reasons: ['Control de karaoke no disponible'] };
    return Quality.assess(payload, { isYouTube: location.hostname.includes('youtube.com') });
  }

  function applyQualityMark(auto, mark) {
    if (Quality) return Quality.applyMark(auto, mark);
    return { ...auto, auto, mark: '' };
  }

  function setQuality(quality) {
    state.quality = quality;
    if (!quality) {
      qualityButton.hidden = true;
      windowBridgeBroadcast({ type: 'quality', quality: null });
      return;
    }
    qualityButton.hidden = false;
    qualityButton.textContent = `${quality.level === 'good' ? '●' : quality.level === 'warn' ? '▲' : '✕'} ${quality.label}`;
    qualityButton.dataset.level = quality.level;
    qualityButton.title = `${quality.reasons.join(' · ')}\nClic para marcar verificado / malo / automático (K)`;
    windowBridgeBroadcast({ type: 'quality', quality });
  }

  function cycleQualityMark() {
    const q = state.quality;
    if (!q || !state.trackKey || !q.auto || typeof q.auto !== 'object') return;
    const next = q.mark === '' ? 'ok' : q.mark === 'ok' ? 'bad' : '';
    const auto = q.auto;
    setQuality(applyQualityMark(auto, next));
    const key = `lvxQuality:${state.trackKey}`;
    try {
      if (next) chrome.storage.local.set({ [key]: next });
      else chrome.storage.local.remove(key);
    } catch (_) {}
    setHud(next === 'ok' ? 'Track marked as verified for karaoke'
      : next === 'bad' ? 'Track marked as broken — it will show red next time'
        : 'Track check back to automatic');
  }

  /* ── Playlist / queue look-ahead ── */
  function parseClock(text) {
    const m = String(text || '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    return (Number(m[1] || 0) * 3600) + Number(m[2]) * 60 + Number(m[3]);
  }

  function readUpcomingTracks(max = 8) {
    const out = [];
    const push = (track, artist, duration) => {
      track = cleanText(track || '');
      artist = cleanText(artist || '');
      if (!track || out.length >= max) return;
      const last = out[out.length - 1];
      if (last && normalize(last.track) === normalize(track) && normalize(last.artist) === normalize(artist)) return; // same song twice in a row
      out.push({ track, artist, duration: duration || null });
    };
    try {
      const host = location.hostname;
      if (host.includes('music.youtube.com')) {
        // The queue lives in the player page (ytmusic-player-queue). Some
        // items are wrapped in ytmusic-playlist-panel-video-wrapper-renderer.
        // Each queue entry can hold the song AND its video version (the
        // hidden #counterpart-renderer): keep only the primary one.
        const items = [...document.querySelectorAll('ytmusic-player-queue ytmusic-player-queue-item')]
          .filter((it) => !it.closest('#counterpart-renderer'));
        const current = items.findIndex((it) => it.hasAttribute('selected') || it.getAttribute('play-button-state') === 'playing' || it.getAttribute('play-button-state') === 'paused');
        if (current >= 0) {
          items.slice(current + 1).forEach((it) => {
            const title = it.querySelector('.song-title');
            const byline = it.querySelector('.byline');
            const dur = it.querySelector('.duration');
            const artist = byline ? (byline.getAttribute('title') || byline.textContent).split(/\s+•\s+/)[0] : '';
            push(title && (title.getAttribute('title') || title.textContent), artist, parseClock(dur && dur.textContent));
          });
        }
      } else if (host.includes('spotify.com')) {
        // Only visible when the Queue panel/page is open.
        const rows = [...document.querySelectorAll('[data-testid="tracklist-row"]')];
        const nowTitle = normalize(getPageHints().track || '');
        let passedCurrent = !nowTitle;
        rows.forEach((row) => {
          const titleEl = row.querySelector('[data-testid="internal-track-link"] div, [data-testid="internal-track-link"]');
          const title = titleEl ? titleEl.textContent : '';
          if (!passedCurrent) { if (normalize(title) === nowTitle) passedCurrent = true; return; }
          const artist = [...row.querySelectorAll('a[href*="/artist/"]')].map((a) => a.textContent).join(', ');
          const durText = [...row.querySelectorAll('div')].map((d) => d.textContent.trim()).reverse().find((t) => /^\d{1,2}:\d{2}$/.test(t));
          push(title, artist, parseClock(durText));
        });
      } else if (host.includes('soundcloud.com')) {
        const items = [...document.querySelectorAll('.queue__itemWrapper, .queueItemView')];
        const current = items.findIndex((it) => it.querySelector('.queueItemView.m-active, .m-playing') || it.classList.contains('m-active'));
        items.slice(current + 1).forEach((it) => {
          const raw = cleanText((it.querySelector('.queueItemView__title') || {}).textContent || '');
          const user = cleanText((it.querySelector('.queueItemView__username') || {}).textContent || '');
          const dash = raw.match(/^(.+?)\s*[-–—]\s+(.+)$/);
          if (dash) push(dash[2], dash[1], null); else push(raw, user, null);
        });
      }
    } catch (_) {}
    return out;
  }

  let lastUpcomingSig = '';
  function checkUpcoming(force = false) {
    if (REMOTE || !state.active) return;
    const items = readUpcomingTracks();
    const sig = items.map((it) => `${it.track}|${it.artist}`).join('\n');
    if (!force && sig === lastUpcomingSig) return;
    lastUpcomingSig = sig;
    if (!items.length) { renderUpNext([]); return; }
    try { chrome.runtime?.sendMessage({ type: 'LV_PREFETCH', items, host: location.hostname }).catch(() => {}); } catch (_) {}
  }

  function renderUpNext(items) {
    state.upcoming = items || [];
    upNext.textContent = '';
    if (!state.upcoming.length) { upNext.hidden = true; return; }
    upNext.hidden = Boolean(state.upNextHidden);
    const head = document.createElement('div');
    head.className = 'lvx-upnext-head';
    head.textContent = '⠿ PRÓXIMOS · CONTROL KARAOKE';
    head.title = 'Arrastrar para mover la lista';
    requestAnimationFrame(() => placeUpNext());
    upNext.appendChild(head);
    state.upcoming.forEach((it) => {
      const row = document.createElement('div');
      row.className = 'lvx-upnext-row';
      row.dataset.level = it.level || 'pending';
      const dot = document.createElement('span');
      dot.className = 'lvx-upnext-dot';
      const name = document.createElement('span');
      name.className = 'lvx-upnext-name';
      name.textContent = [it.artist, it.title].filter(Boolean).join(' — ');
      const label = document.createElement('span');
      label.className = 'lvx-upnext-label';
      label.textContent = it.label || '…';
      row.title = (it.reasons || []).join(' · ');
      row.append(dot, name, label);
      upNext.appendChild(row);
    });
  }
  if (!REMOTE) setInterval(() => checkUpcoming(false), 4000);

  /* Songs only: when YouTube Music plays the VIDEO version of a track (often
     with an intro that breaks the lyric timing), press its "Song" switch.
     Once per track, only in the first seconds, never when YTM disables the
     switch (the track exists only as a video). */
  let songOnlyKey = '';
  let songOnlyTries = 0;
  function preferSongVersion() {
    if (REMOTE || !location.hostname.includes('music.youtube.com')) return;
    const toggle = document.querySelector('ytmusic-av-toggle');
    if (!toggle || toggle.hasAttribute('toggle-disabled') || toggle.offsetParent === null) return;
    const h = getPageHints();
    const key = `${h.track || ''}|${h.artist || ''}`;
    if (key !== songOnlyKey) { songOnlyKey = key; songOnlyTries = 0; }
    if (songOnlyTries >= 3) return;
    const mode = toggle.getAttribute('playback-mode') || '';
    const songBtn = toggle.querySelector('.song-button, #song-button, [class*="song-button"]');
    const videoBtn = toggle.querySelector('.video-button, #video-button, [class*="video-button"]');
    const videoOn = mode === 'OMV_PREFERRED' || (videoBtn && (videoBtn.classList.contains('selected') || videoBtn.getAttribute('aria-pressed') === 'true' || videoBtn.getAttribute('aria-selected') === 'true'));
    if (!videoOn || !songBtn) return;
    const media = getMedia();
    if (media && media.currentTime > 20) return; // don't jump mid-song
    songOnlyTries++;
    dlog('song-only: switching to song version', key, 'mode', mode);
    try { songBtn.click(); } catch (_) {}
  }
  if (!REMOTE) setInterval(preferSongVersion, 1500);

  function openLyricsWindow() {
    try {
      chrome.runtime?.sendMessage({ type: 'LV_OPEN_WINDOW' }).catch(() => {});
      setHud('Ventana abierta: arrastrala a la TV y apretá F para pantalla completa');
    } catch (_) {
      setHud('No se pudo abrir la ventana: recargá la página', true);
    }
  }

  /* ══════════════════════════════════════
     PAGE HINTS (works for YT, Spotify, SC, etc.)
     ══════════════════════════════════════ */
  function getPageHints() {
    const media = getMedia();
    const url = location.href;
    const title = document.title || '';
    const host = location.hostname;
    const hints = {
      url,
      host,
      pageTitle: title,
      currentTime: media && Number.isFinite(media.currentTime) ? media.currentTime : null,
      duration: media && Number.isFinite(media.duration) ? media.duration : null
    };

    if (host.includes('music.youtube.com')) {
      hints.track = textFrom('.title.ytmusic-player-bar') ||
        textFrom('ytmusic-player-bar .title') ||
        textFrom('ytmusic-player-bar yt-formatted-string.title') || '';
      hints.artist = textFrom('.byline.ytmusic-player-bar a') ||
        textFrom('ytmusic-player-bar .byline a') ||
        textFrom('ytmusic-player-bar .subtitle a') || '';
      // The player bar shows "1:23 / 3:45": trust it over the media element
      const timeInfo = textFrom('ytmusic-player-bar .time-info');
      const total = timeInfo.includes('/') ? parseTimeString(timeInfo.split('/').pop()) : null;
      if (total) hints.duration = total / 1000;
      // Try to get album from YouTube Music
      hints.album = textFrom('ytmusic-player-bar .byline a:nth-child(3)') ||
        textFrom('ytmusic-player-bar .subtitle a[href*="browse/"]') || '';
    } else if (host.includes('youtube.com')) {
      hints.track = textFrom('h1 yt-formatted-string') ||
        textFrom('h1.title') ||
        title.replace(/ - YouTube$/i, '');
    } else if (host.includes('spotify.com')) {
      /* ── SPOTIFY RESILIENT SELECTORS (2026) ── */
      hints.track = spotifyGetTrack(title);
      hints.artist = spotifyGetArtist(title);
      hints.album = spotifyGetAlbum();

      // Spotify time from DOM (no <audio>/<video> element exposed)
      const spotifyTime = getSpotifyCurrentTimeFromDom();
      if (spotifyTime !== null) {
        hints.currentTime = spotifyTime / 1000;
      }
      const spotifyDuration = getSpotifyDurationFromDom();
      if (spotifyDuration !== null) {
        hints.duration = spotifyDuration / 1000;
      }
    } else if (host.includes('soundcloud.com')) {
      // ═══ SOUNDCLOUD ═══
      // Key challenge: SoundCloud "artist" = uploader (random username), NOT the real artist.
      // The real artist is typically embedded in the track title: "Artist - Song Title"
      // We must parse the title to extract the real artist for accurate lyrics lookup.

      let scRawTitle = '';
      let scUploader = '';

      // Step 1: Read raw track title and uploader from DOM (multiple selector strategies)
      scRawTitle = textFrom('.playbackSoundBadge__titleLink') ||
        textFrom('.playbackSoundBadge__titleLink span') ||
        textFrom('.soundTitle__title span') || '';
      scUploader = textFrom('.playbackSoundBadge__lightLink') ||
        textFrom('.soundTitle__username') || '';

      // Strategy 2: DOM traversal of player bar links
      if (!scRawTitle) {
        const scPlayer = document.querySelector('.playControls__soundBadge') ||
          document.querySelector('.playControls__inner') ||
          document.querySelector('.playControls');
        if (scPlayer) {
          for (const a of scPlayer.querySelectorAll('a[href]')) {
            const href = a.getAttribute('href') || '';
            const txt = a.textContent.trim();
            if (!txt || txt.length < 2) continue;
            if (!scRawTitle && href.split('/').length >= 3 && !href.includes('/sets/')) {
              scRawTitle = txt;
            }
            if (!scUploader && href.match(/^\/[^/]+\/?$/)) {
              scUploader = txt;
            }
          }
        }
      }

      // Strategy 3: Parse document.title (most reliable — always has the track info)
      // Format: "Stream Track Title by Uploader | Listen..." or "Track Title by Uploader | SoundCloud"
      if (!scRawTitle && title) {
        let scTitle = title
          .replace(/\s*[|·]\s*(?:Listen|SoundCloud).*$/i, '')
          .replace(/^Stream\s+/i, '')
          .trim();
        const byMatch = scTitle.match(/^(.+?)\s+by\s+(.+)$/i);
        if (byMatch) {
          scRawTitle = byMatch[1].trim();
          if (!scUploader) scUploader = byMatch[2].trim();
        } else if (scTitle) {
          scRawTitle = scTitle;
        }
      }

      // Step 2: Parse the real artist from the track title
      // SoundCloud track titles commonly use these formats:
      //   "Artist - Song Title"
      //   "Artist — Song Title"  (em dash)
      //   "Artist – Song Title"  (en dash)
      //   "Artist: Song Title"
      if (scRawTitle) {
        const dashMatch = scRawTitle.match(/^(.+?)\s*[-–—]\s+(.+)$/);
        if (dashMatch && dashMatch[1].length >= 2 && dashMatch[2].length >= 2) {
          // Title has "Artist - Song" format — extract both
          hints.artist = dashMatch[1].trim();
          hints.track = dashMatch[2].trim();
        } else {
          // No embedded artist — use the full title as track, uploader as artist fallback
          hints.track = scRawTitle;
          hints.artist = scUploader;
        }
      }

      // Mark this as SoundCloud so the service worker knows
      hints.isSoundCloud = true;
    }

    // Stable key so the service worker can tell whether the page DOM
    // has caught up to a new track yet (prevents reading stale data).
    const t = (hints.track || hints.pageTitle || '').trim();
    const a = (hints.artist || '').trim();
    hints.trackKey = t ? `${t}|||${a}` : '';

    return hints;
  }

  /* ══════════════════════════════════════
     SPOTIFY DOM HELPERS — multi-strategy cascade
     ══════════════════════════════════════ */
  function spotifyGetPlayerRoot() {
    return document.querySelector('[data-testid="now-playing-widget"]') ||
           document.querySelector('[data-testid="now-playing-bar"]') ||
           document.querySelector('footer') ||
           null;
  }

  function spotifyGetTrack(pageTitle) {
    // Strategy 1: data-testid selectors
    let t = textFrom('[data-testid="context-item-info-title"]') ||
            textFrom('[data-testid="now-playing-widget"] [data-testid="context-item-info-title"]') ||
            textFrom('[data-testid="context-item-link"] [dir="auto"]');
    if (t) return t;

    // Strategy 2: Links in now-playing widget (non-artist links)
    const root = spotifyGetPlayerRoot();
    if (root) {
      // First try links to /track/ paths
      for (const link of root.querySelectorAll('a[href*="/track/"]')) {
        const txt = link.textContent.trim();
        if (txt && txt.length > 1) return txt;
      }
      // Then try first non-artist, non-album link
      for (const link of root.querySelectorAll('a')) {
        const txt = link.textContent.trim();
        const href = link.href || '';
        if (txt && txt.length > 1 && !href.includes('/artist/') && !href.includes('/album/') && !href.includes('/playlist/')) return txt;
      }
      // Try any [dir="auto"] text node (Spotify uses this for song titles)
      const dirAuto = root.querySelector('[dir="auto"]');
      if (dirAuto) {
        const txt = dirAuto.textContent.trim();
        if (txt && txt.length > 1) return txt;
      }
    }

    // Strategy 3: Page title parsing
    if (pageTitle) {
      const parsed = parseSpotifyTitle(pageTitle);
      if (parsed.track) return parsed.track;
    }
    return '';
  }

  function spotifyGetArtist(pageTitle) {
    // Strategy 1: data-testid selectors
    let a = textFrom('[data-testid="context-item-info-subtitles"]') ||
            textFrom('[data-testid="context-item-info-artist"]');
    if (a) return a;

    // Strategy 2: Links to /artist/ in player root
    const root = spotifyGetPlayerRoot();
    if (root) {
      const artistLinks = root.querySelectorAll('a[href*="/artist/"]');
      const names = [];
      for (const link of artistLinks) {
        const txt = link.textContent.trim();
        if (txt && txt.length > 1) names.push(txt);
      }
      if (names.length) return names.join(', ');
    }

    // Strategy 3: Page title parsing
    if (pageTitle) {
      const parsed = parseSpotifyTitle(pageTitle);
      if (parsed.artist) return parsed.artist;
    }
    return '';
  }

  function spotifyGetAlbum() {
    const root = spotifyGetPlayerRoot();
    if (!root) return '';
    for (const link of root.querySelectorAll('a[href*="/album/"]')) {
      const txt = link.textContent.trim();
      if (txt && txt.length > 1) return txt;
    }
    return '';
  }

  function parseSpotifyTitle(title) {
    let cleaned = (title || '')
      .replace(/\s*[|·•]\s*Spotify\s*$/i, '')
      .replace(/\s*-\s*Spotify\s*$/i, '')
      .trim();
    const dotSplit = cleaned.split(' · ');
    if (dotSplit.length >= 2) {
      return { track: dotSplit[0].trim(), artist: dotSplit.slice(1).join(' ').trim() };
    }
    const dashSplit = cleaned.split(' - ');
    if (dashSplit.length >= 2) {
      return { track: dashSplit[1].trim(), artist: dashSplit[0].trim() };
    }
    return { track: cleaned, artist: '' };
  }

  /* ══════════════════════════════════════
     SPOTIFY TIME READING — multi-source with progress bar fill
     ══════════════════════════════════════ */
  function getSpotifyCurrentTimeFromDom() {
    // Source 1: data-testid time text
    const el = document.querySelector('[data-testid="playback-position"]');
    if (el) {
      const ms = parseTimeString(el.textContent);
      if (ms !== null) return ms;
    }

    // Source 2: input[type="range"] on progress bar
    const bar = document.querySelector('[data-testid="playback-progressbar"] input[type="range"]') ||
                document.querySelector('.playback-bar input[type="range"]') ||
                document.querySelector('[data-testid="progress-bar"] input[type="range"]');
    if (bar) {
      const val = parseFloat(bar.value);
      const max = parseFloat(bar.max);
      if (Number.isFinite(val) && Number.isFinite(max) && max > 0) {
        return max > 600000 ? val : val * 1000;
      }
    }

    // Source 3: progress bar fill width ratio × duration
    const dur = getSpotifyDurationFromDom();
    if (dur !== null && dur > 0) {
      // Try the progress bar fill div
      const progressTrack = document.querySelector('[data-testid="playback-progressbar"]') ||
                             document.querySelector('[data-testid="progress-bar"]') ||
                             document.querySelector('.playback-bar');
      if (progressTrack) {
        const fill = progressTrack.querySelector('[style*="width"]') ||
                     progressTrack.querySelector('[data-testid="progress-bar-fill"]') ||
                     progressTrack.querySelector('div > div');
        if (fill) {
          const style = fill.getAttribute('style') || '';
          const widthMatch = style.match(/width:\s*([\d.]+)%/) ||
                             style.match(/transform:\s*translateX\(([-\d.]+)%\)/);
          if (widthMatch) {
            const pct = Math.abs(parseFloat(widthMatch[1])) / 100;
            if (pct >= 0 && pct <= 1) return Math.round(dur * pct);
          }
          // Try computed width ratio
          const trackRect = progressTrack.getBoundingClientRect();
          const fillRect = fill.getBoundingClientRect();
          if (trackRect.width > 0 && fillRect.width > 0) {
            const ratio = fillRect.width / trackRect.width;
            if (ratio >= 0 && ratio <= 1) return Math.round(dur * ratio);
          }
        }
      }
    }

    // Source 4: scan footer spans for time-like text
    const footerTimes = document.querySelectorAll('footer span, [data-testid="now-playing-bar"] span');
    for (const span of footerTimes) {
      const ms = parseTimeString(span.textContent);
      if (ms !== null) return ms;
    }
    return null;
  }

  function getSpotifyDurationFromDom() {
    const el = document.querySelector('[data-testid="playback-duration"]');
    if (el) return parseTimeString(el.textContent);
    // Fallback: input max on range
    const bar = document.querySelector('[data-testid="playback-progressbar"] input[type="range"]') ||
                document.querySelector('.playback-bar input[type="range"]');
    if (bar) {
      const max = parseFloat(bar.max);
      if (Number.isFinite(max) && max > 0) return max > 600000 ? max : max * 1000;
    }
    // Fallback: second time string in footer
    const spans = document.querySelectorAll('footer span, [data-testid="now-playing-bar"] span');
    let found = 0;
    for (const span of spans) {
      const ms = parseTimeString(span.textContent);
      if (ms !== null) { found++; if (found === 2) return ms; }
    }
    return null;
  }

  /* ── Spotify Pause Detection ── */
  function isSpotifyPaused() {
    // ONLY check the main playback play/pause button — NOT any other "Play" button on the page
    // (Spotify has many buttons like "Shuffle Play", playlist "Play" etc.)
    const btn = document.querySelector('[data-testid="control-button-playpause"]');
    if (btn) {
      const label = (btn.getAttribute('aria-label') || '').toLowerCase();
      if (label === 'play' || label === 'play song') return true;
      if (label === 'pause' || label === 'pause song') return false;
      // Partial match but only exact play/pause context
      if (/^play$/i.test(label.trim())) return true;
      if (/^pause$/i.test(label.trim())) return false;
    }
    // Fallback: only trust stale-time detection (set by polling)
    return state.spotifyPauseDetected || false;
  }

  function parseTimeString(str) {
    if (!str) return null;
    const clean = str.trim();
    if (!/^\d+:\d{2}(:\d{2})?$/.test(clean)) return null;
    const parts = clean.split(':').map(Number);
    if (parts.some(isNaN)) return null;
    if (parts.length === 2) return (parts[0] * 60 + parts[1]) * 1000;
    if (parts.length === 3) return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
    return null;
  }

  function textFrom(selector) {
    try {
      const node = document.querySelector(selector);
      return node ? node.textContent.trim().replace(/\s+/g, ' ') : '';
    } catch (_) { return ''; }
  }

  function getMedia() {
    const candidates = [...document.querySelectorAll('video, audio')];
    const usable = (m) => m && Number.isFinite(m.currentTime);
    /* YouTube Music can hold more than one media element (previews, the
       previous track); the song itself is the one inside the player. */
    if (location.hostname.includes('music.youtube.com')) {
      const main = document.querySelector('ytmusic-player video, #movie_player video, #song-video video');
      if (usable(main)) return main;
    }
    return candidates.find((item) => usable(item) && item.duration && !item.paused) ||
      candidates.find((item) => Number.isFinite(item.currentTime) && item.duration) ||
      candidates.find((item) => Number.isFinite(item.currentTime)) ||
      null;
  }

  /* ══════════════════════════════════════
     SPOTIFY TIME POLLING — resilient, pause-aware
     ══════════════════════════════════════ */
  function startSpotifyPolling() {
    stopSpotifyPolling();
    if (!state.isSpotify) return;

    let staleCount = 0;
    state.spotifyNullCount = 0;

    state.spotifyPollInterval = setInterval(() => {
      const ms = getSpotifyCurrentTimeFromDom();

      // Handle null reads (DOM not ready or element disappeared)
      if (ms === null) {
        state.spotifyNullCount++;
        // After 10 null reads (2s), don't freeze — keep interpolating from last good value
        // After 50 null reads (10s), mark as stalled
        if (state.spotifyNullCount > 50 && !state.spotifyPauseDetected) {
          state.spotifyPauseDetected = true;
        }
        return;
      }

      // Got a valid read
      state.spotifyNullCount = 0;
      state.spotifyLastGoodWall = performance.now();

      if (ms !== state.spotifyCurrentTimeMs) {
        // Time value changed — music is playing, re-anchor interpolation
        state.spotifyCurrentTimeMs = ms;
        state.spotifyLastPollWall = performance.now();
        state.spotifyPauseDetected = false;
        staleCount = 0;
      } else {
        staleCount++;
        // Spotify text updates ~1x/sec, polling at 200ms = ~5 polls per text change
        // If stale for 30+ polls (~6 seconds), THEN check the pause button
        if (staleCount > 30) {
          const btnPaused = isSpotifyPaused();
          if (btnPaused) {
            state.spotifyPauseDetected = true;
            state.spotifyLastPollWall = performance.now();
          } else {
            state.spotifyPauseDetected = false;
          }
          staleCount = 20; // Reset slightly so we don't spam the button check
        }
      }
    }, 200);
  }

  function stopSpotifyPolling() {
    if (state.spotifyPollInterval) {
      clearInterval(state.spotifyPollInterval);
      state.spotifyPollInterval = 0;
    }
  }

  /* ══════════════════════════════════════
     UNIVERSAL TRACK CHANGE OBSERVER
     Works on Spotify, YouTube Music, SoundCloud, plain YouTube, etc.
     ══════════════════════════════════════ */
  function setupTrackChangeObserver() {
    let lastTrackKey = '';
    let pendingKey = '';
    let stabilityTimer = 0;
    let mediaHooked = null;
    let ytmVideoSrcObserver = null;
    const isYTMusic = location.hostname.includes('music.youtube.com');

    // Simple track key using only DOM text metadata.
    // The stability timer below handles slow/partial updates natively!
    const currentTrackKey = () => {
      const h = getPageHints();
      const track = (h.track || h.pageTitle || '').trim();
      const artist = (h.artist || '').trim();
      return track ? `${track}|||${artist}` : '';
    };

    const onPotentialChange = () => {
      const listening = state.active || state.errorShown;
      if (!listening) {
        const k = currentTrackKey();
        if (k) lastTrackKey = k;
        return;
      }

      const key = currentTrackKey();
      if (!key) return;

      if (key !== lastTrackKey) {
        if (key !== pendingKey) {
          pendingKey = key;
          clearTimeout(stabilityTimer);
          
          // Wait for DOM to stabilize (prevents partial-update false positives)
          // Keep these as SHORT as possible — the service worker has its own retries
          const waitMs = state.isSpotify ? 150 : isYTMusic ? 300 : 100;
          
          stabilityTimer = setTimeout(() => {
            const prevKey = lastTrackKey;
            lastTrackKey = pendingKey;
            dlog('track-change', prevKey, '->', pendingKey);
            
            if (state.isSpotify) {
              try {
                chrome.runtime?.sendMessage({ type: 'LV_CONTENT_STOP' }).catch(() => {});
                setTimeout(() => {
                  try { chrome.runtime?.sendMessage({ type: 'LV_SPOTIFY_TRACK_CHANGED' }).catch(() => {}); } catch (_) {}
                }, 100);
              } catch (_) {}
            } else {
              try {
                cancelLoop();
                clearRevealTimers();
                stage.textContent = '';
                preview.textContent = '';
                progressFill.style.width = '0%';
                chrome.runtime?.sendMessage({ type: 'LV_TRACK_CHANGED', prevKey: prevKey || '' }).catch(() => {});
              } catch (_) {}
            }
          }, waitMs);
        }
      } else {
        // Reverted to lastTrackKey before stabilizing, or just noise
        pendingKey = '';
        clearTimeout(stabilityTimer);
      }
    };

    /* Throttle, not debounce: YouTube Music changes the page many times a
       second (progress bar, clock), and a debounce that restarts on every
       change could wait forever and miss a song change. */
    let throttleTimer = 0;
    const triggerCheck = () => {
      if (throttleTimer) return;
      throttleTimer = setTimeout(() => { throttleTimer = 0; onPotentialChange(); }, 50);
    };

    const observer = new MutationObserver(triggerCheck);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    const titleEl = document.querySelector('title');
    if (titleEl) {
      new MutationObserver(triggerCheck).observe(titleEl, { childList: true, characterData: true });
    }

    const hookMedia = () => {
      const media = getMedia();
      if (!media || media === mediaHooked) return;
      dlog('media-element', media.tagName, (media.closest && media.closest('[id]') ? media.closest('[id]').id : ''), 'dur', Math.round(media.duration || 0));
      mediaHooked = media;
      let seekFrom = 0;
      media.addEventListener('seeking', () => { dlog('seeking', Math.round(seekFrom), '->', Math.round(media.currentTime)); }, { passive: true });
      media.addEventListener('timeupdate', () => { seekFrom = media.currentTime; }, { passive: true });
      ['emptied', 'loadstart', 'waiting', 'stalled', 'durationchange'].forEach((evt) => media.addEventListener(evt, () => dlog('media', evt, Math.round(media.currentTime)), { passive: true }));
      ['loadedmetadata', 'durationchange', 'play'].forEach((evt) => {
        media.addEventListener(evt, triggerCheck, { passive: true });
      });

      if (isYTMusic && media.tagName === 'VIDEO') {
        if (ytmVideoSrcObserver) ytmVideoSrcObserver.disconnect();
        ytmVideoSrcObserver = new MutationObserver(triggerCheck);
        ytmVideoSrcObserver.observe(media, { attributes: true, attributeFilter: ['src'] });
      }
    };
    hookMedia();
    setInterval(hookMedia, 3000);

    let lastUrl = location.href;
    setInterval(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        triggerCheck();
      }
    }, isYTMusic ? 400 : 1000);

    setInterval(onPotentialChange, 1000);
  }

  /* ══════════════════════════════════════
     TRACK START
     ══════════════════════════════════════ */
  function startTrack(payload) {
    state.lastPayload = payload;
    if (!REMOTE) {
      state.startedForPageKey = pageTrackKey();
      // safety: send the new lyrics to the TV window again a moment later,
      // in case a late status message wiped them there
      clearTimeout(state.rebroadcastTimer);
      state.rebroadcastTimer = setTimeout(() => {
        if (state.lastPayload === payload && state.active && state.lines.length && windowPorts.size) windowBridgeBroadcast(windowTrackPayload());
      }, 2000);
    }
    try { dlog('startTrack', (payload.track && payload.track.title) || '', 'synced', ((payload.lyrics && payload.lyrics.synced) || '').length, 'plain', ((payload.lyrics && payload.lyrics.plain) || '').length); } catch (_) {}
    clearRevealTimers();
    cancelLoop();
    stage.textContent = '';

    const track = payload.track || {};
    const lyrics = payload.lyrics || {};
    const synced = parseLrc(lyrics.synced || '');
    const plain = lyrics.plain
      ? lyrics.plain.split(/\n+/).map((line) => line.trim()).filter(Boolean)
      : [];
    if (!payload.__ytmTried && !REMOTE && location.hostname.includes('music.youtube.com')) {
      // Check what was found against YouTube Music's own lyrics for this video
      verifyAgainstYouTubeMusic(payload).catch(() => {});
    }

    const untimedDurationMs = Number(track.durationMs || 0) || (payload.hints && payload.hints.duration ? payload.hints.duration * 1000 : 0);
    const prepared = prepareLines(synced.length ? synced : fakeTimedLyrics(plain, untimedDurationMs));
    const title = [track.artist, track.title].filter(Boolean).join(' — ') || 'Song found';

    barOff.fastUntil = performance.now() + 5000; // a new song: trust the player bar's clock at once
    state.active = true;
    state.errorShown = false;
    state.lines = prepared;
    state.currentIndex = -1;
    state.currentMoment = null;
    state.trackTitle = title;
    state.lyricSource = lyrics.provider === 'youtube-music' ? (synced.length ? 'sincronizada · YouTube Music' : 'YouTube Music, sin tiempos') : (synced.length ? 'sincronizada' : 'sin tiempos');
    state.syncOffsetMs = computeAdaptiveSyncOffset(prepared);
    // untimed lyrics: manual only (▲ / ▼), never advance by themselves
    state.manualLines = !REMOTE && !synced.length && prepared.length > 1;
    state.manualIndex = 0;
    state.followMode = false;
    state.followStarted = false;
    state.followFrozen = false;
    state.followBias = 0;
    // untimed lyrics read best as a list: switch to FLOW for this song, then back
    if (!REMOTE && prepared.length > 1) {
      if (!synced.length && state.theme !== 'flow') {
        state.autoFlowPrev = state.theme;
        try { chrome.storage.local.set({ lvxAutoFlowPrev: state.theme }); } catch (_) {}
        applyTheme('flow', true);
        dlog('auto-flow', 'untimed lyrics: flow (was ' + state.autoFlowPrev + ')');
      } else if (synced.length && state.autoFlowPrev) {
        const back = state.autoFlowPrev;
        state.autoFlowPrev = '';
        try { chrome.storage.local.remove('lvxAutoFlowPrev'); } catch (_) {}
        if (state.theme === 'flow' && THEMES.includes(back)) applyTheme(back, true);
        dlog('auto-flow', 'timed lyrics: back to ' + back);
      }
    }
    VF.ready = false; VF.hist = []; VF.active = false; VF.onSince = 0; VF.offSince = 0; VF.lastEnd = 0; VF.onsets = 0;
    if (state.manualLines) { state.lyricSource += ' · manual ▲▼'; dlog('manual-lines', 'on for', prepared.length, 'lines'); }
    if (state.followMode) { state.lyricSource += ' · sigue la voz'; dlog('follower', 'on for', prepared.length, 'lines'); }
    state.trackKey = trackStorageKey(track);
    state.trackDurationMs = Number(track.durationMs || 0) ||
      (payload.hints && payload.hints.duration ? payload.hints.duration * 1000 : 0);
    state.offsetWasRestored = false;
    state.syncPreferenceVersion += 1;
    state._flowLastIndex = -999; // reset FLOW teleprompter for new song
    if (state.theme === 'flow') flowInit(); // rebuild FLOW DOM for new lyrics
    preview.textContent = '';
    progressFill.style.width = '0%';
    state.artworkUrl = getArtworkUrl();
    {
      const autoQuality = assessLyricQuality(payload);
      setQuality(applyQualityMark(autoQuality, ''));
      if (state.trackKey) {
        const qualityKey = `lvxQuality:${state.trackKey}`;
        const forTrack = state.trackKey;
        try {
          chrome.storage.local.get(qualityKey, (result) => {
            const mark = result && result[qualityKey];
            if ((mark === 'ok' || mark === 'bad') && state.trackKey === forTrack) {
              setQuality(applyQualityMark(autoQuality, mark));
            }
          });
        } catch (_) {}
      }
    }
    if (windowPorts.size) {
      if (state.lines.length) windowBridgeBroadcast(windowTrackPayload());
      else windowBridgeStatus('Song found, but no lyrics were returned.');
    }

    // YOUTUBE MUSIC VIDEO SYNC COMPENSATOR
    // Auto-compensate for cinematic music video intros on YouTube
    if (location.hostname.includes('youtube.com') && payload.match && payload.match.duration && payload.hints && payload.hints.duration) {
      const actualMs = payload.hints.duration * 1000;
      const expectedMs = payload.match.duration * 1000;
      const diffMs = actualMs - expectedMs;
      
      // If the YouTube video is 4 to 60 seconds LONGER than the official track duration,
      // it's highly likely a music video intro. Shift the lyrics forward by that exact amount.
      if (diffMs > 4000 && diffMs < 60000 && synced.length) {
        state.syncOffsetMs += diffMs;
      }
    }

    // SPOTIFY SYNC COMPENSATION
    // Start with a moderate offset. The auto-calibration system (below) will
    // fine-tune this per-song after the first few lyric lines are rendered.
    if (state.isSpotify && synced.length) {
      state.syncOffsetMs -= 250;
    }

    state.baseOffsetMs = state.syncOffsetMs;
    state.detectedSyncOffsetMs = state.syncOffsetMs;
    state.timingErrors = [];
    state.autoCalibrated = false;
    state.spotifyAutoCalibSamples = [];
    state.mediaDriftSamples = [];
    state.playbackRate = 1;

    const media = getMedia();
    let mediaNow;
    if (state.isSpotify) {
      const spotMs = getSpotifyCurrentTimeFromDom();
      mediaNow = spotMs !== null ? spotMs : Number(track.playOffsetMs || 0);
      state.spotifyCurrentTimeMs = mediaNow;
      state.spotifyLastPollWall = performance.now();
      startSpotifyPolling();
    } else {
      mediaNow = media && Number.isFinite(media.currentTime)
        ? media.currentTime * 1000
        : Number(track.playOffsetMs || 0);
    }

    state.fallbackMediaStartMs = mediaNow;
    state.fallbackStartMs = performance.now();
    state.lastMediaTime = mediaNow;
    state.lastWallTime = performance.now();

    if (!state.lines.length) {
      setHud('Tema encontrado, pero sin letra.', true, true);
      return;
    }

    show();
    root.classList.add('lvx-active');
    setHud(`${title} · ${state.lyricSource} · ajuste ${formatOffset(state.syncOffsetMs)}`);
    startLoop();

    /* PER-SONG OFFSET MEMORY: if the user manually nudged sync for this song
       before, restore their preferred offset (overrides the adaptive guess). */
    if (state.trackKey) {
      try {
        const preferenceVersion = state.syncPreferenceVersion;
        chrome.storage.local.get(`lvxOffset:${state.trackKey}`, (result) => {
          const saved = result && result[`lvxOffset:${state.trackKey}`];
          if (Number.isFinite(saved) && state.active && state.trackKey && !state.followMode && state.syncPreferenceVersion === preferenceVersion) {
            state.syncOffsetMs = saved;
            state.baseOffsetMs = saved;
            state.autoCalibrated = true; // trust the user's saved offset
            state.offsetWasRestored = true;
            setHud(`${title} · sincro guardada (${formatOffset(saved)})`);
          }
        });
      } catch (_) {}
    }

    // SAFETY NET: if no lyric line renders within 12 seconds, show error
    // This catches cases where DOM time reading fails silently (blank screen bug)
    if (state.isSpotify) {
      setTimeout(() => {
        if (state.active && state.currentIndex < 0) {
          // Only show error if the first lyric should have played by now
          if (state.lines.length && state.lines[0].time < 11000) {
            stage.innerHTML = '';
            const errorDiv = document.createElement('div');
            errorDiv.className = 'lvx-not-available';
            errorDiv.textContent = 'Lyrics found but sync failed. Try skipping forward/back.';
            stage.appendChild(errorDiv);
            setHud('Falló la sincro: probá reiniciar el tema', true, true);
          }
        }
      }, 12000);
    }
  }

  /* ══════════════════════════════════════
     LRC PARSER
     ══════════════════════════════════════ */
  function parseLrc(raw) {
    const lines = [];
    String(raw || '').split(/\n+/).forEach((line) => {
      const matches = [...line.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
      if (!matches.length) return;

      const text = line.replace(/\[[^\]]+\]/g, '').trim();
      if (!text) return;

      matches.forEach((match) => {
        const minutes = Number(match[1]);
        const seconds = Number(match[2]);
        const fraction = match[3] ? Number(match[3].padEnd(3, '0').slice(0, 3)) : 0;
        lines.push({
          time: minutes * 60000 + seconds * 1000 + fraction,
          text
        });
      });
    });
    return lines.sort((a, b) => a.time - b.time);
  }

  function computeAdaptiveSyncOffset(lines) {
    if (lines.length < 2) return DEFAULT_SYNC_OFFSET_MS;

    const gaps = [];
    let totalWords = 0;

    for (let i = 0; i < lines.length - 1; i++) {
      const g = lines[i + 1].time - lines[i].time;
      if (g > 150 && g < 10000) gaps.push(g);
      totalWords += (lines[i].text || '').split(/\s+/).filter(Boolean).length;
    }
    totalWords += (lines[lines.length - 1].text || '').split(/\s+/).filter(Boolean).length;

    if (!gaps.length) return DEFAULT_SYNC_OFFSET_MS;

    // Use MEDIAN gap (not mean) — immune to long instrumental breaks skewing the result
    gaps.sort((a, b) => a - b);
    const medianGap = gaps[Math.floor(gaps.length / 2)];
    const avgWordsPerLine = totalWords / lines.length;

    // Detect genre/tempo from lyric patterns
    // LRCLIB timestamps are already well-placed — we just need small lead for rendering
    let offset;

    if (medianGap < 900) {
      // Rapid-fire rap / drill: needs visible lead
      offset = -160;
    } else if (medianGap < 1600) {
      // Fast pop / hip-hop
      offset = -120;
    } else if (medianGap < 2600) {
      // Normal pop / rock
      offset = -90;
    } else if (medianGap < 4000) {
      // Slow song
      offset = -65;
    } else {
      // Very slow ballad: barely any lead — LRC timestamps are usually right on time
      offset = -45;
    }

    // Dense lines (many words) need a touch more lead to read ahead
    if (avgWordsPerLine > 9) offset -= 15;
    else if (avgWordsPerLine < 3) offset += 10; // short phrases can arrive a bit later

    // Hard clamp — never more than -180ms early, never positive
    return Math.max(-180, Math.min(-30, offset));
  }

  function fakeTimedLyrics(lines, durationMs) {
    /* Spread untimed lyrics over the song: skip an estimated intro, end a
       little before the outro, and give each line time by its word count. */
    if (durationMs > 30000 && lines.length) {
      const start = Math.min(15000, durationMs * 0.08);
      const end = durationMs * 0.92;
      const weights = lines.map((t) => Math.max(2, t.split(/\s+/).filter(Boolean).length));
      const total = weights.reduce((a, b) => a + b, 0);
      let acc = 0;
      return lines.map((text, i) => {
        const time = Math.round(start + (end - start) * (acc / total));
        acc += weights[i];
        return { time, text };
      });
    }
    return lines.map((text, index) => {
      const wc = text.split(/\s+/).filter(Boolean).length;
      const interval = Math.max(2200, Math.min(wc * 420, 4200));
      const startTime = index === 0 ? 0
        : lines.slice(0, index).reduce((acc, t) => {
            const w = t.split(/\s+/).filter(Boolean).length;
            return acc + Math.max(2200, Math.min(w * 420, 4200));
          }, 0);
      return { time: startTime, text };
    });
  }

  /* ══════════════════════════════════════
     LINE PREPARATION
     ══════════════════════════════════════ */
  function prepareLines(rawLines) {
    const clean = rawLines
      .map((line) => ({
        time: Number(line.time || 0),
        text: cleanText(line.text || '')
      }))
      .filter((line) => line.text)
      .sort((a, b) => a.time - b.time);

    const counts = new Map();
    clean.forEach((line) => {
      const key = normalize(line.text);
      if (key) counts.set(key, (counts.get(key) || 0) + 1);
    });

    return clean.map((line, index) => {
      const next = clean[index + 1];
      const duration = next ? Math.max(420, next.time - line.time) : 4500;
      const repeated = (counts.get(normalize(line.text)) || 0) > 1;
      const role = classifyLine(line.text, duration, repeated);
      return {
        ...line,
        index,
        nextTime: next ? next.time : line.time + 4500,
        duration,
        repeated,
        role,
        composition: composeMoment(line.text, role, index, repeated),
        animation: pickAnimation(index)
      };
    });
  }

  function pickAnimation(index) {
    const h = ((index + 1) * 2654435761) >>> 0;
    return ANIMATIONS[h % ANIMATIONS.length];
  }

  function classifyLine(text, duration, repeated) {
    const list = words(text);
    const wc = list.length;
    const lower = normalize(text);
    const first = lower.split(' ')[0] || '';
    const tagLike = TAG_OPENERS.has(first) && wc <= 5;

    if (tagLike) return 'tag';
    if (repeated && wc <= 9) return 'punch';
    if (wc <= 3 || text.length <= 14) return 'punch';
    if (duration <= 1250 && wc <= 6) return 'punch';
    if (/!$/.test(text.trim()) && wc <= 7) return 'punch';
    if (wc >= 8 || /[,;:?]/.test(text) || (SETUP_OPENERS.has(first) && wc >= 5)) return 'mixed';
    return 'main';
  }

  function composeMoment(text, role, index, repeated) {
    const list = words(text);
    const wc = list.length;
    const normalized = cleanText(text);

    if (role === 'tag') {
      return {
        layout: layoutFor(index, 'tag'),
        layers: [{ kind: 'tag', text: normalized }]
      };
    }

    if (role === 'punch' || role === 'main' || wc <= 5) {
      return {
        layout: layoutFor(index, role),
        layers: [{ kind: role === 'punch' || repeated ? 'punch' : 'main', text: normalized }]
      };
    }

    const split = splitForKineticMoment(normalized);
    if (split.support && split.main) {
      const layers = [
        { kind: 'support', text: split.support },
        { kind: repeated ? 'punch' : 'main', text: split.main }
      ];
      if (split.tag) layers.push({ kind: 'tag', text: split.tag });
      return {
        layout: layoutFor(index, 'mixed'),
        layers
      };
    }

    return {
      layout: layoutFor(index, 'main'),
      layers: [{ kind: 'main', text: normalized }]
    };
  }

  function splitForKineticMoment(text) {
    const cleaned = cleanText(text);
    const hardSplit = cleaned.match(/^(.+?)([,;:]|\s+-\s+|\s+but\s+|\s+and\s+)(.+)$/i);
    if (hardSplit) {
      const head = cleanText(`${hardSplit[1]}${hardSplit[2].trim().match(/but|and/i) ? ` ${hardSplit[2].trim()}` : hardSplit[2]}`);
      const tail = cleanText(hardSplit[3]);
      if (words(tail).length >= 2 && words(tail).length <= 7) {
        return { support: trimWords(head, 9), main: tail, tag: '' };
      }
      if (words(tail).length > 7) {
        return { support: trimWords(head, 8), main: tailWords(tail, 5), tag: '' };
      }
    }

    const list = words(cleaned);
    if (list.length >= 8) {
      const mainCount = list.length >= 12 ? 5 : 4;
      const support = list.slice(0, Math.max(3, list.length - mainCount)).join(' ');
      const main = list.slice(-mainCount).join(' ');
      return { support: trimWords(support, 8), main, tag: '' };
    }

    return { support: '', main: cleaned, tag: '' };
  }

  /* ══════════════════════════════════════
     LAYOUT SELECTOR (expanded with new layouts)
     ══════════════════════════════════════ */
  function layoutFor(index, role) {
    const h = ((index + 1) * 2654435761) >>> 0;

    const mixedLayouts = [
      'lvx-layout-ref-a',     'lvx-layout-ref-b',     'lvx-layout-ref-c',
      'lvx-layout-diag-a',    'lvx-layout-diag-b',    'lvx-layout-split-v',
      'lvx-layout-asymm-l',   'lvx-layout-asymm-r',   'lvx-layout-cinema',
      'lvx-layout-stack',     'lvx-layout-typewriter', 'lvx-layout-widescreen',
      'lvx-layout-drift',     'lvx-layout-scatter',    'lvx-layout-cascade',
    ];
    const mainLayouts = [
      'lvx-layout-center',      'lvx-layout-left',       'lvx-layout-low',
      'lvx-layout-corner-tl',   'lvx-layout-corner-br',  'lvx-layout-edge-r',
      'lvx-layout-high',        'lvx-layout-edge-l',     'lvx-layout-typewriter',
      'lvx-layout-spotlight',   'lvx-layout-widescreen', 'lvx-layout-whisper',
      'lvx-layout-drift',       'lvx-layout-cascade',
    ];
    const punchLayouts = [
      'lvx-layout-center',     'lvx-layout-wide',       'lvx-layout-hero',
      'lvx-layout-corner-tl',  'lvx-layout-left',       'lvx-layout-corner-br',
      'lvx-layout-stadium',    'lvx-layout-cinema',     'lvx-layout-spotlight',
      'lvx-layout-scatter',    'lvx-layout-drift',
    ];

    if (role === 'mixed') return mixedLayouts[h % mixedLayouts.length];
    if (role === 'tag')   return 'lvx-layout-tag';
    if (role === 'punch') return punchLayouts[h % punchLayouts.length];
    return mainLayouts[h % mainLayouts.length];
  }

  /* ══════════════════════════════════════
     MAIN PLAYBACK LOOP (improved sync)
     ══════════════════════════════════════ */
  function startLoop() {
    cancelLoop();

    function step() {
      if (!state.active) return;

      const mediaMs = getMediaTimeMs();
      updateDriftTracking(mediaMs);
      const lyricClockMs = mediaMs - state.syncOffsetMs;
      const nextIndex = findActiveIndex(lyricClockMs);

      // Update song progress bar
      if (state.trackDurationMs > 0) {
        const pct = clamp((mediaMs / state.trackDurationMs) * 100, 0, 100);
        progressFill.style.width = `${pct.toFixed(2)}%`;
      }

      /* ── FLOW THEME: separate render path (teleprompter, runs every frame) ── */
      if (state.theme === 'flow') {
        if (nextIndex !== state.currentIndex) {
          state.currentIndex = nextIndex;
        }
        flowRender(nextIndex, lyricClockMs);
        return;
      }

      if (nextIndex !== state.currentIndex) {
        // SPOTIFY AUTO-CALIBRATION: observe timing errors on the first 12 line transitions
        // and adjust offset so lyrics land closer to the beat
        if (state.isSpotify && nextIndex >= 0 && nextIndex < state.lines.length && !state.autoCalibrated && !state.offsetWasRestored) {
          const expectedMs = state.lines[nextIndex].time;
          const errorMs = lyricClockMs - expectedMs; // positive = we're late
          if (Math.abs(errorMs) < 3000) { // ignore wild outliers
            if (!state.spotifyAutoCalibSamples) state.spotifyAutoCalibSamples = [];
            state.spotifyAutoCalibSamples.push(errorMs);
            // After 8 samples, compute median error and adjust offset
            if (state.spotifyAutoCalibSamples.length >= 8) {
              const sorted = [...state.spotifyAutoCalibSamples].sort((a, b) => a - b);
              const median = sorted[Math.floor(sorted.length / 2)];
              // Only adjust if median error > 100ms (meaningful)
              if (Math.abs(median) > 100) {
                state.syncOffsetMs += Math.round(median * 0.6); // partial correction
              }
              state.autoCalibrated = true;
            }
          }
        }
        renderIndex(nextIndex, lyricClockMs);
      } else if (nextIndex >= 0) {
        const line = state.lines[nextIndex];
        if (state.currentMoment && shouldClearLine(line, lyricClockMs)) {
          clearMoment();
        } else if (!state.currentMoment && !shouldClearLine(line, lyricClockMs)) {
          renderIndex(nextIndex, lyricClockMs);
        }
      }

    }

    /* The frame loop (requestAnimationFrame) pauses when the window is covered
       or minimized; a timer keeps the lyrics moving anyway, and an error in
       one frame never stops the loop. */
    const runStep = () => {
      state.lastTickAt = performance.now();
      try { step(); } catch (e) {
        const msg = String(e && e.message || e);
        if (msg !== state.lastLoopError) { state.lastLoopError = msg; dlog('loop-error', msg); if (REMOTE) { try { window.__lvxLoopError = msg; } catch (_) {} } }
      }
    };
    function tick() {
      if (!state.active) return;
      runStep();
      state.rafId = requestAnimationFrame(tick);
    }
    state.rafId = requestAnimationFrame(tick);
    state.loopTimer = setInterval(() => {
      if (!state.active) { clearInterval(state.loopTimer); state.loopTimer = 0; return; }
      if (performance.now() - (state.lastTickAt || 0) > 300) runStep();
    }, 150);
  }

  function cancelLoop() {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    state.rafId = 0;
    if (state.loopTimer) { clearInterval(state.loopTimer); state.loopTimer = 0; }
  }

  /* ══════════════════════════════════════
     MEDIA TIME (supports Spotify DOM polling + standard)
     ══════════════════════════════════════ */
  /* YouTube Music gapless play: the video element's clock can keep counting
     from the previous song; the page helper publishes the difference with
     the player's own clock (0 when they agree). */
  let lastToff = 0;
  const barOff = { value: 0, since: 0, fastUntil: 0 };
  function ytmTimeOffsetMs(media) {
    if (REMOTE || !location.hostname.includes('music.youtube.com')) return 0;
    let off = Number(document.documentElement.getAttribute('data-lvx-toff')) || 0;
    if (!off) {
      // second opinion: the player bar's own "1:23 / 3:45" restarts with each song
      const ti = textFrom('ytmusic-player-bar .time-info');
      const cur = ti.includes('/') ? parseTimeString(ti.split('/')[0]) : null;
      if (cur !== null && Number.isFinite(cur)) {
        const d = media.currentTime * 1000 - cur;
        const now = performance.now();
        // keep one value (the bar counts whole seconds) and wait 2 s before
        // trusting a new one, so a seek does not move the lyrics by mistake
        if (Math.abs(d - barOff.value) < 1600) barOff.since = 0;
        else if (!barOff.since) barOff.since = now;
        else if (now - barOff.since > (now < barOff.fastUntil ? 0 : 2000)) { barOff.value = d > 4000 ? Math.round(d / 1000) * 1000 : 0; barOff.since = 0; }
        off = barOff.value;
      }
    }
    if (Math.abs(off - lastToff) > 1500) { dlog('time-offset', Math.round(lastToff), '->', Math.round(off), 'video', Math.round(media.currentTime)); lastToff = off; }
    return Math.abs(off) > 1500 && off < media.currentTime * 1000 ? off : 0;
  }
  function getMediaTimeMs() {
    // REMOTE (floating window): the music tab sends the lyric clock; add our
    // own offset back because the render loop subtracts it.
    if (REMOTE) {
      const lyricMs = state.remoteClock ? state.remoteClock() : null;
      return lyricMs === null ? -1e9 : lyricMs + state.syncOffsetMs;
    }
    // ─── SPOTIFY: ALWAYS use DOM polling, NEVER trust <video>/<audio> elements ───
    // Spotify has hidden media elements (Canvas loops, DRM playback via EME)
    // whose currentTime is WRONG — it loops, freezes, or reports DRM stream time.
    // This was the root cause of blank screens, 2-line loops, and freeze bugs.
    if (state.isSpotify) {
      if (state.spotifyLastPollWall > 0) {
        if (state.spotifyPauseDetected) {
          return state.spotifyCurrentTimeMs;
        }
        const now = performance.now();
        const wallElapsed = now - state.spotifyLastPollWall;
        // Safety cap: if no fresh poll in 5 seconds, don't keep advancing
        if (wallElapsed > 5000) {
          return state.spotifyCurrentTimeMs + 5000;
        }
        return state.spotifyCurrentTimeMs + wallElapsed;
      }
      // Spotify polling hasn't started yet — use fallback
      return state.fallbackMediaStartMs + (performance.now() - state.fallbackStartMs);
    }

    // ─── NON-SPOTIFY: use standard <video>/<audio> element ───
    const media = getMedia();
    if (media && Number.isFinite(media.currentTime) && media.duration > 0) {
      state.playbackRate = media.playbackRate || 1;
      // Voice reducer delays the audio slightly: lyrics wait for it
      const vocalDelay = (window.LyricVibeVocals && window.LyricVibeVocals.media === media) ? window.LyricVibeVocals.latencyMs : 0;
      return media.currentTime * 1000 - ytmTimeOffsetMs(media) - vocalDelay;
    }

    // Pure fallback (no media element found)
    return state.fallbackMediaStartMs + (performance.now() - state.fallbackStartMs);
  }

  /* ── Drift tracking: only correct for playback rate deviation, not base offset ── */
  function updateDriftTracking(mediaMs) {
    const now = performance.now();
    if (state.lastWallTime > 0) {
      const wallDelta = now - state.lastWallTime;
      const mediaDelta = mediaMs - state.lastMediaTime;

      // Only track when both are moving forward in a normal range
      if (wallDelta > 50 && wallDelta < 1500 && mediaDelta > 0 && mediaDelta < 1500) {
        const rate = mediaDelta / wallDelta; // actual playback rate
        if (rate > 0.5 && rate < 2.0) {
          state.mediaDriftSamples.push(rate);
          if (state.mediaDriftSamples.length > 20) state.mediaDriftSamples.shift();

          if (state.mediaDriftSamples.length >= 8) {
            const avgRate = state.mediaDriftSamples.reduce((a, b) => a + b, 0) / state.mediaDriftSamples.length;
            // Only adjust if rate is meaningfully different from 1x (>2% deviation)
            if (Math.abs(avgRate - 1.0) > 0.02) {
              state.playbackRate = avgRate;
            }
          }
        }
      }
    }
    state.lastMediaTime = mediaMs;
    state.lastWallTime = now;
  }

  function findActiveIndex(clockMs) {
    const lines = state.lines;
    if (!lines.length || clockMs < lines[0].time - 500) return -1;

    let low = 0;
    let high = lines.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (lines[mid].time <= clockMs) low = mid + 1;
      else high = mid - 1;
    }

    return Math.max(0, high);
  }

  function shouldClearLine(line, clockMs) {
    if (!line) return true;
    // Hold until 92% of the line duration or at least 900ms
    const hold = Math.max(Math.round(line.duration * 0.92), 900);
    return clockMs > line.time + hold && line.nextTime - line.time > hold + 200;
  }

  /* ══════════════════════════════════════
     RENDERING
     ══════════════════════════════════════ */
  function renderIndex(index, clockMs) {
    const prevIndex = state.currentIndex; // capture BEFORE overwriting (calibration needs it)
    clearMoment();
    
    // Clear any previous error messages when we start successfully rendering
    const errorMsg = stage.querySelector('.lvx-not-available');
    if (errorMsg) {
      errorMsg.remove();
      setHud('Resincronizado', false, false);
    }

    state.currentIndex = index;
    updatePreview(index);

    if (index < 0) return;
    const line = state.lines[index];
    if (!line || shouldClearLine(line, clockMs)) return;

    /* ── Real-time auto-calibration ──
       Measure how far ahead/behind we are vs the LRC timestamp each time a line renders.
       If we're consistently early or late, gently shift syncOffsetMs to correct it.
       Target: mediaMs should be within ±60ms of line.time when line renders.
       Skips the first line (often instrumental intro) and lines that are re-renders. */
    if (index > 0 && index !== prevIndex && !state.offsetWasRestored) {
      const currentMediaMs = getMediaTimeMs();
      const timingError = currentMediaMs - line.time;
      // timingError < 0 means we're showing line before LRC time (too early)
      // timingError > 0 means we're showing line after LRC time (too late)
      // Ideal range: [-60, +60]ms — if outside this, collect for correction

      state.timingErrors.push(timingError);
      if (state.timingErrors.length > 6) state.timingErrors.shift();

      if (state.timingErrors.length >= 4) {
        const avg = state.timingErrors.reduce((a, b) => a + b, 0) / state.timingErrors.length;
        // Only auto-correct if consistent error > 80ms
        if (Math.abs(avg) > 80) {
          // Shift syncOffsetMs to correct:
          // syncOffsetMs is subtracted from mediaMs to get lyricClockMs
          // lyricClockMs must reach line.time to trigger render
          // If avg timingError < 0 (too early): mediaMs < line.time at render
          //   → need lyricClockMs to be higher → decrease syncOffsetMs (more negative) — wait
          //   Actually: lyricClockMs = mediaMs - syncOffsetMs
          //   Line renders when lyricClockMs >= line.time → mediaMs - syncOffsetMs >= line.time
          //   → mediaMs >= line.time + syncOffsetMs
          //   If avg < 0: mediaMs at render < line.time, meaning syncOffsetMs is too negative
          //   → increase syncOffsetMs (toward 0) to require higher mediaMs before rendering
          const correction = avg * 0.35; // 35% of error, gentle
          const newOffset = clamp(state.syncOffsetMs + correction, -280, 150);
          state.syncOffsetMs = newOffset;
          state.timingErrors = [];
        }
      }
    }

    const moment = document.createElement('div');
    const animClass = line.animation === 'slam' ? '' : `lvx-anim-${line.animation}`;
    moment.className = `lvx-moment lvx-role-${line.role} ${line.composition.layout} ${animClass}`.trim();

    const revealQueue = [];
    line.composition.layers.forEach((layer) => {
      revealQueue.push(...addTextLayer(moment, layer.text, layer.kind));
    });

    // exit choreography: order and a random lean for each word
    moment.querySelectorAll('.lvx-word').forEach((w, i, all) => {
      w.style.setProperty('--i', String(i));
      w.style.setProperty('--n', String(all.length));
      w.style.setProperty('--r', (Math.random() * 2 - 1).toFixed(2));
    });
    stage.appendChild(moment);
    fitMoment(moment);
    // check again once the entry animation and the theme's font have settled
    [400, 1100].forEach((ms) => setTimeout(() => { if (moment.isConnected && !moment.classList.contains('lvx-out')) fitMoment(moment, true); }, ms));
    state.currentMoment = moment;

    /* PULSE: apply "drop" class to the moment if this line follows a big gap */
    if (state.theme === 'pulse') {
      pulseApplyDrop(moment, line, index);
    }

    revealWords(revealQueue, line);
  }

  function addTextLayer(moment, text, kind) {
    const layer = document.createElement('div');
    layer.className = `lvx-text lvx-${kind}`;
    layer.style.fontSize = `${estimateFontSize(text, kind)}px`;
    layer.dataset.baseSize = String(estimateFontSize(text, kind));

    const spans = [];
    splitRows(text, kind).forEach((row) => {
      const rowEl = document.createElement('span');
      rowEl.className = 'lvx-word-row';
      row.forEach((word) => {
        const span = document.createElement('span');
        span.className = 'lvx-word';
        span.textContent = word.toUpperCase();
        spans.push(span);
        rowEl.appendChild(span);
      });
      layer.appendChild(rowEl);
    });

    moment.appendChild(layer);
    return spans;
  }

  function revealWords(spans, line) {
    const total = spans.length;
    if (!total) return;

    const wordCount = total;
    const duration = line.duration || 3000;
    const wordsPerSec = wordCount / (duration / 1000);

    let step;

    if (wordCount <= 2) {
      step = 55;
    } else if (wordsPerSec > 4) {
      // Rap / fast: tight stagger but all words visible before line ends
      step = clamp(duration * 0.45 / (wordCount - 1), 25, 70);
    } else if (wordsPerSec > 2) {
      // Normal pop/rock
      step = clamp(duration * 0.50 / (wordCount - 1), 55, 160);
    } else {
      // Slow ballad: spacious but still spread within the line
      step = clamp(duration * 0.55 / (wordCount - 1), 90, 260);
    }

    // First word at 0ms — appears exactly when line triggers (at LRC timestamp)
    // Subsequent words cascade from there
    const isPulse = state.theme === 'pulse';
    const wordDurMs = isPulse ? (duration / Math.max(1, wordCount)) : 0;
    const isPunchLine = isPulse && (line.role === 'punch' || wordCount <= 3);
    spans.forEach((span, index) => {
      state.revealTimers.push(setTimeout(() => {
        span.classList.add('lvx-in');
        if (isPulse) pulseDecorateWord(span, wordDurMs, isPunchLine);
      }, index * step));
    });
  }

  /* ── Next-line preview: faint upcoming lyric at the bottom of the screen ── */
  function updatePreview(index) {
    const next = index >= 0 ? state.lines[index + 1] : state.lines[0];
    preview.textContent = next ? next.text : '';
  }

  /* Exit: each word leaves in 3D (zoom, blur, turns on one or two axes),
     styled per theme in content.css (.lvx-out). The theme's particles
     burst from the words as they go. */
  function clearMoment() {
    clearRevealTimers();
    if (!state.currentMoment) return;

    const old = state.currentMoment;
    state.currentMoment = null;
    const words = [...old.querySelectorAll('.lvx-word.lvx-in')];
    const fancy = !root.classList.contains('lvx-lite') && words.length && old.isConnected;
    if (fancy && FX) {
      try { FX.burst(state.theme, words.slice(0, 14).map((w) => w.getBoundingClientRect()).filter((r) => r.width)); } catch (_) {}
    }
    old.classList.add('lvx-out');
    if (fancy) old.classList.add('lvx-exit');
    setTimeout(() => old.remove(), fancy ? 1150 : 160);
  }

  function clearRevealTimers() {
    state.revealTimers.forEach(clearTimeout);
    state.revealTimers = [];
  }

  /* ══════════════════════════════════════
     TEXT SIZING & LAYOUT
     ══════════════════════════════════════ */
  function splitRows(text, kind) {
    const list = words(text);
    if (list.length <= 1) return list.length ? [list] : [];

    const joined = list.join(' ');
    let rowCount = 1;
    if (kind === 'support') {
      rowCount = joined.length > 34 || list.length > 6 ? 2 : 1;
    } else if (kind === 'tag') {
      rowCount = joined.length > 18 || list.length > 4 ? 2 : 1;
    } else if (joined.length > 42 || list.length > 8) {
      rowCount = 3;
    } else if (joined.length > 17 || list.length > 4) {
      rowCount = 2;
    }

    rowCount = clamp(rowCount, 1, Math.min(3, list.length));
    const rows = [];
    let index = 0;
    for (let row = 0; row < rowCount; row++) {
      const remainingRows = rowCount - row;
      const remainingWords = list.length - index;
      const take = Math.ceil(remainingWords / remainingRows);
      rows.push(list.slice(index, index + take));
      index += take;
    }
    return rows;
  }

  function estimateFontSize(text, kind) {
    const length = String(text || '').length;
    const wc = words(text).length;
    let size;

    if (kind === 'support') {
      size = length <= 18 ? 62 : length <= 36 ? 54 : 46;
    } else if (kind === 'tag') {
      size = length <= 16 ? 72 : 60;
    } else if (kind === 'punch') {
      if (wc <= 2 || length <= 10) size = 166;
      else if (length <= 22) size = 148;
      else if (length <= 40) size = 118;
      else size = 94;
    } else {
      if (length <= 12) size = 150;
      else if (length <= 24) size = 126;
      else if (length <= 42) size = 100;
      else size = 82;
    }

    return Math.round(size * state.fontScale);
  }

  // the window can change size (moved to the TV, full screen): fit again
  let refitTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(refitTimer);
    refitTimer = setTimeout(() => {
      const m = state.currentMoment;
      if (!m || !m.isConnected) return;
      m.querySelectorAll('.lvx-text').forEach((layer) => {
        const base = Number(layer.dataset.baseSize) || 0;
        if (base) layer.style.fontSize = `${base}px`;
      });
      fitMoment(m);
    }, 120);
  });
  function fitMoment(moment, live = false) {
    const layers = [...moment.querySelectorAll('.lvx-text')];
    if (!live) layers.forEach((layer) => fitLayer(layer));
    /* Whole-screen check: every word must sit inside the window, whatever
       the theme does with letter spacing, glow or position. Measured with
       the entry animations switched off, so a word that starts scaled up
       does not count as too big. */
    if (!live) moment.classList.add('lvx-measuring');
    try {
      const W = window.innerWidth, H = window.innerHeight;
      const mx = Math.max(12, W * 0.03), my = Math.max(10, H * 0.04);
      for (let i = 0; i < 24; i++) {
        let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
        moment.querySelectorAll('.lvx-word').forEach((w) => {
          const q = w.getBoundingClientRect();
          if (!q.width) return;
          l = Math.min(l, q.left); t = Math.min(t, q.top); r = Math.max(r, q.right); b = Math.max(b, q.bottom);
        });
        if (!Number.isFinite(l)) break;
        const fitsW = l >= mx - 1 && r <= W - mx + 1;
        const fitsH = t >= my - 1 && b <= H - my + 1;
        if (fitsW && fitsH) break;
        const k = Math.min(0.94, (W - 2 * mx) / Math.max(1, r - l), (H - 2 * my) / Math.max(1, b - t));
        let shrunk = false;
        layers.forEach((layer) => {
          const size = parseFloat(layer.style.fontSize) || 82;
          const next = Math.max(14, Math.floor(size * Math.max(0.5, k)));
          if (next < size) { layer.style.fontSize = `${next}px`; shrunk = true; }
        });
        if (!shrunk) break;
      }
    } finally {
      moment.classList.remove('lvx-measuring');
    }
  }

  function fitLayer(layer) {
    let size = parseFloat(layer.style.fontSize) || 82;
    const minSize = layer.classList.contains('lvx-support') ? 26 : 36;
    const maxHeight = parseFloat(getComputedStyle(layer).maxHeight) || window.innerHeight * 0.42;

    for (let i = 0; i < 36; i++) {
      const box = layer.getBoundingClientRect();
      const parentWidth = layer.clientWidth || box.width;
      if (layer.scrollWidth <= parentWidth + 2 && layer.scrollHeight <= maxHeight + 2) break;
      size -= 3;
      if (size <= minSize) {
        size = minSize;
        break;
      }
      layer.style.fontSize = `${size}px`;
    }
  }

  /* ══════════════════════════════════════
     KEYBOARD CONTROLS
     ══════════════════════════════════════ */
  function handleKeys(event) {
    const target = event.target;
    const tagName = target && target.tagName ? target.tagName.toLowerCase() : '';
    if (tagName === 'input' || tagName === 'textarea' || (target && target.isContentEditable)) return;

    /* Esc closes shortcuts panel first; if panel is closed, Esc closes the overlay */
    if (event.key === 'Escape' && root.isConnected && root.classList.contains('lvx-active')) {
      event.preventDefault();
      if (shortcutsPanel.classList.contains('lvx-shortcuts-open')) {
        toggleShortcutsPanel(false);
        return;
      }
      try { chrome.runtime?.sendMessage({ type: 'LV_CONTENT_STOP' }).catch(() => {}); } catch (_) {}
      teardown();
      return;
    }

    if (event.key === 'D' && event.shiftKey && root.isConnected && root.classList.contains('lvx-active')) {
      event.preventDefault();
      copyDiag();
      return;
    }

    /* ?/H toggle shortcuts panel — works even on the error screen */
    if ((event.key === '?' || event.key === 'h' || event.key === 'H') && root.isConnected && root.classList.contains('lvx-active')) {
      event.preventDefault();
      toggleShortcutsPanel();
      return;
    }

    if (!state.active) return;

    if (event.key === 't' || event.key === 'T') {
      event.preventDefault();
      cycleTheme(event.shiftKey ? -1 : 1);
    }

    if (event.key === '[' || event.key === ']' || event.key === '{' || event.key === '}') {
      event.preventDefault();
      const step = event.shiftKey ? SYNC_NUDGE_BIG_MS : SYNC_NUDGE_MS;
      nudgeSync(event.key === '[' || event.key === '{' ? -step : step);
    }

    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      setFontScale(state.fontScale + 0.1);
    }

    if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      setFontScale(state.fontScale - 0.1);
    }

    if (event.key === 'b' || event.key === 'B') {
      event.preventDefault();
      toggleLiteMode();
    }

    if (event.key === 'k' || event.key === 'K') {
      event.preventDefault();
      cycleQualityMark();
    }

    if (event.key === 'w' || event.key === 'W') {
      event.preventDefault();
      openLyricsWindow();
    }
  }

  function setFontScale(scale) {
    state.fontScale = clamp(Math.round(scale * 10) / 10, 0.6, 1.6);
    if (!REMOTE) { try { chrome.storage.local.set({ lvxFontScale: state.fontScale }); } catch (_) {} }
    setHud(`Tamaño de letra ${Math.round(state.fontScale * 100)}%  (+ / - para ajustar)`);
    // Re-render the current line at the new size
    state.currentIndex = -999;
  }

  function toggleLiteMode() {
    state.liteMode = !state.liteMode;
    root.classList.toggle('lvx-lite', state.liteMode);
    try { chrome.storage.local.set({ lvxLiteMode: state.liteMode }); } catch (_) {}
    setHud(state.liteMode
      ? 'See-through mode ON — video visible behind lyrics (B)'
      : 'See-through mode OFF (B)');
  }

  function toggleShortcutsPanel(forceState) {
    const isOpen = shortcutsPanel.classList.contains('lvx-shortcuts-open');
    const shouldOpen = typeof forceState === 'boolean' ? forceState : !isOpen;
    clearTimeout(shortcutsAutoHideTimer);
    if (shouldOpen) {
      shortcutsPanel.classList.add('lvx-shortcuts-open');
      helpButton.classList.add('lvx-help-active');
      shortcutsAutoHideTimer = setTimeout(() => toggleShortcutsPanel(false), 8000);
    } else {
      shortcutsPanel.classList.remove('lvx-shortcuts-open');
      helpButton.classList.remove('lvx-help-active');
    }
  }

  function nudgeSync(deltaMs) {
    if (state.manualLines) { setHud('Letra sin tiempos: usá ▲ LÍNEA / ▼ LÍNEA'); return; }
    state.syncOffsetMs += deltaMs;
    if (state.followMode) state.followBias = (state.followBias || 0) + deltaMs; // the voice follower keeps it
    state.baseOffsetMs = state.syncOffsetMs; // anchor to manual nudge
    state.timingErrors = [];                 // clear calibration history
    state.autoCalibrated = true;             // stop auto-calibration fighting the user
    state.offsetWasRestored = true;
    state.syncPreferenceVersion += 1;
    const sec = (Math.abs(state.syncOffsetMs) / 1000).toFixed(2).replace('.', ',');
    setHud(state.syncOffsetMs === 0 ? 'Letra sin ajuste · guardado para este tema'
      : `Letra ${sec} s ${state.syncOffsetMs < 0 ? 'antes' : 'después'} · guardado para este tema`);
    state.currentIndex = -999;

    // Remember this song's offset so it's perfect next time
    if (state.trackKey && !state.followMode) {
      try {
        chrome.storage.local.set({ [`lvxOffset:${state.trackKey}`]: state.syncOffsetMs });
      } catch (_) {}
    }
  }

  /**
   * Automatic timing recovery for one song. It removes only that song's
   * manual nudge, reapplies the pace-aware baseline, and enables the existing
   * live calibration path to fine-tune later lyric transitions.
   */
  function quickSyncLyrics() {
    if (state.manualLines) { setHud('Letra sin tiempos: usá ▲ LÍNEA / ▼ LÍNEA'); return; }
    if (!state.active || !state.lines.length) {
      setHud('La sincronía automática necesita una letra cargada', true, false);
      return;
    }

    const tempoOffset = Number.isFinite(state.detectedSyncOffsetMs)
      ? state.detectedSyncOffsetMs
      : computeAdaptiveSyncOffset(state.lines);

    state.syncPreferenceVersion += 1;
    state.syncOffsetMs = tempoOffset;
    state.baseOffsetMs = tempoOffset;
    state.timingErrors = [];
    state.spotifyAutoCalibSamples = [];
    state.mediaDriftSamples = [];
    state.autoCalibrated = false;
    state.offsetWasRestored = false;
    state.currentIndex = -999;
    clearMoment();

    if (state.theme === 'flow') {
      state._flowLastIndex = -999;
    }

    if (state.trackKey) {
      try { chrome.storage.local.remove(`lvxOffset:${state.trackKey}`); } catch (_) {}
    }

    setHud(`Ajuste manual borrado · sincronía automática ${formatOffset(tempoOffset)} · recalibrando`);
  }

  function trackStorageKey(track) {
    const t = String(track.title || '').toLowerCase().trim();
    const a = String(track.artist || '').toLowerCase().trim();
    return t ? `${a}|${t}` : '';
  }

  function pulse() {
    // Subtle smooth glow — no red flash
    stage.classList.remove('lvx-hit');
    void stage.offsetWidth;
    stage.classList.add('lvx-hit');
    setTimeout(() => stage.classList.remove('lvx-hit'), 300);
  }


  /* ══════════════════════════════════════
     FLOW THEME — TELEPROMPTER LYRICS FOLLOWER
     ══════════════════════════════════════
     Renders a smooth scrolling teleprompter with per-word
     highlighting. Designed for learning/following along.

     Line stack (vertically centered):
       line -2/-1: readable previous context
       current:    focus line in the middle
       line +1/+2: readable upcoming context

     Word states in current line:
       upcoming  → soft cream text
       active    → softly glowing cream text
       done      → slightly dimmer cream text

     Data: reuses state.lines[] from prepareLines().
     Timing: reuses the same step formula from revealWords().
     ══════════════════════════════════════ */

  /**
   * Initialize FLOW DOM: create the 5-line container inside stage.
   * Called when switching to flow or when lyrics load while flow is active.
   */
  function flowInit() {
    flowTeardown(); // clean up any previous instance
    clearMoment();  // remove any existing kinetic moment

    const container = document.createElement('div');
    container.className = 'lvx-flow-container';

    // Seven slots buffer the visible five. The hidden top/bottom slots let
    // each lyric physically travel up the screen instead of being replaced.
    for (let i = -3; i <= 3; i++) {
      const lineEl = document.createElement('div');
      lineEl.className = 'lvx-flow-line';
      lineEl.dataset.flowPos = String(i);
      container.appendChild(lineEl);
    }

    stage.appendChild(container);
    state._flowContainer = container;
    state._flowSlots = Array.from(container.querySelectorAll('.lvx-flow-line'));
    state._flowTransitioning = false;
    state._flowLastIndex = -999; // force rebuild on first render
  }

  /**
   * Tear down FLOW DOM. Safe to call even if flow wasn't initialized.
   */
  function flowTeardown() {
    if (state._flowRecycleTimer) {
      clearTimeout(state._flowRecycleTimer);
      state._flowRecycleTimer = 0;
    }
    if (state._flowContainer) {
      state._flowContainer.remove();
      state._flowContainer = null;
    }
    state._flowSlots = null;
    state._flowTransitioning = false;
    state._flowLastIndex = -999;
  }

  const FLOW_SLOT_OFFSETS = [-3, -2, -1, 0, 1, 2, 3];
  const FLOW_SCROLL_MS = 620;

  /**
   * Keep a Flow lyric on one clean line. Short lyrics use the larger visual
   * scale; only unusually long lines are reduced enough to stay in the frame.
   */
  function flowFitLine(lineEl, text, position) {
    if (!lineEl || !text) {
      lineEl?.style.removeProperty('--lvx-flow-fit-size');
      return;
    }

    const viewportWidth = Math.max(320, window.innerWidth || 1280);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const compact = viewportWidth <= 760;
    const distance = Math.abs(position);
    let baseSize;
    let minSize;

    if (position === 0) {
      baseSize = compact
        ? clamp(viewportWidth * 0.084, 2.15 * rem, 4.1 * rem)
        : clamp(viewportWidth * 0.052, 2.55 * rem, 6.2 * rem);
      minSize = compact ? 1.7 * rem : 1.35 * rem;
    } else if (distance === 1) {
      baseSize = compact
        ? clamp(viewportWidth * 0.049, 1.2 * rem, 2 * rem)
        : clamp(viewportWidth * 0.0345, 1.75 * rem, 4.1 * rem);
      minSize = compact ? 0.9 * rem : 1.05 * rem;
    } else {
      baseSize = compact
        ? clamp(viewportWidth * 0.035, 0.95 * rem, 1.45 * rem)
        : clamp(viewportWidth * 0.0255, 1.35 * rem, 3 * rem);
      minSize = compact ? 0.72 * rem : 0.85 * rem;
    }

    const canvas = state._flowMeasureCanvas || (state._flowMeasureCanvas = document.createElement('canvas'));
    const context = canvas.getContext('2d');
    if (!context) return;

    context.font = `700 ${baseSize}px "DM Sans", Arial, sans-serif`;
    const wordsInLine = text.trim().split(/\s+/).filter(Boolean).length;
    const currentWordSpacing = position === 0 ? Math.max(0, wordsInLine - 1) * baseSize * 0.12 : 0;
    const measuredWidth = context.measureText(text).width + currentWordSpacing + 12;
    const availableWidth = Math.min(viewportWidth * 0.90, 1720);
    const fittedSize = clamp(baseSize * Math.min(1, availableWidth / Math.max(measuredWidth, 1)), minSize, baseSize);

    lineEl.style.setProperty('--lvx-flow-fit-size', `${Math.floor(fittedSize)}px`);
  }

  function flowFitAllSlots() {
    (state._flowSlots || []).forEach((lineEl) => {
      const lineIndex = Number(lineEl.dataset.flowLineIndex);
      const line = state.lines[lineIndex];
      flowFitLine(lineEl, line ? line.text : '', Number(lineEl.dataset.flowPos));
    });
  }

  /**
   * Fill one physical slot with a lyric and assign its vertical position.
   * The element is retained between lines so CSS can animate it smoothly.
   */
  function flowSetSlot(lineEl, lineIndex, position) {
    if (!lineEl) return;

    lineEl.dataset.flowPos = String(position);
    lineEl.dataset.flowLineIndex = String(lineIndex);

    const line = lineIndex >= 0 && lineIndex < state.lines.length
      ? state.lines[lineIndex]
      : null;

    if (!line) {
      lineEl.textContent = '';
      lineEl.style.visibility = 'hidden';
      lineEl.style.removeProperty('--lvx-flow-fit-size');
      return;
    }

    lineEl.style.visibility = 'visible';
    if (position === 0) {
      flowBuildWordSpans(lineEl, line.text);
    } else {
      lineEl.textContent = line.text;
    }
    flowFitLine(lineEl, line.text, position);
  }

  /** Place all slots without animation, used for first render and seeking. */
  function flowSetStatic(activeIndex) {
    const container = state._flowContainer;
    const slots = state._flowSlots || [];
    if (!container || !slots.length) return;

    if (state._flowRecycleTimer) {
      clearTimeout(state._flowRecycleTimer);
      state._flowRecycleTimer = 0;
    }

    container.classList.add('lvx-flow-snap');
    slots.forEach((lineEl, slotIndex) => {
      const offset = FLOW_SLOT_OFFSETS[slotIndex];
      flowSetSlot(lineEl, activeIndex + offset, offset);
    });
    void container.offsetWidth; // commit the static positions before animating later
    container.classList.remove('lvx-flow-snap');
    state._flowTransitioning = false;
  }

  /**
   * Advance every physical slot one position upward. The future buffer enters
   * through the bottom and the exited top slot is recycled after it is hidden.
   */
  function flowAdvance(previousIndex, nextIndex) {
    const container = state._flowContainer;
    const slots = state._flowSlots || [];
    if (!container || !slots.length) return;

    const outgoing = slots.find((lineEl) => Number(lineEl.dataset.flowPos) === -3);
    if (!outgoing) {
      flowSetStatic(nextIndex);
      return;
    }

    slots.forEach((lineEl) => {
      const oldPosition = Number(lineEl.dataset.flowPos);
      const lineIndex = Number(lineEl.dataset.flowLineIndex);
      flowSetSlot(lineEl, lineIndex, oldPosition - 1);
    });

    state._flowTransitioning = true;
    state._flowRecycleTimer = setTimeout(() => {
      if (!state._flowContainer || state._flowLastIndex !== nextIndex) return;
      // Teleport the departed line back below the stage while it is fully
      // transparent, so the next upward movement always begins cleanly.
      container.classList.add('lvx-flow-snap');
      flowSetSlot(outgoing, nextIndex + 3, 3);
      void outgoing.offsetWidth;
      container.classList.remove('lvx-flow-snap');
      state._flowTransitioning = false;
      state._flowRecycleTimer = 0;
    }, FLOW_SCROLL_MS);
  }

  /**
   * Compute which word is active using the same step formula as revealWords.
   * @param {Object} line - prepared line object with .text, .duration
   * @param {number} clockMs - current lyric clock time
   * @returns {number} word index (0-based), or -1 if before line start
   */
  function flowWordIndex(line, clockMs) {
    if (!line) return -1;
    const elapsed = clockMs - line.time;
    if (elapsed < 0) return -1;

    const lineWords = line.text.split(/\s+/).filter(Boolean);
    const wordCount = lineWords.length;
    if (wordCount <= 0) return -1;
    if (wordCount === 1) return 0;

    const duration = line.duration || 3000;
    const wordsPerSec = wordCount / (duration / 1000);

    let step;
    if (wordCount <= 2) {
      step = 55;
    } else if (wordsPerSec > 4) {
      step = clamp(duration * 0.45 / (wordCount - 1), 25, 70);
    } else if (wordsPerSec > 2) {
      step = clamp(duration * 0.50 / (wordCount - 1), 55, 160);
    } else {
      step = clamp(duration * 0.55 / (wordCount - 1), 90, 260);
    }

    return clamp(Math.floor(elapsed / step), 0, wordCount - 1);
  }

  /**
   * Main FLOW render function. Called every RAF frame when theme === 'flow'.
   * @param {number} activeIndex - current line index from findActiveIndex
   * @param {number} clockMs - lyric clock time (ms)
   */
  function flowRender(activeIndex, clockMs) {
    // Lazy init: create container if it doesn't exist yet
    if (!state._flowContainer) {
      if (!state.lines.length) return;
      flowInit();
    }

    const lines = state.lines;
    const previousIndex = state._flowLastIndex;

    // Move each physical slot upward for a normal next-line transition.
    // Seeks, backwards jumps, and very fast changes settle cleanly in place.
    if (activeIndex !== state._flowLastIndex) {
      state._flowLastIndex = activeIndex;
      const isSequential = previousIndex >= 0 && activeIndex === previousIndex + 1;
      if (isSequential && !state._flowTransitioning) {
        flowAdvance(previousIndex, activeIndex);
      } else {
        flowSetStatic(activeIndex);
      }
    }

    // ── Per-frame: update word highlighting in the centered physical slot ──
    const currentLineEl = state._flowContainer.querySelector('.lvx-flow-line[data-flow-pos="0"]');
    if (!currentLineEl || activeIndex < 0 || activeIndex >= lines.length) return;

    const currentLine = lines[activeIndex];
    const wordIdx = flowWordIndex(currentLine, clockMs);
    const wordSpans = currentLineEl.querySelectorAll('.lvx-flow-word');

    wordSpans.forEach((span, i) => {
      span.classList.remove('lvx-flow-upcoming', 'lvx-flow-active', 'lvx-flow-done');
      if (i < wordIdx) {
        span.classList.add('lvx-flow-done');
      } else if (i === wordIdx) {
        span.classList.add('lvx-flow-active');
      } else {
        span.classList.add('lvx-flow-upcoming');
      }
    });
  }

  /**
   * Build word <span> elements inside a line element for per-word highlighting.
   * @param {HTMLElement} lineEl - the .lvx-flow-line container
   * @param {string} text - raw line text
   */
  function flowBuildWordSpans(lineEl, text) {
    lineEl.textContent = ''; // clear
    const words = text.split(/\s+/).filter(Boolean);
    words.forEach((word, i) => {
      const span = document.createElement('span');
      span.className = 'lvx-flow-word lvx-flow-upcoming';
      span.textContent = word;
      lineEl.appendChild(span);
      if (i < words.length - 1) {
        lineEl.appendChild(document.createTextNode(' '));
      }
    });
  }

  /* ══════════════════════════════════════
     PULSE THEME — HEURISTIC KINETIC TYPOGRAPHY
     ══════════════════════════════════════
     Detects text patterns to apply kinetic-typography CSS classes.
     Only called when state.theme === 'pulse'. All visual effects
     are CSS-driven (see content.css PULSE section). JS only
     calculates which classes to apply per word/moment.

     Heuristics (operate on the UPPERCASED text in each span):
     1. ELONGATED — 3+ repeated trailing chars (e.g. "YEAHHHHH")
        → .lvx-pulse-elongated with --lvx-pulse-dur set to word duration
     2. EMPHASIS  — word is ALL-CAPS with ≥2 unique letters, or ends with "!"
        → .lvx-pulse-emphasis (fast punch-in pop)
        Note: since addTextLayer uppercases ALL words, we detect emphasis
        via line role ('punch') or word ending in '!' instead.
     3. SUSTAIN   — word displayed for >800ms (slow line, few words)
        → .lvx-pulse-sustain (breathing scale loop)
     4. DROP      — gap before this line is >2× the song's average gap
        → .lvx-pulse-drop on the moment (bigger entrance)
     ══════════════════════════════════════ */

  /** Regex: word ending with 3+ of the same character (e.g. YEAHHHHH, OHHH, NOOO) */
  const PULSE_ELONGATED_RE = /(.)(\1{2,})$/;

  /**
   * Decorate a single word span with PULSE CSS classes.
   * Called inside the revealWords setTimeout, after lvx-in is added.
   * @param {HTMLElement} span - the .lvx-word span
   * @param {number} wordDurMs - estimated ms this word is displayed
   */
  function pulseDecorateWord(span, wordDurMs, isPunchLine) {
    const text = span.textContent || '';

    // 1. Elongated word detection (e.g. YEAHHHHH, OHHH, NOOO)
    if (PULSE_ELONGATED_RE.test(text)) {
      span.classList.add('lvx-pulse-elongated');
      // Set animation duration to match how long this word is displayed
      span.style.setProperty('--lvx-pulse-dur', `${clamp(wordDurMs, 300, 3000)}ms`);
    }

    // 2. Emphasis: words ending with '!' get a punch-in pop
    //    (ALL-CAPS detection is unreliable since addTextLayer uppercases everything,
    //     so we rely on '!' suffix and short word length as emphasis signals)
    if (isPunchLine || text.endsWith('!') || (text.length <= 3 && text.length >= 1 && /^[A-Z]+$/.test(text))) {
      span.classList.add('lvx-pulse-emphasis');
    }

    // 3. Sustain: word displayed for a long time → breathing pulse
    if (wordDurMs > 800) {
      span.classList.add('lvx-pulse-sustain');
    }
  }

  /**
   * Apply "drop" class to a moment if this line follows a gap
   * significantly longer than the song's average inter-line gap.
   * This simulates a "drop" moment after an instrumental break.
   * @param {HTMLElement} moment - the .lvx-moment div
   * @param {Object} line - the prepared line object
   * @param {number} index - line index in state.lines
   */
  function pulseApplyDrop(moment, line, index) {
    if (index <= 0) return; // first line can't have a preceding gap

    const lines = state.lines;
    const prevLine = lines[index - 1];
    if (!prevLine) return;

    // Compute the gap between previous line's end and this line's start
    const gapBefore = line.time - prevLine.nextTime;
    if (gapBefore <= 0) return; // lines overlap or are contiguous

    // Compute average gap across the song (cached on first call per song)
    if (!state._pulseAvgGap) {
      let totalGap = 0;
      let gapCount = 0;
      for (let i = 1; i < lines.length; i++) {
        const g = lines[i].time - lines[i - 1].nextTime;
        if (g > 0) { totalGap += g; gapCount++; }
      }
      state._pulseAvgGap = gapCount > 0 ? totalGap / gapCount : 2000;
    }

    // If gap before this line is >2× average, it's a "drop" moment
    if (gapBefore > state._pulseAvgGap * 2 && gapBefore > 1500) {
      moment.classList.add('lvx-pulse-drop');
    }
  }

  /* ══════════════════════════════════════
     THEME MANAGEMENT
     ══════════════════════════════════════ */
  function applyTheme(name, auto = false) {
    if (!auto && !REMOTE && state.autoFlowPrev) { state.autoFlowPrev = ''; try { chrome.storage.local.remove('lvxAutoFlowPrev'); } catch (_) {} }
    const wasFlow = state.theme === 'flow';
    state.theme = name;
    if (wasFlow && name !== 'flow') flowTeardown();
    if (name === 'flow' && state.active && state.lines.length) flowInit();
    if (name === 'samay') {
      root.removeAttribute('data-lvx-theme');
    } else {
      root.setAttribute('data-lvx-theme', name);
    }
    if (themeButton.value !== name) themeButton.value = name;
    if (FX) FX.setTheme(name);
    if (REMOTE) return; // the window follows the tab's theme, never sets it
    try {
      chrome.storage.local.set({ lvxTheme: name });
    } catch (_) {}
  }

  function cycleTheme(direction = 1) {
    const idx = THEMES.indexOf(state.theme);
    const next = THEMES[(idx + direction + THEMES.length) % THEMES.length];
    applyTheme(next);
    setHud(`Estilo: ${THEME_LABELS[next]}  (T siguiente · Shift+T anterior)`, false, false);
  }

  /* ══════════════════════════════════════
     TEARDOWN / SHOW
     ══════════════════════════════════════ */
  function teardown() {
    windowBridgeStatus('3K stopped in the music tab');
    flowTeardown();
    clearRevealTimers();
    cancelLoop();
    stopSpotifyPolling();
    state.active = false;
    state.errorShown = false;
    state.currentIndex = -1;
    state.currentMoment = null;
    state.timingErrors = [];
    state.autoCalibrated = false;
    state.spotifyPauseDetected = false;
    state.spotifyNullCount = 0;
    state.spotifyLastGoodWall = 0;
    state.spotifyAutoCalibSamples = [];
    root.classList.remove('lvx-active');
    stage.textContent = '';
    preview.textContent = '';
    progressFill.style.width = '0%';
    toggleShortcutsPanel(false);
    root.remove();
  }

  function show() {
    if (!root.isConnected) {
      root.append(stage, preview, progress, dock, upNext, shortcutsPanel);
      document.documentElement.appendChild(root);
    }
  }

  function setHud(text, isError = false, sticky = false, isWarning = false) {
    show();
    hud.classList.toggle('lvx-error', isError);
    hud.classList.toggle('lvx-warning', isWarning && !isError);
    hud.classList.remove('lvx-dim');
    if (isWarning && !isError) {
      hudLabel.textContent = '⚠ AVISO';
    } else {
      hudLabel.textContent = isError ? '✕ ERROR' : '3K';
    }
    hudText.textContent = text;
    clearTimeout(state.hudTimer);
    if (!sticky) {
      // The panel is the operator's console: it never fades out.
    }
  }

  /* ══════════════════════════════════════
     UTILITY HELPERS
     ══════════════════════════════════════ */
  function trimWords(text, maxWords) {
    const list = words(text);
    if (list.length <= maxWords) return cleanText(text);
    return list.slice(0, maxWords).join(' ');
  }

  function tailWords(text, count) {
    return words(text).slice(-count).join(' ');
  }

  function formatOffset(ms) {
    return `${ms > 0 ? '+' : ''}${Math.round(ms)}ms`;
  }

  function cleanText(text) {
    return String(text || '')
      .replace(/\s+/g, ' ')
      .replace(/\u200b/g, '')
      .trim();
  }

  function normalize(text) {
    return cleanText(text)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s']/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function words(text) {
    return cleanText(text).split(/\s+/).filter(Boolean);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }
})();
