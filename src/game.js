/* =============================================================================
   SUPER SPLASH SLIDE
   A 3D water slide game. Ride a procedurally generated flume down from the
   tower: grab coins, dodge the floaties, hit the boost pads, jump the rails for
   big air — then launch off the end and make the biggest splash you can.

   Touch the ground while you're flying and the run starts over, so pick your
   jumps carefully. Coins you bank buy skins, animal floaties and speed.

   Everything lives in one module: no imports, no build step at play time.
   `THREE` is provided by the bundled three.js above.
   ========================================================================== */

const {
  Scene, PerspectiveCamera, WebGLRenderer, Group, Object3D, Vector3, Color, Clock,
  Mesh, MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, BufferGeometry,
  Float32BufferAttribute, DoubleSide, BackSide, CatmullRomCurve3, TubeGeometry,
  PlaneGeometry, BoxGeometry, SphereGeometry, CylinderGeometry, ConeGeometry,
  TorusGeometry, CapsuleGeometry, RingGeometry, InstancedMesh, Matrix4, Quaternion,
  DirectionalLight, HemisphereLight, Fog, CanvasTexture, RepeatWrapping, Points,
  PointsMaterial, AdditiveBlending, PCFSoftShadowMap, SRGBColorSpace,
  ACESFilmicToneMapping,
} = THREE;

/* ---------------------------------------------------------------- helpers -- */

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
/** Frame-rate independent smoothing towards a target. */
const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
const TAU = Math.PI * 2;
const $ = (id) => document.getElementById(id);

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------- constants -- */

const TROUGH_R = 3.1;       // radius of the U-shaped chute
const RIDE_R = TROUGH_R - 0.95;  // how far from the chute axis the rider sits
const RIM = 1.85;           // |theta| of the chute rim, radians (~106 deg)
const GRAV = 20;            // gravity, used for the ride and for flying
const DRAG = 0.0020;        // quadratic drag along the slide
const TUCK_DRAG = 0.0013;
const RUB = 0.22;           // constant friction deceleration
const PUSH = 0.9;           // the flume's own pumped water, always shoving you on
const STEER_ACC = 7.5;      // steering authority, rad/s^2
const SWAY_DAMP = 1.35;     // how quickly sideways sloshing settles
const JUMP_V = 20;          // launch speed when you hop out of the chute
const JUMP_TUCK = 4.5;      // extra height for jumping out of a tuck
const GROUND_Y = 0.9;       // below this while airborne counts as a crash
const AIR_G = 1.5;          // jumps arc faster than true free-fall — snappier, easier to land
const AIR_HOME = 2.8;       // rad/s the flight turns to track the flume below
const AIR_TURN = 1.4;       // rad/s you can turn the flight yourself
const WATER_Y = 0;          // pool surface height

/* ---------------------------------------------------------- save / shop -- */

const SAVE_KEY = 'splashSlide.save.v1';

const SKINS = [
  { id: 'swimmer', name: 'Swimmer', emoji: '🏊', price: 0, suit: 0x35c8f2, hair: 0x5a3921 },
  { id: 'scuba', name: 'Scuba Diver', emoji: '🤿', price: 150, suit: 0x27333d, hair: 0x1b2129, gear: 'scuba' },
  { id: 'pirate', name: 'Pirate', emoji: '🏴‍☠️', price: 350, suit: 0xc0492c, hair: 0x2b1c12, gear: 'pirate' },
  { id: 'hero', name: 'Superhero', emoji: '🦸', price: 600, suit: 0xe23b3b, hair: 0x2b1c12, gear: 'hero' },
  { id: 'robot', name: 'Robo-Kid', emoji: '🤖', price: 1000, suit: 0x9aa7b1, hair: 0x7d8a94, gear: 'robot' },
];

const FLOATIES = [
  { id: 'ring', name: 'Classic Ring', emoji: '🛟', price: 0, colour: 0xffd23f },
  { id: 'duck', name: 'Rubber Duck', emoji: '🦆', price: 200, colour: 0xffd21e, animal: 'duck' },
  { id: 'flamingo', name: 'Flamingo', emoji: '🦩', price: 450, colour: 0xff9ec4, animal: 'flamingo' },
  { id: 'turtle', name: 'Sea Turtle', emoji: '🐢', price: 700, colour: 0x53c07a, animal: 'turtle' },
  { id: 'unicorn', name: 'Unicorn', emoji: '🦄', price: 1100, colour: 0xfff4fb, animal: 'unicorn' },
];

const SPEED_PRICES = [120, 280, 520, 900, 1500];   // cost of each speed level

const defaultSave = () => ({
  coins: 0, best: 0, skin: 'swimmer', floaty: 'ring', speed: 0,
  owned: ['skin:swimmer', 'floaty:ring'],
  lastGift: '', streak: 0, level: 1, stars: {},
});

let save = defaultSave();

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) save = Object.assign(defaultSave(), JSON.parse(raw));
    if (!Array.isArray(save.owned)) save.owned = defaultSave().owned;
  } catch (e) { save = defaultSave(); }
}
function writeSave() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* private mode */ }
}
const owns = (key) => save.owned.includes(key);
const skinDef = () => SKINS.find((s) => s.id === save.skin) || SKINS[0];
const floatyDef = () => FLOATIES.find((f) => f.id === save.floaty) || FLOATIES[0];
/** Speed upgrades cut drag and add a push. */
const dragMul = () => 1 - 0.085 * save.speed;
const pushBonus = () => 0.5 * save.speed;

loadSave();

/* --------------------------------------------------------------- textures -- */

function canvasTex(w, h, draw, repeatX = 1, repeatY = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const TEX = {
  spark: (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.35, 'rgba(210,245,255,0.85)');
    grd.addColorStop(1, 'rgba(160,225,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    return t;
  })(),

  streak: canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = '#bfeaff';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      g.globalAlpha = 0.12 + Math.random() * 0.4;
      g.fillStyle = Math.random() < 0.5 ? '#ffffff' : '#7fd4f7';
      g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 8, 6 + Math.random() * 26);
    }
  }),

  tile: canvasTex(128, 128, (g) => {
    g.fillStyle = '#9fe4f5';
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 6;
    for (let i = 0; i <= 128; i += 32) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke();
    }
  }, 14, 10),

  grass: canvasTex(128, 128, (g) => {
    g.fillStyle = '#6cbf63';
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = ['#5fae57', '#7ccb70', '#68b95f', '#87d47a'][i % 4];
      g.fillRect(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 4, 2 + Math.random() * 3);
    }
  }, 220, 220),

  deck: canvasTex(128, 128, (g) => {
    g.fillStyle = '#f4e3c4';
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#e5cda3';
    g.lineWidth = 5;
    for (let i = 0; i <= 128; i += 64) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,.35)';
    for (let i = 0; i < 200; i++) g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }, 30, 30),
};

/* ----------------------------------------------------------------- audio -- */

const Sfx = {
  ctx: null, master: null, noise: null, rush: null, rushGain: null, rushFilter: null, muted: false,

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
  },

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },

  startRush() {
    if (!this.ctx || this.rush) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise; src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 0.7;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
    this.rush = src; this.rushGain = g; this.rushFilter = f;
  },

  setRush(level) {
    if (!this.rushGain) return;
    const t = this.ctx.currentTime;
    this.rushGain.gain.setTargetAtTime(0.32 * level, t, 0.15);
    this.rushFilter.frequency.setTargetAtTime(340 + 1500 * level, t, 0.2);
  },

  stopRush() {
    if (!this.rush) return;
    try {
      this.rushGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
      this.rush.stop(this.ctx.currentTime + 0.4);
    } catch (e) { /* already stopped */ }
    this.rush = null; this.rushGain = null;
  },

  burst({ dur = 0.7, vol = 0.5, from = 3000, to = 300, type = 'lowpass' }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(60, to), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.05);
  },

  tone(freq, dur = 0.18, type = 'triangle', vol = 0.25, slideTo = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.03);
  },

  coin(step) {
    const f = 760 * Math.pow(1.06, Math.min(step, 22));
    this.tone(f, 0.09, 'triangle', 0.2);
    this.tone(f * 1.5, 0.16, 'triangle', 0.13);
  },
  bonk() {
    this.burst({ dur: 0.3, vol: 0.5, from: 900, to: 120 });
    this.tone(110, 0.22, 'sine', 0.32, 70);
  },
  boost() { this.tone(220, 0.35, 'sawtooth', 0.14, 900); },
  jump() { this.tone(420, 0.22, 'square', 0.12, 780); },
  land() { this.burst({ dur: 0.4, vol: 0.4, from: 4000, to: 500, type: 'highpass' }); },
  splash(power) {
    this.burst({ dur: 0.35, vol: 0.5 * power, from: 7000, to: 1800, type: 'highpass' });
    this.burst({ dur: 1.2, vol: 0.6 * power, from: 3200, to: 180 });
    this.tone(180, 0.5, 'sine', 0.18 * power, 60);
  },
  thud() { this.burst({ dur: 0.45, vol: 0.5, from: 500, to: 70 }); },
  crash() {
    this.burst({ dur: 0.5, vol: 0.5, from: 1200, to: 90 });
    this.tone(300, 0.6, 'sawtooth', 0.2, 60);
  },
  whistle() { this.tone(1500, 0.28, 'square', 0.09, 2100); },
  buy() { [523, 659, 880].forEach((f, i) => setTimeout(() => this.tone(f, 0.16, 'triangle', 0.2), i * 70)); },
  nope() { this.tone(180, 0.22, 'square', 0.16, 110); },
  fanfare() {
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 0.3, 'triangle', 0.2), i * 110));
  },
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.6;
    return this.muted;
  },
};

/* ----------------------------------------------------------------- setup -- */

const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new Scene();
scene.fog = new Fog(0xbfe6f7, 400, 1700);
const camera = new PerspectiveCamera(64, innerWidth / innerHeight, 0.4, 3000);

