/* LyricVibe "MUSIC" screen for the TV (between singers / breaks).
   A grey, pixel-art endless runner: a Giganotosaurus carolinii (original
   pixel art, with headphones and a microphone) runs, jumps, ducks, roars and
   headbangs by itself over cacti, dancing zombies, other dinosaurs and the Korotey logos (in color: the cable logo sits on the
   ground, the circular logo rolls toward it and the neon logo flies).
   Pterodactyls, flying saucers and a rainbow cat (all original pixel art)
   cross the sky.
   A blinking sign reads "ESPERANDO PROXIMO CANTANTE..." and the score
   runs in the corner. The scene never stops: a "director" fires random
   events from a shuffled bag (never the same one twice in a row, each with
   random parameters). A logo uploaded from the laptop toolbar (lvxBarLogo)
   joins the obstacles. Everything is drawn on canvas with built-in pixel
   glyphs, so it needs no network or fonts. */
(function (root) {
  'use strict';

  const LOGO_SRC = root.LVX_LOGO_SRC || 'logos/korotey-circular.png';
  const EXTRA_SRC = root.LVX_EXTRA_SRC || { neon: 'logos/korotey-neon.png', cable: 'logos/korotey-cable.png' };
  const LOGO_KEY = 'lvxBarLogo';
  const HI_KEY = 'lvxRunnerHi';
  const SIGN_LINES = ['ESPERANDO PRÓXIMO', 'CANTANTE...'];

  /* Day and night greys; the scene blends between them */
  const DAY = { bg: [247, 247, 247], fg: [83, 83, 83], soft: [190, 190, 190] };
  const NIGHT = { bg: [24, 24, 26], fg: [214, 214, 214], soft: [90, 90, 92] };

  /* Circular logo palettes: only colors change, never shapes or fonts */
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

  /* ── Giganotosaurus carolinii (original pixel art, with headphones and a mic) ──
     # body, L lighter belly, h headphones, k microphone, . empty (eye is a hole).
     Rows 0-6 are the head (they bob when it headbangs). */
  const GIGA_BODY = [
    '....................hhhhhh....',
    '...................h......h...',
    '..................h########h..',
    '..................##.#########',
    '..................############',
    '..................######......',
    '..................##########..',
    '...............#######........',
    '#............########.........',
    '##.........##########...kk....',
    '.##.......#############kkkk...',
    '..###....###########L#..kk....',
    '...################LL#........',
    '....##############LLL#........',
    '.....#############LL#.........',
    '......###########L#...........',
    '........########..............'
  ];
  const GIGA_ROAR_JAW = ['..................######......', '..................#.....###...'];
  const GIGA_LEGS = [
    ['........###...##..............', '........##.....##.............', '........#.......#.............', '........##......##............'],
    ['........###.##................', '.........##..##...............', '..........#...##..............', '..........##..................'],
    ['........##...##...............', '........#....#................', '........#....#................', '........##...##...............']  // in the air
  ];
  const GIGA_DUCK = [
    '...........................hhhhh..',
    '..........................h.....h.',
    '#........................h#######h',
    '##...........#############.#######',
    '.###....##########################',
    '..##########################......',
    '...########################.kk....',
    '....#####################LL.kkk...',
    '.....##################LLL........',
    '......#############...............'
  ];
  const GIGA_DUCK_LEGS = [
    ['......###...##....................', '......#.....#.....................'],
    ['......##..##......................', '......##...#......................']
  ];
  /* Argentinosaurus huinculensis walking in the background (faces left) */
  const ARGENTINO = [
    '######......................................',
    '#.####......................................',
    '########....................................',
    '....###.....................................',
    '.....###....................................',
    '......###...................................',
    '.......###..................................',
    '........###.................................',
    '.........####...............................',
    '..........#####.............................',
    '...........##########.......................',
    '..........###################...............',
    '.........########################...........',
    '.........###########################........',
    '..........############################......',
    '...........#############################....',
    '............#############################...'
  ];
  const ARGENTINO_LEGS = [
    ['............###....###.......###....###.####', '............###....###.......###....###...##', '............###....###.......###....###.....', '...........####...####......####...####.....'],
    ['.............###..###.........###..###..####', '.............###..###.........###..###....##', '.............###..###.........###..###......', '............####.####........####.####......']
  ];
  const PEHUEN_ADULT = ['....#######....', '..###########..', '.#############.', '###############', '#.#.#.###.#.#.#', '.......#.......', '.......#.......', '.......#.......', '.......#.......', '.......#.......', '.......#.......', '......###......'];
  const PEHUEN_YOUNG = ['.......#.......', '.....#####.....', '...#########...', '.......#.......', '..###########..', '.#############.', '.......#.......', '.#############.', '###############', '.......#.......', '.......#.......', '......###......'];
  const HEART = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
  const ZOMBIE = [
    ['..###.....', '.#####....', '.#.#.#....', '.#####....', '..###.....', '.######...', '#######...', '#.####.#..', '#.####..#.', '..####....', '..#..#....', '..#..#....', '.##..##...'],
    ['..###.....', '.#####....', '.#.#.#....', '.#####....', '..###.....', '.######.##', '#######.#.', '..####.#..', '..####....', '..####....', '.#....#...', '#......#..', '##.....##.']
  ];
  const FLAG_COLORS = { c: '#74acdf', w: '#ffffff', s: '#f6b40e' };
  const NOTE = ['..##.', '..#.#', '..#..', '..#..', '###..', '###..', '.#...'];
  const CLOUD = [
    '.......####.........',
    '.....##....##.......',
    '..###........###....',
    '.#..............#...',
    '#................##.',
    '####################'
  ];


  /* ── More original pixel sprites (grey) ── */
  const CACTUS = [
    ['..##...', '..##...', '..##.#.', '#.##.#.', '#.##.#.', '#.####.', '####...', '..##...', '..##...', '..##...', '..##...', '..##...'],
    ['....##.....', '....##.....', '....##..#..', '#...##..#..', '#...##..#..', '#...##..#..', '##..##.##..', '.#######...', '....##.....', '....##.....', '....##.....', '....##.....', '....##.....', '....##.....', '....##.....', '....##.....'],
    ['...##....', '...##.#..', '#..##.#..', '#..####..', '####.....', '...##....', '...##..#.', '...##..#.', '...######', '...##....', '...##....', '...##....']
  ];
  const PTERO = [
    ['......#.............', '......##............', '......###...........', '......####..........', '..##..#####.........', '.####.######........', '##############......', '....###########.....', '......########......', '.......######.......'],
    ['....................', '....................', '....................', '..##................', '.####...............', '##############......', '....###########.....', '......#########.....', '......#####.........', '......####..........', '......###...........', '......##............']
  ];
  const TRICERA = [
    ['....#.................', '#...##..####..........', '.#..########..........', '..####.#######........', '.##############.......', '...###############....', '....###############...', '....################..', '....################.#', '.....##############..#', '......##..##..###.....', '......##..##..##......', '......#...#...#.......'],
    ['....#.................', '#...##..####..........', '.#..########..........', '..####.#######........', '.##############.......', '...###############....', '....###############...', '....################..', '....################.#', '.....##############..#', '.......##..##..##.....', '......##...##...##....', '......#....#....#.....']
  ];
  const RAPTOR = [
    ['..#####.......', '.#######......', '##.#####......', '#######.......', '...####.......', '...#####......', '..######......', '..#######.....', '..########....', '...########...', '....#########.', '....####...###', '....##.##....#', '....#...#.....', '...##...##....'],
    ['..#####.......', '.#######......', '##.#####......', '#######.......', '...####.......', '...#####......', '..######......', '..#######.....', '..########....', '...########...', '....#########.', '....####...###', '.....###.....#', '.....#.#......', '....##..##....']
  ];
  const UFO = [
    '......######......',
    '.....##....##.....',
    '....##########....',
    '.################.',
    '##################',
    '.##L##L##L##L##L#.',
    '..##############..',
    '....##########....'
  ];
  /* Original pixel cat (in color) that flies with a rainbow trail */
  const CAT = [
    ['...............d...d', '..............dod.dod', '..dddddddddddddoooood', '.doooooooooooodokooko', 'ddowowowowowoodoooood', '.doooooooooooodopwpod', '.dowowowowowooddooodd', '.dooooooooooooodddd..', '..dddddddddddddd.....', '..dod.dod..dod.dod...', '..dd...dd...dd...dd..'],
    ['...............d...d', '..............dod.dod', '..dddddddddddddoooood', '.doooooooooooodokooko', '.dowowowowowoodoooood', 'ddoooooooooooodopwpod', '.dowowowowowooddooodd', '.dooooooooooooodddd..', '..dddddddddddddd.....', '...dod.dod.dod.dod...', '...dd..dd...dd..dd...']
  ];
  const CAT_COLORS = { d: '#2b2b2b', o: '#f2a33a', w: '#ffd38a', k: '#111111', p: '#ff7aa8' };
  const RAINBOW = ['#ff3b3b', '#ff9a1f', '#ffe11f', '#3ddc5a', '#2fa8ff', '#8a5cff'];

  const TUMBLE = ['...####...', '.##.#..##.', '.#..#.#.#.', '#.#..##..#', '#..##..#.#', '#.#..#..##', '#..#.##..#', '.#.#...##.', '.##..#.##.', '...####...'];
  const BIRD_UP = ['#...#', '.#.#.', '..#..'];
  const BIRD_DOWN = ['.....', '.###.', '#...#'];
  const ROCK = ['..####..', '.##s###.', '###s####', '########', '##s#####', '#####s##', '.######.', '..####..'];
  const BALLOON = [
    '....######....', '..##ffffff##..', '.#ffssffssff#.', '#fffssffssfff#', '#fffssffssfff#', '#fffssffssfff#',
    '.#ffssffssff#.', '..#fssffssf#..', '...#ffffff#...', '....#....#....', '....#....#....', '....######....', '....##..##....', '....######....'
  ];

  /* Rounded pixel cloud: a few overlapping circles on a flat base,
     rasterized to a grid with an outline (#) and a sky-colored fill (f) */
  function makeCloudGrid() {
    const h = Math.floor(rand(9, 13)), w = Math.floor(h * rand(2, 2.6));
    const base = h - 1;
    const bumps = [
      { x: w * rand(0.42, 0.55), y: base, r: h - 1.2 },
      { x: w * rand(0.2, 0.28), y: base, r: (h - 1) * rand(0.5, 0.65) },
      { x: w * rand(0.72, 0.8), y: base, r: (h - 1) * rand(0.55, 0.75) }
    ];
    const inside = (x, y) => y <= base && bumps.some((b) => (x - b.x) ** 2 + (y - b.y) ** 2 <= b.r * b.r);
    const rows = [];
    for (let y = 0; y < h; y++) {
      let row = '';
      for (let x = 0; x < w; x++) {
        if (!inside(x, y)) { row += '.'; continue; }
        const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1) || y === h - 1;
        row += edge ? '#' : 'f';
      }
      rows.push(row);
    }
    return rows;
  }
  function newCloud(x) {
    return { x, y: rand(0.08, 0.36) * H, grid: makeCloudGrid(), px: Math.max(2, Math.round(P * rand(0.55, 0.85))), k: rand(0.08, 0.18) };
  }
  function makeRidge(layer) {
    const step = Math.max(4, P * 2);
    const n = Math.ceil((W * 1.5) / step);
    const h = [];
    let v = rand(0.03, 0.08) * H;
    for (let i = 0; i < n; i++) {
      v += rand(-1, 1) * P * 1.5;
      v = Math.max(H * 0.02, Math.min(H * (layer ? 0.07 : 0.12), v));
      h.push(v);
    }
    return { step, h, span: n * step, off: 0, k: layer ? 0.18 : 0.06 };
  }
  function spawnMeteors(n) {
    for (let i = 0; i < n; i++) {
      const r = P * rand(1.5, 3);
      const tx = rand(0.35, 1) * W;
      const x0 = tx + rand(0.2, 0.5) * W, y0 = -r * 2;
      const time = rand(1, 1.6);
      world.meteors.push({ x: x0, y: y0, r, vx: (tx - x0) / time, vy: (world.groundY - y0) / time, t: -i * rand(0.3, 0.8), trail: [] });
    }
  }
  function spawnBirds() {
    const n = Math.floor(rand(3, 7)), y = rand(0.1, 0.3) * H, px = Math.max(2, Math.round(P * 0.7));
    for (let i = 0; i < n; i++) world.birds.push({ x: W + 20 + Math.abs(i - n / 2) * P * 6, y: y + i * P * 2.5, px, t: 0, ph: Math.random() * 6, v: W * rand(0.05, 0.1) });
  }
  function spawnBalloon() {
    const px = Math.max(2, Math.round(P * rand(0.8, 1.1)));
    world.balloons.push({ x: W + 20, y: rand(0.08, 0.2) * H, px, w: BALLOON[0].length * px, t: 0, v: W * rand(0.01, 0.03) });
  }

  function makePehuenes() {
    const list = [];
    let x = 0;
    while (x < W * 2) {
      const adult = Math.random() < 0.6;
      const px = Math.max(2, Math.round(P * rand(0.7, 1.3)));
      list.push({ x, grid: adult ? PEHUEN_ADULT : PEHUEN_YOUNG, px });
      x += rand(0.12, 0.35) * W;
    }
    return { list, span: x, off: 0 };
  }
  function spawnSauropod() {
    const rows = ARGENTINO.length + 4;
    const px = Math.max(3, Math.min(Math.round(P * rand(1.9, 2.3)), Math.floor((world.groundY * 0.8) / rows)));
    world.sauropods.push({ x: W + 20, px, w: ARGENTINO[0].length * px, h: (ARGENTINO.length + 4) * px, t: 0, v: W * rand(0.01, 0.03) });
  }
  function spawnHearts(n, fromDino) {
    for (let i = 0; i < n; i++) {
      const d = world.dino;
      world.hearts.push({
        x: fromDino ? d.x + d.w * 0.7 : rand(0.05, 0.95) * W,
        y: fromDino ? d.y + P * 4 : world.groundY - P * 2,
        vx: rand(-0.04, 0.08) * W, vy: -rand(0.12, 0.25) * H, t: -i * rand(0.05, 0.2), life: rand(2, 3.2),
        px: Math.max(2, Math.round(P * rand(0.6, 1.1))), ph: Math.random() * 6
      });
    }
  }
  const PLANE = [
    '..............##....',
    '.............###....',
    '...#.......#####....',
    '..###########.#.###.',
    '.#################..',
    '..###..........##...',
    '.....###....###.....'
  ];
  const MALVINAS = 'LAS MALVINAS SON ARGENTINAS';
  function spawnBanner() {
    if (world.banners.length) return;
    const px = Math.max(2, Math.round(P * 0.9));
    world.banners.push({ x: W + 20, y: rand(0.17, 0.3) * H, px, t: 0, v: W * rand(0.12, 0.18) });
  }
  function spawnGarland() {
    world.garland = { x: W, len: W * rand(1.2, 1.8), y: H * rand(0.03, 0.08), sag: H * rand(0.04, 0.08), n: Math.floor(rand(14, 22)), t: 0 };
  }
  function spawnFlagPole() {
    world.flagPoles.push({ x: W + 20, px: Math.max(2, Math.round(P * 0.8)), t: Math.random() * 6 });
  }
  /* Argentine flag as a waving pixel banner (celeste, blanco con sol, celeste) */
  function drawFlag(x, y, px, t) {
    const cols = 12, rows = 9;
    for (let c = 0; c < cols; c++) {
      const wy = Math.round(Math.sin(t * 5 + c * 0.6) * px * 0.8);
      for (let r = 0; r < rows; r++) {
        let color = r < 3 || r >= 6 ? FLAG_COLORS.c : FLAG_COLORS.w;
        if (r >= 3 && r < 6 && c >= 5 && c <= 6 && r === 4) color = FLAG_COLORS.s;
        if (r === 4 && (c === 4 || c === 7) || (r === 3 || r === 5) && (c === 5 || c === 6)) color = r === 4 || c === 5 || c === 6 ? FLAG_COLORS.s : color;
        ctx.fillStyle = color;
        ctx.fillRect(Math.round(x + c * px), Math.round(y + r * px + wy), px, px);
      }
    }
  }

  /* ── 5 x 7 pixel font ── */
  const FONT = {
    A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
    C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
    D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
    E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
    F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
    G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
    H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
    J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
    K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
    L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
    M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
    N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
    O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
    Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
    R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
    S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
    T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
    U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
    W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
    X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
    Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
    Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
    0: ['.###.', '#..##', '#.#.#', '#.#.#', '#.#.#', '##..#', '.###.'],
    1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
    3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
    4: ['#...#', '#...#', '#...#', '#####', '....#', '....#', '....#'],
    5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
    6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
    7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
    8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
    9: ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
    '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
    '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
    ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....']
  };
  const ACCENTS = { 'Á': 'A', 'É': 'E', 'Í': 'I', 'Ó': 'O', 'Ú': 'U' };

  let canvas, ctx, dpr = 1, W = 0, H = 0, P = 4;
  let running = false, raf = 0, last = 0;
  let logos = {};            // circular (+ variants), neon, cable (+ night ink), custom
  let paletteIndex = 0;
  let onEvent = null;
  let hi = 0;

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const lerp = (a, b, t) => a + (b - a) * t;

  /* ── Image helpers ── */
  function toCanvas(img) {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
    return c;
  }

  /* Crop transparent margins so sizes and jumps match what you see */
  function trim(c) {
    const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
    let x0 = c.width, y0 = c.height, x1 = 0, y1 = 0;
    for (let y = 0; y < c.height; y += 2) {
      for (let x = 0; x < c.width; x += 2) {
        if (d[(y * c.width + x) * 4 + 3] > 40) {
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    if (x1 <= x0 || y1 <= y0) return c;
    const out = document.createElement('canvas');
    out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
    out.getContext('2d').drawImage(c, -x0, -y0);
    return out;
  }

  function recolor(img, pal) {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true });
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


  function tint(c, color) {
    const out = document.createElement('canvas');
    out.width = c.width; out.height = c.height;
    const x = out.getContext('2d');
    x.drawImage(c, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = color;
    x.fillRect(0, 0, c.width, c.height);
    return out;
  }

  /* Logos keep their colors. The circular one gets one canvas per palette;
     the cable one (white line art) gets a dark and a light ink so it reads
     on the day and the night ground. */
  function loadLogo(key, src) {
    const img = new Image();
    img.onload = () => {
      if (key === 'circular') {
        logos.variants = PALETTES.map((pal) => trim(recolor(img, pal)));
        logos.circular = logos.variants[0];
      } else if (key === 'cable') {
        const c = trim(toCanvas(img));
        logos.cable = tint(c, `rgb(${DAY.fg})`);
        logos.cableNight = tint(c, `rgb(${NIGHT.fg})`);
      } else {
        logos[key] = trim(toCanvas(img));
      }
    };
    img.src = src;
  }

  function init(container, opts) {
    onEvent = opts && opts.onEvent;
    canvas = document.createElement('canvas');
    canvas.className = 'lw-logo-canvas';
    container.appendChild(canvas);
    ctx = canvas.getContext('2d');
    window.addEventListener('resize', () => { if (running) resize(); });
    loadLogo('circular', LOGO_SRC);
    Object.entries(EXTRA_SRC).forEach(([key, src]) => loadLogo(key, src));
    try { hi = Number(localStorage.getItem(HI_KEY)) || 0; } catch (_) {}
    try {
      chrome.storage.local.get(LOGO_KEY, (r) => { if (r && r[LOGO_KEY]) loadLogo('custom', r[LOGO_KEY]); });
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[LOGO_KEY]) return;
        if (changes[LOGO_KEY].newValue) loadLogo('custom', changes[LOGO_KEY].newValue);
        else delete logos.custom;
      });
    } catch (_) {}
  }

  /* ── Colors (blend day/night) ── */
  function col(name, a) {
    const t = world.night;
    const c = [0, 1, 2].map((i) => Math.round(lerp(DAY[name][i], NIGHT[name][i], t)));
    return a == null ? `rgb(${c})` : `rgba(${c},${a})`;
  }

  /* ── Pixel drawing ── */
  function drawGrid(rows, x, y, px, colors) {
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        const fill = colors[ch];
        if (!fill) continue;
        ctx.fillStyle = fill;
        ctx.fillRect(Math.round(x + c * px), Math.round(y + r * px), Math.ceil(px), Math.ceil(px));
      }
    }
  }

  function textWidth(str, px) { return str.length * 6 * px - px; }

  function drawText(str, x, y, px, color, align) {
    const w = textWidth(str, px);
    let cx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    ctx.fillStyle = color;
    for (const raw of str.toUpperCase()) {
      const base = ACCENTS[raw] || raw;
      const g = FONT[base] || FONT[' '];
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 5; c++) if (g[r][c] === '#') ctx.fillRect(Math.round(cx + c * px), Math.round(y + r * px), Math.ceil(px), Math.ceil(px));
      }
      if (ACCENTS[raw]) ctx.fillRect(Math.round(cx + 2 * px), Math.round(y - 2 * px), Math.ceil(px * 2), Math.ceil(px));
      cx += 6 * px;
    }
  }

  /* ── World ── */
  const world = {
    speed: 0, targetSpeed: 0, dist: 0, groundY: 0, score: 0,
    dino: null, obstacles: [], flyers: [], clouds: [], pebbles: [], notes: [],
    rain: [], stars: [], shooting: [], dust: [], cats: [],
    nextObstacle: 0, nextFlyer: 0, night: 0, nightTarget: 0,
    turbo: 0, lowGravity: 0, raining: 0, shake: 0, flashScore: 0
  };
  const GRAVITY = () => H * 3.4 * (world.lowGravity > 0 ? 0.45 : 1);

  function resize() {
    dpr = 1; // pixel art: full device resolution only costs graphics memory on the TV
    W = canvas.parentElement.clientWidth || window.innerWidth;
    H = canvas.parentElement.clientHeight || window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    P = Math.max(2, Math.floor((H * 0.27) / 24));
    world.groundY = Math.round(H * 0.62);   // room for the sign below the ground
    world.clouds = Array.from({ length: 5 }, () => newCloud(Math.random() * W));
    world.mountains = [0, 1].map((layer) => makeRidge(layer));
    world.birds = [];
    world.balloons = [];
    world.meteors = [];
    world.craters = [];
    world.pehuenes = makePehuenes();
    world.sauropods = [];
    world.hearts = [];
    world.garland = null;
    world.flagPoles = [];
    world.banners = [];
    world.pebbles = Array.from({ length: 40 }, () => ({ x: Math.random() * W, y: rand(0.01, 0.06) * H, w: Math.ceil(rand(1, 4)) }));
    world.stars = Array.from({ length: 50 }, () => ({ x: Math.random() * W, y: Math.random() * H * 0.55, ph: Math.random() * 6 }));
    if (world.dino) {
      world.dino.w = 30 * P; world.dino.h = 21 * P;
      if (world.dino.onGround) world.dino.y = world.groundY - world.dino.h;
    }
  }

  function setup() {
    world.dino = { x: W * 0.08, y: 0, vy: 0, w: 30 * P, h: 21 * P, onGround: true, airJumps: 0, duck: 0, roar: 0, headbang: 0, spin: 0, spinLeft: 0, wave: 0 };
    world.dino.y = world.groundY - world.dino.h;
    world.speed = W * 0.45;
    world.targetSpeed = W * 0.5;
    world.nextObstacle = W * 0.8;
    world.nextFlyer = W * 1.2;
    director.next = rand(3, 5);
  }

  /* ── Spawners ── */
  const OBSTACLE_POOL = ['cable', 'cable', 'circular', 'cactus', 'cactus', 'cactus', 'tricera', 'raptor', 'tumble', 'zombie', 'custom'];
  const SPRITE_KEYS = ['cactus', 'tricera', 'raptor', 'tumble', 'zombie'];

  function spawnObstacle(o = {}) {
    let key = o.key;
    if (!key) {
      const ok = OBSTACLE_POOL.filter((k) => SPRITE_KEYS.includes(k) || !!logos[k]);
      key = pick(ok);
    }
    const scale = o.scale || rand(0.85, 1.2);
    let ob;
    if (key === 'cactus') {
      const sp = o.sprite || pick(CACTUS);
      const px = P * scale * (sp.length > 13 ? 0.9 : 1);
      ob = { kind: 'sprite', frames: [sp], px, w: sp[0].length * px, h: sp.length * px, extraSpeed: 0 };
    } else if (key === 'zombie') {
      const px = P * rand(0.85, 1);
      ob = { kind: 'sprite', frames: ZOMBIE, px, w: 10 * px, h: 13 * px, extraSpeed: 0, dance: true };
    } else if (key === 'tumble') {
      const px = P * rand(0.7, 0.9);
      ob = { kind: 'sprite', frames: [TUMBLE], px, w: TUMBLE[0].length * px, h: TUMBLE.length * px, extraSpeed: W * rand(0.08, 0.18), roll: true, angle: 0, bounce: 0 };
    } else if (key === 'tricera' || key === 'raptor') {
      const frames = key === 'tricera' ? TRICERA : RAPTOR;
      const px = P * scale * (key === 'tricera' ? 0.85 : 0.8);
      ob = { kind: 'sprite', frames, px, w: frames[0][0].length * px, h: frames[0].length * px, extraSpeed: W * (key === 'raptor' ? rand(0.15, 0.25) : rand(0.04, 0.1)) };
    } else {
      const img = logos[key];
      if (!img) return 0;
      const h = H * (key === 'cable' ? 0.14 : 0.17) * scale;
      ob = { kind: 'img', img, w: h * (img.width / img.height), h, roll: key === 'circular', angle: 0, extraSpeed: key === 'circular' ? W * rand(0.05, 0.15) : 0 };
    }
    ob.key = key;
    ob.x = W + 20 + (o.offset || 0);
    world.obstacles.push(ob);
    return ob.w;
  }

  function flyerLimit(h) { return world.groundY - world.dino.h - h - H * 0.06; }   // always above the dinosaur

  function spawnFlyer(o = {}) {
    const type = o.type || pick(['neon', 'neon', 'ptero', 'ptero', 'ufo']);
    let f;
    if (type === 'neon') {
      const img = logos.neon;
      if (!img) return;
      const h = H * (o.size || rand(0.1, 0.15));
      f = { kind: 'img', img, w: h * (img.width / img.height), h };
    } else if (type === 'ptero') {
      const px = P * (o.scale || rand(0.8, 1.1));
      f = { kind: 'sprite', frames: PTERO, px, w: 20 * px, h: 12 * px };
    } else {
      const px = P * (o.scale || rand(0.9, 1.3));
      f = { kind: 'ufo', px, w: UFO[0].length * px, h: UFO.length * px, beam: Math.random() < 0.5 };
    }
    f.type = type;
    Object.assign(f, { x: W + 20, y: rand(0.1, 0.32) * H, t: 0, ph: Math.random() * 6, speedK: rand(0.6, 0.9), mode: type === 'ufo' ? 'hover' : 'drift' }, o);
    f.maxY = flyerLimit(f.h);
    if (o.low) {
      // flies at head height: the dinosaur has to duck under it
      const duckTop = world.groundY - GIGA_DUCK.length * P - 2 * P;
      f.y = duckTop - f.h - P;
      f.maxY = f.y;
      f.mode = 'flat';
    } else {
      f.y = Math.min(f.y, f.maxY);
    }
    world.flyers.push(f);
  }

  /* The cat crosses the sky from left to right leaving a rainbow */
  function spawnCat() {
    const px = Math.max(2, P * rand(0.8, 1.1));
    world.cats.push({ x: -22 * px, y: rand(0.12, 0.3) * H, px, w: 21 * px, h: 11 * px, t: 0, speed: W * rand(0.25, 0.4), trail: [] });
  }

  function puff(x, y, n) {
    for (let i = 0; i < n; i++) world.dust.push({ x, y, vx: -world.speed * rand(0.2, 0.5), vy: -Math.random() * H * 0.2, t: 0, life: rand(0.4, 0.8) });
  }

  /* ── Director: random events from a shuffled bag, no repeats in a row ── */
  const EVENTS = {
    doubleJump: { label: 'Doble salto', run() { jump(1); world.dino.airJumps = 1; } },
    bigJump: { label: 'Salto alto', run() { jump(1.35); } },
    train: { label: 'Tren de logos', run() {
      const n = Math.floor(rand(2, 4)); let off = 0;
      for (let i = 0; i < n; i++) off += spawnObstacle({ key: logos.cable ? 'cable' : undefined, offset: off, scale: 0.75 }) * 0.98;
      world.nextObstacle = Math.max(world.nextObstacle, off + world.speed * 1.4);
    } },
    giant: { label: 'Logo gigante', run() { spawnObstacle({ scale: 1.6 }); world.nextObstacle = Math.max(world.nextObstacle, world.speed * 1.6); } },
    roller: { label: 'Logo rodando', run() { if (logos.circular) { spawnObstacle({ key: 'circular', scale: rand(1, 1.3) }); world.nextObstacle = Math.max(world.nextObstacle, world.speed * 1.5); } } },
    squadron: { label: 'Escuadrilla neón', run() {
      const n = Math.floor(rand(3, 5));
      for (let i = 0; i < n; i++) spawnFlyer({ x: W + 20 + i * W * 0.12, y: H * (0.1 + (i % 2) * 0.06), size: 0.07, speedK: 0.75, mode: 'wave', ph: i });
    } },
    swoop: { label: 'Picada del neón', run() { spawnFlyer({ mode: 'swoop', y: H * 0.06, size: 0.11, speedK: 0.85 }); } },
    night: { label: 'Noche / día', run() { world.nightTarget = world.nightTarget > 0.5 ? 0 : 1; } },
    turbo: { label: 'Turbo', run() { world.turbo = rand(3, 5); } },
    slowmo: { label: 'Cámara lenta', run() { world.targetSpeed = W * 0.25; director.slowmo = rand(3, 5); } },
    moon: { label: 'Gravedad lunar', run() { world.lowGravity = rand(5, 8); } },
    rain: { label: 'Lluvia', run() { world.raining = rand(6, 10); } },
    shooting: { label: 'Estrellas fugaces', run() {
      const n = Math.floor(rand(1, 4));
      for (let i = 0; i < n; i++) world.shooting.push({ x: rand(0.4, 1.1) * W, y: rand(0, 0.25) * H, t: -i * rand(0.2, 0.6), life: rand(0.7, 1.1), vx: -rand(0.8, 1.3) * W, vy: rand(0.25, 0.45) * H });
    } },
    sing: { label: 'Canta', run() {
      const n = Math.floor(rand(5, 10));
      for (let i = 0; i < n; i++) world.notes.push({ t: -i * 0.18, life: rand(1.6, 2.4), x: 0, y: 0, vx: rand(0.05, 0.2) * W, vy: -rand(0.12, 0.25) * H, wob: Math.random() * 6 });
    } },
    shake: { label: 'Temblor', run() { world.shake = rand(0.6, 1.2); } },
    cactusField: { label: 'Campo de cactus', run() {
      const n = Math.floor(rand(2, 4)); let off = 0;
      for (let i = 0; i < n; i++) off += spawnObstacle({ key: 'cactus', offset: off, scale: rand(0.7, 0.95) }) + P;
      world.nextObstacle = Math.max(world.nextObstacle, off + world.speed * 1.4);
    } },
    herd: { label: 'Manada de dinos', run() {
      spawnObstacle({ key: 'tricera' });
      spawnObstacle({ key: 'raptor', offset: W * rand(0.5, 0.8) });
      world.nextObstacle = Math.max(world.nextObstacle, W * 0.9 + world.speed * 1.2);
    } },
    pteros: { label: 'Pterodáctilos', run() {
      const n = Math.floor(rand(2, 4));
      for (let i = 0; i < n; i++) spawnFlyer({ type: 'ptero', x: W + 20 + i * W * rand(0.12, 0.2), y: H * rand(0.08, 0.3), speedK: rand(0.9, 1.2) });
    } },
    ufos: { label: 'Platos voladores', run() {
      const n = Math.floor(rand(1, 4));
      for (let i = 0; i < n; i++) spawnFlyer({ type: 'ufo', x: W + 20 + i * W * 0.18, y: H * rand(0.08, 0.25), beam: true, speedK: rand(0.3, 0.6) });
    } },
    cat: { label: 'Gatito arcoíris', run() { spawnCat(); } },
    meteors: { label: 'Lluvia de meteoritos', run() { spawnMeteors(Math.floor(rand(3, 7))); } },
    birds: { label: 'Bandada', run() { spawnBirds(); } },
    balloon: { label: 'Globo aerostático', run() { spawnBalloon(); } },
    tumble: { label: 'Planta rodante', run() { spawnObstacle({ key: 'tumble' }); } },
    duck: { label: 'Agachada', run() { spawnFlyer({ type: 'ptero', low: true, scale: 0.6, speedK: 1.1 }); } },
    roar: { label: 'Rugido', run() { world.dino.roar = 1.6; world.shake = Math.max(world.shake, 0.5); } },
    headbang: { label: 'Headbang', run() { world.dino.headbang = rand(3, 5); } },
    spin: { label: 'Giro en el aire', run() { jump(1.2); world.dino.spinLeft = Math.PI * 2; } },
    hearts: { label: 'Corazones', run() { spawnHearts(Math.floor(rand(8, 16)), Math.random() < 0.5); } },
    flags: { label: 'Banderazo', run() { spawnGarland(); spawnFlagPole(); } },
    malvinas: { label: 'Las Malvinas son argentinas', run() { spawnBanner(); } },
    argentino: { label: 'Argentinosaurio', run() { if (!world.sauropods.length) spawnSauropod(); } },
    zombies: { label: 'Zombis bailarines', run() {
      const n = Math.floor(rand(2, 4)); let off = 0;
      for (let i = 0; i < n; i++) off += spawnObstacle({ key: 'zombie', offset: off }) + P * 3;
      world.nextObstacle = Math.max(world.nextObstacle, off + world.speed * 1.4);
    } },
    palette: { label: 'Cambio de color', run() {
      if (!logos.variants) return;
      let n; do { n = Math.floor(Math.random() * PALETTES.length); } while (n === paletteIndex);
      paletteIndex = n; logos.circular = logos.variants[n];
      world.obstacles.forEach((o) => { if (o.key === 'circular') o.img = logos.circular; });
    } }
  };
  const director = { bag: [], lastKey: null, next: 4, slowmo: 0 };

  function nextEventKey() {
    if (!director.bag.length) {
      director.bag = Object.keys(EVENTS).sort(() => Math.random() - 0.5);
      if (director.bag[director.bag.length - 1] === director.lastKey) director.bag.reverse();
    }
    return director.bag.pop();
  }

  function fire(key) {
    director.lastKey = key;
    EVENTS[key].run();
    if (onEvent) onEvent(EVENTS[key].label);
  }

  function direct(dt) {
    director.next -= dt;
    if (director.next <= 0) { fire(nextEventKey()); director.next = rand(2.5, 5.5); }
    if (director.slowmo > 0 && (director.slowmo -= dt) <= 0) world.targetSpeed = W * rand(0.45, 0.6);
  }

  function jump(k) {
    const d = world.dino;
    if (!d.onGround) return;
    d.vy = -Math.sqrt(2 * GRAVITY() * H * 0.2) * k;
    d.onGround = false;
    puff(d.x + d.w * 0.4, world.groundY, 5);
  }

  /* Auto-pilot: jump so the arc clears the next logo */
  function think() {
    const d = world.dino;
    const ahead = world.obstacles.find((o) => o.x + o.w > d.x + d.w * 0.2);
    if (!ahead) return;
    if (!d.onGround) {
      if (d.airJumps > 0 && d.vy > 0 && ahead.x < d.x + d.w * 1.4 && d.y + d.h > world.groundY - ahead.h - P * 2) {
        d.vy = -Math.sqrt(2 * GRAVITY() * H * 0.15); d.airJumps--;
      }
      return;
    }
    const closing = world.speed + ahead.extraSpeed;
    const gap = ahead.x - (d.x + d.w * 0.8);
    const jumpV = Math.sqrt(2 * GRAVITY() * (ahead.h + P * 4));
    const airTime = (2 * jumpV) / GRAVITY();
    const travel = closing * airTime;
    if (gap < travel * 0.5 - ahead.w * 0.5 && gap > -d.w * 0.3) {
      d.vy = -jumpV;
      d.onGround = false;
      puff(d.x + d.w * 0.4, world.groundY, 5);
    }
  }

  function update(dt) {
    direct(dt);
    if (Math.random() < dt * 0.12 && director.slowmo <= 0) world.targetSpeed = W * rand(0.42, 0.62);
    const target = world.turbo > 0 ? W * 1.0 : world.targetSpeed;
    world.speed += (target - world.speed) * Math.min(1, dt * 1.5);
    world.turbo = Math.max(0, world.turbo - dt);
    world.lowGravity = Math.max(0, world.lowGravity - dt);
    world.raining = Math.max(0, world.raining - dt);
    world.shake = Math.max(0, world.shake - dt);
    world.flashScore = Math.max(0, world.flashScore - dt);
    world.night += (world.nightTarget - world.night) * Math.min(1, dt * 1.2);

    const dx = world.speed * dt;
    world.dist += dx;
    const prev = Math.floor(world.score);
    world.score += dx / (W * 0.02);
    if (Math.floor(world.score / 100) > Math.floor(prev / 100)) world.flashScore = 1.2;
    if (world.score > hi) hi = world.score;
    if (Math.floor(world.score) % 50 === 0 && Math.floor(world.score) !== prev) { try { localStorage.setItem(HI_KEY, String(Math.floor(hi))); } catch (_) {} }

    world.nextObstacle -= dx;
    if (world.nextObstacle <= 0) {
      const w = spawnObstacle();
      world.nextObstacle = world.speed * rand(1.0, 2.4) + w;
    }
    world.nextFlyer -= dx;
    if (world.nextFlyer <= 0) {
      spawnFlyer();
      world.nextFlyer = W * rand(1, 2.4);
    }
    for (const o of world.obstacles) {
      const s = dx + o.extraSpeed * dt;
      o.x -= s;
      if (o.roll) o.angle -= s / (o.h / 2);
    }
    world.obstacles = world.obstacles.filter((o) => o.x + o.w > -20);
    for (const f of world.flyers) {
      f.t += dt;
      f.x -= dx * f.speedK;
      if (f.mode === 'flat') {
        f.dy = 0;
      } else if (f.mode === 'hover') {
        f.dy = Math.sin(f.t * 2 + f.ph) * H * 0.03;
      } else if (f.mode === 'swoop') {
        const p = 1 - Math.max(0, Math.min(1, f.x / W));
        f.dy = Math.sin(p * Math.PI) * (f.maxY - f.y);
      } else if (f.mode === 'wave') {
        f.dy = Math.sin(f.t * 3 + f.ph) * H * 0.04;
      } else {
        f.dy = Math.sin(f.t * 1.8 + f.ph) * H * 0.015;
      }
    }
    world.flyers = world.flyers.filter((f) => f.x + f.w > -20);
    for (const c of world.cats) {
      c.t += dt;
      c.x += c.speed * dt;
      c.cy = c.y + Math.sin(c.t * 4) * H * 0.02;
      c.trail.push({ x: c.x, y: c.cy, dist: world.dist });
      if (c.trail.length > 90) c.trail.shift();
    }
    world.cats = world.cats.filter((c) => c.x - W * 0.6 < W);
    if (Math.random() < dt / 45 && !world.cats.length) spawnCat();
    world.clouds.forEach((c, i) => { c.x -= dx * c.k; if (c.x < -c.grid[0].length * c.px) world.clouds[i] = newCloud(W + rand(0, W * 0.3)); });
    world.mountains.forEach((m) => { m.off = (m.off + dx * m.k) % m.span; });
    world.birds.forEach((b) => { b.t += dt; b.x -= (dx * 0.3 + b.v * dt); });
    world.birds = world.birds.filter((b) => b.x > -W * 0.5);
    world.balloons.forEach((b) => { b.t += dt; b.x -= dx * 0.08 + b.v * dt; });
    world.balloons = world.balloons.filter((b) => b.x + b.w > -20);
    for (const m of world.meteors) {
      m.t += dt;
      if (m.t < 0) continue;
      m.x += m.vx * dt; m.y += m.vy * dt;
      m.trail.push({ x: m.x, y: m.y, age: 0 });
      if (m.trail.length > 26) m.trail.shift();
      if (m.y + m.r >= world.groundY) {
        m.done = true;
        world.shake = Math.max(world.shake, 0.35);
        for (let i = 0; i < 18; i++) world.dust.push({ x: m.x, y: world.groundY - P, vx: rand(-0.3, 0.3) * W, vy: -rand(0.2, 0.6) * H, t: 0, life: rand(0.5, 1) });
        world.craters.push({ x: m.x, w: m.r * 3 });
      }
    }
    world.meteors.forEach((m) => m.trail.forEach((p) => { p.x -= dx; }));
    world.meteors = world.meteors.filter((m) => !m.done);
    world.craters.forEach((c) => { c.x -= dx; });
    world.craters = world.craters.filter((c) => c.x + c.w > -10);
    if (Math.random() < dt / 25) spawnMeteors(1);
    if (Math.random() < dt / 18 && world.birds.length < 8) spawnBirds();
    if (Math.random() < dt / 40 && !world.balloons.length) spawnBalloon();
    world.pehuenes.off = (world.pehuenes.off + dx * 0.25) % world.pehuenes.span;
    world.sauropods.forEach((a) => { a.t += dt; a.x -= dx * 0.3 + a.v * dt; });
    world.sauropods = world.sauropods.filter((a) => a.x + a.w > -20);
    if (Math.random() < dt / 50 && !world.sauropods.length) spawnSauropod();
    world.hearts.forEach((h) => { h.t += dt; if (h.t > 0) { h.x += h.vx * dt - dx * 0.2; h.y += h.vy * dt; } });
    world.hearts = world.hearts.filter((h) => h.t < h.life);
    if (world.garland) { world.garland.t += dt; world.garland.x -= dx * 0.5; if (world.garland.x + world.garland.len < 0) world.garland = null; }
    world.flagPoles.forEach((f) => { f.t += dt; f.x -= dx; });
    world.flagPoles = world.flagPoles.filter((f) => f.x > -W * 0.2);
    if (Math.random() < dt / 30) spawnFlagPole();
    world.banners.forEach((b) => { b.t += dt; b.x -= dx * 0.15 + b.v * dt; });
    world.banners = world.banners.filter((b) => b.x + W * 1.5 > 0);
    if (Math.random() < dt / 45) spawnBanner();
    world.pebbles.forEach((p) => { p.x -= dx; if (p.x < -10) { p.x = W + rand(0, 40); p.y = rand(0.01, 0.06) * H; } });

    const d = world.dino;
    d.roar = Math.max(0, d.roar - dt);
    d.headbang = Math.max(0, d.headbang - dt);
    if (d.spinLeft > 0) { const sp = Math.min(d.spinLeft, dt * 10); d.spin += sp; d.spinLeft -= sp; if (d.spinLeft <= 0) d.spin = 0; }
    // duck when a low flyer is about to pass over the head
    const low = world.flyers.find((f) => f.mode === 'flat' && f.x < d.x + d.w + world.speed * 0.35 && f.x + f.w > d.x - P * 2);
    d.duck = low && d.onGround ? 1 : Math.max(0, d.duck - dt * 4);
    if (!low) think();
    if (!d.onGround) {
      d.vy += GRAVITY() * dt;
      d.y += d.vy * dt;
      if (d.y >= world.groundY - d.h) { d.y = world.groundY - d.h; d.vy = 0; d.onGround = true; puff(d.x + d.w * 0.4, world.groundY, 4); }
    }

    world.dust.forEach((p) => { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += H * dt; });
    world.dust = world.dust.filter((p) => p.t < p.life);
    world.notes.forEach((n) => { n.t += dt; });
    world.notes = world.notes.filter((n) => n.t < n.life);
    world.shooting.forEach((s) => { s.t += dt; });
    world.shooting = world.shooting.filter((s) => s.t < s.life);
    if (world.raining > 0) for (let i = 0; i < 5; i++) world.rain.push({ x: Math.random() * W * 1.2, y: -10, v: rand(0.9, 1.3) * H });
    world.rain.forEach((r) => { r.y += r.v * dt; r.x -= world.speed * 0.4 * dt; });
    world.rain = world.rain.filter((r) => r.y < world.groundY);
  }

  function draw(now) {
    const t = now / 1000;
    const g = world.groundY;
    const fg = col('fg'), soft = col('soft'), bg = col('bg');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (world.shake > 0) ctx.translate(rand(-1, 1) * P * world.shake * 2, rand(-1, 1) * P * world.shake * 2);
    ctx.fillStyle = bg;
    ctx.fillRect(-20, -20, W + 40, H + 40);

    // stars and moon at night
    if (world.night > 0.05) {
      ctx.globalAlpha = world.night;
      ctx.fillStyle = soft;
      for (const s of world.stars) if (Math.sin(t * 1.3 + s.ph) > -0.3) ctx.fillRect(Math.round(((s.x - world.dist * 0.01) % W + W) % W), Math.round(s.y), P, P);
      ctx.fillStyle = fg;
      const mx = W * 0.72, my = H * 0.14, mr = P * 5;
      ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.arc(mx + mr * 0.5, my - mr * 0.2, mr * 0.9, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    for (const s of world.shooting) {
      if (s.t < 0) continue;
      const x = s.x + s.vx * s.t, y = s.y + s.vy * s.t;
      for (let i = 0; i < 8; i++) {
        ctx.globalAlpha = 1 - i / 8;
        ctx.fillStyle = fg;
        ctx.fillRect(Math.round(x - s.vx * 0.015 * i), Math.round(y - s.vy * 0.015 * i), P, P);
      }
      ctx.globalAlpha = 1;
    }
    // clouds
    // mountains (far parallax)
    world.mountains.forEach((m, li) => {
      ctx.fillStyle = li ? col('soft', 0.22) : col('soft', 0.12);
      const step = m.step;
      for (const rep of [0, m.span]) {
        for (let i = 0; i < m.h.length; i++) {
          const x = i * step - m.off + rep;
          if (x > W || x + step < 0) continue;
          ctx.fillRect(Math.round(x), Math.round(world.groundY - m.h[i]), Math.ceil(step), Math.ceil(m.h[i]));
        }
      }
    });
    // pehuenes (araucarias) on the far hills
    for (const rep of [0, world.pehuenes.span]) {
      for (const tr of world.pehuenes.list) {
        const x = tr.x - world.pehuenes.off + rep;
        if (x > W || x + 15 * tr.px < 0) continue;
        drawGrid(tr.grid, x, g - tr.grid.length * tr.px, tr.px, { '#': col('soft', 0.55) });
      }
    }
    // Argentinosaurus huinculensis walking behind
    for (const a of world.sauropods) {
      const c = { '#': col('soft', 0.8) };
      drawGrid(ARGENTINO, a.x, g - a.h, a.px, c);
      drawGrid(ARGENTINO_LEGS[Math.floor(a.t * 2) % 2], a.x, g - a.h + ARGENTINO.length * a.px, a.px, c);
    }
    // clouds (rounded, filled with the sky so they hide stars)
    for (const c of world.clouds) drawGrid(c.grid, c.x, c.y, c.px, { '#': soft, f: bg });
    // hot-air balloon
    for (const b of world.balloons) {
      const y = b.y + Math.sin(b.t * 0.8) * H * 0.02;
      drawGrid(BALLOON, b.x, y, b.px, { '#': fg, s: soft, f: bg });
    }
    // birds
    for (const b of world.birds) {
      const up = Math.floor(b.t * 6 + b.ph) % 2;
      drawGrid(up ? BIRD_UP : BIRD_DOWN, b.x, b.y + Math.sin(b.t * 2 + b.ph) * P, b.px, { '#': fg });
    }
    // garland of Argentine pennants
    if (world.garland) {
      const gl = world.garland;
      const px = Math.max(2, Math.round(P * 0.6));
      ctx.fillStyle = fg;
      let prev = null;
      for (let i = 0; i <= 40; i++) {
        const u = i / 40, x = gl.x + u * gl.len, y = gl.y + Math.sin(u * Math.PI) * gl.sag;
        if (prev) ctx.fillRect(Math.round(prev[0]), Math.round(prev[1]), Math.ceil(x - prev[0]) + 1, Math.max(1, px / 2));
        prev = [x, y];
      }
      for (let i = 1; i < gl.n; i++) {
        const u = i / gl.n, x = gl.x + u * gl.len, y = gl.y + Math.sin(u * Math.PI) * gl.sag;
        const color = i % 3 === 1 ? FLAG_COLORS.w : FLAG_COLORS.c;
        const sway = Math.sin(gl.t * 3 + i) * px;
        for (let r = 0; r < 6; r++) {
          const half = 5 - r;
          ctx.fillStyle = soft;
          ctx.fillRect(Math.round(x - half * px + sway * r / 5), Math.round(y + (r - 0.5) * px), (half * 2 + 1) * px, px);
        }
        for (let r = 0; r < 5; r++) {
          const half = 4 - r;
          ctx.fillStyle = color;
          ctx.fillRect(Math.round(x - half * px + sway * r / 5), Math.round(y + r * px), (half * 2 + 1) * px, px);
        }
        if (i % 3 === 1) { ctx.fillStyle = FLAG_COLORS.s; ctx.fillRect(Math.round(x - px / 2 + sway * 0.3), Math.round(y + px), px, px); }
      }
    }
    // small plane towing the banner (flies left, banner behind on the right)
    for (const b of world.banners) {
      const y = b.y + Math.sin(b.t * 1.5) * P;
      const planeW = PLANE[0].length * b.px;
      // the plane faces left: mirror it
      ctx.save();
      ctx.translate(b.x + planeW, 0); ctx.scale(-1, 1);
      drawGrid(PLANE, 0, y, b.px, { '#': fg });
      ctx.restore();
      const tp = Math.max(2, Math.round(b.px * 0.8));
      const tw = textWidth(MALVINAS, tp);
      const bx = b.x + planeW + b.px * 8, bw = tw + tp * 6, bh = tp * 11;
      const by = y + b.px * 1.5 - bh / 2 + b.px * 2;
      ctx.fillStyle = fg;
      ctx.fillRect(Math.round(b.x + planeW), Math.round(y + b.px * 3.5), Math.round(b.px * 8), Math.max(1, b.px / 2));
      // banner with a little wave
      for (let i = 0; i < bw; i += tp * 2) {
        const wy = Math.sin(b.t * 6 - i * 0.02) * tp * 0.8;
        ctx.fillStyle = FLAG_COLORS.c;
        ctx.fillRect(Math.round(bx + i), Math.round(by + wy), tp * 2, bh);
        ctx.fillStyle = FLAG_COLORS.w;
        ctx.fillRect(Math.round(bx + i), Math.round(by + wy + tp * 2), tp * 2, bh - tp * 4);
      }
      drawText(MALVINAS, bx + tp * 3, by + tp * 2, tp, '#1b4f8a', 'left');
    }
    // meteors
    for (const m of world.meteors) {
      if (m.t < 0) continue;
      m.trail.forEach((p, i) => {
        const a = i / m.trail.length;
        ctx.globalAlpha = a * 0.8;
        ctx.fillStyle = i % 3 ? soft : fg;
        const sz = Math.max(P, m.r * a);
        ctx.fillRect(Math.round(p.x - sz / 2), Math.round(p.y - sz / 2), sz, sz);
      });
      ctx.globalAlpha = 1;
      drawGrid(ROCK, m.x - m.r, m.y - m.r, (m.r * 2) / ROCK.length, { '#': fg, s: soft });
    }
    // rain
    if (world.rain.length) {
      ctx.fillStyle = soft;
      for (const r of world.rain) ctx.fillRect(Math.round(r.x), Math.round(r.y), Math.max(1, P / 2), P * 3);
    }
    // ground: line + pebbles
    ctx.fillStyle = fg;
    ctx.fillRect(0, g, W, Math.max(2, P / 2));
    for (const p of world.pebbles) ctx.fillRect(Math.round(p.x), Math.round(g + p.y), p.w * P / 2, Math.max(1, P / 2));
    for (const c of world.craters) {
      ctx.fillStyle = bg; ctx.fillRect(Math.round(c.x - c.w / 2), g, c.w, Math.max(2, P / 2));
      ctx.fillStyle = fg;
      ctx.fillRect(Math.round(c.x - c.w / 2), g + P, c.w, P / 2);
      ctx.fillRect(Math.round(c.x - c.w / 2 - P), g - P / 2, P, P);
      ctx.fillRect(Math.round(c.x + c.w / 2), g - P / 2, P, P);
    }

    // rainbow cat (in color)
    for (const c of world.cats) {
      const band = Math.max(2, Math.round(c.px * 1.2));
      const tr = c.trail;
      for (let i = 0; i < tr.length; i++) {
        const p0 = tr[i];
        const x = p0.x - (world.dist - p0.dist) * 0.35;      // trail drifts back with the scene
        const step = Math.floor(i / 4) % 2 ? band / 2 : 0;
        for (let k = 0; k < RAINBOW.length; k++) {
          ctx.fillStyle = RAINBOW[k];
          ctx.fillRect(Math.round(x), Math.round(p0.y + c.h * 0.2 + k * band + step), Math.ceil(c.speed / 60) + 2, band);
        }
      }
      drawGrid(CAT[Math.floor(c.t * 8) % 2], c.x, c.cy, c.px, CAT_COLORS);
    }
    // flyers
    for (const f of world.flyers) {
      const y = f.y + (f.dy || 0);
      if (f.kind === 'img') ctx.drawImage(f.img, f.x, y, f.w, f.h);
      else if (f.kind === 'sprite') drawGrid(f.frames[Math.floor(f.t * 5 + f.ph) % 2], f.x, y, f.px, { '#': fg });
      else {
        if (f.beam && Math.sin(f.t * 1.5 + f.ph) > 0.2) {
          ctx.fillStyle = col('soft', 0.35);
          ctx.beginPath();
          ctx.moveTo(f.x + f.w * 0.35, y + f.h); ctx.lineTo(f.x + f.w * 0.65, y + f.h);
          ctx.lineTo(f.x + f.w * 0.85, g); ctx.lineTo(f.x + f.w * 0.15, g); ctx.closePath(); ctx.fill();
        }
        const on = Math.floor(t * 6 + f.ph) % 2;
        drawGrid(UFO, f.x, y, f.px, { '#': fg, L: on ? bg : fg });
      }
    }
    // flag poles on the ground
    for (const f of world.flagPoles) {
      const ph = f.px * 22;
      ctx.fillStyle = fg;
      ctx.fillRect(Math.round(f.x), g - ph, Math.max(2, f.px / 2), ph);
      drawFlag(f.x + f.px / 2, g - ph, f.px, f.t);
    }
    // obstacles
    for (const o of world.obstacles) {
      if (o.kind === 'sprite' && o.roll) {
        const hop = Math.abs(Math.sin(o.angle * 0.5)) * P * 3;
        ctx.save();
        ctx.translate(o.x + o.w / 2, g - o.h / 2 - hop);
        ctx.rotate(o.angle);
        drawGrid(o.frames[0], -o.w / 2, -o.h / 2, o.px, { '#': fg });
        ctx.restore();
      } else if (o.kind === 'sprite' && o.dance) {
        const beat = Math.floor(t * 4 + o.x * 0.001) % 2;
        drawGrid(o.frames[beat], o.x + (beat ? P : -P), g - o.h + P / 2, o.px, { '#': fg });
      } else if (o.kind === 'sprite') {
        drawGrid(o.frames[Math.floor(world.dist / (P * 12)) % o.frames.length], o.x, g - o.h + P / 2, o.px, { '#': fg });
      } else if (o.roll) {
        ctx.save();
        ctx.translate(o.x + o.w / 2, g - o.h / 2);
        ctx.rotate(o.angle);
        ctx.drawImage(o.img, -o.w / 2, -o.h / 2, o.w, o.h);
        ctx.restore();
      } else if (o.key === 'cable' && logos.cableNight) {
        ctx.drawImage(logos.cable, o.x, g - o.h + P / 2, o.w, o.h);
        if (world.night > 0.01) { ctx.globalAlpha = world.night; ctx.drawImage(logos.cableNight, o.x, g - o.h + P / 2, o.w, o.h); ctx.globalAlpha = 1; }
      } else {
        ctx.drawImage(o.img, o.x, g - o.h + P / 2, o.w, o.h);
      }
    }
    // dust
    ctx.fillStyle = fg;
    for (const p of world.dust) { ctx.globalAlpha = 1 - p.t / p.life; ctx.fillRect(Math.round(p.x), Math.round(Math.min(p.y, g - P)), P, P); }
    ctx.globalAlpha = 1;
    // dinosaur
    const d = world.dino;
    const colors = { '#': fg, h: fg, k: fg, L: soft };
    const step = Math.floor(world.dist / (P * 10)) % 2;
    if (d.duck > 0.5 && d.onGround) {
      const dh = GIGA_DUCK.length + 2;
      drawGrid(GIGA_DUCK, d.x, g - dh * P, P, colors);
      drawGrid(GIGA_DUCK_LEGS[step], d.x, g - 2 * P, P, colors);
    } else {
      ctx.save();
      if (d.spin) { ctx.translate(d.x + d.w / 2, d.y + d.h / 2); ctx.rotate(d.spin); ctx.translate(-(d.x + d.w / 2), -(d.y + d.h / 2)); }
      const frame = !d.onGround ? 2 : step;
      const bob = d.headbang > 0 ? (Math.floor(t * 8) % 2) * P * 1.5 : 0;
      const head = GIGA_BODY.slice(0, 7);
      if (d.roar > 0) { head[5] = GIGA_ROAR_JAW[0]; head[6] = GIGA_ROAR_JAW[1]; }
      drawGrid(head, d.x, d.y + bob, P, colors);
      drawGrid(GIGA_BODY.slice(7), d.x, d.y + 7 * P, P, colors);
      drawGrid(GIGA_LEGS[frame], d.x, d.y + GIGA_BODY.length * P, P, colors);
      ctx.restore();
      if (d.roar > 0 && Math.floor(t * 6) % 2 === 0) drawText('ROAAAR!', d.x + d.w + P * 2, d.y + P * 2, Math.max(2, Math.round(P * 0.7)), fg, 'left');
    }
    // hearts (in color)
    for (const h of world.hearts) {
      if (h.t < 0) continue;
      ctx.globalAlpha = Math.max(0, 1 - h.t / h.life);
      drawGrid(HEART, h.x + Math.sin(h.t * 4 + h.ph) * P, h.y, h.px, { '#': '#ff3366' });
    }
    ctx.globalAlpha = 1;
    // music notes from the microphone
    for (const n of world.notes) {
      if (n.t < 0) continue;
      ctx.globalAlpha = Math.max(0, 1 - n.t / n.life);
      drawGrid(NOTE, d.x + 26 * P + n.vx * n.t, d.y + 9 * P + n.vy * n.t + Math.sin(n.t * 6 + n.wob) * P * 2, Math.max(2, P * 0.8), { '#': fg });
    }
    ctx.globalAlpha = 1;

    // HUD (screen space)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const tp = Math.max(2, Math.round(H / 170));
    const scoreOn = world.flashScore <= 0 || Math.floor(world.flashScore * 4) % 2 === 0;
    const scoreStr = String(Math.floor(world.score)).padStart(5, '0');
    const hiStr = `HI ${String(Math.floor(hi)).padStart(5, '0')}`;
    const sx = W - W * 0.03, sy = H * 0.05;
    if (scoreOn) drawText(scoreStr, sx, sy, tp, fg, 'right');
    drawText(hiStr, sx - textWidth(scoreStr, tp) - tp * 8, sy, tp, soft, 'right');

    // blinking sign, two lines under the ground line
    const top = world.groundY + H * 0.07;
    const avail = H - top - H * 0.03;
    const longest = Math.max(...SIGN_LINES.map((l) => l.length));
    const units = SIGN_LINES.length * 7 + (SIGN_LINES.length - 1) * 3 + 6;
    const sp = Math.max(2, Math.floor(Math.min(W * 0.9 / (longest * 6 + 4), avail / units)));
    const tw = Math.max(...SIGN_LINES.map((l) => textWidth(l, sp)));
    const bw = tw + sp * 6, bh = units * sp;
    const bx = Math.round(W / 2 - bw / 2), by = Math.round(top + Math.max(0, (avail - bh) / 2));
    ctx.fillStyle = bg;
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = fg;
    const b = Math.max(2, Math.round(sp / 2));
    ctx.fillRect(bx, by, bw, b); ctx.fillRect(bx, by + bh - b, bw, b);
    ctx.fillRect(bx, by, b, bh); ctx.fillRect(bx + bw - b, by, b, bh);
    [[bx + b * 2, by + b * 2], [bx + bw - b * 4, by + b * 2], [bx + b * 2, by + bh - b * 4], [bx + bw - b * 4, by + bh - b * 4]].forEach(([x, y]) => ctx.fillRect(x, y, b * 2, b * 2));
    if (Math.floor(t * 1.6) % 2 === 0) {
      SIGN_LINES.forEach((line, i) => drawText(line, W / 2, by + sp * 3 + i * sp * 10, sp, fg, 'center'));
    }
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000 || 0));
    last = now;
    update(dt);
    draw(now);
  }

  function start() {
    if (running || !canvas) return;
    running = true;
    resize();
    if (!world.dino) setup();
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
    try { localStorage.setItem(HI_KEY, String(Math.floor(hi))); } catch (_) {}
  }

  function trigger(key) { if (EVENTS[key]) fire(key); }

  root.LyricVibeLogoScreen = {
    init, start, stop, trigger,
    events: Object.keys(EVENTS).map((k) => ({ key: k, label: EVENTS[k].label }))
  };
})(window);
