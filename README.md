# 3K - KoroKaraoKe 🎤

> Karaoke fork of LyricVibe for Korotey Bar & Ateneo. Name and icon changed in 0.16.9; the original project credits stay below.

## LyricVibe 🎵

I was listening to music one day, reading along to lyrics on my phone, and it just felt... flat. Then I watched a Samay Raina YouTube special that had this really clean animated caption style at the end credits and thought — why don't lyrics ever feel like that? So I built this.

https://github.com/user-attachments/assets/dbc143e8-2381-4ff2-99a5-8f47dbd6085d


LyricVibe is a Chrome extension that overlays perfectly synced, word-by-word animated lyrics directly on your YouTube Music, Spotify, and SoundCloud tabs. No setup. Just play a song and hit `Ctrl+Shift+L`.

**[Install from the Chrome Web Store →](https://chromewebstore.google.com/detail/lyricvibe-—-kinetic-lyric/iplhipppjgpeofmadbnkolnpigiachmn)**

---

## 🆕 Latest update (v0.4.3)

- added a new theme called flow which makes a reading experince great.
- fixed lyrics fetching warning issue.
- added a new sync button to automatically reset or sync lyrics speed and animation.
- made a whole extension better.

---

## What it does

- Detects whatever song is playing and fetches synced lyrics automatically
- Animates them word-by-word, locked to the beat
- Works on **YouTube Music**, **Spotify Web Player**, and **SoundCloud**
- Automatically catches the next track when a song changes — no need to retrigger it
- 13 visual themes — press `T` to switch between them while listening
- Remembers your sync preference per song so you only have to nudge it once
- See-through mode (`B`) so the music video stays visible behind the lyrics
- Adjust text size with `+` / `-`
- Built-in shortcuts panel — no need to memorize anything
- 100% free, no account, no tracking, no backend server

---

## Install

**One click:** [Chrome Web Store →](https://chromewebstore.google.com/detail/lyricvibe-—-kinetic-lyric/iplhipppjgpeofmadbnkolnpigiachmn)

Or manually from source:

1. Download the ZIP from the green **Code** button → **Download ZIP**
2. Extract it somewhere on your computer
3. Go to `chrome://extensions/` (or `edge://extensions/` / `brave://extensions/`)
4. Turn on **Developer mode** (top right toggle)
5. Click **Load unpacked** → select the `extension` folder
6. Pin it, open YouTube Music or Spotify, play a song, press `Ctrl+Shift+L`

---

## Keyboard shortcuts

| Key | What it does |
|-----|-------------|
| `Ctrl+Shift+L` | Toggle LyricVibe on/off |
| `T` / `Shift+T` | Cycle themes forward / backward |
| `[` / `]` | Nudge sync earlier or later (saved per song) |
| `+` / `-` | Make text bigger or smaller |
| `B` | See-through mode |
| `W` | Open lyrics in a floating window (second screen) |
| `K` | Mark track as verified / broken for karaoke |
| `Esc` | Close it |

(Also shown in-app via the help button — press it anytime to see this without leaving the tab.)

---

## Karaoke mode: floating window / second screen

Press `W` (or the **⧉ WINDOW** button) to open the lyrics in their own window.

- **Second screen connected (HDMI, TV, projector):** the window opens on it, fullscreen, automatically. If you plug the screen in later, the window moves there by itself.
- **Laptop screen stays free:** while the window is open, the lyrics overlay in the music tab is hidden, so YouTube Music / Spotify / SoundCloud controls and the LyricVibe toolbar stay usable.
- **Two styles on the TV (`M` or STYLE):** *THEME* runs the same themes and animations as the tab (press `T` in the tab and the TV follows); *KARAOKE* shows previous line, current line filling word by word, the next two lines and a 3-dot countdown after long breaks. Both have the song's cover art behind the text.
- **Laptop controls:** while the window is open, the toolbar stays visible in the tab with a **TV** group (STYLE, A−, A+, fullscreen), so you drive the second screen without touching it.
- `F` (or double-click) toggles fullscreen, `+` / `-` change the text size.

### KARAOKE / MUSIC switch

The first two buttons of the toolbar run the night:

- **🎤 KARAOKE** — someone is singing: the TV shows the animated lyrics and the voice is reduced to the level set in VOICE.
- **♪ MUSIC** — breaks or the next singer getting ready: the original song (voice reducer off), no lyrics, and a grey pixel-art endless runner on the TV. A Giganotosaurus carolinii with headphones and a mic runs, jumps, ducks, roars and headbangs by itself over cacti, dancing zombies, other dinosaurs and the Korotey logos (in color; the circular one rotates through palettes, only colors change). An Argentinosaurus huinculensis walks behind among pehuenes; pterodactyls, flying saucers, a rainbow cat, birds, a hot-air balloon, meteors, Argentine pennants, hearts and a plane towing "LAS MALVINAS SON ARGENTINAS" cross the sky. The score runs in the corner and a blinking sign below the ground reads "ESPERANDO PRÓXIMO CANTANTE...". The scene never stops: 35 random events come from a shuffled bag, never twice in a row. All characters are original pixel art drawn on canvas (no network or fonts needed). 

### Control panel

The toolbar is a floating panel: drag it by **⠿**, minimize it with **▾** (only KARAOKE / MUSIC stay), and it never darkens the page, so YouTube Music stays fully usable to pick songs. Lyrics are shown only on the TV unless **👁 LYRICS HERE** is turned on.


Two layouts, switched with **⇆ LATERAL / ⇆ ANCHO** (remembered):
- **ANCHO (A)**: three columns, lyrics timing | voice | TV screen, with VENTANA as the biggest button.
- **LATERAL (D)**: one narrow column (272 px) to park at a side of the screen so YouTube Music stays visible.
Every row is split in equal parts, so no button moves when a label changes.
**OPACIDAD** sets how see-through the panel and the list are (40–100 %). The up-next list is its own floating box: drag it by its title bar.

### Voice reducer (YouTube Music / YouTube)

In the toolbar, **VOICE** lowers the original lead voice so it stays as a guide for the singer while their own voice stands out (slider from 0 to −24 dB, or OFF / −6 dB / −9 dB / −12 dB; −9 dB is the recommended guide level). It never removes the voice completely and always uses the original track, not a karaoke version. The panel buttons and tooltips are in Spanish (VOZ, NO, DIRECTO / ESPECTRAL, MÚSICA, VENTANA, VISTA…). Two methods, switched with the dashed button next to the levels (the choice is remembered): **DIRECTO** (default) splits the song into middle and sides and turns the voice band of the middle down with two filters. It adds no delay and has no metallic or watery sound; the cost is that anything centered in the voice range (snare, centered keys) goes down by the same amount, and instruments panned hard to one side lose about 3 dB in that range. **ESPECTRAL** analyses the song in 43 ms windows and only lowers what is clearly centered, so it is more selective, but adds ≈90 ms (compensated in the lyrics) and can sound metallic. Both run in the tab and the sound keeps coming out of the laptop. It does not work on Spotify (protected audio).

### Playlists

LyricVibe reads the next tracks of the queue (YouTube Music queue; Spotify when the Queue panel is open; SoundCloud queue panel), looks up their lyrics ahead of time and shows an **UP NEXT · KARAOKE CHECK** list with a badge per track. When a pre-checked track starts, its lyrics load from cache with no network wait.

### Karaoke check

Each track gets a badge in the laptop toolbar (the TV window never shows badges or status messages):

| Badge | Meaning |
|---|---|
| ● **KARAOKE OK** | Synced lyrics that match this song |
| ▲ **CHECK SYNC** | Probably fine, but the length or version differs (e.g. music video intro) |
| ▲ **NO TIMING** | Lyrics without timestamps (for example YouTube Music's own lyrics): they scroll at an estimated pace |
| ✕ **NOT SINGABLE** | No lyrics, instrumental, or a different version of the song |

On YouTube Music, when LRCLIB has no synced lyrics, LyricVibe asks YouTube Music for its own **timed lyrics** (the ones it highlights while a song plays, licensed from LyricFind / Musixmatch, with good coverage in Spanish). This uses YouTube Music's internal API, which is undocumented: if Google changes it, LyricVibe simply skips this step. If there are no timed lyrics either, it uses the lyrics from YouTube Music's own **Lyrics** tab (it opens the tab for a moment to load them and goes back to the tab you had). The song length is read from the player bar, so a stray media element on the page can no longer make a song look like a different version.

Press `K` (or click the badge) to mark a track **VERIFIED** or **MARKED BROKEN** after trying it; the mark is remembered and shows next time the track plays.

### Audio

The window never plays sound: audio keeps coming from the music tab, through whatever output your operating system uses. If your computer switches audio to the HDMI screen when you plug it in, set your speakers/headphones as the output (Windows: Settings → System → Sound → Output; macOS: System Settings → Sound → Output).

---

## Themes

13 themes: SAMAY (default), HYPE, SOFT, NEON, CLEAN, RETRO, GLASS, FIRE, ELEGANT, AURORA, MATRIX, VINYL, COSMIC

---

## How it works

Fully client-side — no server, no backend. The extension reads the song title and artist from the page, looks up synced lyrics from [LRCLIB](https://lrclib.net), and renders them directly in the tab. The only thing that ever leaves your browser is the song title and artist name (to fetch lyrics). No audio is recorded, no browsing history is collected.

Permissions used: `activeTab`, `scripting`, `storage`, `system.display` (to find the second screen) — nothing else.

---

## Works best on

YouTube Music > SoundCloud > Spotify (Spotify doesn't expose a proper audio element so timing is slightly trickier, but it works well)

---

MIT licensed · Lyrics from [LRCLIB](https://lrclib.net)


### Floating window self-repair

The music tab tells the floating window which song and screen it should be showing every 200 ms. If the window falls out of step (another song, no lines, a stale MUSIC screen, or a blank stage while a line should be up for more than 1.5 s), it rebuilds the lyrics by itself and asks the tab for everything again, the same way a seek used to fix it.

### Up next list

The **☰ LISTA** button shows or hides the UP NEXT list (remembered). Each YouTube Music queue entry carries a hidden video version of the same song; only the visible one is checked now, so songs no longer appear twice.

### Diagnostics (Shift+D)

With the music tab focused, **Shift+D** copies a short event log (track changes, seeks, media element changes, status messages, and what the floating window saw and repaired) to the clipboard, to paste when reporting a problem.

### Songs only

On YouTube Music, when a track starts in its **Video** version (often with an intro that breaks the lyric timing), LyricVibe presses the **Song** switch by itself: once per track, only in the first 20 seconds, and never when the track exists only as a video.

### Right song check (YouTube Music)
Lyrics found by title can belong to another song with the same name. On YouTube Music the plugin reads the lyrics YouTube Music has for the exact video: if they are timed they are used directly; if they are untimed, the found lyrics are compared word by word and, when they do not match, YouTube Music's text is shown instead (estimated pace).

### Voice follower (untimed lyrics)
When the only lyrics are untimed (no times per line), the plugin listens to the song's center channel in the voice band and moves to the next line each time the voice comes back after a short pause. Before the voice starts it holds the first line, and during long instrumental parts it holds just before the next line. The panel badge shows SIGUE VOZ. It is approximate: a line sung without a pause before it can show up late, and a pause inside a line can jump early. Timed lyrics are always preferred.

### Song change detection
Song changes are checked every second and on page changes, so the new lyrics arrive within about a second of the new song starting, even when YouTube Music updates the page constantly.

### Exits, gradients and ambience (0.16.12)
Each line leaves word by word in 3D: zoom, blur and turns on one or two axes, different for every style (neon tube flicker and collapse, fire rising and burning out, falling code for MATRIX, a warp into depth for COSMIC, and so on). Styles have colour gradients in the letters and a light ambience behind them (fx.js): code rain, embers, tube haze, faint stars, gold dust, bokeh, aurora ribbons, retro grid, glass sweep, turning grooves. If the screen drops under about 40 frames per second for 3 seconds, the plugin switches to light effects by itself (no ambience animation, no glow filters; exits stay) and notes it in the Shift+D log.

### 0.16.15

- NIVEL PAREJO: en KARAOKE ya no sube el volumen para compensar toda la voz quitada (eso devolvía la voz). Iguala el volumen entre temas y en KARAOKE agrega como máximo +2 dB sobre MÚSICA.
- TV: si Windows pierde la pantalla por HDMI y la recupera, la ventana de letra vuelve a pantalla completa en la TV (se revisa a 1,5 s, 4 s y 8 s).

## 0.16.14

- Letras sin tiempos: ya no avanzan solas (se quitó el seguimiento de voz). La letra queda fija en la línea elegida y solo cambia con ▲ LÍNEA / ▼ LÍNEA. El indicador muestra MANUAL; ANTES/DESPUÉS y AUTO no aplican en ese modo.

## 0.16.13: level matching, line buttons, lighter TV window
- **NIVEL PAREJO** (voice cell, on by default): an automatic gain plus a limiter on the output. Two meters run all the time, one on the original song and one on the song with the voice turned down, so at the MUSIC ↔ KARAOKE switch the right gain is applied at once and both come out at the same level. In a test with the voice at −12 dB the gap went from about 10 dB to about 1 dB. The Shift+D log notes the level 4 s after each switch ("level").
- **▲ LÍNEA / ▼ LÍNEA** (sync cell): put the lyrics on the previous / next line by ear. Made for untimed lyrics; also works with timed ones.
- Untimed lyrics switch to **FLOW** by themselves for that song and go back to the chosen style on the next timed song.
- ANTES / DESPUÉS now also work while the voice follower is on (it used to override them).
- TV window: no live backdrop blur, the MUSIC scene draws at 1 px per pixel, the ambience stops during MUSIC, and the window only moves itself when a screen is added. Screen changes and the TV window's size and fullscreen state are written to the Shift+D log ("SW display-changed", "WIN view").