const sky = new Mesh(
  new SphereGeometry(1400, 24, 16),
  new ShaderMaterial({
    side: BackSide, depthWrite: false,
    uniforms: {
      top: { value: new Color(0x2f8fd8) },
      mid: { value: new Color(0x9fd8f4) },
      bot: { value: new Color(0xffe9c4) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: [
      'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP;',
      'void main(){',
      '  float h = normalize(vP).y;',
      '  vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.7)) : mix(mid, bot, pow(-h, 0.5));',
      '  gl_FragColor = vec4(c, 1.0);',
      '}',
    ].join('\n'),
  })
);
sky.renderOrder = -10;
scene.add(sky);

const sun = new DirectionalLight(0xfff2d5, 2.0);
sun.position.set(60, 90, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 260;
sun.shadow.camera.left = -44; sun.shadow.camera.right = 44;
sun.shadow.camera.top = 44; sun.shadow.camera.bottom = -44;
sun.shadow.bias = -0.0016;
const sunTarget = new Object3D();
scene.add(sun, sunTarget);
sun.target = sunTarget;
scene.add(new HemisphereLight(0xcfefff, 0x6fa06a, 0.75));

// Clouds drifting over the park.
const clouds = new Group();
scene.add(clouds);
(() => {
  const rnd = mulberry32(99);
  const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0x666666 });
  for (let i = 0; i < 18; i++) {
    const puff = new Group();
    for (let k = 0; k < 4; k++) {
      const b = new Mesh(new SphereGeometry(6 + rnd() * 7, 10, 8), mat);
      b.position.set((rnd() - 0.5) * 20, (rnd() - 0.5) * 4, (rnd() - 0.5) * 12);
      b.scale.y = 0.62;
      puff.add(b);
    }
    puff.position.set((rnd() - 0.5) * 900, 105 + rnd() * 70, (rnd() - 0.5) * 900);
    clouds.add(puff);
  }
})();

/* ------------------------------------------------------------ the course -- */

const LIP_Y = 11;            // how high the end of the slide sits above the water
const AVG_SLOPE = 0.115;     // drop per unit of length — keeps every course's pace the same

/**
 * Builds the slide path. The sections give every run the same rhythm — plunge,
 * spiral, wiggle, spiral, rollers, kicker — while the seed varies the turns and
 * `opts` makes the whole thing bigger for later levels.
 *
 * Drops are weights, not heights: they are scaled at the end so a course of any
 * length has the same average steepness (and so the tower grows with it).
 */
function buildCourse(seed, opts = {}) {
  const rnd = mulberry32(seed);
  const bigSpiral = opts.bigSpiral || 0;    // extra spiral steps
  const bigWave = opts.bigWave || 0;        // extra wiggle / roller steps
  const plunges = opts.plunges || 1;        // number of extra mega drops

  const steps = [];
  const step = (turn, dropW, len) => steps.push({ turn, dropW, len });
  const spin = rnd() < 0.5 ? 1 : -1;

  step(0, 0.6, 9); step(0, 0.6, 9);                                                   // off the tower
  for (let i = 0; i < 4; i++) step((rnd() - 0.5) * 0.22, 3.0, 10);                    // the plunge
  for (let i = 0; i < 20 + bigSpiral; i++) step(spin * (0.46 + (rnd() - 0.5) * 0.08), 1.2, 10);
  for (let i = 0; i < 18 + bigWave; i++) step(Math.sin(i * 1.05) * 0.5 + (rnd() - 0.5) * 0.16, 0.95, 11);
  for (let d = 0; d < plunges; d++) {                                                 // mega drops
    for (let i = 0; i < 4; i++) step((rnd() - 0.5) * 0.12, 2.6 + d * 0.6, 11);
    if (d < plunges - 1) {
      for (let i = 0; i < 6; i++) step((rnd() - 0.5) * 0.5, 0.8, 11);                 // a breather
    }
  }
  for (let i = 0; i < 17 + bigSpiral; i++) step(-spin * (0.5 + (rnd() - 0.5) * 0.08), 1.05, 10);
  for (let i = 0; i < 12 + bigWave; i++) step((rnd() - 0.5) * 0.4, 1.0 + Math.sin(i * 1.5) * 0.55, 11);
  for (let i = 0; i < 5; i++) step((rnd() - 0.5) * 0.05, 0.5, 12);                    // straighten
  step(0, -0.55, 11);                                                                 // kicker...
  step(0, -0.75, 11);                                                                 // ...and lip

  const totalLen = steps.reduce((a, st) => a + st.len, 0);
  const totalW = steps.reduce((a, st) => a + st.dropW, 0);
  const startY = LIP_Y + AVG_SLOPE * totalLen;
  const k = (startY - LIP_Y) / totalW;

  let heading = rnd() * TAU;
  let p = new Vector3(0, startY, 0);
  const pts = [p.clone()];
  for (const st of steps) {
    heading += st.turn;
    p = p.clone().add(new Vector3(Math.sin(heading) * st.len, -st.dropW * k, Math.cos(heading) * st.len));
    pts.push(p.clone());
  }

  const curve = new CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
  curve.arcLengthDivisions = Math.max(2200, Math.round(totalLen * 4));
  return { curve, length: curve.getLength(), startY };
}

/**
 * Level mode is endless: each level is a fresh, bigger slide with a faster
 * rival. Levels are seeded from their number, so a level is always the same.
 */
function levelConfig(n) {
  const t = n - 1;
  return {
    level: n,
    seed: (n * 7919 + 104729) >>> 0,
    bigSpiral: Math.min(8, Math.floor(t * 0.5)),
    bigWave: Math.min(16, Math.floor(t * 0.9)),
    plunges: Math.min(4, 1 + Math.floor(n / 3)),
    obGap: Math.max(13, 28 - t * 1.5),
    obJitter: Math.max(9, 32 - t * 1.7),
    skill: Math.min(1.3, 0.72 + t * 0.035),
  };
}

const FREE_CONFIG = { obGap: 26, obJitter: 32, plunges: 1 };

const WORLD_UP = new Vector3(0, 1, 0);
const newFrame = () => ({ pos: new Vector3(), fwd: new Vector3(), right: new Vector3(), up: new Vector3() });

/** Orthonormal frame at arc-length s: forward / right / up around the chute. */
function frameAt(course, s, out) {
  const u = clamp(s / course.length, 0, 1);
  course.curve.getPointAt(u, out.pos);
  course.curve.getTangentAt(u, out.fwd);
  out.right.crossVectors(WORLD_UP, out.fwd);
  if (out.right.lengthSq() < 1e-6) out.right.set(1, 0, 0);
  out.right.normalize();
  out.up.crossVectors(out.fwd, out.right).normalize();
  return out;
}

/** World position of a point in the chute cross-section at angle theta. */
function chutePoint(frame, theta, radius, out) {
  return out.copy(frame.pos)
    .addScaledVector(frame.up, TROUGH_R)                       // centre of the U
    .addScaledVector(frame.right, radius * Math.sin(theta))
    .addScaledVector(frame.up, -radius * Math.cos(theta));
}

/** Direction you slide along when theta increases (used for gravity + steering). */
function swayDir(frame, theta, out) {
  return out.set(0, 0, 0)
    .addScaledVector(frame.right, Math.cos(theta))
    .addScaledVector(frame.up, Math.sin(theta));
}

/** Chute surface normal (points inwards, towards the rider). */
function chuteNormal(frame, theta, out) {
  return out.set(0, 0, 0)
    .addScaledVector(frame.right, -Math.sin(theta))
    .addScaledVector(frame.up, Math.cos(theta))
    .normalize();
}

/* --------------------------------------------------------- shared temps -- */

const pf = newFrame(), tf = newFrame(), hf = newFrame(), cf = newFrame();
const _v1 = new Vector3(), _v2 = new Vector3(), _v3 = new Vector3(), _v4 = new Vector3();
const _away = new Vector3(), _rel = new Vector3(), _centre = new Vector3();
const _m = new Matrix4(), _q = new Quaternion(), _q2 = new Quaternion();

/* ------------------------------------------------------- world  building -- */

const world = new Group();
scene.add(world);

let course = null;
let courseSeed = 1;
let endFrame = null;
let samples = [];              // cached curve points, for the fly-off landing test
const SAMPLE_STEP = 1.5;
const poolCentre = new Vector3();
const poolHalf = { x: 24, z: 46 };
let poolWater = null, poolBase = null;
let coins = [], obstacles = [], jets = [], megaRamp = null;
const floaties = [];
let flowMesh = null;

function disposeGroup(g) {
  g.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
  });
  g.clear();
}

