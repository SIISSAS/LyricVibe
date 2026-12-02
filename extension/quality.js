/* LyricVibe karaoke check — shared by the service worker (pre-checks the
   upcoming tracks of a playlist) and the content script (current track).
   Answers: will people be able to sing this track with these lyrics?
     good = synced lyrics that match the song
     warn = probably fine, but length/version/provider differs
     bad  = no timing, no lyrics, instrumental or a different version */
(function (root) {
  'use strict';

  function normalize(text) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\p{L}\p{N}\s']/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function lrcTimes(lrc) {
    const times = [];
    String(lrc || '').split(/\n+/).forEach((line) => {
      const text = line.replace(/\[[^\]]+\]/g, '').trim();
      if (!text) return;
      for (const m of line.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)) {
        times.push(Number(m[1]) * 60000 + Number(m[2]) * 1000 + (m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) : 0));
      }
    });
    return times.sort((a, b) => a - b);
  }

  function labelFor(level) {
    return level === 'good' ? 'KARAOKE OK' : level === 'warn' ? 'REVISAR SINCRO' : 'NO CANTABLE';
  }

  /**
   * @param payload  recognition result: { lyrics, match, hints, track }
   * @param opts     { isYouTube: boolean } — YouTube videos often add an intro
   */
  function assess(payload, opts = {}) {
    if (!payload || !payload.lyrics) {
      return { level: 'bad', label: 'SIN LETRA', reasons: ['No se encontró la letra'] };
    }
    const lyrics = payload.lyrics || {};
    const match = payload.match || {};
    const hints = payload.hints || {};
    const track = payload.track || {};
    const times = lrcTimes(lyrics.synced);
    const reasons = [];
    let level = 'good';
    const worse = (l) => { if (l === 'bad' || (l === 'warn' && level === 'good')) level = l; };

    if (match.instrumental) return { level: 'bad', label: 'NO CANTABLE', reasons: ['Marcado como instrumental'] };
    if (!times.length) {
      if (!lyrics.plain) return { level: 'bad', label: 'SIN LETRA', reasons: ['No se encontró la letra'] };
      const fromYtm = lyrics.provider === 'youtube-music';
      return { level: 'warn', label: 'SIN SINCRO', reasons: [fromYtm ? 'Letra de YouTube Music sin tiempos: el ritmo del texto es estimado' : 'La letra no tiene tiempos: el ritmo del texto es estimado'] };
    }

    const actualS = Number(hints.duration) || (Number(track.durationMs) || 0) / 1000;
    const expectedS = Number(match.duration) || 0;
    if (actualS > 0 && expectedS > 0) {
      const diff = actualS - expectedS;
      const videoIntro = Boolean(opts.isYouTube) && diff > 4 && diff < 60;
      if (Math.abs(diff) > 20 && !videoIntro) {
        worse('bad');
        reasons.push(`Otra versión: el tema dura ${Math.round(Math.abs(diff))} s ${diff > 0 ? 'más' : 'menos'} que la letra`);
      } else if (videoIntro) {
        worse('warn');
        reasons.push(`Video con intro de ~${Math.round(diff)} s: la sincronía es estimada`);
      } else if (Math.abs(diff) > 3) {
        worse('warn');
        reasons.push(`La duración difiere ${Math.round(Math.abs(diff))} s: revisá la sincronía`);
      }
      if (times[times.length - 1] > actualS * 1000 + 5000) {
        worse('bad');
        reasons.push('La letra sigue después del final del tema');
      }
    }

    // Page titles are sometimes parsed as "title - artist", so accept either field.
    const gotTitle = normalize(match.trackName || match.name || '');
    const candidates = [normalize(track.title || hints.track || ''), normalize(track.artist || hints.artist || '')].filter(Boolean);
    const overlaps = (a, b) => a.includes(b) || b.includes(a);
    if (gotTitle && candidates.length && !candidates.some((c) => overlaps(c, gotTitle))) {
      worse('warn');
      reasons.push(`La letra es de "${match.trackName || match.name}"`);
    }
    if (times.length < 6) {
      worse('warn');
      reasons.push('Muy pocas líneas de letra');
    }
    // YouTube Music timed lyrics belong to the exact video playing, so they are trusted too
    if (lyrics.provider && lyrics.provider !== 'LRCLIB' && lyrics.provider !== 'youtube-music') {
      worse('warn');
      reasons.push(`Letra de ${lyrics.provider}`);
    }

    return { level, label: labelFor(level), reasons: reasons.length ? reasons : ['La letra sincronizada coincide con este tema'] };
  }

  function applyMark(auto, mark) {
    if (mark === 'ok') return { level: 'good', label: 'VERIFICADO', reasons: ['Marcado como que funciona'], auto, mark };
    if (mark === 'bad') return { level: 'bad', label: 'MARCADO MALO', reasons: ['Marcado como que no sirve para karaoke'], auto, mark };
    return { ...auto, auto, mark: '' };
  }

  /* Same key the content script uses for per-song memory (offset, marks). */
  function trackKey(title, artist) {
    const t = String(title || '').toLowerCase().trim();
    const a = String(artist || '').toLowerCase().trim();
    return t ? `${a}|${t}` : '';
  }

  root.LyricVibeQuality = { assess, applyMark, trackKey, normalize };
})(typeof globalThis !== 'undefined' ? globalThis : self);