/** The chute: a U-shaped surface swept along the curve, in candy stripes. */
function buildChute(course) {
  const N = Math.max(240, Math.round(course.length / 1.15));
  const M = 17;
  const pos = [], nor = [], col = [], idx = [];
  const f = newFrame(), v = new Vector3(), n = new Vector3(), c = new Color();
  const white = new Color(0xffffff);
  const palette = [new Color(0xffd23f), new Color(0xff5f6d), new Color(0x35c8f2)];

  for (let i = 0; i <= N; i++) {
    frameAt(course, (i / N) * course.length, f);
    const band = Math.floor(i / 9);
    const base = band % 6 === 5 ? white : palette[band % 3];
    for (let j = 0; j <= M; j++) {
      const th = -RIM + (j / M) * (2 * RIM);
      chutePoint(f, th, TROUGH_R, v);
      chuteNormal(f, th, n);
      pos.push(v.x, v.y, v.z);
      nor.push(n.x, n.y, n.z);
      c.copy(base).lerp(white, (Math.abs(th) / RIM) * 0.15);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < M; j++) {
      const a = i * (M + 1) + j, b = a + M + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const mesh = new Mesh(g, new MeshStandardMaterial({
    vertexColors: true, roughness: 0.45, metalness: 0.04, side: DoubleSide,
  }));
  mesh.receiveShadow = true;
  return mesh;
}

/** The sheet of water running down the inside of the chute. */
function buildFlow(course) {
  const N = Math.max(200, Math.round(course.length / 1.6));
  const M = 9, SPAN = 1.15;
  const pos = [], uv = [], idx = [];
  const f = newFrame(), v = new Vector3();
  for (let i = 0; i <= N; i++) {
    const s = (i / N) * course.length;
    frameAt(course, s, f);
    for (let j = 0; j <= M; j++) {
      const th = -SPAN + (j / M) * (2 * SPAN);
      chutePoint(f, th, TROUGH_R * 0.975, v);
      pos.push(v.x, v.y, v.z);
      uv.push(j / M, s / course.length);
    }
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < M; j++) {
      const a = i * (M + 1) + j, b = a + M + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const map = TEX.streak.clone();
  map.needsUpdate = true;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(1, course.length / 9);
  const mesh = new Mesh(g, new MeshStandardMaterial({
    map, color: 0x8fe4ff, transparent: true, opacity: 0.6,
    roughness: 0.12, metalness: 0.25, side: DoubleSide, depthWrite: false,
  }));
  mesh.renderOrder = 2;
  return mesh;
}

/** White rails along both rims, so the chute reads clearly against the sky. */
function buildRails(course) {
  const g = new Group();
  const f = newFrame(), v = new Vector3();
  for (const side of [-1, 1]) {
    const pts = [];
    const n = Math.round(course.length / 4);
    for (let i = 0; i <= n; i++) {
      frameAt(course, (i / n) * course.length, f);
      pts.push(chutePoint(f, side * RIM, TROUGH_R, v).clone());
    }
    const mesh = new Mesh(
      new TubeGeometry(new CatmullRomCurve3(pts), pts.length, 0.2, 6, false),
      new MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.1 })
    );
    mesh.castShadow = true;
    g.add(mesh);
  }
  return g;
}

/** Scaffolding holding the flume up. */
function buildSupports(course) {
  const f = newFrame();
  const spots = [];
  const n = Math.round(course.length / 22);
  for (let i = 1; i < n; i++) {
    frameAt(course, (i / n) * course.length, f);
    const h = f.pos.y - TROUGH_R;
    if (h > 3) spots.push({ x: f.pos.x, z: f.pos.z, h });
  }
  const legs = new InstancedMesh(
    new CylinderGeometry(0.5, 0.7, 1, 8),
    new MeshStandardMaterial({ color: 0xdfe9ef, roughness: 0.6, metalness: 0.2 }),
    Math.max(1, spots.length)
  );
  const m = new Matrix4();
  spots.forEach((sp, i) => {
    const w = 0.8 + sp.h * 0.006;
    m.makeScale(w, sp.h, w);
    m.setPosition(sp.x, sp.h / 2, sp.z);
    legs.setMatrixAt(i, m);
  });
  legs.count = spots.length;
  legs.castShadow = true;
  legs.instanceMatrix.needsUpdate = true;
  return legs;
}

function makePalm(rnd) {
  const g = new Group();
  const h = 7 + rnd() * 5;
  const trunk = new Mesh(new CylinderGeometry(0.28, 0.5, h, 7), new MeshStandardMaterial({ color: 0xa9784c, roughness: 0.9 }));
  trunk.position.y = h / 2;
  trunk.rotation.z = (rnd() - 0.5) * 0.25;
  trunk.castShadow = true;
  g.add(trunk);
  const leafMat = new MeshStandardMaterial({ color: 0x3fbf5a, roughness: 0.8, side: DoubleSide });
  for (let i = 0; i < 7; i++) {
    const leaf = new Mesh(new ConeGeometry(0.95, 4.6, 4, 1, true), leafMat);
    leaf.position.set(0, h, 0);
    leaf.rotation.set(Math.PI / 2.1, 0, (i / 7) * TAU);
    leaf.translateY(2.1);
    leaf.scale.set(1, 1, 0.28);
    leaf.castShadow = true;
    g.add(leaf);
  }
  return g;
}

function makeUmbrella(rnd) {
  const g = new Group();
  const pole = new Mesh(new CylinderGeometry(0.1, 0.1, 4, 6), new MeshStandardMaterial({ color: 0xeeeeee }));
  pole.position.y = 2;
  const top = new Mesh(
    new ConeGeometry(2.6, 1.5, 12),
    new MeshStandardMaterial({ color: rnd() < 0.5 ? 0xff6b6b : 0x36c9f0, roughness: 0.7, side: DoubleSide })
  );
  top.position.y = 4.2; top.castShadow = true;
  g.add(pole, top);
  return g;
}

function makeLounger(rnd) {
  const g = new Group();
  const mat = new MeshStandardMaterial({ color: rnd() < 0.5 ? 0xffffff : 0xffe066, roughness: 0.8 });
  const seat = new Mesh(new BoxGeometry(1.5, 0.22, 3.4), mat);
  seat.position.y = 0.6; seat.castShadow = true;
  const back = new Mesh(new BoxGeometry(1.5, 0.22, 1.5), mat);
  back.position.set(0, 1.05, -1.6); back.rotation.x = -0.7;
  g.add(seat, back);
  for (const x of [-0.6, 0.6]) for (const z of [-1.4, 1.4]) {
    const leg = new Mesh(new BoxGeometry(0.14, 0.6, 0.14), mat);
    leg.position.set(x, 0.3, z);
    g.add(leg);
  }
  return g;
}

/** Pool, deck, ground, tower and all the holiday scenery. */
function buildScenery(course, seed) {
  const rnd = mulberry32(seed * 7919 + 13);
  const g = new Group();

  const ground = new Mesh(new PlaneGeometry(2400, 2400), new MeshStandardMaterial({ map: TEX.grass, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.6;
  ground.receiveShadow = true;
  g.add(ground);

  // The pool sits straight ahead of the lip of the slide.
  const flat = endFrame.fwd.clone(); flat.y = 0; flat.normalize();
  poolCentre.copy(endFrame.pos).addScaledVector(flat, 62);
  poolCentre.y = 0;

  const pool = new Group();
  pool.position.copy(poolCentre);
  pool.rotation.y = Math.atan2(flat.x, flat.z);
  g.add(pool);

  // Four slabs around the opening — a solid slab would roof over the pool.
  const deckMat = new MeshStandardMaterial({ map: TEX.deck, roughness: 0.95 });
  const outX = poolHalf.x + 14, outZ = poolHalf.z + 14;
  for (const [w, d, x, z] of [
    [outX * 2, outZ - poolHalf.z, 0, -(outZ + poolHalf.z) / 2],
    [outX * 2, outZ - poolHalf.z, 0, (outZ + poolHalf.z) / 2],
    [outX - poolHalf.x, poolHalf.z * 2, -(outX + poolHalf.x) / 2, 0],
    [outX - poolHalf.x, poolHalf.z * 2, (outX + poolHalf.x) / 2, 0],
  ]) {
    const slab = new Mesh(new BoxGeometry(w, 1.2, d), deckMat);
    slab.position.set(x, -0.5, z);
    slab.receiveShadow = true;
    pool.add(slab);
  }

  const tileMat = new MeshStandardMaterial({ map: TEX.tile, roughness: 0.5 });
  const floor = new Mesh(new PlaneGeometry(poolHalf.x * 2, poolHalf.z * 2), tileMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -4.4;
  pool.add(floor);

  const wallMap = TEX.tile.clone();
  wallMap.needsUpdate = true;
  wallMap.repeat.set(10, 2);
  const wallMat = new MeshStandardMaterial({ map: wallMap, roughness: 0.5, side: DoubleSide });
  for (const [w, h, d, x, z] of [
    [poolHalf.x * 2, 4.4, 0.2, 0, -poolHalf.z],
    [poolHalf.x * 2, 4.4, 0.2, 0, poolHalf.z],
    [0.2, 4.4, poolHalf.z * 2, -poolHalf.x, 0],
    [0.2, 4.4, poolHalf.z * 2, poolHalf.x, 0],
  ]) {
    const wall = new Mesh(new BoxGeometry(w, h, d), wallMat);
    wall.position.set(x, -2.2, z);
    pool.add(wall);
  }

  const wGeo = new PlaneGeometry(poolHalf.x * 2 - 0.2, poolHalf.z * 2 - 0.2, 40, 56);
  wGeo.rotateX(-Math.PI / 2);
  poolBase = Float32Array.from(wGeo.attributes.position.array);
  poolWater = new Mesh(wGeo, new MeshStandardMaterial({
    color: 0x2ec2ee, transparent: true, opacity: 0.55, roughness: 0.08, metalness: 0.25,
  }));
  poolWater.position.y = WATER_Y;
  poolWater.renderOrder = 3;
  pool.add(poolWater);

  // Bullseye painted on the bottom of the pool.
  const eye = new Group();
  eye.position.y = -0.45;
  [[0, 4.4, 0xff5f6d], [4.8, 7.6, 0xffffff], [8.0, 10.4, 0xff5f6d]].forEach(([a, b, c]) => {
    const ring = new Mesh(new RingGeometry(a, b, 40), new MeshBasicMaterial({ color: c, side: DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    eye.add(ring);
  });
  pool.add(eye);

  for (let i = 0; i < 7; i++) {
    const ring = new Mesh(
      new TorusGeometry(1.15, 0.4, 8, 18),
      new MeshStandardMaterial({ color: [0xff6b6b, 0xffd23f, 0x35c8f2, 0xffffff][i % 4], roughness: 0.6 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set((rnd() - 0.5) * poolHalf.x * 1.6, 0.16, (rnd() - 0.5) * poolHalf.z * 1.7);
    ring.userData.bob = rnd() * TAU;
    ring.castShadow = true;
    pool.add(ring);
    floaties.push(ring);
  }

  for (const x of [-poolHalf.x + 4, poolHalf.x - 4]) {
    const mat = new MeshStandardMaterial({ color: 0xd8dee2, metalness: 0.6, roughness: 0.3 });
    for (const dx of [-0.4, 0.4]) {
      const bar = new Mesh(new CylinderGeometry(0.09, 0.09, 3.4, 6), mat);
      bar.position.set(x + dx, 0.9, -poolHalf.z + 0.6);
      pool.add(bar);
    }
  }

  const around = (spread) => {
    const a = rnd() * TAU;
    const d = poolHalf.z + 8 + rnd() * spread;
    return new Vector3(poolCentre.x + Math.sin(a) * d, 0, poolCentre.z + Math.cos(a) * d);
  };
  for (let i = 0; i < 16; i++) { const t = makePalm(rnd); t.position.copy(around(70)); g.add(t); }
  for (let i = 0; i < 6; i++) { const u = makeUmbrella(rnd); u.position.copy(around(12)); g.add(u); }
  for (let i = 0; i < 8; i++) {
    const l = makeLounger(rnd);
    l.position.copy(around(10));
    l.rotation.y = rnd() * TAU;
    g.add(l);
  }

  // Start tower
  const tower = new Group();
  // Sit the tower behind the entrance so the flume leaves from its edge —
  // centred on the start, its canopy would hang over the first drop.
  const f0 = frameAt(course, 0, newFrame());
  const back0 = f0.fwd.clone(); back0.y = 0; back0.normalize();
  tower.position.set(f0.pos.x - back0.x * 6.5, 0, f0.pos.z - back0.z * 6.5);
  const th = f0.pos.y - TROUGH_R;
  const tr = 2.2 + th * 0.018;                       // thicker for a taller tower
  const col = new Mesh(new CylinderGeometry(tr, tr * 1.4, th, 12), new MeshStandardMaterial({ color: 0xf2f6f8, roughness: 0.7 }));
  col.position.y = th / 2; col.castShadow = true;
  const plat = new Mesh(new CylinderGeometry(tr + 2.6, tr + 2.6, 0.5, 16), new MeshStandardMaterial({ color: 0xffd23f, roughness: 0.7 }));
  plat.position.y = th; plat.castShadow = true; plat.receiveShadow = true;
  const rail = new Mesh(new TorusGeometry(tr + 2.5, 0.14, 6, 24), new MeshStandardMaterial({ color: 0xffffff }));
  rail.rotation.x = Math.PI / 2; rail.position.y = th + 1.2;
  const roof = new Mesh(new ConeGeometry(tr + 3.2, 3.4, 12), new MeshStandardMaterial({ color: 0xff5f6d, roughness: 0.7, side: DoubleSide }));
  roof.position.y = th + 5.8; roof.castShadow = true;
  tower.add(col, plat, rail, roof);
  for (let i = 0; i < 4; i++) {
    const post = new Mesh(new CylinderGeometry(0.12, 0.12, 4, 6), new MeshStandardMaterial({ color: 0xffffff }));
    post.position.set(Math.sin((i / 4) * TAU) * (tr + 1.8), th + 2.2, Math.cos((i / 4) * TAU) * (tr + 1.8));
    tower.add(post);
  }
  g.add(tower);

  return g;
}

/* ---------------------------------------------------- coins & obstacles -- */

const OB_TYPES = ['ball', 'duck', 'ring'];

function makeCoinMesh() {
  const g = new Group();
  const face = new Mesh(
    new CylinderGeometry(0.62, 0.62, 0.14, 20),
    new MeshStandardMaterial({ color: 0xffcc22, metalness: 0.85, roughness: 0.22, emissive: 0x553300 })
  );
  face.rotation.z = Math.PI / 2;
  face.castShadow = true;
  const inner = new Mesh(
    new TorusGeometry(0.4, 0.07, 6, 16),
    new MeshStandardMaterial({ color: 0xfff0a0, metalness: 0.9, roughness: 0.2 })
  );
  inner.position.x = 0.08;
  inner.rotation.y = Math.PI / 2;
  g.add(face, inner);
  return g;
}

function makeObstacleMesh(type, rnd) {
  const g = new Group();
  if (type === 'ball') {
    const ball = new Mesh(new SphereGeometry(1.15, 18, 14), new MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 }));
    ball.castShadow = true;
    g.add(ball);
    const colours = [0xff5f6d, 0x35c8f2, 0xffd23f, 0x3ddc97];
    for (let i = 0; i < 4; i++) {
      const stripe = new Mesh(
        new SphereGeometry(1.16, 12, 10, (i / 4) * TAU, TAU / 8),
        new MeshStandardMaterial({ color: colours[i], roughness: 0.45, side: DoubleSide })
      );
      g.add(stripe);
    }
  } else if (type === 'duck') {
    const mat = new MeshStandardMaterial({ color: 0xffd21e, roughness: 0.5 });
    const body = new Mesh(new SphereGeometry(0.95, 16, 12), mat);
    body.scale.set(1.25, 0.9, 1);
    body.castShadow = true;
    const head = new Mesh(new SphereGeometry(0.55, 14, 10), mat);
    head.position.set(0.75, 0.72, 0);
    const beak = new Mesh(new ConeGeometry(0.22, 0.5, 8), new MeshStandardMaterial({ color: 0xff8a1e }));
    beak.position.set(1.28, 0.66, 0);
    beak.rotation.z = -Math.PI / 2;
    g.add(body, head, beak);
    const eyeMat = new MeshStandardMaterial({ color: 0x241a12 });
    for (const z of [-0.28, 0.28]) {
      const eye = new Mesh(new SphereGeometry(0.09, 8, 6), eyeMat);
      eye.position.set(1.0, 0.95, z);
      g.add(eye);
    }
  } else {
    const ring = new Mesh(new TorusGeometry(1.2, 0.42, 10, 22), new MeshStandardMaterial({ color: 0xff5f6d, roughness: 0.5 }));
    ring.rotation.x = Math.PI / 2;
    ring.castShadow = true;
    g.add(ring);
    for (let i = 0; i < 4; i++) {
      const patch = new Mesh(
        new TorusGeometry(1.2, 0.43, 8, 6, TAU / 8),
        new MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 })
      );
      patch.rotation.x = Math.PI / 2;
      patch.rotation.z = (i / 4) * TAU;
      g.add(patch);
    }
  }
  g.rotation.y = rnd() * TAU;
  return g;
}

function makeJetMesh() {
  const g = new Group();
  const pad = new Mesh(
    new PlaneGeometry(2.2, 3.2),
    new MeshBasicMaterial({ color: 0x4dfff0, transparent: true, opacity: 0.5, side: DoubleSide, depthWrite: false })
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.05;
  g.add(pad);
  for (let i = 0; i < 2; i++) {
    const arrow = new Mesh(
      new ConeGeometry(0.62, 1.0, 3),
      new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false })
    );
    arrow.rotation.x = Math.PI / 2;
    arrow.position.set(0, 0.14, -0.8 + i * 1.6);
    g.add(arrow);
  }
  return g;
}

/** Lay coins in weaving arcs, plus floaties to dodge and boost pads to hit. */
function populate(course, seed, opts = {}) {
  const rnd = mulberry32(seed * 104729 + 7);
  const obGap = opts.obGap || 26, obJitter = opts.obJitter || 32;
  const g = new Group();
  coins = []; obstacles = []; jets = [];
  const f = newFrame(), v = new Vector3();
  const END = course.length - 26;

  let s = 34;
  while (s < END) {
    const count = 5 + Math.floor(rnd() * 5);
    const gap = 3.4 + rnd() * 1.6;
    const start = (rnd() - 0.5) * 1.5;
    const swing = (rnd() - 0.5) * 2.2;
    for (let i = 0; i < count && s < END; i++, s += gap) {
      const th = clamp(start + swing * Math.sin((i / Math.max(1, count - 1)) * Math.PI), -1.5, 1.5);
      const mesh = makeCoinMesh();
      frameAt(course, s, f);
      chutePoint(f, th, RIDE_R, v);
      mesh.position.copy(v);
      mesh.lookAt(v.clone().add(f.fwd));
      g.add(mesh);
      coins.push({ s, theta: th, mesh, taken: false, spin: rnd() * TAU });
    }
    s += 16 + rnd() * 26;
  }

  // Obstacles: never in the first stretch, never right at the lip.
  s = 78;
  while (s < END - 20) {
    const type = OB_TYPES[Math.floor(rnd() * OB_TYPES.length)];
    const theta = (rnd() - 0.5) * 2.0;
    const mesh = makeObstacleMesh(type, rnd);
    frameAt(course, s, f);
    chutePoint(f, theta, RIDE_R, v);
    mesh.position.copy(v);
    mesh.userData.bob = rnd() * TAU;
    mesh.userData.base = v.clone();
    g.add(mesh);
    obstacles.push({ s, theta, type, mesh, half: type === 'duck' ? 0.42 : 0.52, hidden: 0 });
    s += obGap + rnd() * obJitter;
  }

  // The gold launch ramp at the very end, aimed at the pool.
  {
    const mesh = new Group();
    const plate = new Mesh(
      new PlaneGeometry(3.4, 15),
      new MeshBasicMaterial({ color: 0xffb300, transparent: true, opacity: 0.95, side: DoubleSide, depthWrite: false })
    );
    plate.rotation.x = -Math.PI / 2;
    plate.position.y = 0.06;
    mesh.add(plate);
    for (let i = 0; i < 5; i++) {
      const chev = new Mesh(
        new ConeGeometry(1.1, 1.7, 3),
        new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false })
      );
      chev.rotation.x = Math.PI / 2;
      chev.position.set(0, 0.16, -6 + i * 3);
      mesh.add(chev);
    }
    megaRamp = { s: course.length - 15, mesh, used: false };
    frameAt(course, megaRamp.s + 6, f);
    chutePoint(f, 0, TROUGH_R - 0.08, v);
    mesh.position.copy(v);
    mesh.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(f.right, f.up, f.fwd));
    g.add(mesh);
  }

  // Small speed boosts in the bottom of the chute.
  s = 60;
  while (s < END - 20) {
    const mesh = makeJetMesh();
    frameAt(course, s, f);
    chutePoint(f, 0, TROUGH_R - 0.1, v);
    mesh.position.copy(v);
    mesh.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(f.right, f.up, f.fwd));
    g.add(mesh);
    jets.push({ s, mesh, used: false });
    s += 55 + rnd() * 40;
  }

  coins.sort((a, b) => a.s - b.s);
  obstacles.sort((a, b) => a.s - b.s);
  jets.sort((a, b) => a.s - b.s);
  return g;
}

/* --------------------------------------------------------------- rider -- */

/** Builds the rider: the equipped floaty plus the equipped skin sitting in it. */
function buildRider(skin, floaty) {
  const g = new Group();
  const ringMat = new MeshStandardMaterial({ color: floaty.colour, roughness: 0.5 });
  const tube = new Mesh(new TorusGeometry(1.15, 0.42, 12, 24), ringMat);
  tube.rotation.x = -Math.PI / 2;
  tube.castShadow = true;
  g.add(tube);

  const white = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
  const black = new MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.6 });
  const orange = new MeshStandardMaterial({ color: 0xff8a1e, roughness: 0.5 });

  if (!floaty.animal) {
    for (let i = 0; i < 4; i++) {
      const stripe = new Mesh(new TorusGeometry(1.15, 0.43, 8, 5, TAU / 10), new MeshStandardMaterial({ color: 0xff5f6d, roughness: 0.5 }));
      stripe.rotation.x = -Math.PI / 2;
      stripe.rotation.z = (i / 4) * TAU;
      g.add(stripe);
    }
  } else if (floaty.animal === 'duck') {
    const head = new Mesh(new SphereGeometry(0.62, 14, 10), ringMat);
    head.position.set(0, 0.55, 1.5);
    head.castShadow = true;
    const beak = new Mesh(new ConeGeometry(0.24, 0.55, 8), orange);
    beak.position.set(0, 0.48, 2.05);
    beak.rotation.x = Math.PI / 2;
    const tail = new Mesh(new ConeGeometry(0.45, 0.9, 6), ringMat);
    tail.position.set(0, 0.35, -1.5);
    tail.rotation.x = -1.2;
    g.add(head, beak, tail);
    for (const x of [-0.24, 0.24]) {
      const eye = new Mesh(new SphereGeometry(0.09, 8, 6), black);
      eye.position.set(x, 0.72, 1.95);
      g.add(eye);
    }
  } else if (floaty.animal === 'flamingo') {
    for (let i = 0; i < 5; i++) {
      const seg = new Mesh(new CylinderGeometry(0.17, 0.19, 0.45, 8), ringMat);
      seg.position.set(0, 0.3 + i * 0.42, 1.3 + Math.sin(i * 0.5) * 0.25);
      seg.rotation.x = Math.sin(i * 0.5) * 0.3;
      g.add(seg);
    }
    const head = new Mesh(new SphereGeometry(0.34, 12, 10), ringMat);
    head.position.set(0, 2.42, 1.5);
    head.castShadow = true;
    const beak = new Mesh(new ConeGeometry(0.16, 0.6, 8), black);
    beak.position.set(0, 2.3, 1.95);
    beak.rotation.x = 1.9;
    const tail = new Mesh(new ConeGeometry(0.4, 0.8, 5), ringMat);
    tail.position.set(0, 0.5, -1.5);
    tail.rotation.x = -1.4;
    g.add(head, beak, tail);
    for (const x of [-0.14, 0.14]) {
      const eye = new Mesh(new SphereGeometry(0.06, 8, 6), black);
      eye.position.set(x, 2.5, 1.72);
      g.add(eye);
    }
  } else if (floaty.animal === 'turtle') {
    const shell = new Mesh(new SphereGeometry(1.0, 16, 12, 0, TAU, 0, Math.PI / 2), new MeshStandardMaterial({ color: 0x2f8f5b, roughness: 0.6 }));
    shell.position.y = 0.28;
    shell.scale.set(1, 0.6, 1);
    shell.castShadow = true;
    const head = new Mesh(new SphereGeometry(0.42, 12, 10), ringMat);
    head.position.set(0, 0.35, 1.45);
    g.add(shell, head);
    for (const [x, z] of [[-1.1, 0.8], [1.1, 0.8], [-1.05, -0.85], [1.05, -0.85]]) {
      const fin = new Mesh(new SphereGeometry(0.4, 10, 8), ringMat);
      fin.scale.set(1, 0.35, 0.6);
      fin.position.set(x, 0.15, z);
      g.add(fin);
    }
    for (const x of [-0.16, 0.16]) {
      const eye = new Mesh(new SphereGeometry(0.07, 8, 6), black);
      eye.position.set(x, 0.45, 1.78);
      g.add(eye);
    }
  } else if (floaty.animal === 'unicorn') {
    const head = new Mesh(new SphereGeometry(0.58, 14, 10), ringMat);
    head.position.set(0, 0.75, 1.45);
    head.scale.set(1, 1, 1.25);
    head.castShadow = true;
    const horn = new Mesh(new ConeGeometry(0.16, 0.85, 8), new MeshStandardMaterial({ color: 0xffd23f, metalness: 0.7, roughness: 0.25 }));
    horn.position.set(0, 1.45, 1.35);
    horn.rotation.x = -0.25;
    g.add(head, horn);
    const rainbow = [0xff5f6d, 0xffa53f, 0xffd23f, 0x5ef0c5, 0x6fb7ff, 0xc07fff];
    rainbow.forEach((c, i) => {
      const mane = new Mesh(new BoxGeometry(0.5, 0.22, 0.3), new MeshStandardMaterial({ color: c, roughness: 0.6 }));
      mane.position.set(0, 1.15 - i * 0.16, 0.95 - i * 0.14);
      g.add(mane);
      const tail = new Mesh(new BoxGeometry(0.42, 0.2, 0.28), new MeshStandardMaterial({ color: c, roughness: 0.6 }));
      tail.position.set(0, 0.8 - i * 0.14, -1.45);
      g.add(tail);
    });
    for (const x of [-0.22, 0.22]) {
      const eye = new Mesh(new SphereGeometry(0.08, 8, 6), black);
      eye.position.set(x, 0.86, 1.9);
      g.add(eye);
    }
  }

  /* ---- the kid ---- */
  const body = new Group();
  body.position.y = 0.25;
  const skinMat = new MeshStandardMaterial({ color: skin.gear === 'robot' ? 0xb9c4cc : 0xf6c99a, roughness: 0.8 });
  const suitMat = new MeshStandardMaterial({
    color: skin.suit, roughness: skin.gear === 'robot' ? 0.3 : 0.7,
    metalness: skin.gear === 'robot' ? 0.7 : 0,
  });

  const torso = new Mesh(new CapsuleGeometry(0.34, 0.42, 6, 12), suitMat);
  torso.position.y = 0.5; torso.castShadow = true;
  body.add(torso);

  const head = skin.gear === 'robot'
    ? new Mesh(new BoxGeometry(0.62, 0.6, 0.58), skinMat)
    : new Mesh(new SphereGeometry(0.36, 16, 12), skinMat);
  head.position.y = 1.16; head.castShadow = true;
  body.add(head);

  if (skin.gear !== 'robot') {
    const hair = new Mesh(new SphereGeometry(0.375, 16, 12, 0, TAU, 0, Math.PI / 2), new MeshStandardMaterial({ color: skin.hair, roughness: 0.9 }));
    hair.position.y = 1.18;
    body.add(hair);
  }

  const eyeMat = new MeshStandardMaterial({
    color: skin.gear === 'robot' ? 0x5ef0c5 : 0x20303a,
    emissive: skin.gear === 'robot' ? 0x2fbf9a : 0x000000,
  });
  for (const x of [-0.14, 0.14]) {
    const eye = new Mesh(new SphereGeometry(0.06, 8, 6), eyeMat);
    eye.position.set(x, 1.2, skin.gear === 'robot' ? 0.3 : 0.31);
    body.add(eye);
  }

  const armL = new Mesh(new CapsuleGeometry(0.11, 0.6, 4, 8), skinMat);
  armL.position.set(-0.44, 0.78, 0); armL.rotation.z = 0.85; armL.castShadow = true;
  const armR = armL.clone();
  armR.position.x = 0.44; armR.rotation.z = -0.85;
  const legL = new Mesh(new CapsuleGeometry(0.13, 0.55, 4, 8), skinMat);
  legL.position.set(-0.2, 0.1, 0.7); legL.rotation.x = 1.35;
  const legR = legL.clone();
  legR.position.x = 0.2;
  body.add(armL, armR, legL, legR);

  if (skin.gear === 'scuba') {
    const mask = new Mesh(new BoxGeometry(0.6, 0.24, 0.12), new MeshStandardMaterial({ color: 0x1b6ea8, roughness: 0.2, metalness: 0.3 }));
    mask.position.set(0, 1.22, 0.3);
    const tank = new Mesh(new CylinderGeometry(0.16, 0.16, 0.75, 10), new MeshStandardMaterial({ color: 0xffd23f, metalness: 0.6, roughness: 0.3 }));
    tank.position.set(0, 0.62, -0.42);
    const snorkel = new Mesh(new CylinderGeometry(0.05, 0.05, 0.6, 6), orange);
    snorkel.position.set(0.3, 1.3, 0.05);
    body.add(mask, tank, snorkel);
  } else if (skin.gear === 'pirate') {
    const brim = new Mesh(new CylinderGeometry(0.58, 0.58, 0.07, 14), black);
    brim.position.y = 1.46;
    const crown = new Mesh(new CylinderGeometry(0.3, 0.34, 0.32, 12), black);
    crown.position.y = 1.62;
    const skull = new Mesh(new SphereGeometry(0.09, 8, 6), white);
    skull.position.set(0, 1.62, 0.34);
    const patch = new Mesh(new BoxGeometry(0.16, 0.12, 0.06), black);
    patch.position.set(-0.14, 1.21, 0.31);
    body.add(brim, crown, skull, patch);
  } else if (skin.gear === 'hero') {
    const cape = new Mesh(new PlaneGeometry(0.9, 1.2), new MeshStandardMaterial({ color: 0x1f3fa8, roughness: 0.7, side: DoubleSide }));
    cape.position.set(0, 0.55, -0.34);
    cape.rotation.x = 0.25;
    const mask = new Mesh(new BoxGeometry(0.62, 0.18, 0.1), new MeshStandardMaterial({ color: 0x1f3fa8, roughness: 0.6 }));
    mask.position.set(0, 1.25, 0.3);
    body.add(cape, mask);
    body.userData.cape = cape;
  } else if (skin.gear === 'robot') {
    const ant = new Mesh(new CylinderGeometry(0.03, 0.03, 0.34, 6), black);
    ant.position.set(0, 1.62, 0);
    const bulb = new Mesh(new SphereGeometry(0.1, 8, 6), new MeshStandardMaterial({ color: 0xff5f6d, emissive: 0xaa2222 }));
    bulb.position.set(0, 1.8, 0);
    body.add(ant, bulb);
  }

  g.add(body);
  g.userData.body = body;
  return g;
}

/* ------------------------------------------------------------ particles -- */

class Particles {
  constructor(max, size, opacity = 0.95) {
    this.max = max;
    this.n = 0;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(new Float32Array(max * 3), 3));
    g.setAttribute('color', new Float32BufferAttribute(new Float32Array(max * 3), 3));
    g.setDrawRange(0, 0);
    this.points = new Points(g, new PointsMaterial({
      size, map: TEX.spark, vertexColors: true, transparent: true,
      opacity, depthWrite: false, blending: AdditiveBlending, sizeAttenuation: true,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(p, v, life, colour) {
    const i = this.n < this.max ? this.n++ : Math.floor(Math.random() * this.max);
    const k = i * 3;
    this.pos[k] = p.x; this.pos[k + 1] = p.y; this.pos[k + 2] = p.z;
    this.vel[k] = v.x; this.vel[k + 1] = v.y; this.vel[k + 2] = v.z;
    this.col[k] = colour.r; this.col[k + 1] = colour.g; this.col[k + 2] = colour.b;
    this.life[i] = life; this.maxLife[i] = life;
  }

  update(dt) {
    const gPos = this.points.geometry.attributes.position.array;
    const gCol = this.points.geometry.attributes.color.array;
    for (let i = 0; i < this.n; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {                      // swap-remove
        const last = --this.n;
        if (i !== last) {
          for (let c = 0; c < 3; c++) {
            this.pos[i * 3 + c] = this.pos[last * 3 + c];
            this.vel[i * 3 + c] = this.vel[last * 3 + c];
            this.col[i * 3 + c] = this.col[last * 3 + c];
          }
          this.life[i] = this.life[last];
          this.maxLife[i] = this.maxLife[last];
        }
        i--;
        continue;
      }
      const k = i * 3;
      this.vel[k + 1] -= 16 * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      const fade = this.life[i] / this.maxLife[i];
      gPos[k] = this.pos[k]; gPos[k + 1] = this.pos[k + 1]; gPos[k + 2] = this.pos[k + 2];
      gCol[k] = this.col[k] * fade;
      gCol[k + 1] = this.col[k + 1] * fade;
      gCol[k + 2] = this.col[k + 2] * fade;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.setDrawRange(0, this.n);
  }
}

const spray = new Particles(700, 0.5, 0.75);
const splash = new Particles(1000, 1.5);
spray.points.renderOrder = 8;
splash.points.renderOrder = 8;
const SPRAY_COL = new Color(0xbfeeff);
const SPLASH_COL = new Color(0xdff6ff);
const GOLD = new Color(0xffd766);
const DUST = new Color(0xe8dcc0);

/* -------------------------------------------------------------- player -- */

const player = {
  group: null,
  s: 0, v: 0, theta: 0, thetaVel: 0,
  vel: new Vector3(), spin: 0, spinRate: 0, flipAngle: 0,
  hitCooldown: 0, wallTime: 0, topSpeed: 0, coins: 0, combo: 0, comboTimer: 0,
  bonus: 0, airTime: 0, airFromS: 0, airFromY: 0, airDist: 0, guideY: 0, airStart: new Vector3(), inPool: false, distance: 0,
  primed: 0,   // jump pressed near the lip: charges the mega launch
  time: 0, finishTime: 0,
};

/** Which mode we are playing: a one-off free ride, or a numbered level race. */
const run = { kind: 'free', level: 1, config: FREE_CONFIG, won: false };

function refreshRider() {
  if (player.group) { scene.remove(player.group); disposeGroup(player.group); }
  player.group = buildRider(skinDef(), floatyDef());
  scene.add(player.group);
}
refreshRider();

/* -------------------------------------------------------------- the game -- */

const state = {
  mode: 'title',        // title | countdown | ride | air | flight | splash | crash | result
  t: 0, shake: 0, slowmo: 1, finalTotal: 0,
  camPos: new Vector3(), camLook: new Vector3(), fov: 64,
};

const input = { left: false, right: false, tuck: false, jump: false };
let coinIdx = 0, obIdx = 0, jetIdx = 0;

function generateWorld(seed, opts = FREE_CONFIG) {
  courseSeed = seed;
  run.config = opts;
  disposeGroup(world);
  floaties.length = 0;

  course = buildCourse(seed, opts);
  endFrame = frameAt(course, course.length, newFrame());

  samples = [];
  const f = newFrame();
  for (let s = 0; s <= course.length; s += SAMPLE_STEP) {
    frameAt(course, s, f);
    samples.push(f.pos.clone());
  }

  flowMesh = buildFlow(course);
  world.add(
    buildChute(course), flowMesh, buildRails(course), buildSupports(course),
    populate(course, seed, opts), buildScenery(course, seed)
  );
  resetRun();
  placeIdleCamera(0);
}

function resetRun() {
  player.s = 1.5; player.v = 4; player.theta = 0; player.thetaVel = 0;
  player.vel.set(0, 0, 0); player.spin = 0; player.spinRate = 0; player.flipAngle = 0;
  player.hitCooldown = 0; player.wallTime = 0; player.topSpeed = 0; player.coins = 0;
  player.combo = 0; player.comboTimer = 0; player.bonus = 0; player.airTime = 0;
  player.inPool = false; player.distance = 0; player.primed = 0;
  player.time = 0; player.finishTime = 0;
  player.group.visible = true;
  resetRival();
  coinIdx = obIdx = jetIdx = 0;
  coins.forEach((c) => { c.taken = false; c.mesh.visible = true; });
  jets.forEach((j) => { j.used = false; });
  if (megaRamp) { megaRamp.used = false; megaRamp.mesh.visible = true; }
  obstacles.forEach((o) => { o.hidden = 0; o.mesh.visible = true; });
  placeOnSlide(1 / 60);
}

/** Snap the rider into the chute at the current s / theta. */
function placeOnSlide(dt) {
  frameAt(course, player.s, pf);
  chutePoint(pf, player.theta, RIDE_R, _v1);
  player.group.position.copy(_v1);
  chuteNormal(pf, player.theta, _v2);
  _v3.crossVectors(_v2, pf.fwd).normalize().negate();
  _m.makeBasis(_v3, _v2, pf.fwd);
  player.group.quaternion.setFromRotationMatrix(_m);
  const body = player.group.userData.body;
  const lean = clamp(player.thetaVel * 0.12 + (input.right ? -0.25 : input.left ? 0.25 : 0), -0.5, 0.5);
  body.rotation.z = damp(body.rotation.z, lean, 8, dt);
  body.rotation.x = damp(body.rotation.x, input.tuck ? 0.55 : 0, 8, dt);
}

/* ------------------------------------------------------------------- UI -- */

const ui = {
  hud: $('hud'), title: $('title'), result: $('result'), shop: $('shop'), gift: $('gift'),
  levels: $('levels'),
  coinCount: $('coinCount'), scoreCount: $('scoreCount'),
  speedFill: $('speedFill'), progFill: $('progFill'), popups: $('popups'),
  countdown: $('countdown'), flash: $('flash'),
};

function popup(text, colour = '#ffffff') {
  const d = document.createElement('div');
  d.className = 'pop';
  d.textContent = text;
  d.style.color = colour;
  d.style.left = `${42 + Math.random() * 16}%`;
  ui.popups.appendChild(d);
  setTimeout(() => d.remove(), 1200);
}

function flash(alpha = 0.7) {
  ui.flash.style.transition = 'none';
  ui.flash.style.opacity = String(alpha);
  requestAnimationFrame(() => {
    ui.flash.style.transition = 'opacity .45s ease-out';
    ui.flash.style.opacity = '0';
  });
}

const liveScore = () => player.coins * 100 + Math.round(player.topSpeed * 20) + player.bonus;
const maxSpeedUI = () => 60 + save.speed * 4;

function refreshWallet() {
  $('walletTitle').textContent = String(save.coins);
  $('walletShop').textContent = String(save.coins);
  const b = save.best ? `🏆 Best splash: ${save.best}` : '';
  $('best').textContent = b;
  $('best2').textContent = b;
}

/* --------------------------------------------------------------- flow -- */

function startRide() {
  Sfx.init(); Sfx.resume();
  resetRun();
  ui.title.classList.add('hidden');
  ui.result.classList.add('hidden');
  ui.shop.classList.add('hidden');
  ui.gift.classList.add('hidden');
  ui.levels.classList.add('hidden');
  const racing = run.kind === 'level';
  $('raceChip').classList.toggle('hidden', !racing);
  $('gapChip').classList.toggle('hidden', !racing);
  $('rivalMark').style.display = racing ? 'block' : 'none';
  ui.hud.classList.add('on');
  state.mode = 'countdown';
  state.t = 0;
  state.slowmo = 1;
}

/** Hop out of the chute — either on purpose, or thrown over the rim. */
function jumpOff(power, lateralScale = 1) {
  frameAt(course, player.s, pf);
  chutePoint(pf, player.theta, RIDE_R, _v1);
  player.group.position.copy(_v1);
  player.vel.copy(pf.fwd).multiplyScalar(player.v);
  swayDir(pf, player.theta, _v2);
  player.vel.addScaledVector(_v2, player.thetaVel * TROUGH_R * lateralScale);
  player.vel.y = Math.max(player.vel.y, -2);           // don't fight the descent
  chuteNormal(pf, player.theta, _v3);
  _v3.multiplyScalar(0.45).addScaledVector(WORLD_UP, 0.85).normalize();
  player.vel.addScaledVector(_v3, power);
  state.mode = 'air';
  state.t = 0;
  player.airTime = 0;
  player.airFromS = player.s;
  player.airFromY = player.group.position.y;
  player.guideY = player.group.position.y;
  player.airDist = 0;
  player.spinRate = 0;
  player.flipAngle = 0;
  Sfx.jump();
  Sfx.setRush(0.1);
}

/**
 * While airborne, look for the chute underneath us. Returns the landing
 * {s, theta} when the rider touches the surface again, else null.
 */
function findChuteLanding(p, vel) {
  let best = -1, bestD = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const d = p.distanceToSquared(samples[i]);
    if (d < bestD) { bestD = d; best = i; }
  }
  if (best < 0 || bestD > 81) return null;          // more than 9 units away

  // refine around the closest sample
  let bs = best * SAMPLE_STEP, bd = bestD;
  for (let s = Math.max(0, bs - SAMPLE_STEP); s <= Math.min(course.length, bs + SAMPLE_STEP); s += 0.3) {
    frameAt(course, s, hf);
    const d = p.distanceToSquared(hf.pos);
    if (d < bd) { bd = d; bs = s; }
  }
  frameAt(course, bs, hf);

  _centre.copy(hf.pos).addScaledVector(hf.up, TROUGH_R);
  _rel.copy(p).sub(_centre);
  const radial = _rel.length();
  if (radial < 1e-4) return null;
  const theta = Math.atan2(_rel.dot(hf.right), -_rel.dot(hf.up));
  if (Math.abs(theta) > RIM) return null;                    // still above the open top
  if (radial < RIDE_R - 0.6 || radial > TROUGH_R + 1.1) return null;
  if (p.y < hf.pos.y - 0.4) return null;                     // passing underneath the flume
  if (_rel.dot(vel) <= 0) return null;                       // moving away from the surface
  return { s: bs, theta: clamp(theta, -(RIM - 0.15), RIM - 0.15), frame: hf, radial };
}

function landOnSlide(hit) {
  const bonus = 80 + Math.round(player.airTime * 160);
  const skipped = hit.s - player.airFromS;
  player.bonus += bonus;
  player.s = hit.s;
  player.theta = hit.theta;
  player.v = Math.max(8, player.vel.dot(hit.frame.fwd));
  swayDir(hit.frame, hit.theta, _v2);
  player.thetaVel = clamp(player.vel.dot(_v2) / TROUGH_R, -3.5, 3.5);
  state.mode = 'ride';
  state.shake = 0.35;
  Sfx.land();
  Sfx.startRush();
  popup(skipped > 25 ? `SHORTCUT! +${bonus}` : `NICE AIR! +${bonus}`, '#9beeff');
  const p = player.group.position;
  for (let i = 0; i < 30; i++) {
    _v3.set((Math.random() - 0.5) * 10, 2 + Math.random() * 7, (Math.random() - 0.5) * 10);
    splash.emit(p, _v3, 0.45, SPRAY_COL);
  }
  placeOnSlide(1 / 60);
}

function crash() {
  state.mode = 'crash';
  state.t = 0;
  state.slowmo = 0.4;
  state.shake = 0.8;
  Sfx.stopRush();
  Sfx.crash();
  popup(run.kind === 'level' ? 'SPLAT! Restarting the race…' : 'SPLAT! Back to the top…', '#ff8a8a');
  const p = player.group.position;
  for (let i = 0; i < 70; i++) {
    const a = Math.random() * TAU;
    _v3.set(Math.cos(a) * (2 + Math.random() * 8), 2 + Math.random() * 8, Math.sin(a) * (2 + Math.random() * 8));
    splash.emit(p, _v3, 0.7, DUST);
  }
}

/** The end of the slide: the rider is launched at the pool. */
function launch() {
  state.mode = 'flight';
  player.finishTime = player.time;
  if (run.kind === 'level') {
    run.won = !rival.finished;
    popup(run.won ? '🏁 FIRST PLACE!' : '🏁 Second place', run.won ? '#7dffb4' : '#ffffff');
  }
  player.airStart.copy(player.group.position);
  frameAt(course, course.length, pf);
  const charged = player.primed > 0;
  player.vel.copy(pf.fwd).multiplyScalar(Math.min(player.v, 45));
  player.vel.y += charged ? 13 : 4;
  player.spinRate = 0;
  player.flipAngle = 0;
  Sfx.stopRush();
  if (charged) {
    player.bonus += 300;
    flash(0.3);
    Sfx.tone(400, 0.7, 'square', 0.16, 1800);
    popup('PERFECT LAUNCH! +300', '#ffe066');
  } else {
    Sfx.tone(600, 0.5, 'triangle', 0.16, 1400);
    popup('WHEEEE!', '#ffe066');
  }
}

const poolDisturb = [];
function poolImpulse(worldPos, power) {
  if (!poolWater) return;
  const local = poolWater.worldToLocal(worldPos.clone());
  poolDisturb.push({ x: local.x, z: local.z, t: 0, power });
  if (poolDisturb.length > 6) poolDisturb.shift();
}

function doSplash() {
  const p = player.group.position;
  const power = clamp(player.vel.length() / 40, 0.35, 1.4);

  _v1.copy(p).sub(poolCentre);
  const flat = _v2.copy(endFrame.fwd); flat.y = 0; flat.normalize();
  const along = _v1.x * flat.x + _v1.z * flat.z;
  const across = _v1.x * flat.z - _v1.z * flat.x;
  player.inPool = Math.abs(along) < poolHalf.z - 1 && Math.abs(across) < poolHalf.x - 1;
  const bull = Math.hypot(along, across);

  player.distance = player.airStart.distanceTo(p);
  const flips = Math.floor(Math.abs(player.flipAngle) / TAU);

  if (player.inPool) {
    for (let i = 0; i < 280; i++) {
      const a = Math.random() * TAU, r = Math.random();
      _v3.set(Math.cos(a) * r * 9 * power, 7 + Math.random() * 20 * power, Math.sin(a) * r * 9 * power);
      _v4.set(p.x + Math.cos(a) * r * 2, WATER_Y + 0.9, p.z + Math.sin(a) * r * 2);
      splash.emit(_v4, _v3, 0.7 + Math.random() * 1.1, SPLASH_COL);
    }
    Sfx.splash(power);
    poolImpulse(p, power);
    flash(0.35);
    if (bull < 6) { player.bonus += 500; popup('🎯 BULLSEYE! +500', '#ffe066'); }
  } else {
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * TAU;
      _v3.set(Math.cos(a) * 5, 4 + Math.random() * 7, Math.sin(a) * 5);
      splash.emit(p, _v3, 0.6, DUST);
    }
    Sfx.thud();
  }

  // Frame the whole pool immediately — drifting in from the flight camera
  // leaves us skimming the surface for the best part of a second.
  _away.copy(p).sub(poolCentre); _away.y = 0;
  if (_away.lengthSq() < 1e-4) _away.copy(endFrame.fwd).setY(0);
  _away.normalize();
  state.camPos.copy(p).setY(WATER_Y).addScaledVector(WORLD_UP, 20).addScaledVector(_away, 34);
  state.camLook.copy(p).setY(WATER_Y + 1.5);
  camera.up.set(0, 1, 0);

  state.mode = 'splash';
  state.t = 0;
  state.slowmo = 0.35;
  state.shake = player.inPool ? 0.9 : 0.5;
  player.group.visible = false;
  Sfx.stopRush();
  finishScore(flips);
}

function finishScore(flips) {
  const distScore = Math.round(player.distance * 25);
  const speedScore = Math.round(player.topSpeed * 20);
  const coinScore = player.coins * 100;
  const flipScore = flips * 300;
  let total = coinScore + speedScore + distScore + flipScore + player.bonus;
  if (!player.inPool) total = Math.round(total * 0.4);

  $('rCoins').textContent = `${player.coins}  (+${coinScore})`;
  $('rSpeed').textContent = `${Math.round(player.topSpeed * 2.2)} km/h  (+${speedScore})`;
  $('rDist').textContent = `${player.distance.toFixed(1)} m  (+${distScore})`;
  $('rFlips').textContent = `${flips}  (+${flipScore})`;
  $('rBonus').textContent = `+${player.bonus}`;
  $('finalScore').textContent = String(total);

  const tags = [];
  tags.push(player.inPool ? '🌊 In the pool!' : '😵 Missed the pool (x0.4)');
  if (coins.length && player.coins >= coins.length) tags.push('💯 Every coin!');
  if (player.bonus >= 500) tags.push('🎯 Trick master');
  if (flips >= 2) tags.push('🤸 Spin master');
  if (player.topSpeed > 42) tags.push('⚡ Speed demon');
  $('tags').innerHTML = tags.map((t) => `<span class="tag">${t}</span>`).join('');

  let rank = 'LITTLE SPLASH';
  if (total > 1200) rank = 'NICE SPLASH!';
  if (total > 2200) rank = 'BIG SPLASH!';
  if (total > 3400) rank = 'HUGE SPLASH!';
  if (total > 4800) rank = 'CANNONBALL LEGEND!';
  if (!player.inPool) rank = 'OUCH — DRY LANDING';
  $('rankText').textContent = rank;

  const racing = run.kind === 'level';
  $('raceResult').classList.toggle('hidden', !racing);
  $('freeButtons').classList.toggle('hidden', racing);
  $('levelButtons').classList.toggle('hidden', !racing);
  if (racing) gradeLevel();

  // Coins picked up on the slide go into the wallet.
  save.coins += player.coins;
  if (total > save.best) save.best = total;
  writeSave();
  refreshWallet();
  $('earned').textContent = player.coins ? `🪙 +${player.coins} coins banked (${save.coins} total)` : '';
  state.finalTotal = total;
}

function showResult() {
  state.mode = 'result';
  ui.hud.classList.remove('on');
  ui.result.classList.remove('hidden');
  if (player.inPool && state.finalTotal > 2200) Sfx.fanfare();
}

/* ---------------------------------------------------------------- update -- */

function updateRide(dt) {
  frameAt(course, player.s, pf);

  // ---- forward speed
  const slope = -pf.fwd.y;
  const drag = (input.tuck ? TUCK_DRAG : DRAG) * dragMul();
  let acc = GRAV * slope + PUSH - drag * player.v * player.v - RUB + pushBonus();
  if (input.tuck) acc += 1.5;
  player.v = Math.max(3, player.v + acc * dt);
  player.topSpeed = Math.max(player.topSpeed, player.v);

  // ---- sideways motion inside the chute
  swayDir(pf, player.theta, _v1);
  const gravTerm = -GRAV * _v1.y;

  const ds = 1.2;
  frameAt(course, Math.min(player.s + ds, course.length), tf);
  _v2.copy(tf.fwd).sub(pf.fwd).divideScalar(ds);                // dT/ds
  const cent = -player.v * player.v * _v2.dot(_v1);             // centrifugal push

  let steer = 0;
  if (input.left) steer -= 1;
  if (input.right) steer += 1;

  player.thetaVel += ((gravTerm + cent) / TROUGH_R + steer * STEER_ACC - SWAY_DAMP * player.thetaVel) * dt;
  player.theta += player.thetaVel * dt;

  // At the rim you either fly out (if you're really moving) or scrub along it.
  if (Math.abs(player.theta) > RIM - 0.1) {
    const outward = Math.sign(player.theta) === Math.sign(player.thetaVel);
    if (outward && Math.abs(player.thetaVel) > 2.0) {
      player.theta = Math.sign(player.theta) * (RIM - 0.1);
      jumpOff(4.5, 0.55);
      popup('OVER THE RAIL — get back on!', '#ffd766');
      Sfx.tone(700, 0.25, 'square', 0.12, 300);
      return;
    }
    player.theta = Math.sign(player.theta) * (RIM - 0.1);
    if (outward) {
      player.thetaVel *= -0.32;
      player.v *= 0.985;
      const p = player.group.position;
      for (let i = 0; i < 4; i++) {
        _v3.set((Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 6);
        spray.emit(p, _v3, 0.4, SPRAY_COL);
      }
    }
  }

  // Riding high on the wall is worth points.
  if (Math.abs(player.theta) > 1.25) {
    player.wallTime += dt;
    if (player.wallTime > 0.9) {
      player.wallTime = 0;
      player.bonus += 60;
      popup('WALL RIDE +60', '#9beeff');
      Sfx.tone(880, 0.12, 'triangle', 0.12);
    }
  } else {
    player.wallTime = Math.max(0, player.wallTime - dt * 0.5);
  }

  // Near the lip, JUMP charges the launch instead of throwing you off the side.
  player.primed = Math.max(0, player.primed - dt);
  if (input.jump) {
    input.jump = false;
    if (player.s > course.length - 45) {
      player.primed = 2.2;
      Sfx.jump();
      popup('CHARGED!', '#ffe066');
    } else {
      jumpOff(JUMP_V + (input.tuck ? JUMP_TUCK : 0));
      return;
    }
  }

  // ---- advance
  player.s += player.v * dt;
  player.time += dt;
  player.hitCooldown = Math.max(0, player.hitCooldown - dt);
  player.comboTimer = Math.max(0, player.comboTimer - dt);
  if (player.comboTimer === 0) player.combo = 0;

  collect();

  if (player.s >= course.length) {
    player.s = course.length;
    placeOnSlide(dt);
    launch();
    return;
  }
  placeOnSlide(dt);

  // ---- spray behind the tube
  const p = player.group.position;
  const rate = clamp(player.v / 11, 1, 5);
  _v4.copy(p).addScaledVector(pf.fwd, -1.5).addScaledVector(pf.up, -0.2);
  for (let i = 0; i < rate; i++) {
    _v3.copy(pf.fwd).multiplyScalar(-player.v * 0.22)
      .add(_v2.set((Math.random() - 0.5) * 3.5, 1 + Math.random() * 3, (Math.random() - 0.5) * 3.5));
    spray.emit(_v4, _v3, 0.3 + Math.random() * 0.3, SPRAY_COL);
  }
  Sfx.setRush(clamp(player.v / 45, 0.05, 1));
}

function collect() {
  while (coinIdx < coins.length && coins[coinIdx].s < player.s - 3) coinIdx++;
  for (let i = coinIdx; i < coins.length && coins[i].s < player.s + 3; i++) {
    const c = coins[i];
    if (c.taken) continue;
    if (Math.abs(c.s - player.s) < 1.8 && Math.abs(c.theta - player.theta) < 0.5) {
      c.taken = true;
      c.mesh.visible = false;
      player.coins++;
      player.combo++;
      player.comboTimer = 2;
      Sfx.coin(player.combo);
      for (let k = 0; k < 10; k++) {
        _v3.set((Math.random() - 0.5) * 6, 2 + Math.random() * 5, (Math.random() - 0.5) * 6);
        spray.emit(c.mesh.position, _v3, 0.4, GOLD);
      }
      if (player.combo % 5 === 0) {
        player.bonus += 150;
        popup(`COMBO x${player.combo}! +150`, '#ffd766');
      }
    }
  }

  while (obIdx < obstacles.length && obstacles[obIdx].s < player.s - 4) obIdx++;
  for (let i = obIdx; i < obstacles.length && obstacles[i].s < player.s + 4; i++) {
    const o = obstacles[i];
    if (player.hitCooldown > 0) break;
    if (o.hidden > 0) continue;
    if (Math.abs(o.s - player.s) < 1.6 && Math.abs(o.theta - player.theta) < o.half + 0.35) {
      player.hitCooldown = 0.9;
      player.v = Math.max(12, player.v * (o.type === 'duck' ? 0.85 : 0.75));
      player.thetaVel += (player.theta >= o.theta ? 1 : -1) * 3.2;
      player.combo = 0;
      state.shake = 0.6;
      Sfx.bonk();
      popup(o.type === 'duck' ? 'QUACK!' : 'OOF!', '#ff8a8a');
      for (let k = 0; k < 26; k++) {
        _v3.set((Math.random() - 0.5) * 12, 3 + Math.random() * 8, (Math.random() - 0.5) * 12);
        splash.emit(o.mesh.position, _v3, 0.5, SPRAY_COL);
      }
      o.hidden = 1.4;
      o.mesh.visible = false;
    }
  }

  // The gold ramp: guarantees a big launch at the pool.
  if (megaRamp && !megaRamp.used && player.s > megaRamp.s) {
    megaRamp.used = true;
    player.v = Math.max(player.v, 32) + 10;
    Sfx.boost();
    Sfx.tone(300, 0.45, 'sawtooth', 0.16, 1100);
    flash(0.22);
    state.shake = 0.45;
    popup('MEGA RAMP — press JUMP!', '#ffe066');
  }

  while (jetIdx < jets.length && jets[jetIdx].s < player.s - 4) jetIdx++;
  for (let i = jetIdx; i < jets.length && jets[i].s < player.s + 3; i++) {
    const j = jets[i];
    if (j.used) continue;
    if (Math.abs(j.s - player.s) < 2.2 && Math.abs(player.theta) < 0.62) {
      j.used = true;
      player.v = Math.min(player.v + 7, 62);
      Sfx.boost();
      popup('BOOST!', '#5ef0c5');
    }
  }
}

/** Airborne after a jump: either land back in the chute, or hit the ground. */
function updateAir(dt) {
  const p0 = player.group.position;
  let steer = 0;
  if (input.left) steer -= 1;
  if (input.right) steer += 1;

  // Turn the flight to track the flume ahead. A sideways nudge cannot do this:
  // a big jump hangs for ~2s, and a tight spiral turns most of a half-circle in
  // that time, so the heading itself has to come round. Your own steering turns
  // it too, which is how you aim the landing — or miss it on purpose.
  const hSpeed = Math.hypot(player.vel.x, player.vel.z);
  if (hSpeed > 0.5) {
    player.airDist += hSpeed * dt;
    const guideS = clamp(player.airFromS + player.airDist + 7, 0, course.length);
    frameAt(course, guideS, tf);
    player.guideY = tf.pos.y;
    _v3.copy(tf.pos).addScaledVector(tf.up, TROUGH_R).sub(p0);
    const tLen = Math.hypot(_v3.x, _v3.z);
    let turn = steer * AIR_TURN * dt;
    if (tLen > 0.5) {
      const hx = player.vel.x / hSpeed, hz = player.vel.z / hSpeed;
      const tx = _v3.x / tLen, tz = _v3.z / tLen;
      const off = Math.atan2(hx * tz - hz * tx, hx * tx + hz * tz);
      turn += clamp(off, -AIR_HOME * dt, AIR_HOME * dt);
    }
    const c = Math.cos(turn), sn = Math.sin(turn);
    const vx = player.vel.x, vz = player.vel.z;
    player.vel.x = vx * c - vz * sn;
    player.vel.z = vx * sn + vz * c;
  }

  player.vel.y -= GRAV * AIR_G * dt;

  player.spinRate = damp(player.spinRate, input.tuck ? 8 : 2.4, 3, dt);
  player.flipAngle += player.spinRate * dt;
  player.spin += steer * 2.2 * dt;
  _q.setFromAxisAngle(WORLD_UP, player.spin);
  _q2.setFromAxisAngle(_v2.set(1, 0, 0), player.flipAngle);
  player.group.quaternion.copy(_q).multiply(_q2);
  player.group.userData.body.rotation.x = input.tuck ? 1.1 : 0.2;

  for (let i = 0; i < 2; i++) {
    _v3.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3);
    spray.emit(p0, _v3, 0.3, SPRAY_COL);
  }

  const steps = clamp(Math.ceil((player.vel.length() * dt) / 0.5), 1, 10);
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    p0.addScaledVector(player.vel, h);
    player.airTime += h;
    player.time += h;

    // Past the end of the slide? Then this is the run-ending jump into the pool.
    if (_v4.copy(p0).sub(endFrame.pos).dot(endFrame.fwd) > 0) {
      state.mode = 'flight';
      player.airStart.copy(p0);
      return;
    }
    if (player.airTime > 0.12) {
      const hit = findChuteLanding(p0, player.vel);
      if (hit) { landOnSlide(hit); return; }
    }
    // Missed it once you are well below the stretch of flume you were aiming at.
    if (p0.y <= GROUND_Y || p0.y < player.guideY - 13) { crash(); return; }
  }
}

/** The final jump off the lip, aimed at the pool. */
function updateFlight(dt) {
  let steer = 0;
  if (input.left) steer -= 1;
  if (input.right) steer += 1;
  _v1.set(-player.vel.z, 0, player.vel.x);
  if (_v1.lengthSq() > 1e-6) _v1.normalize();
  player.vel.addScaledVector(_v1, steer * 9 * dt);

  player.vel.y -= GRAV * dt;
  player.vel.multiplyScalar(1 - 0.06 * dt);
  player.group.position.addScaledVector(player.vel, dt);

  player.spinRate = damp(player.spinRate, input.tuck ? 9 : 2.2, 3, dt);
  player.flipAngle += player.spinRate * dt;
  player.spin += steer * 2.5 * dt;
  _q.setFromAxisAngle(WORLD_UP, player.spin);
  _q2.setFromAxisAngle(_v2.set(1, 0, 0), player.flipAngle);
  player.group.quaternion.copy(_q).multiply(_q2);
  player.group.userData.body.rotation.x = input.tuck ? 1.1 : 0.2;

  const p = player.group.position;
  for (let i = 0; i < 2; i++) {
    _v3.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3);
    spray.emit(p, _v3, 0.3, SPRAY_COL);
  }
  if (p.y <= WATER_Y + 0.6 || p.y < -30) doSplash();
}

/* ---------------------------------------------------------------- camera -- */

function placeIdleCamera(t) {
  const a = t * 0.09;
  const h = course ? course.startY : 90;
  const centre = _v1.copy(poolCentre).lerp(_v2.set(0, h * 0.45, 0), 0.45);
  const r = 120 + h * 0.9;
  state.camPos.set(centre.x + Math.sin(a) * r, h * 0.72 + Math.sin(a * 0.7) * 12, centre.z + Math.cos(a) * r);
  state.camLook.copy(centre);
  camera.position.copy(state.camPos);
  camera.up.set(0, 1, 0);
  camera.lookAt(state.camLook);
  camera.fov = 58;
  camera.updateProjectionMatrix();
}

function updateCamera(dt) {
  if (state.mode === 'title') { placeIdleCamera(state.t); return; }

  const p = player.group.position;
  const want = _v1, look = _v2;

  if (state.mode === 'ride' || state.mode === 'countdown') {
    frameAt(course, player.s, pf);
    if (state.mode === 'countdown') {
      // Establishing shot from the side: backing up would put us inside the
      // tower's canopy, and this shows the drop you are about to take.
      want.copy(pf.pos).addScaledVector(pf.right, 12)
        .addScaledVector(pf.up, 8).addScaledVector(pf.fwd, 8);
      look.copy(p).addScaledVector(pf.fwd, 2).addScaledVector(pf.up, 0.5);
    } else {
      const back = 8.0 + player.v * 0.08;
      const camS = player.s - back;
      const CAM_UP = 7.2;                              // clears the rim (4.2) and the rails
      if (camS > 0.5) {
        frameAt(course, camS, cf);                     // stay over the chute in turns
        want.copy(cf.pos).addScaledVector(cf.up, CAM_UP)
          .addScaledVector(cf.right, Math.sin(player.theta) * 1.5);
      } else {                                         // before the start, back off in a line
        want.copy(pf.pos).addScaledVector(pf.fwd, -back).addScaledVector(pf.up, CAM_UP);
      }
      look.copy(p).addScaledVector(pf.fwd, 10).addScaledVector(pf.up, 1.6);
    }
    state.camPos.lerp(want, 1 - Math.exp(-(state.mode === 'countdown' ? 20 : 7) * dt));
    state.camLook.lerp(look, 1 - Math.exp(-10 * dt));
    _v3.copy(WORLD_UP).lerp(pf.up, 0.55).normalize();
    camera.up.lerp(_v3, 1 - Math.exp(-6 * dt)).normalize();
    state.fov = damp(state.fov, 62 + clamp(player.v, 0, 58) * 0.42, 4, dt);
  } else if (state.mode === 'air' || state.mode === 'flight') {
    _v3.copy(player.vel);
    if (_v3.lengthSq() < 1e-4) _v3.set(0, 0, 1);
    _v3.normalize();
    want.copy(p).addScaledVector(_v3, -11).addScaledVector(WORLD_UP, 4.5);
    look.copy(p).addScaledVector(_v3, 4);
    state.camPos.lerp(want, 1 - Math.exp(-4.5 * dt));
    state.camLook.lerp(look, 1 - Math.exp(-8 * dt));
    camera.up.lerp(WORLD_UP, 1 - Math.exp(-4 * dt)).normalize();
    state.fov = damp(state.fov, 74, 3, dt);
  } else {                                        // splash / crash / result
    const target = _v3.copy(p);
    target.y = Math.max(target.y, WATER_Y + 1.2);
    _away.copy(target).sub(poolCentre); _away.y = 0;
    if (_away.lengthSq() < 1e-4) _away.copy(endFrame.fwd).setY(0);
    _away.normalize();
    want.copy(target).addScaledVector(WORLD_UP, 15).addScaledVector(_away, 30);
    state.camPos.lerp(want, 1 - Math.exp(-2.2 * dt));
    state.camLook.lerp(target, 1 - Math.exp(-3 * dt));
    camera.up.lerp(WORLD_UP, 1 - Math.exp(-4 * dt)).normalize();
    state.fov = damp(state.fov, 60, 2, dt);
  }

  camera.position.copy(state.camPos);
  if (state.shake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * state.shake;
    camera.position.y += (Math.random() - 0.5) * state.shake;
    camera.position.z += (Math.random() - 0.5) * state.shake;
    state.shake = damp(state.shake, 0, 5, dt);
  }
  camera.lookAt(state.camLook);
  camera.fov = state.fov;
  camera.updateProjectionMatrix();
}

/* ------------------------------------------------------------------ pool -- */

function animatePool(dt, elapsed) {
  if (!poolWater) return;
  const attr = poolWater.geometry.attributes.position;
  const arr = attr.array;
  for (let i = 0; i < arr.length; i += 3) {
    const x = poolBase[i], z = poolBase[i + 2];
    let y = Math.sin(x * 0.35 + elapsed * 1.7) * 0.075 + Math.cos(z * 0.4 - elapsed * 1.3) * 0.075;
    for (const d of poolDisturb) {
      const r = Math.hypot(x - d.x, z - d.z);
      y += Math.sin(r * 0.55 - d.t * 5) * Math.exp(-r * 0.07) * Math.exp(-d.t * 1.1) * 0.65 * d.power;
    }
    arr[i + 1] = y;
  }
  for (const d of poolDisturb) d.t += dt;
  while (poolDisturb.length && poolDisturb[0].t > 4) poolDisturb.shift();
  attr.needsUpdate = true;
  poolWater.geometry.computeVertexNormals();
}

/* ----------------------------------------------------------------- loop -- */

const clock = new Clock();
let elapsed = 0;

function animate() {
  requestAnimationFrame(animate);
  const raw = Math.min(clock.getDelta(), 1 / 20);
  const dt = raw * state.slowmo;
  elapsed += raw;
  state.t += raw;

  // ambience
  if (flowMesh) flowMesh.material.map.offset.y -= dt * (state.mode === 'ride' ? 1.6 : 0.5);
  for (const c of coins) if (!c.taken) c.mesh.rotation.z = elapsed * 3 + c.spin;
  for (const o of obstacles) {
    if (o.hidden > 0) {
      o.hidden -= raw;
      if (o.hidden <= 0) o.mesh.visible = true;
    }
    o.mesh.position.copy(o.mesh.userData.base);
    o.mesh.position.y += Math.sin(elapsed * 2.4 + o.mesh.userData.bob) * 0.13;
    o.mesh.rotation.y += dt * 0.6;
  }
  for (const j of jets) {
    j.mesh.children.forEach((c, i) => {
      if (i > 0) c.position.z = ((elapsed * 4 + i * 0.8) % 2.4) - 1.2;
    });
    j.mesh.visible = !j.used;
  }
  if (megaRamp) {
    megaRamp.mesh.children.forEach((c, i) => {
      if (i > 0) c.position.z = ((elapsed * 9 + i * 3) % 15) - 7.5;
    });
  }
  for (const f of floaties) {
    f.position.y = 0.16 + Math.sin(elapsed * 1.4 + f.userData.bob) * 0.12;
    f.rotation.z += dt * 0.2;
  }
  clouds.rotation.y += dt * 0.004;

  switch (state.mode) {
    case 'countdown': {
      const step = Math.floor(state.t);
      const label = ['3', '2', '1', 'GO!'][step];
      if (label && ui.countdown.dataset.step !== String(step)) {
        ui.countdown.dataset.step = String(step);
        ui.countdown.textContent = label;
        ui.countdown.classList.remove('cdGo');
        void ui.countdown.offsetWidth;                 // restart the animation
        ui.countdown.classList.add('cdGo');
        Sfx.tone(step < 3 ? 520 : 900, 0.2, 'square', 0.14);
      }
      if (state.t >= 3.6) {
        state.mode = 'ride';
        ui.countdown.dataset.step = '';
        Sfx.startRush();
        Sfx.whistle();
      }
      placeOnSlide(raw);
      break;
    }
    case 'ride': updateRide(dt); break;
    case 'air': updateAir(dt); break;
    case 'flight': updateFlight(dt); break;
    case 'splash':
      state.slowmo = damp(state.slowmo, 1, 1.2, raw);
      if (state.t > 2.2) showResult();
      break;
    case 'crash':
      state.slowmo = damp(state.slowmo, 1, 1.5, raw);
      if (state.t > 1.7) {
        resetRun();
        state.mode = 'ride';
        state.slowmo = 1;
        Sfx.startRush();
        popup('GO!', '#9beeff');
      }
      break;
    default: break;
  }

  if (ui.hud.classList.contains('on')) {
    ui.coinCount.textContent = String(player.coins);
    ui.scoreCount.textContent = String(liveScore());
    ui.speedFill.style.width = `${clamp((player.v / maxSpeedUI()) * 100, 0, 100)}%`;
    ui.progFill.style.width = `${clamp((player.s / course.length) * 100, 0, 100)}%`;
  }

  if (state.mode === 'ride' || state.mode === 'air' || state.mode === 'flight'
      || state.mode === 'splash' || state.mode === 'result') {
    updateRival(dt);
  }
  if (run.kind === 'level' && ui.hud.classList.contains('on')) {
    $('raceLevel').textContent = String(run.level);
    $('raceTime').textContent = player.time.toFixed(1);
    $('rivalMark').style.left = `${clamp((rival.s / course.length) * 100, 0, 100)}%`;
    const gapEl = $('gapChip');
    const gap = player.s - rival.s;
    if (rival.finished && player.finishTime === 0) {
      gapEl.textContent = '👹 RIVAL FINISHED';
      gapEl.className = 'behind';
    } else {
      gapEl.textContent = `${gap >= 0 ? '🏁 AHEAD' : '👹 BEHIND'} ${Math.abs(Math.round(gap))}m`;
      gapEl.className = gap >= 0 ? 'ahead' : 'behind';
    }
  }

  spray.update(dt);
  splash.update(dt);
  animatePool(raw, elapsed);

  const focus = state.mode === 'title' ? poolCentre : player.group.position;
  sunTarget.position.copy(focus);
  sun.position.copy(focus).add(_v4.set(48, 78, 34));

  updateCamera(dt);
  sky.position.copy(camera.position);
  renderer.render(scene, camera);
}


/* ----------------------------------------------------------------- rival -- */

/**
 * The rival slider you race in level mode. It runs a simplified version of the
 * player's physics — same gravity and drag, no obstacles, no steering input —
 * and banks into the turns by sitting at the angle where gravity and the
 * centrifugal push cancel out. `skill` scales how fast it goes.
 */
const rival = {
  group: null, s: 0, v: 0, theta: 0, time: 0, finishTime: 0,
  active: false, finished: false, flying: false, vel: new Vector3(),
};
const RIVAL_LANE = 0.85;          // sits to one side so you ride abreast, not on top of each other
const rf = newFrame(), rf2 = newFrame();

function buildRivalMesh() {
  return buildRider(
    { id: 'rival', name: 'Rival', suit: 0x7b3ff2, hair: 0x1d2733, price: 0 },
    { id: 'rivalRing', name: 'Rival Ring', colour: 0xff3b3b, price: 0 }
  );
}

function resetRival() {
  if (!rival.group) { rival.group = buildRivalMesh(); scene.add(rival.group); }
  rival.s = 1.5; rival.v = 4; rival.theta = 0; rival.time = 0; rival.finishTime = 0;
  rival.finished = false; rival.flying = false; rival.vel.set(0, 0, 0);
  rival.active = run.kind === 'level';
  run.won = false;
  rival.group.visible = rival.active;
  if (rival.active) placeRival();
}

function placeRival() {
  frameAt(course, rival.s, rf);
  chutePoint(rf, rival.theta, RIDE_R, _v1);
  rival.group.position.copy(_v1);
  chuteNormal(rf, rival.theta, _v2);
  _v3.crossVectors(_v2, rf.fwd).normalize().negate();
  _m.makeBasis(_v3, _v2, rf.fwd);
  rival.group.quaternion.setFromRotationMatrix(_m);
}

function updateRival(dt) {
  if (!rival.active || !rival.group.visible) return;

  if (rival.flying) {                                  // its own jump into the pool
    rival.vel.y -= GRAV * dt;
    rival.group.position.addScaledVector(rival.vel, dt);
    rival.group.rotation.x += 4 * dt;
    if (rival.group.position.y <= WATER_Y + 0.6) {
      for (let i = 0; i < 90; i++) {
        const a = Math.random() * TAU, r = Math.random();
        _v3.set(Math.cos(a) * r * 6, 5 + Math.random() * 12, Math.sin(a) * r * 6);
        _v4.set(rival.group.position.x + Math.cos(a) * r * 2, WATER_Y + 0.9, rival.group.position.z + Math.sin(a) * r * 2);
        splash.emit(_v4, _v3, 0.6 + Math.random() * 0.6, SPLASH_COL);
      }
      poolImpulse(rival.group.position, 0.6);
      Sfx.splash(0.5);
      rival.group.visible = false;
      rival.flying = false;
    }
    return;
  }

  if (rival.finished) return;

  frameAt(course, rival.s, rf);
  const slope = -rf.fwd.y;
  const drag = DRAG / rival.skill;
  rival.v = Math.max(3, rival.v + (GRAV * slope + PUSH * rival.skill - drag * rival.v * rival.v - RUB) * dt);
  rival.s += rival.v * dt;
  rival.time += dt;

  // bank into the turn: tan(theta) = sideways push / gravity
  frameAt(course, Math.min(rival.s + 1.2, course.length), rf2);
  _v2.copy(rf2.fwd).sub(rf.fwd).divideScalar(1.2);
  const aLat = -rival.v * rival.v * _v2.dot(rf.right);
  const bank = Math.atan2(aLat, GRAV) + RIVAL_LANE + Math.sin(rival.s * 0.06) * 0.12;
  rival.theta = damp(rival.theta, clamp(bank, -(RIM - 0.3), RIM - 0.3), 3.5, dt);

  if (rival.s >= course.length) {
    rival.s = course.length;
    rival.finished = true;
    rival.finishTime = rival.time;
    frameAt(course, course.length, rf);
    rival.vel.copy(rf.fwd).multiplyScalar(rival.v);
    rival.vel.y += 6;
    rival.flying = true;
    if (state.mode === 'ride' || state.mode === 'air') {
      popup('👹 Rival finished!', '#ff9f9f');
      Sfx.tone(300, 0.3, 'square', 0.12, 200);
    }
    return;
  }
  placeRival();

  const p = rival.group.position;
  for (let i = 0; i < 2; i++) {
    _v3.copy(rf.fwd).multiplyScalar(-rival.v * 0.2)
      .add(_v2.set((Math.random() - 0.5) * 3, 1 + Math.random() * 2.5, (Math.random() - 0.5) * 3));
    spray.emit(p, _v3, 0.28, SPRAY_COL);
  }
}

/* ---------------------------------------------------------------- levels -- */

const starsFor = (n) => (save.stars && save.stars[n]) || 0;

function startLevel(n) {
  run.kind = 'level';
  run.level = n;
  const cfg = levelConfig(n);
  rival.skill = cfg.skill;
  generateWorld(cfg.seed, cfg);
  ui.levels.classList.add('hidden');
  startRide();
}

function renderLevels() {
  const grid = $('levelGrid');
  grid.innerHTML = '';
  const unlocked = save.level || 1;
  $('bestLevel').textContent = String(unlocked);
  const first = Math.max(1, unlocked - 17);
  for (let n = first; n <= unlocked + 2; n++) {
    const tile = document.createElement('div');
    const st = starsFor(n);
    const locked = n > unlocked;
    tile.className = `lvl ${locked ? 'locked' : n === unlocked ? 'next' : 'done'}`;
    tile.innerHTML = `<div class="n">${locked ? '🔒' : n}</div><div class="st">${'⭐'.repeat(st)}</div>`;
    if (!locked) tile.addEventListener('click', () => startLevel(n));
    grid.appendChild(tile);
  }
}

function openLevels() {
  Sfx.init(); Sfx.resume();
  ui.title.classList.add('hidden');
  ui.result.classList.add('hidden');
  ui.levels.classList.remove('hidden');
  renderLevels();
}

function closeLevels() {
  ui.levels.classList.add('hidden');
  ui.title.classList.remove('hidden');
  state.mode = 'title';
}

/** Scores the level once the run is over, and unlocks the next one. */
function gradeLevel() {
  const beatRival = !!run.won;
  const gotCoins = coins.length ? player.coins / coins.length >= 0.7 : true;
  let stars = 0;
  if (beatRival) stars++;
  if (player.inPool) stars++;
  if (gotCoins) stars++;

  const passed = beatRival || player.inPool;      // finishing is enough to move on
  $('verdict').textContent = beatRival
    ? `LEVEL ${run.level} COMPLETE!`
    : passed ? `LEVEL ${run.level} DONE — rival won the race` : 'MISSED THE POOL — TRY AGAIN';
  $('verdict').className = `verdict ${passed ? 'win' : 'lose'}`;
  $('stars').textContent = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
  $('rYourTime').textContent = `${player.finishTime.toFixed(1)}s`;
  $('rRivalTime').textContent = rival.finishTime ? `${rival.finishTime.toFixed(1)}s` : 'still sliding!';

  save.stars = save.stars || {};
  if (stars > starsFor(run.level)) save.stars[run.level] = stars;
  if (passed && run.level >= (save.level || 1)) save.level = run.level + 1;
  writeSave();

  $('nextLevelBtn').classList.toggle('hidden', !passed);
  return passed;
}

/* ----------------------------------------------------------------- shop -- */

let shopTab = 'skins';

function priceOf(item) { return item.price; }

function buy(kind, item) {
  const key = `${kind}:${item.id}`;
  if (owns(key)) { equip(kind, item); return; }
  if (save.coins < priceOf(item)) { Sfx.nope(); popup('Not enough coins!', '#ff8a8a'); return; }
  save.coins -= priceOf(item);
  save.owned.push(key);
  writeSave();
  Sfx.buy();
  equip(kind, item);
}

function equip(kind, item) {
  if (kind === 'skin') save.skin = item.id; else save.floaty = item.id;
  writeSave();
  refreshRider();
  if (state.mode === 'title') placeIdleCamera(state.t); else placeOnSlide(1 / 60);
  renderShop();
  refreshWallet();
}

function buySpeed() {
  if (save.speed >= SPEED_PRICES.length) return;
  const cost = SPEED_PRICES[save.speed];
  if (save.coins < cost) { Sfx.nope(); popup('Not enough coins!', '#ff8a8a'); return; }
  save.coins -= cost;
  save.speed++;
  writeSave();
  Sfx.buy();
  renderShop();
  refreshWallet();
}

function renderShop() {
  const grid = $('shopGrid');
  grid.innerHTML = '';
  refreshWallet();

  if (shopTab === 'speed') {
    $('shopHint').textContent = 'Speed upgrades make your floaty slipperier and faster all the way down.';
    const card = document.createElement('div');
    card.className = 'card on';
    const pips = SPEED_PRICES.map((_, i) => `<i class="${i < save.speed ? 'f' : ''}"></i>`).join('');
    const maxed = save.speed >= SPEED_PRICES.length;
    card.innerHTML = `
      <div class="emo">⚡</div>
      <div class="nm">Turbo Floaty<br>Level ${save.speed}/${SPEED_PRICES.length}</div>
      <div class="meter">${pips}</div>
      <button ${maxed ? 'disabled' : ''} id="speedBuy">${maxed ? 'MAXED' : `🪙 ${SPEED_PRICES[save.speed]}`}</button>`;
    card.style.gridColumn = '1 / -1';
    grid.appendChild(card);
    if (!maxed) $('speedBuy').addEventListener('click', buySpeed);
    return;
  }

  const isSkins = shopTab === 'skins';
  const list = isSkins ? SKINS : FLOATIES;
  const kind = isSkins ? 'skin' : 'floaty';
  const equipped = isSkins ? save.skin : save.floaty;
  $('shopHint').textContent = isSkins
    ? 'Pick who rides the slide.'
    : 'Pick what you ride on. Animal floaties are just for style!';

  list.forEach((item) => {
    const key = `${kind}:${item.id}`;
    const has = owns(key);
    const on = equipped === item.id;
    const card = document.createElement('div');
    card.className = `card ${on ? 'on' : has ? 'owned' : 'locked'}`;
    card.innerHTML = `
      <div class="emo">${item.emoji}</div>
      <div class="nm">${item.name}</div>
      <button class="${has ? 'equip' : ''}" ${on ? 'disabled' : ''}>
        ${on ? 'WEARING' : has ? 'WEAR' : `🪙 ${item.price}`}
      </button>`;
    card.querySelector('button').addEventListener('click', () => buy(kind, item));
    grid.appendChild(card);
  });
}

function openShop() {
  Sfx.init(); Sfx.resume();
  ui.title.classList.add('hidden');
  ui.result.classList.add('hidden');
  ui.shop.classList.remove('hidden');
  renderShop();
}

function closeShop() {
  ui.shop.classList.add('hidden');
  ui.title.classList.remove('hidden');
  state.mode = 'title';
}

document.querySelectorAll('.tab').forEach((t) => {
  t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((o) => o.classList.remove('on'));
    t.classList.add('on');
    shopTab = t.dataset.tab;
    renderShop();
  });
});

/* ----------------------------------------------------------- daily gift -- */

const dayKey = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const giftReady = () => save.lastGift !== dayKey();
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function refreshGiftButton() {
  const b = $('giftBtn');
  if (giftReady()) {
    b.classList.add('ready');
    b.classList.remove('spent');
    b.textContent = '🎁 Daily Gift!';
  } else {
    b.classList.remove('ready');
    b.classList.add('spent');
    b.textContent = '🎁 Gift claimed today';
  }
}

/** Rolls today's present: coins, a locked floaty, or a locked skin. */
function rollGift() {
  const lockedSkins = SKINS.filter((s) => !owns(`skin:${s.id}`));
  const lockedFloaties = FLOATIES.filter((f) => !owns(`floaty:${f.id}`));
  const roll = Math.random();
  if (roll < 0.22 && lockedFloaties.length) return { kind: 'floaty', item: pick(lockedFloaties) };
  if (roll < 0.42 && lockedSkins.length) return { kind: 'skin', item: pick(lockedSkins) };
  return { kind: 'coins', amount: pick([100, 150, 200, 300, 450, 600]) };
}

function openGift() {
  Sfx.init(); Sfx.resume();
  ui.title.classList.add('hidden');
  ui.gift.classList.remove('hidden');
  const box = $('giftBox'), reward = $('giftReward'), streakEl = $('giftStreak');

  if (!giftReady()) {
    box.className = 'giftBox';
    box.textContent = '⏰';
    reward.textContent = 'Come back tomorrow!';
    streakEl.textContent = `Streak: ${save.streak} day${save.streak === 1 ? '' : 's'} in a row`;
    return;
  }

  // Claim it: streak grows if yesterday was claimed too.
  save.streak = save.lastGift === dayKey(-1) ? save.streak + 1 : 1;
  save.lastGift = dayKey();
  const streakBonus = Math.min(save.streak, 7) * 50;
  const gift = rollGift();

  box.className = 'giftBox shake';
  box.textContent = '🎁';
  reward.textContent = '';
  streakEl.textContent = '';
  Sfx.tone(520, 0.15, 'triangle', 0.14);

  setTimeout(() => {
    if (gift.kind === 'coins') {
      save.coins += gift.amount;
      box.textContent = '🪙';
      reward.textContent = `${gift.amount} coins!`;
    } else {
      save.owned.push(`${gift.kind}:${gift.item.id}`);
      box.textContent = gift.item.emoji;
      reward.textContent = `${gift.item.name} unlocked — and equipped!`;
      if (gift.kind === 'skin') save.skin = gift.item.id; else save.floaty = gift.item.id;
      refreshRider();
      if (state.mode === 'title') placeIdleCamera(state.t);
    }
    save.coins += streakBonus;
    box.className = 'giftBox open';
    streakEl.textContent = `🔥 ${save.streak}-day streak — bonus 🪙 ${streakBonus}`;
    writeSave();
    refreshWallet();
    refreshGiftButton();
    renderShop();
    Sfx.fanfare();
  }, 1250);
}

function closeGift() {
  ui.gift.classList.add('hidden');
  ui.title.classList.remove('hidden');
  state.mode = 'title';
}

$('giftBtn').addEventListener('click', openGift);
$('giftClose').addEventListener('click', closeGift);

/* ---------------------------------------------------------------- input -- */

addEventListener('keydown', (e) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') input.left = true;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') input.right = true;
  if (e.code === 'Space') input.tuck = true;
  if (e.code === 'ArrowUp' || e.code === 'KeyW') input.jump = true;
  if (e.code === 'KeyM') popup(Sfx.toggleMute() ? '🔇 Muted' : '🔊 Sound on');
  if ((e.code === 'Enter' || e.code === 'KeyR') && (state.mode === 'title' || state.mode === 'result')) {
    if (run.kind === 'level') startLevel(run.level); else startFreeRide(false);
  }
});
addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') input.left = false;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') input.right = false;
  if (e.code === 'Space') input.tuck = false;
});

// Touch: hold the left or right half of the screen to steer, plus two pads.
const canvas = renderer.domElement;
const touches = new Map();
function syncTouch() {
  input.left = false; input.right = false;
  for (const x of touches.values()) {
    if (x < innerWidth * 0.5) input.left = true; else input.right = true;
  }
}
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  ui.hud.classList.add('touch');
  touches.set(e.pointerId, e.clientX);
  syncTouch();
});
canvas.addEventListener('pointermove', (e) => {
  if (!touches.has(e.pointerId)) return;
  touches.set(e.pointerId, e.clientX);
  syncTouch();
});
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
  canvas.addEventListener(ev, (e) => { touches.delete(e.pointerId); syncTouch(); });
}
$('padJump').addEventListener('pointerdown', (e) => { e.stopPropagation(); input.jump = true; });
const padTuck = $('padTuck');
padTuck.addEventListener('pointerdown', (e) => { e.stopPropagation(); input.tuck = true; });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
  padTuck.addEventListener(ev, () => { input.tuck = false; });
}
if (matchMedia('(hover: none)').matches) ui.hud.classList.add('touch');

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

/** Free ride always gets its own random slide, even coming back from a level. */
function startFreeRide(fresh) {
  if (fresh || run.kind !== 'free') {
    run.kind = 'free';
    generateWorld((Math.random() * 1e9) | 0, FREE_CONFIG);
  }
  startRide();
}

$('playBtn').addEventListener('click', () => startFreeRide(false));
$('againBtn').addEventListener('click', () => startFreeRide(false));
$('levelsBtn').addEventListener('click', openLevels);
$('levelsBack').addEventListener('click', closeLevels);
$('levelsBackBtn').addEventListener('click', openLevels);
$('retryLevelBtn').addEventListener('click', () => startLevel(run.level));
$('nextLevelBtn').addEventListener('click', () => startLevel(run.level + 1));
$('shopBtn').addEventListener('click', openShop);
$('shopBtn2').addEventListener('click', openShop);
$('shopCloseBtn').addEventListener('click', closeShop);
$('newSlideBtn').addEventListener('click', () => {
  Sfx.init(); Sfx.resume();
  run.kind = 'free';
  generateWorld((Math.random() * 1e9) | 0, FREE_CONFIG);
  popup('🎲 New slide!', '#9beeff');
});
$('newSlideBtn2').addEventListener('click', () => {
  run.kind = 'free';
  generateWorld((Math.random() * 1e9) | 0, FREE_CONFIG);
  ui.result.classList.add('hidden');
  ui.title.classList.remove('hidden');
  state.mode = 'title';
});

/* ------------------------------------------------------------------ go! -- */

generateWorld(20240808, FREE_CONFIG);
refreshWallet();
refreshGiftButton();
renderShop();
animate();

// Handy for poking at the game from the console (and for the test harness).
window.__dbg = {
  state, player, input, save, camera, scene,
  get course() { return course; },
  rival, run, startLevel, levelConfig,
  skipTo(s) { player.s = clamp(s, 0, course.length - 1); },
};
