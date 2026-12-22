import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/400-italic.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cinzel/400.css';
import './style.css';

import * as THREE from 'three';
// first: it patches the lighting chunks the skin and hair shaders copy
import './arealight.js';
import { buildWorld, ROOMS, neighbours, roomAt } from './world.js';
import { paintNext } from './portraits.js';
import { captureProbe, boxProjected } from './probes.js';
import { GI, applyGI, probeGrid, captureSH } from './gi.js';
import { FloorReflection } from './reflect.js';
import { LightManager } from './lights.js';
import { Player, CameraRig, Input } from './player.js';
import { NPCManager } from './npcs.js';
import { setDissolve, CHAR_CLOCK, WIG_KEY, WIG_VIEW_H } from './characters.js';
import { AudioEngine } from './audio.js';
import { createComposer } from './postfx.js';
import { createDust } from './dust.js';
import { setParallaxQuality } from './pom.js';
import { ledgerModel, obsidianKey } from './props.js';
import { LOD, buildLods } from './lod.js';
import { Performance } from './perf.js';
import { UI } from './ui.js';
import { materials } from './materials.js';
import { A, loadAssets } from './assets.js';
import { resolveCircle } from './collision.js';
import { BACKGROUNDS, STAT_NAMES, LEVELS, ITEMS, CLUES, DIALOGUES, ENDINGS, EXAMINE, DOCS } from './story.js';
import { clamp, damp, rollCheck } from './util.js';

// Baked bounce light: its strength, and the flat fill that remains under it.
const GI_GAIN = 3.0;
// how much of the generic environment's diffuse light is kept under the baked GI
const GI_ENV = 0.3;
const GI_HEMI = 0.2;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);

const MURMURS = [
  '"…the Minister came in a fox mask. A fox. One wonders whether he understood the joke."',
  '"Darling, nobody here is anybody. That is the whole charm of it."',
  '"They say the Baron has not set foot outside the château in eleven years."',
  '"Did you see who arrived with the Cardinal? No — better that you didn\'t."',
  '"Don\'t stare at the Sentinels. They take it as an invitation."',
  '"My father came to the Masque. And his father. One does not decline."',
  '"There was a girl here on Tuesday asking the most extraordinary questions. Pretty thing. Very… curious. I haven\'t seen her since."',
  '"The music never changes, have you noticed? It is the same waltz every year."',
  '(The guest watches you in silence until you look away.)',
  '"Is that you, Henri? …No. No, of course not."',
  '"After midnight they open the Sanctum. Only for those who know the word, naturally."',
  '"I lost a ministry at cards in the Library once. Got it back the following year."',
  '"Smile, darling. Oh — of course. The mask."',
  '"The portraits in the Gallery. Have you noticed? The eyes are always a little too bright."',
  '"My grandmother was Roman. She would never say their name — only quelli della ruota, the ones with the wheel. In Trastevere they call them the crime family. Not loudly."',
  '"The Baron bowed to someone on the stair tonight. Bowed! The Baron does not bow."',
  '"Every Epiphany a sealed case leaves this house for Rome. My husband says it is wine. It is not wine."',
];

// One autosave slot: the whole story state plus where the player stood.
const SAVE_KEY = 'ordo-save-v1';

function freshState() {
  return {
    background: null,
    stats: { charm: 1, perception: 1, cunning: 1, nerve: 1 },
    level: 1,
    xp: 0,
    points: 0,
    suspicion: 0,
    warnings: 1,
    items: [],
    clues: [],
    flags: {},
    objectives: [],
    checks: {},
  };
}

// Engraved roundels for the three backgrounds: the rod of Asclepius, a
// quill in its inkwell, and a coronet split by a crack.
const roundel = (inner) => `<svg class="emblem" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29.5"/><circle class="thin" cx="32" cy="32" r="26.5"/>${inner}</svg>`;
const EMBLEMS = {
  physician: roundel(`<path d="M32 12 V54"/><circle class="fill" cx="32" cy="11" r="2.2"/>
    <path d="M27 50 C37 47 38 42 32 40 C26 38 26 33 32 31 C38 29 38 24 32 22 C28 21 27 18 30 16"/>
    <path class="fill" d="M30 16 l3.5 -2.2 l0.6 2.6 z"/>`),
  journalist: roundel(`<path d="M22 47 h20 v6 a2 2 0 0 1 -2 2 h-16 a2 2 0 0 1 -2 -2 z"/><path d="M27 47 v-3 h10 v3"/>
    <path d="M31 44 L47 11"/><path d="M47 11 C41 14 36 22 34 32 C38 27 43 21 47 11 Z"/><path d="M47 11 C46 18 42 26 36 30"/>`),
  aristocrat: roundel(`<path d="M17 45 h30 v5 h-30 z"/><path d="M17 45 L18.5 28 L25 37 L32 22 L39 37 L45.5 28 L47 45"/>
    <circle class="fill" cx="18.5" cy="26.5" r="1.8"/><circle class="fill" cx="32" cy="20.5" r="1.8"/><circle class="fill" cx="45.5" cy="26.5" r="1.8"/>
    <path class="crack" d="M34 24 L30.5 31 L35 35 L29.5 43 L32 50"/>`),
};

class Game {
  constructor() {
    this.state = freshState();
    this.mode = 'title';
    this.t = 0;
    this.overlays = [];
    this.docQueue = [];
    this.laterQueue = [];
    this.visibleRooms = new Set(['foyer']);
    this.inScene = false;
    this.ended = false;
    this.paused = false;
    this.suspSmooth = 0;
    this.unseen = 0;
    this.startTime = 0;
    this.fadeAmt = 0;

    this.initRenderer();
    this.ui = new UI(this);
    this.audio = new AudioEngine();
    this.input = new Input(this.renderer.domElement);
    this.initScene();
    this.useGI(A.gi);
    this.defineInteractables();
    this.bindScreens();
    this.resize();
    addEventListener('resize', () => this.resize());
    document.addEventListener('pointerlockchange', () => this.onLockChange());
    this.clock = new THREE.Timer();
    this.renderer.setAnimationLoop(() => this.frame());
    requestAnimationFrame(() => $('loading').classList.add('done'));
  }

  // ---------------------------------------------------------------- setup

  initRenderer() {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.3;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    $('stage').appendChild(r.domElement);
    this.perf = new Performance(r, { apply: (q, s) => this.applyTier(q, s), resize: () => this.resize() });
  }

  initScene() {
    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(0x020102);
    scene.fog = new THREE.FogExp2(0x050304, 0.03);
    this.fogColor = new THREE.Color(0x050304);
    const camera = (this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 140));

    this.hemi = new THREE.HemisphereLight(0x3a3250, 0x140a06, 0.6);
    scene.add(this.hemi);
    const moon = new THREE.DirectionalLight(0x7088c8, 0.35);
    moon.position.set(-20, 30, 8);
    scene.add(moon);
    // A soft fill on the player from over the camera's shoulder: a narrow
    // spot, so polished floors never catch it as a glaring orb.
    this.playerLight = new THREE.SpotLight(0xffd2a0, 3.5, 7, 0.42, 0.85, 2);
    // it shadows: in conversation it is the key on a face, and a hood, a
    // brow and a nose must throw their shade across it
    const ks = this.playerLight.shadow;
    this.playerLight.castShadow = true;
    ks.mapSize.set(1024, 1024);
    ks.camera.near = 0.3;
    ks.camera.far = 8;
    ks.bias = -0.0004;
    ks.normalBias = 0.012;
    ks.radius = 4;
    scene.add(this.playerLight, this.playerLight.target);
    // and in conversation a rim from behind the speaker, on the side away
    // from the key: a line of warm light along the hair, the shoulder and
    // the cheek's edge that lifts the figure off the dark room behind (dark
    // until then, and always in the scene, so no shader changes its count
    // of lights when it comes up)
    this.rimLight = new THREE.SpotLight(0xffc48a, 0, 2.6, 0.5, 0.9, 2);
    scene.add(this.rimLight, this.rimLight.target);

    this.buildEnvironment();
    this.lights = new LightManager(scene, 8);
    this.world = buildWorld(scene, this.lights);
    // a door swinging open shows the room beyond it
    const openDoor = this.world.openDoor;
    this.world.openDoor = (D) => {
      openDoor(D);
      if (this.player) { this.visibleRooms = neighbours(this.player.room); this.applyVisibility(); }
    };
    this.npcs = new NPCManager(scene, this.world.roomGroups);
    this.player = new Player(scene);
    this.player.stepCallback = (p) => this.audio.footstep(ROOMS[p.room]?.floor, p.mode);
    this.rig = new CameraRig(camera);
    const q = this.perf.tier;
    this.lights.rooms = ROOMS;
    this.post = createComposer(this.renderer, scene, camera, q, this.lights.volume);
    this.dust = createDust(this.lights.volume);
    this.applyTier(q, this.perf.settings);
    scene.add(this.dust.points);
    this.mirror = new FloorReflection(this.renderer);
    this.mirror.hidden.push(this.dust.points);

    // Loot on the vault pedestal.
    const m = materials();
    const ledger = ledgerModel();
    ledger.position.set(23.2, 1.115, -1.2);
    ledger.rotation.y = 0.2;
    const key = obsidianKey();
    key.position.set(23.1, 1.071, -0.6);
    key.rotation.set(-Math.PI / 2, 0, 0.5);
    this.world.roomGroups.vault.add(ledger, key);
    this.loot = { ledger, key };
    void m;

    // Every guest has something to murmur.
    let i = 0;
    for (const n of this.npcs.all) {
      if (n.kind === 'guest' && !n.id && !n.dancer) n.murmur = MURMURS[i++ % MURMURS.length];
    }
    this.tagShadowLayers();
    LOD.closeShadow = this.playerLight.shadow.camera;
    buildLods(scene, [this.player.char.root, ...this.npcs.all.map((n) => n.char.root)]);
  }

  // Set everything a tier of graphics decides (src/perf.js).
  applyTier(q, s) {
    if (this.post.quality !== q) this.post.setQuality(q);
    this.lights.enableShadows(s.shadow);
    this.lights.setActive(s.lights);
    setParallaxQuality(q);
    this.dust.setCount(s.dust);
    GI.maxOccluders = s.occluders;
    LOD.pixels = s.lod;
    this.showQuality?.();
  }

  // The one shadow-casting light hangs in a single room, and the walls keep
  // its light in there: only that room's furniture and guests need drawing
  // into its shadow map. Each room's meshes go on a layer of their own (as
  // well as the default one every camera sees); the architecture, which may
  // stand between rooms, and whatever is not in a room (the player, guests
  // who walk from room to room) go on all of them.
  tagShadowLayers() {
    this.scene.updateMatrixWorld(true);
    const layers = {};
    Object.keys(this.world.roomGroups).forEach((id, i) => { layers[id] = 1 + i; });
    for (const [id, g] of Object.entries(this.world.roomGroups)) {
      g.traverse((o) => {
        if (!o.isMesh) return;
        const geo = o.geometry;
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        const r = geo.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis();
        if (r > 2.5) o.layers.enableAll();
        else o.layers.enable(layers[id]);
        // the floor's reflection is soft and small: eyes, buttons, gloved
        // hands, chessmen and teacups are lost in it, so it goes without them
        if (r < 0.1 && !o.userData.inMirror) this.mirror.hidden.push(o);
      });
    }
    this.scene.traverse((o) => { if (o.isMesh && o.layers.mask === 1) o.layers.enableAll(); });
    this.lights.shadowLayers = layers;
    // The lamp by the player's shoulder is there to model figures: only they
    // are drawn into its map, not the whole house round them each frame.
    const FIGURES = 30;
    this.scene.traverse((o) => { if (o.isMesh) o.layers.disable(FIGURES); });
    for (const c of [this.player.char, ...this.npcs.all.map((n) => n.char)]) c.root.traverse((o) => { if (o.isMesh) o.layers.enable(FIGURES); });
    this.playerLight.shadow.camera.layers.set(FIGURES);
  }

  buildEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.BoxGeometry(30, 12, 30), new THREE.MeshBasicMaterial({ color: 0x0c0708, side: THREE.BackSide })));
    const warm = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.8, 0.8) });
    for (let i = 0; i < 40; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.12 + Math.random() * 0.15, 8, 6), warm);
      const a = Math.random() * Math.PI * 2;
      s.position.set(Math.cos(a) * (6 + Math.random() * 6), -2 + Math.random() * 8, Math.sin(a) * (6 + Math.random() * 6));
      env.add(s);
    }
    const chand = new THREE.Mesh(new THREE.SphereGeometry(1.2, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.4, 0.7) }));
    chand.position.set(0, 5, 0);
    env.add(chand);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(3, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.32, 0.55), side: THREE.DoubleSide }));
    win.position.set(-14.5, 2, 0);
    win.rotation.y = Math.PI / 2;
    env.add(win);
    if (A.hdri) {
      // A real interior HDRI, dimmed and warmed to candlelight, behind the
      // candle glints — gives gold, glass and polish something true to reflect.
      const src = A.hdri;
      const d = src.image.data;
      const tint = [0.55, 0.36, 0.22];
      for (let i = 0; i < d.length; i += 4) {
        const l = d[i] * 0.3 + d[i + 1] * 0.55 + d[i + 2] * 0.15;
        for (let c = 0; c < 3; c++) d[i + c] = (d[i + c] * 0.35 + l * 0.65) * tint[c];
      }
      src.needsUpdate = true;
      src.mapping = THREE.EquirectangularReflectionMapping;
      env.children[0].visible = false;
      env.background = src;
    }
    this.scene.environment = pmrem.fromScene(env, 0.03).texture;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    const pr = this.perf.ratio(w, h);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.setSize(w, h, pr);
    this.mirror.setSize(w * pr, h * pr);
    this.viewH = h * pr;
    this.lensChanged();
    WIG_VIEW_H.value = this.viewH;
  }

  // the size things are drawn at: the frame's height and the angle of view
  lensChanged() {
    this.lights.setViewport(this.viewH, this.camera.fov);
    this.dust.setViewport(this.viewH, this.camera.fov);
    LOD.pxPerM = this.viewH / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
  }

  // ---------------------------------------------------------------- screens

  bindScreens() {
    $('btn-begin').addEventListener('click', () => {
      this.audio.init();
      this.audio.mix({ ambient: 0.5, waltz: 0, chant: 0, crypt: 0, tension: 0 });
      this.audio.sfx('gong');
      this.showCreate();
    });
    const save = this.readSave();
    if (save) {
      const cont = $('btn-continue'), info = $('save-info');
      cont.hidden = false;
      info.hidden = false;
      const bg = BACKGROUNDS[save.state.background];
      const mins = Math.max(1, Math.round((save.elapsed || 0) / 60000));
      info.textContent = `${bg ? bg.name : ''} · ${ROOMS[save.room] ? ROOMS[save.room].name : ''} · ${save.state.clues.length} ${save.state.clues.length === 1 ? 'clue' : 'clues'} · ${mins} min`;
      const begin = $('btn-begin');
      begin.textContent = 'Begin Anew';
      begin.classList.add('ghost');
      cont.addEventListener('click', () => {
        this.audio.init();
        this.audio.mix({ ambient: 0.5, waltz: 0, chant: 0, crypt: 0, tension: 0 });
        this.audio.sfx('gong');
        this.continueGame(save);
      });
    }
    $('btn-create').addEventListener('click', () => this.finishCreate());
    $('btn-enter').addEventListener('click', () => this.enterChateau());
    $('btn-resume').addEventListener('click', () => this.setPaused(false));
    $('btn-journal').addEventListener('click', () => { this.setPaused(false); this.openJournal(); });
    $('btn-restart').addEventListener('click', () => { this.clearSave(); location.reload(); });
    const qBtn = $('btn-quality');
    const name = { high: 'High', balanced: 'Balanced', low: 'Low' };
    const showQ = () => { qBtn.textContent = `Graphics: ${this.perf.choice === 'auto' ? `Auto (${name[this.perf.tier]})` : name[this.perf.tier]}`; };
    this.showQuality = showQ;
    showQ();
    qBtn.addEventListener('click', () => this.perf.cycle());
    $('btn-again').addEventListener('click', () => { this.clearSave(); location.reload(); });
    // the night is kept when the tab is put away or closed
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.saveGame(); });
    addEventListener('pagehide', () => this.saveGame());
    // the player's settings, kept between sittings
    let kept = {};
    try { kept = JSON.parse(localStorage.getItem('ordo-settings')) || {}; } catch { /* private mode */ }
    this.settings = { volume: 0.85, look: 1, invert: false, ...kept };
    $('volume').value = this.settings.volume;
    $('look-speed').value = this.settings.look;
    $('invert-look').checked = !!this.settings.invert;
    this.applySettings(false);
    $('volume').addEventListener('input', (e) => { this.settings.volume = Number(e.target.value); this.applySettings(); });
    $('look-speed').addEventListener('input', (e) => { this.settings.look = Number(e.target.value); this.applySettings(); });
    $('invert-look').addEventListener('change', (e) => { this.settings.invert = e.target.checked; this.applySettings(); });
  }

  applySettings(keep = true) {
    const s = this.settings;
    this.audio.volume = s.volume;
    if (this.audio.master) this.audio.master.gain.value = s.volume;
    this.rig.sensitivity = 0.0026 * s.look;
    this.rig.invertY = !!s.invert;
    if (keep) try { localStorage.setItem('ordo-settings', JSON.stringify(s)); } catch { /* private mode */ }
  }

  screen(id) {
    for (const s of ['title', 'create', 'letter', 'ending']) this.ui.show(s, s === id);
  }

  showCreate() {
    this.mode = 'create';
    this.screen('create');
    const cards = $('bg-cards');
    cards.innerHTML = '';
    this.bonus = { charm: 0, perception: 0, cunning: 0, nerve: 0 };
    for (const [id, bg] of Object.entries(BACKGROUNDS)) {
      const c = document.createElement('div');
      c.className = 'card';
      const stats = Object.entries(bg.stats).map(([k, v]) => `${STAT_NAMES[k][0]} ${v}`).join(' · ');
      c.innerHTML = `${EMBLEMS[id] || ''}<h4>${bg.name}</h4><p>${bg.blurb}</p><p class="perk">${bg.perk}</p><div class="stats">${stats}</div>`;
      c.addEventListener('click', () => {
        this.state.background = id;
        this.bonus = { charm: 0, perception: 0, cunning: 0, nerve: 0 };
        cards.querySelectorAll('.card').forEach((x) => x.classList.toggle('sel', x === c));
        this.audio.sfx('select');
        this.renderAlloc();
      });
      cards.appendChild(c);
    }
    this.renderAlloc();
  }

  renderAlloc() {
    const box = $('stat-alloc');
    const bg = BACKGROUNDS[this.state.background];
    const spent = Object.values(this.bonus).reduce((a, b) => a + b, 0);
    const left = bg ? 1 - spent : 0;
    box.innerHTML = '';
    for (const [k, [name, desc]] of Object.entries(STAT_NAMES)) {
      const base = bg ? bg.stats[k] : 0;
      const val = base + this.bonus[k];
      let pips = '';
      for (let i = 0; i < 5; i++) pips += `<span class="pip ${i < base ? 'on' : i < val ? 'bonus' : ''}"></span>`;
      const d = document.createElement('div');
      d.className = 'stat';
      d.innerHTML = `<div class="name">${name}</div><div class="desc">${desc}</div><div class="val"><span class="pips">${pips}</span><button class="plus" ${!bg || (left <= 0 && !this.bonus[k]) ? 'disabled' : ''}>${this.bonus[k] ? '−' : '+'}</button></div>`;
      d.querySelector('button').addEventListener('click', () => {
        if (this.bonus[k]) this.bonus[k] = 0;
        else if (left > 0) this.bonus[k] = 1;
        this.audio.sfx('select');
        this.renderAlloc();
      });
      box.appendChild(d);
    }
    $('points-left').textContent = bg ? (left > 0 ? 'One point left to place.' : '') : 'Choose who you are.';
    $('btn-create').disabled = !bg || left > 0;
  }

  finishCreate() {
    const bg = BACKGROUNDS[this.state.background];
    for (const k of Object.keys(this.state.stats)) this.state.stats[k] = bg.stats[k] + this.bonus[k];
    this.state.items.push('invitation', 'letter');
    this.mode = 'letter';
    this.screen('letter');
    $('letter-title').textContent = DOCS.elise_letter.title;
    $('letter-body').textContent = DOCS.elise_letter.body;
    this.audio.sfx('page');
  }

  async enterChateau() {
    this.screen(null);
    this.ui.fade(true);
    this.ui.card('<span class="big">Château de Vauclair</span>The longest night of the year. The Winter Masque.');
    this.ui.show('hud');
    this.mode = 'scene';
    this.inScene = true;
    this.startTime = performance.now();
    this.setObjective('find_elise', 'Find out what became of Élise.', 'The Masque');
    await sleep(3600);
    this.ui.card(null);
    await sleep(900);
    this.ui.fade(false);
    await sleep(1600);
    this.inScene = false;
    this.ui.showLocation(ROOMS.foyer.name);
    this.startDialogue('majordomo', this.npcs.named.majordomo);
  }

  // ------------------------------------------------------------ saving

  readSave() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY));
      return s && s.v === 1 && s.state && BACKGROUNDS[s.state.background] && ROOMS[s.room] ? s : null;
    } catch {
      return null;
    }
  }

  clearSave() {
    try { localStorage.removeItem(SAVE_KEY); } catch { /* private mode */ }
  }

  // Only in free play, between scenes, and never once the last act has
  // begun below the château: a reload lands somewhere the story can go on.
  saveGame() {
    if (this.ended || this.mode !== 'play' || this.inScene || this.dlg || !this.state.background) return;
    if (!this.flag('intro_done') || this.flag('elise_freed') || this.flag('gm_coming')) return;
    const p = this.player;
    const data = { v: 1, state: this.state, pos: [p.pos.x, p.pos.z], facing: p.facing, yaw: this.rig.yaw, room: p.room, visited: [...(this.visited || [])], elapsed: performance.now() - this.startTime, at: Date.now() };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch { /* full or private */ }
    this.saveTimer = 0;
  }

  // what the story has already done to the house
  restoreWorld() {
    if (this.flag('sanctum_admitted')) this.world.openDoor(this.world.sanctumDoor);
    if (this.flag('vault_open')) this.world.openDoor(this.world.vaultDoor);
    if (this.flag('warden_moved')) this.moveWarden();
    if (this.hasItem('ledger')) {
      this.loot.ledger.visible = false;
      this.loot.key.visible = false;
    }
  }

  async continueGame(save) {
    this.state = { ...freshState(), ...save.state };
    this.screen(null);
    this.ui.fade(true);
    const R = ROOMS[save.room];
    this.ui.card(`<span class="big">Château de Vauclair</span>${R.name}. The Masque goes on.`);
    this.ui.show('hud');
    this.mode = 'scene';
    this.inScene = true;
    this.startTime = performance.now() - (save.elapsed || 0);
    this.visited = new Set(save.visited || []);
    this.restoreWorld();
    this.player.teleport(save.pos[0], save.pos[1], save.facing || 0);
    this.rig.yaw = save.yaw ?? save.facing ?? 0;
    this.rig.pitch = 0.15;
    this.updateRoom(true);
    this.refreshObjective();
    await sleep(3000);
    this.ui.card(null);
    await sleep(800);
    this.ui.fade(false);
    await sleep(1200);
    this.inScene = false;
    this.mode = 'play';
    this.input.wantLock = true;
    this.ui.showLocation(R.name);
  }

  // ------------------------------------------------------------ state api

  flag(k) { return !!this.state.flags[k]; }
  setFlag(k, v = true) { this.state.flags[k] = v; }
  hasItem(id) { return this.state.items.includes(id); }
  hasClue(id) { return this.state.clues.includes(id); }

  addItem(id) {
    if (this.hasItem(id)) return;
    this.state.items.push(id);
    this.ui.toast('Acquired', ITEMS[id].name);
    this.audio.sfx('item');
    this.checkDecode();
  }

  addClue(id) {
    if (this.hasClue(id)) return;
    this.state.clues.push(id);
    const c = CLUES[id];
    const mult = this.state.background === 'journalist' ? 1.5 : 1;
    const xp = Math.round((c.xp || 0) * mult);
    this.ui.toast('Clue — ' + c.title, xp ? `+${xp} Insight` : '');
    this.audio.sfx('clue');
    this.gainXP(xp);
    this.checkDecode();
  }

  clueText(id) {
    if (id === 'founder_plaque' && !this.knowsYear()) return 'Anselm de Vauclair "opened the Eye" on the Kalends of May, MDCCLXXVI.';
    return CLUES[id].text;
  }

  knowsYear() { return this.state.stats.perception >= 2 || this.hasClue('founding_date'); }

  gainXP(n) {
    const s = this.state;
    s.xp += n;
    while (s.level < LEVELS.length && s.xp >= LEVELS[s.level]) {
      s.level++;
      s.points++;
      this.ui.toast('Your insight deepens', `Insight ${s.level}. A point to spend — open the Journal (J).`);
      this.audio.sfx('level');
    }
  }

  spendPoint(stat) {
    const s = this.state;
    if (s.points <= 0 || s.stats[stat] >= 6) return;
    s.stats[stat]++;
    s.points--;
    this.audio.sfx('select');
  }

  addSuspicion(n, msg, silent = false) {
    if (this.ended) return;
    const s = this.state;
    s.suspicion = clamp(s.suspicion + n, 0, 100);
    if (n > 0) this.unseen = 0;
    if (msg && !silent) {
      this.ui.toast('Suspicion', msg, 'red');
      this.audio.sfx('alarm');
    }
    if (s.suspicion >= 100) this.later(() => this.caught('You have been recognised.'));
  }

  perkDetect() { return this.state.background === 'aristocrat' ? 0.7 : 1; }

  setObjective(id, text, title) {
    const s = this.state;
    let o = s.objectives.find((x) => x.id === id);
    if (o) {
      if (o.done) return;
      o.text = text;
    } else {
      o = { id, text, title: title || 'Objective', done: false };
      s.objectives.push(o);
      if (id !== 'find_elise') this.ui.toast('New objective', text);
    }
    this.refreshObjective();
  }

  completeObjective(id) {
    const o = this.state.objectives.find((x) => x.id === id);
    if (o && !o.done) {
      o.done = true;
      this.refreshObjective();
    }
  }

  refreshObjective() {
    const open = this.state.objectives.filter((o) => !o.done);
    const cur = open.length > 1 ? open[open.length - 1] : open[0];
    this.ui.setObjective(cur ? cur.text : '');
  }

  later(fn) {
    if (this.mode === 'dialogue') this.laterQueue.push(fn);
    else setTimeout(fn, 0);
  }

  checkDecode() {
    if (!this.hasItem('missive') || this.flag('knows_word')) return;
    if (this.hasClue('codex') || this.hasClue('cipher_rule')) {
      this.setFlag('knows_word');
      this.completeObjective('decipher');
      this.completeObjective('codex');
      setTimeout(() => {
        this.addClue('word');
        this.ui.toast('Deciphered', 'V L O H Q W L X P — three letters back — S I L E N T I U M.');
        this.audio.piano(62, 0.2);
        this.audio.piano(69, 0.16, this.audio.ctx ? this.audio.ctx.currentTime + 0.4 : 0);
        if (!this.flag('sanctum_admitted')) this.setObjective('sanctum', 'Speak tonight\'s word — SILENTIUM — to the Warden at the Sanctum doors, at the head of the ballroom.');
      }, 600);
    } else {
      this.setObjective('decipher', "Decipher the Baron's missive. The Codex Oculi in the Library may hold the key.");
    }
  }

  // ------------------------------------------------------------ dialogue

  startDialogue(id, npc) {
    const tree = DIALOGUES[id];
    if (!tree) return;
    this.dlg = { id, tree, npc };
    this.mode = 'dialogue';
    this.releaseLock();
    this.ui.setPrompt(null);
    if (npc) {
      npc.talking = true;
      npc.lookTarget = this.player.pos;
      // and you look them in the eye
      this.player.char.gaze = npc.char.head.getWorldPosition(new THREE.Vector3());
      this.rig.focus = this.focusPoint(npc);
      // for someone lying down, the way their head points
      this.rig.lookDown = npc.lying ? new THREE.Vector3(0, 1, 0).applyQuaternion(npc.char.root.quaternion).setY(0).normalize() : null;
      const p = this.player;
      p.facing = Math.atan2(npc.pos.x - p.pos.x, npc.pos.z - p.pos.z);
    }
    this.ui.setRoll(null);
    this.gotoNode(tree.start(this));
  }

  gotoNode(key) {
    const node = this.dlg.tree.nodes[key];
    if (!node) return this.closeDialogue();
    if (node.onEnter) node.onEnter(this);
    if (this.ended || this.mode !== 'dialogue') return;
    const text = typeof node.text === 'function' ? node.text(this) : node.text;
    const options = node.options.filter((o) => (!o.cond || o.cond(this)) && !(o.check && this.state.checks[o.check.id] !== undefined));
    if (!options.length) options.push({ text: '(Leave.)', end: true });
    this.ui.showDialogue(node.speaker, text, options, this.state.stats, (o) => this.pickOption(o));
    this.audio.sfx('page');
    // the one speaking talks for about as long as the line takes to read
    if (this.dlg.npc) this.dlg.npc.speakUntil = this.t + Math.min(7.5, Math.max(2.6, text.length / 15));
  }

  pickOption(o) {
    if (this.mode !== 'dialogue') return;
    this.audio.sfx('select');
    let next = o.next;
    if (o.check) {
      const stat = this.state.stats[o.check.stat];
      const r = rollCheck(stat, o.check.dc);
      this.state.checks[o.check.id] = r.success;
      const name = STAT_NAMES[o.check.stat][0];
      this.ui.setRoll(`${name} check — rolled ${r.dice[0]} + ${r.dice[1]} + ${stat} = ${r.total} against ${o.check.dc}: ${r.success ? 'Success' : 'Failure'}`, r.success);
      this.audio.sfx(r.success ? 'success' : 'fail');
      next = r.success ? o.pass : o.fail;
    } else {
      this.ui.setRoll(null);
    }
    if (o.effect) o.effect(this);
    if (this.ended || this.mode !== 'dialogue') return;
    if (o.end || !next) this.closeDialogue();
    else this.gotoNode(next);
  }

  closeDialogue() {
    if (!this.dlg) return;
    const { npc, id } = this.dlg;
    if (npc) {
      npc.talking = false;
      npc.lookTarget = null;
    }
    this.player.char.gaze = null;
    this.dlg = null;
    this.rig.focus = null;
    this.ui.show('dialogue', false);
    this.ui.setRoll(null);
    if (this.mode === 'dialogue') this.mode = 'play';
    const q = this.laterQueue.splice(0);
    for (const fn of q) fn();
    this.afterDialogue(id);
  }

  afterDialogue(id) {
    if (id === 'majordomo' && this.flag('admitted') && !this.flag('intro_done')) {
      this.setFlag('intro_done');
      this.setObjective('mingle', 'Mingle in the ballroom, through the great doors. Someone there may have seen Élise.');
      setTimeout(() => this.ui.toast('The Masque', 'Speak with guests [E]. Hurrying draws attention. The family\'s private rooms are guarded.'), 1200);
    }
    if (id === 'warden' && this.flag('sanctum_admitted') && !this.flag('warden_moved')) {
      this.setFlag('warden_moved');
      this.moveWarden();
    }
    if (id === 'elise' && this.flag('elise_freed') && !this.flag('gm_coming')) {
      this.setFlag('gm_coming');
      this.npcs.eliseStraps.visible = false; // loosened, and fallen away
      this.gmArrival();
    }
    if (this.mode === 'play') this.input.wantLock = true;
    setTimeout(() => this.saveGame(), 1500);
  }

  // having let the guest through, the Warden stands aside from the doors
  moveWarden() {
    const w = this.npcs.named.warden;
    w.pos.set(-2.5, 0, -27.4);
    w.facing = Math.PI / 2;
    w.baseFacing = w.facing;
    w.sync();
  }

  // ------------------------------------------------------------ overlays

  openOverlay(id) {
    this.overlays.push(id);
    this.ui.show(id);
    if (this.mode === 'play') this.mode = 'overlay';
    this.releaseLock();
    this.ui.setPrompt(null);
  }

  closeOverlay() {
    const id = this.overlays.pop();
    if (!id) return;
    this.ui.show(id, false);
    if (id === 'doc' && this.docQueue.length) {
      this.readDoc(this.docQueue.shift());
      return;
    }
    if (!this.overlays.length && this.mode === 'overlay') {
      this.mode = 'play';
      this.input.wantLock = true;
    }
  }

  readDoc(id, fromJournal = false) {
    if (Array.isArray(id)) {
      this.docQueue.push(...id.slice(1));
      id = id[0];
    }
    this.ui.showDoc(id);
    this.audio.sfx('page');
    if (!this.overlays.includes('doc')) this.openOverlay('doc');
    else this.ui.show('doc');
    void fromJournal;
  }

  openJournal() {
    this.ui.renderJournal();
    this.openOverlay('journal');
    this.audio.sfx('page');
  }

  setPaused(on) {
    this.paused = on;
    this.ui.show('pause', on);
    if (on) this.releaseLock();
    else if (this.mode === 'play') this.input.wantLock = true;
  }

  releaseLock() {
    this.input.wantLock = false;
    if (this.input.locked) {
      this.expectUnlock = true;
      this.input.releaseLock();
    }
  }

  onLockChange() {
    if (this.input.locked) {
      this.expectUnlock = false;
      return;
    }
    if (this.expectUnlock) {
      this.expectUnlock = false;
      return;
    }
    if (this.mode === 'play' && !this.paused) {
      this.lockPauseAt = performance.now();
      this.setPaused(true);
    }
  }

  // ------------------------------------------------------------ interactables

  defineInteractables() {
    const I = (this.interactables = []);
    const ex = (id, x, z, label, key, r = 1.4, extra = {}) => I.push({ id, x, z, r, label: () => label, action: () => this.examine(EXAMINE[key]), ...extra });

    // foyer
    ex('front_doors', 0, 6.4, 'Try the front doors', 'front_doors', 1.6);
    ex('mosaic', 0, 0.4, 'Look at the floor', 'mosaic', 0.9);
    ex('armour_l', -3.2, -5.2, 'Examine the statue', 'armour', 1.0);
    ex('armour_r', 3.2, -5.2, 'Examine the statue', 'armour', 1.0);
    ex('p101', -5.2, -5.8, 'Examine the portrait', 'portrait_101', 1.3);
    ex('p102', 5.2, -5.8, 'Examine the portrait', 'portrait_102', 1.3);
    // ballroom
    for (const [x, z] of [[-8.9, -13], [-8.9, -23], [8.9, -13], [8.9, -23]]) ex('mirror' + x + z, x, z, 'Look into the mirror', 'mirror', 1.3);
    ex('musicians', -6.8, -24.6, 'Watch the musicians', 'musicians', 1.8);
    // library
    I.push({
      id: 'codex', x: -17, z: -20.7, r: 1.3,
      label: () => 'Read the Codex Oculi',
      action: () => {
        this.readDoc('codex');
        this.addClue('codex');
        this.addClue('motto');
        this.completeObjective('codex');
      },
    });
    I.push({
      id: 'annals', x: -22.9, z: -16.6, r: 1.4,
      label: () => 'Browse the shelves',
      action: () => { this.readDoc('annals'); this.addClue('annals'); this.addClue('founding_date'); },
    });
    ex('p201', -17, -25.6, 'Examine the portrait above the hearth', 'portrait_201', 1.8);
    ex('globe_l', -12.6, -16.4, 'Examine the globe', 'globe', 1.1);
    ex('owl_l', -21.6, -17.2, 'Examine the owl', 'owl', 1.1);
    // study
    I.push({
      id: 'desk', x: -15, z: 2.35, r: 1.15,
      visible: () => !this.flag('desk_open'),
      label: () => (this.hasItem('hairpin') ? "Pick the drawer's lock with the hairpin" : 'Force the locked drawer [Cunning]'),
      action: () => this.tryDesk(),
    });
    I.push({
      id: 'p301', x: -15, z: 3.75, r: 1.0,
      label: () => 'Examine the portrait of the Baron',
      action: () => {
        this.examine('BARON LUCIEN DE VAUCLAIR. The present head of the house, painted at his desk — this desk. The painter has given him the family\'s eyes: pale, patient, and slightly too bright.');
        this.addClue('saw_baron');
      },
    });
    ex('p302', -11.2, -5.9, 'Examine the small portrait', 'portrait_302', 1.2);
    ex('owl_s', -9.6, -5.4, 'Examine the owl', 'owl', 1.0);
    ex('globe_s', -9.8, 3.2, 'Examine the globe', 'globe', 1.0);
    // gallery
    const gz = [-9.6, -12.6, -15.4, -20.6, -23.4, -26.4];
    gz.forEach((z, i) => ex('p40' + (i + 1), 11.0, z, 'Read the plaque', 'portrait_40' + (i + 1), 1.0));
    ex('bust1', 15.4, -14.5, 'Examine the bust', 'bust', 1.0);
    ex('bust2', 15.4, -21.5, 'Examine the bust', 'bust', 1.0);
    ex('owl_g', 13.5, -17.2, 'Examine the owl', 'owl', 1.0);
    I.push({
      id: 'founder', x: 13.5, z: -27.5, r: 1.5,
      label: () => (this.canSearchFrame() ? 'Look behind the frame' : "Examine the Founder's portrait"),
      action: () => this.founderPortrait(),
    });
    // archive
    for (const z of [-2.6, 1.6]) {
      I.push({
        id: 'ledgers' + z, x: 12.4, z, r: 1.0,
        label: () => 'Read the open ledger',
        action: () => {
          this.examine('Accounts receivable. Columns of names and sums in a copperplate hand. You recognise more of the names than you would like. Several of the debtors are long dead; their debts have simply passed to their children.');
          this.addClue('accounts');
        },
      });
    }
    I.push({
      id: 'vault', x: 18.9, z: -1, r: 1.5,
      visible: () => !this.flag('vault_open'),
      label: () => 'Try the vault dials',
      action: () => this.openKeypad(),
    });
    // vault
    I.push({
      id: 'pedestal', x: 22.4, z: -1, r: 1.2,
      visible: () => !this.hasItem('ledger'),
      label: () => 'Take the Ledger of Debts and the Obsidian Key',
      action: () => this.takeLedger(),
    });
    I.push({
      id: 'wheel_doors', x: 23.35, z: -1, r: 1.5,
      label: () => (this.flag('wheel_doors') && !this.hasItem('tithe_letter') ? 'Reach into the tithe slot' : 'Examine the red doors'),
      action: () => this.wheelDoors(),
    });
    ex('gold', 22.2, -2.9, 'Examine the gold', 'gold', 1.0);
    ex('gold2', 22.2, 0.9, 'Examine the gold', 'gold', 1.0);
    // sanctum
    I.push({
      id: 'gate', x: 6.1, z: -42.5, r: 1.4,
      label: () => (this.hasItem('obsidian_key') ? 'Unlock the iron gate and descend' : 'Examine the iron gate'),
      action: () => this.crypGate(),
    });
    ex('altar', 0, -42.1, 'Examine the altar', 'altar', 1.2);
    // crypt
    I.push({ id: 'stair_up', x: 65.5, z: -31.0, r: 1.4, label: () => 'Climb back to the Sanctum', action: () => this.ascend() });
    I.push({
      id: 'elise', x: 56.4, z: -41.7, r: 1.6,
      visible: () => !this.flag('elise_freed'),
      label: () => 'Wake Élise',
      action: () => this.startDialogue('elise', this.npcs.named.elise),
    });
    for (const [x, z] of [[58, -31.5], [62, -31.5], [55.4, -36], [65.2, -36], [65.2, -40.5], [62, -43.3]]) ex('sarc' + x + z, x, z, 'Examine the sarcophagus', 'sarcophagus', 1.2);
    ex('skulls1', 53.0, -33, 'Examine the ossuary', 'skulls', 1.2);
    ex('skulls2', 53.0, -39, 'Examine the ossuary', 'skulls', 1.2);
    ex('skulls3', 67.0, -44, 'Examine the ossuary', 'skulls', 1.2);

    for (const it of I) it.room = roomAt(it.x, it.z);
  }

  focusPoint(npc) {
    // lying, the shot looks down on her face, not her waist
    if (npc.lying) return npc.char.head.localToWorld(new THREE.Vector3(0, 0.1, 0.06));
    return npc.headWorld();
  }

  examine(text) {
    this.ui.bark('', text, Math.max(4, text.length / 22));
  }

  // a line called out by an NPC (a Sentinel's challenge as he gives chase)
  bark(n, text) {
    const who = n.kind === 'sentinel' || n.kind === 'escort' ? 'A Sentinel' : (n.name || 'A masked guest');
    this.ui.bark(who, text, 2.5);
  }

  canSearchFrame() {
    return this.flag('founder_seen') && (this.flag('hint_notebook') || this.flag('frame_noticed')) && !this.hasItem('notebook');
  }

  founderPortrait() {
    if (this.canSearchFrame()) {
      this.audio.sfx('page');
      this.addItem('notebook');
      this.addClue('notebook');
      this.readDoc('notebook');
      return;
    }
    const first = !this.flag('founder_seen');
    this.setFlag('founder_seen');
    const year = this.knowsYear() ? ' — the year 1776, if you have your Roman numerals right.' : '.';
    let text = `ANSELM DE VAUCLAIR, Founder. "Who opened the Eye." Kalends of May, MDCCLXXVI${year} His painted gaze is fixed on the doors, as if waiting for someone.`;
    if (first && !this.flag('hint_notebook')) {
      const r = rollCheck(this.state.stats.perception, 9);
      if (r.success) {
        this.setFlag('frame_noticed');
        text += ' [Perception] The heavy frame sits a finger\'s width proud of the wall, as if something has been tucked behind it.';
      }
    } else if (this.flag('hint_notebook')) {
      text += ' "Where the Founder keeps his eye on things…"';
    }
    this.examine(text);
    this.addClue('founder_plaque');
  }

  tryDesk() {
    if (this.hasItem('hairpin')) {
      this.audio.sfx('unlock');
      this.examine('The hairpin finds the old lever. A click, soft as a held breath. The drawer slides open.');
      this.openDesk();
      return;
    }
    const r = rollCheck(this.state.stats.cunning, 10);
    if (r.success) {
      this.audio.sfx('unlock');
      this.examine(`[Cunning ${r.total} vs 10] You work the lock with a letter-opener until something gives.`);
      this.openDesk();
    } else {
      this.audio.sfx('fail');
      this.examine(`[Cunning ${r.total} vs 10] The lock rattles loudly and does not give. Perhaps someone in this house has a better tool.`);
      this.addSuspicion(15, 'The rattle of the lock carries.');
    }
  }

  openDesk() {
    this.setFlag('desk_open');
    this.completeObjective('study');
    this.addItem('missive');
    this.addItem('baron_note');
    this.addClue('missive');
    this.addClue('baron_note');
    this.readDoc(['missive', 'baron_note']);
  }

  openKeypad() {
    this.ui.openKeypad((code) => {
      if (code === '1776') {
        this.closeOverlay();
        this.setFlag('vault_open');
        this.world.openDoor(this.world.vaultDoor);
        this.audio.sfx('unlock');
        setTimeout(() => this.audio.sfx('door'), 400);
        this.completeObjective('vault');
        this.ui.toast('The vault', 'The wheel turns. Somewhere inside the door, heavy bolts withdraw.');
      } else {
        this.audio.sfx('fail');
        this.addSuspicion(6, 'The dials clatter in the quiet room.');
        const hints = [];
        if (this.hasClue('vault_hint')) hints.push('"The vault remembers the year the Eye first opened."');
        if (this.hasClue('founder_plaque') || this.hasClue('founding_date')) hints.push('The Founding…');
        this.ui.keypadMsg('The wheel will not turn. ' + hints.join(' '));
      }
    });
    this.openOverlay('keypad');
    if (!this.hasClue('ledger_hint')) this.setObjective('vault', 'Open the vault in the Counting House.');
  }

  takeLedger() {
    this.loot.ledger.visible = false;
    this.loot.key.visible = false;
    this.addItem('ledger');
    this.addItem('obsidian_key');
    this.readDoc('ledger');
    this.completeObjective('vault');
    this.completeObjective('key');
    this.setObjective('elise', this.flag('sanctum_admitted')
      ? 'The Obsidian Key opens the iron gate behind the Sanctum altar. Find Élise below.'
      : 'The Obsidian Key opens the way below the Sanctum. First, get past the Warden.');
  }

  // The red doors behind the Ledger: first the arms, then what came
  // through the slot the other way.
  wheelDoors() {
    if (!this.flag('wheel_doors')) {
      this.setFlag('wheel_doors');
      this.addClue('wheel_doors');
      this.examine(EXAMINE.wheel_doors);
      return;
    }
    if (!this.hasItem('tithe_letter')) {
      this.addItem('tithe_letter');
      this.setFlag('wheel');
      this.addClue('the_wheel');
      this.readDoc('tithe_letter');
      return;
    }
    this.examine('The gilt wheels catch the candlelight, five spokes apiece. However long you look at them, they never quite seem to stop turning.');
  }

  crypGate() {
    if (!this.hasItem('obsidian_key')) {
      this.examine('A stair behind the altar winds down into cold darkness. The iron gate is locked; the keyhole is cut in the shape of an eye. Somewhere far below, water drips.');
      this.addClue('crypt_gate');
      this.completeObjective('below');
      if (!this.flag('vault_open')) this.setObjective('key', 'Find the key to the iron gate behind the Sanctum altar. Perhaps the vault in the Counting House holds it.');
      return;
    }
    this.descend();
  }

  async descend() {
    this.mode = 'scene';
    this.inScene = true;
    this.releaseLock();
    this.audio.sfx('unlock');
    this.ui.fade(true);
    await sleep(1400);
    this.player.teleport(65.5, -32.1, Math.PI);
    this.rig.yaw = Math.PI;
    this.rig.pitch = 0.2;
    this.updateRoom(true);
    this.completeObjective('below');
    if (!this.flag('elise_freed')) this.setObjective('elise', 'Find Élise in the crypt. A Sentinel walks among the tombs.');
    await sleep(600);
    this.ui.fade(false);
    await sleep(800);
    this.inScene = false;
    this.mode = 'play';
    this.input.wantLock = true;
  }

  async ascend() {
    this.mode = 'scene';
    this.inScene = true;
    this.releaseLock();
    this.ui.fade(true);
    await sleep(1300);
    this.player.teleport(5.6, -42.5, -Math.PI / 2);
    this.rig.yaw = -Math.PI / 2;
    this.updateRoom(true);
    await sleep(500);
    this.ui.fade(false);
    await sleep(700);
    this.inScene = false;
    this.mode = 'play';
    this.input.wantLock = true;
  }

  admitToSanctum() {
    this.setFlag('sanctum_admitted');
    this.world.openDoor(this.world.sanctumDoor);
    this.audio.sfx('door');
    this.completeObjective('sanctum');
    this.completeObjective('mingle');
    this.setObjective('below', 'Find the way below the Sanctum. Whatever you do, do not cross the circle.');
  }

  gmArrival() {
    this.mode = 'scene';
    this.inScene = true;
    this.releaseLock();
    const gm = this.npcs.named.gm;
    const p = this.player.pos;
    gm.hidden = false;
    gm.char.root.visible = true;
    gm.pos.set(65.5, 0, -31.3);
    gm.facing = Math.PI;
    gm.sync();
    const via = [{ x: 65.6, z: -33.4 }, { x: 62.1, z: -36.1 }, { x: 60.0, z: -39.8 }];
    const last = via[via.length - 1];
    const dx = last.x - p.x, dz = last.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const final = { x: p.x + (dx / d) * 2.3, z: p.z + (dz / d) * 2.3 };
    let started = false;
    const begin = () => {
      if (started) return;
      started = true;
      this.sceneFocus = null;
      this.inScene = false;
      this.mode = 'play';
      this.startDialogue('grandmaster', gm);
    };
    gm.script = { path: d > 2.4 ? [...via, final] : via.slice(0, 2), done: begin };
    // his Sentinels halt a pace behind him, one at either shoulder
    const end = d > 2.4 ? final : via[1];
    const bl = Math.hypot(end.x - p.x, end.z - p.z) || 1;
    const ux = (end.x - p.x) / bl, uz = (end.z - p.z) / bl;
    this.npcs.escorts.forEach((e, i) => {
      const s = i ? 1 : -1;
      e.hidden = false;
      e.char.root.visible = true;
      e.pos.set(65.5 + s * 0.9, 0, -30.8);
      e.sync();
      const path = [{ x: 65.6 + s * 0.9, z: -33.6 }, { x: 62.1 + s * 1.0, z: -36.6 }];
      if (d > 2.4) path.push({ x: 60.0 + s * 0.5, z: -39.4 - s * 0.5 }, { x: end.x + ux * 1.3 - uz * s * 0.95, z: end.z + uz * 1.3 + ux * s * 0.95 });
      e.script = { path };
    });
    this.sceneFocus = gm;
    this.audio.sfx('gong');
    // should his way be blocked, he speaks from where he stands; counted in
    // the game's own time, so a slow frame rate never cuts his walk short
    const t0 = this.t;
    const watch = () => { if (started) return; if (this.t - t0 > 14) begin(); else setTimeout(watch, 250); };
    setTimeout(watch, 250);
  }

  // He lifts the golden mask up and away from his face, and lowers it out of
  // sight: what is under it is not the Baron's.
  unmaskGM() {
    const mask = this.npcs.named.gm && this.npcs.named.gm.char.mask;
    if (!mask || !mask.visible || mask.userData.lifting) return;
    mask.userData.lifting = true;
    const p0 = mask.position.clone(), t0 = this.t;
    mask.onBeforeRender = () => {
      const k = Math.min(1, (this.t - t0) / 1.1), e = k * k * (3 - 2 * k);
      mask.position.set(p0.x, p0.y + 0.1 * Math.sin(e * Math.PI * 0.6) - 0.3 * e * e, p0.z + 0.16 * e);
      mask.rotation.x = -1.1 * e;
      mask.updateMatrixWorld();
      if (k >= 1) mask.visible = false;
    };
  }

  // ------------------------------------------------------------ failure & endings

  async caught(reason) {
    if (this.inScene || this.ended) return;
    this.inScene = true;
    if (this.dlg) this.closeDialogue();
    while (this.overlays.length) this.closeOverlay();
    this.mode = 'scene';
    this.releaseLock();
    this.audio.sfx('caught');
    this.rig.shake = 0.5;
    this.ui.fade(true, true);
    if (this.state.warnings <= 0) {
      this.ui.card(`<span class="big">Unmasked</span>${reason}`);
      await sleep(2600);
      this.inScene = false;
      this.ending('unmasked');
      return;
    }
    this.state.warnings--;
    this.ui.card(`<span class="big">Seen</span>${reason} Gloved hands close on your arms.`);
    await sleep(3200);
    this.ui.card('The Majordomo appears at your side, unhurried. <br>"Our guest has lost their way. Allow me."<br><br>He walks you back to the foyer, his hand never once leaving your elbow.<br>"There will not be a second misunderstanding."');
    this.player.teleport(0, 2.2, Math.PI);
    this.rig.yaw = Math.PI;
    this.npcs.resetSentinels();
    const md = this.npcs.named.majordomo;
    md.pos.set(1.2, 0, 2.6);
    md.facing = -Math.PI / 2;
    md.baseFacing = md.facing;
    md.sync();
    this.state.suspicion = 30;
    this.updateRoom(true);
    await sleep(5200);
    this.ui.card(null);
    await sleep(800);
    this.ui.fade(false);
    await sleep(700);
    this.inScene = false;
    this.mode = 'play';
    this.input.wantLock = true;
  }

  async ending(id) {
    if (this.ended) return;
    this.ended = true;
    this.clearSave();
    if (this.dlg) {
      this.dlg = null;
      this.ui.show('dialogue', false);
    }
    this.mode = 'ending';
    this.releaseLock();
    this.ui.fade(true, id === 'unmasked');
    if (id === 'unmasked' || id === 'initiate') this.audio.sfx('gong');
    else this.audio.sfx('level');
    await sleep(2200);
    const e = ENDINGS[id];
    $('ending-title').textContent = e.title;
    $('ending-body').textContent = e.body;
    const mins = Math.floor((performance.now() - this.startTime) / 60000);
    $('ending-stats').textContent = `Clues uncovered: ${this.state.clues.length} of ${Object.keys(CLUES).length} · Insight ${this.state.level} · ${mins} minutes in the château`;
    this.ui.show('hud', false);
    this.screen('ending');
    this.ui.card(null);
    this.ui.fade(false);
  }

  // ------------------------------------------------------------ frame

  frame() {
    this.clock.update();
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.t += dt;
    CHAR_CLOCK.t = this.t;
    const input = this.input;
    this.handleKeys(input);
    if (!this.probe && this.t > 0.15) this.captureProbe();
    if (this.painting !== false && this.t > 0.05) this.painting = paintNext(this.renderer, this.scene.environment);
    const live = ['play', 'dialogue', 'scene', 'overlay'].includes(this.mode) && !this.paused;
    if (live) this.update(dt);
    else if (this.mode === 'title' || this.mode === 'create' || this.mode === 'letter') this.attract(dt);
    this.ui.tick(dt);
    const g = this.post.grade.uniforms;
    g.time.value = this.t;
    this.post.vol.material.uniforms.time.value = this.t;
    this.dust.update(this.t, this.camera);
    this.suspSmooth = damp(this.suspSmooth, this.state.suspicion / 100, 3, dt);
    g.suspicion.value = this.mode === 'ending' ? 0 : this.suspSmooth;
    const f = this.rig.focus;
    this.post.focusOn((this.mode === 'dialogue' || this.mode === 'scene') && f ? this.camera.position.distanceTo(f) : 0);
    // the live floor mirror, wherever the camera stands on polished wood or marble
    const here = ROOMS[roomAt(this.camera.position.x, this.camera.position.z)];
    this.mirror.enabled = this.probe && this.post.quality === 'high' && !!here && (here.floor === 'marble' || here.floor === 'parquet');
    this.updateOccluders();
    this.lights.tickShadow(this.perf.settings.shadowEvery);
    this.mirror.render(this.scene, this.camera);
    // (the mirror's render has just brought every matrix up to date)
    this.scene.matrixWorldAutoUpdate = !this.mirror.uniforms.uReflOn.value;
    this.post.composer.render(dt);
    this.scene.matrixWorldAutoUpdate = true;
    this.perf.frame(!this.probe || this.painting !== false || !LOD.done);
    input.endFrame();
  }

  // The figures nearest the camera shade the room's baked light about them
  // (src/gi.js): the floor round a gown's hem, the wall a guest stands by,
  // the near side of a partner's skirt.
  updateOccluders() {
    const cols = (this._occ ||= []);
    cols.length = 0;
    if (!this.baking && this.npcs && this.player) {
      const cam = this.camera.position, v = (this._occV ||= new THREE.Vector3());
      const add = (ch, pose) => {
        if (!ch.root.visible) return;
        ch.root.getWorldPosition(v);
        if (!this.visibleRooms.has(roomAt(v.x, v.z))) return;
        const b = ch.opts.build, k = ch.opts.scale || 1;
        const sit = pose === 'sit', kneel = pose === 'kneel';
        cols.push({
          x: v.x, z: v.z,
          r: (b === 'gown' ? 0.44 : b === 'robe' ? 0.33 : 0.24) * k * (sit ? 1.2 : 1),
          top: v.y + (sit ? 1.05 : kneel ? 0.95 : 1.42) * k,
          d: (v.x - cam.x) ** 2 + (v.z - cam.z) ** 2,
        });
      };
      add(this.player.char, null);
      for (const n of this.npcs.all) add(n.char, n.pose);
      cols.sort((a, b) => a.d - b.d);
    }
    GI.setOccluders(cols);
  }

  // Bake the irradiance volumes (src/gi.js). Run from a script; it returns
  // the probes to save as public/assets/gi.json. The first pass sees the
  // candles' direct light, each further pass the previous one's bounce too.
  async bakeGI({ spacing = 2.6, size = 16, passes = 2, rooms = Object.keys(ROOMS), log = () => {} } = {}) {
    const hidden = this.probeHidden();
    const was = hidden.map((o) => o.visible);
    for (const o of hidden) o.visible = false;
    const fog = this.scene.fog;
    this.scene.fog = null;
    const key = this.playerLight.intensity, rim = this.rimLight.intensity;
    this.playerLight.intensity = this.rimLight.intensity = 0;
    const auto = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    const env = GI.envDiffuse;
    GI.envDiffuse = 0;
    this.baking = true;
    GI.setOccluders([]);
    this.hemi.intensity = GI_HEMI;
    const plans = Object.fromEntries(rooms.map((id) => [id, probeGrid(ROOMS[id], spacing)]));
    let data = null;
    for (let pass = 0; pass < passes; pass++) {
      GI.gain = pass === 0 ? 0 : 1;
      const out = { spacing, rooms: {} };
      for (const id of rooms) {
        const P = plans[id];
        const vis = neighbours(id);
        for (const [rid, g] of Object.entries(this.world.roomGroups)) g.visible = vis.has(rid);
        const sh = [];
        for (const at of P.pos) {
          for (let k = 0; k < 2; k++) {
            this.lights.timer = 0;
            this.lights.update(1, 0, at, vis);
          }
          this.renderer.shadowMap.needsUpdate = this.lights.spot.light.shadow.needsUpdate = true;
          const c = await captureSH(this.renderer, this.scene, at, size);
          for (const v of c) sh.push(+v.toPrecision(4));
        }
        out.rooms[id] = { min: P.min, max: P.max, res: P.res, sh };
        log(`gi pass ${pass} ${id} ${P.pos.length}`);
      }
      data = out;
      applyGI(data);
    }
    hidden.forEach((o, i) => { o.visible = was[i]; });
    this.scene.fog = fog;
    this.playerLight.intensity = key;
    this.rimLight.intensity = rim;
    this.renderer.shadowMap.autoUpdate = auto;
    GI.envDiffuse = env;
    this.baking = false;
    this.useGI(data);
    this.lights.timer = 0;
    this.applyVisibility();
    return data;
  }

  // Light the house from its baked probes, in place of the flat fill.
  useGI(data) {
    const off = new URLSearchParams(location.search).get('gi') === '0';
    if (!data || off) {
      GI.gain = 0;
      GI.envDiffuse = 1;
      this.hemi.intensity = 0.6;
      return;
    }
    applyGI(data);
    GI.gain = GI_GAIN;
    GI.envDiffuse = GI_ENV;
    this.hemi.intensity = GI_HEMI;
  }

  // Reflection probes: each state room is captured once into a cube map,
  // with its own candles lit and the guests stepped out of frame, then
  // box-projected onto its polished floor (and the ballroom's pier
  // mirrors), so the chandeliers and columns reflect where they stand.
  // What a probe should not see: the figures, the dust, the mirrors, the
  // flames themselves and the small things that stand right against a light.
  probeHidden() {
    const hidden = [this.player.char.root, ...this.npcs.all.map((n) => n.char.root), ...this.world.mirrors, this.dust.points];
    // Flames (the candle sprites, the oil lamps' emissive wicks) stand in
    // the middle of a room, not on its walls: box-projected, their glare
    // would float in the floor as orbs far from the lamp that made it.
    // Lamps and candlesticks sit right against their light: in a cube map
    // they burn white, and box projection smears them into orbs on the
    // floor. Small meshes close to a source are left out of the capture.
    const srcs = this.lights.sources;
    const c = new THREE.Vector3();
    this.scene.traverse((o) => {
      if ((o.isPoints && this.lights.flameMaterials.includes(o.material)) || (o.isMesh && /flame/i.test(o.material.name || ''))) {
        hidden.push(o);
        return;
      }
      if (!o.isMesh || !o.geometry || o.isInstancedMesh) return;
      const g = o.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      if (!g.boundingSphere) return;
      const r = g.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis();
      if (r > 0.7) return;
      c.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
      for (const s of srcs) {
        if (s.pos.distanceToSquared(c) < (r + 0.4) ** 2) {
          hidden.push(o);
          break;
        }
      }
    });
    return hidden;
  }

  captureProbe() {
    this.probe = true;
    const m = materials();
    const hidden = this.probeHidden();
    const was = hidden.map((o) => o.visible);
    for (const o of hidden) o.visible = false;
    const rooms = ['ballroom', 'foyer', 'gallery', 'library', 'study'];
    const probes = {};
    for (const id of rooms) {
      const R = ROOMS[id];
      const at = new THREE.Vector3((R.x0 + R.x1) / 2, Math.min(2.6, R.h * 0.4), (R.z0 + R.z1) / 2);
      const vis = neighbours(id);
      for (const [rid, g] of Object.entries(this.world.roomGroups)) g.visible = vis.has(rid);
      this.lights.timer = 0;
      this.lights.update(1, this.t, at, vis);
      const env = captureProbe(this.renderer, this.scene, at);
      const min = new THREE.Vector3(R.x0, 0, R.z0), max = new THREE.Vector3(R.x1, R.h, R.z1);
      probes[id] = { env, min, max, at };
      const floor = m[R.floor];
      const g = this.world.roomGroups[id];
      let mat = null, inlay = null;
      for (const o of g.children) {
        if (!o.isMesh) continue;
        if (o.material === m.mosaic) {
          // the inlaid eye reflects the same room, a little less sharply
          inlay ||= Object.assign(boxProjected(m.mosaic, env, min, max, at, 0.6, this.mirror.uniforms, { gain: 3, blur: 10 }), { roughness: 0.32 });
          o.material = inlay;
          this.mirror.receivers.push(o);
        }
        if (o.material !== floor) continue;
        if (!mat) {
          const marble = R.floor === 'marble';
          const tiles = { white: m.marbleWhite, black: m.marbleBlack, tintW: new THREE.Color(0.79, 0.77, 0.74), tintB: new THREE.Color(0.76, 0.76, 0.76) };
          mat = boxProjected(floor, env, min, max, at, marble ? 0.75 : 0.6, this.mirror.uniforms, marble ? { gain: 14, blur: 5, grid: 4, tiles } : { gain: 3.5, blur: 12 });
          if (marble) mat.roughness = 1.1; // polished: show the chandeliers
          if (mat.specularIntensity !== undefined) mat.specularIntensity = marble ? 1 : 0.7;
        }
        o.material = mat;
        this.mirror.receivers.push(o);
      }
    }
    hidden.forEach((o, i) => { o.visible = was[i]; });
    this.lights.timer = 0;
    this.applyVisibility();
    const P = probes.ballroom;
    let mirror = null;
    for (const o of this.world.mirrors) {
      o.traverse((c) => {
        if (!c.isMesh) return;
        if (!mirror) {
          mirror = boxProjected(c.material, P.env, P.min, P.max, P.at, 0.42);
          mirror.color.setRGB(0.82, 0.78, 0.72); // old silvering: a little dimmer and warmer
          // glass that reflects each candle and the chandeliers crisply, not
          // as a glowing smear across the pane
          mirror.roughness = 0.12;
          // The probe already shows the chandeliers in the glass; the punctual
          // lights' own highlight on near-perfect silvering is a white-hot dot
          // that the bloom spreads over half the screen, so leave it out.
          const probeHook = mirror.onBeforeCompile;
          mirror.onBeforeCompile = (sh, r) => {
            probeHook(sh, r);
            sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n\treflectedLight.directSpecular *= 0.03;');
          };
          mirror.customProgramCacheKey = () => 'boxprobe-mirror';
        }
        c.material = mirror;
      });
    }
    // compile the figures' dissolve variants now, so the first guest the
    // camera backs into does not stall the frame while its shaders build:
    // stand-ins wearing each variant, lit as the château is, compiled into
    // the scene pass's own float target (drawn to the canvas they would
    // build the tone-mapped variants the game never uses)
    const figures = [this.player.char, ...this.npcs.all.map((n) => n.char)];
    const warm = new THREE.Scene();
    for (const c of figures) {
      setDissolve(c, 0.5);
      c.root.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.material) warm.add(new THREE.Mesh(o.geometry, o.material)); });
    }
    const rt = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.post.composer.readBuffer);
    this.renderer.compile(warm, this.camera, this.scene);
    this.renderer.setRenderTarget(rt);
    for (const c of figures) setDissolve(c, 1);
  }

  // Slow camera drift through the ballroom behind the title screens.
  attract(dt) {
    const a = this.t * 0.04;
    this.camera.position.set(Math.sin(a) * 4, 2.4 + Math.sin(this.t * 0.2) * 0.3, -14 + Math.cos(a) * 3);
    // a slow crane: the dancers, then up to the chandeliers and the painted sky
    this.camera.lookAt(0, 3.6 + Math.sin(this.t * 0.06) * 1.2, -22);
    this.visibleRooms = neighbours('ballroom');
    this.applyVisibility();
    this.npcs.update(dt, this.t, this);
    this.lights.update(dt, this.t, this.camera.position, this.visibleRooms);
    this.audio.mix({ ambient: 0.5, waltz: 0.6, waltzMuffle: true, chant: 0.05, crypt: 0, tension: 0 });
  }

  handleKeys(input) {
    const mode = this.mode;
    if (this.paused) {
      if (input.hit('Escape') && performance.now() - (this.lockPauseAt || 0) > 300) this.setPaused(false);
      return;
    }
    if (mode === 'play') {
      if (input.hit('KeyE') || input.hit('Enter')) this.interact();
      if (input.hit('KeyJ') || input.hit('Tab') || input.hit('KeyI')) this.openJournal();
      if (input.hit('Escape')) this.setPaused(true);
      this.ui.clickHint(!input.locked && !input.lockFailed && input.wantLock);
    } else if (mode === 'dialogue') {
      const n = this.ui.dlgOptions.length;
      for (let i = 1; i <= 9; i++) if (input.hit('Digit' + i) || input.hit('Numpad' + i)) if (i <= n) return this.pickOption(this.ui.dlgOptions[i - 1]);
      if (input.hit('ArrowDown') || input.hit('KeyS')) this.ui.highlight(((this.ui.hl ?? -1) + 1) % n);
      if (input.hit('ArrowUp') || input.hit('KeyW')) this.ui.highlight(((this.ui.hl ?? 0) - 1 + n) % n);
      if ((input.hit('Enter') || input.hit('KeyE') || input.hit('Space')) && this.ui.hl >= 0) this.pickOption(this.ui.dlgOptions[this.ui.hl]);
      this.ui.clickHint(false);
    } else if (mode === 'overlay') {
      const top = this.overlays[this.overlays.length - 1];
      if (input.hit('Escape')) this.closeOverlay();
      else if (top === 'doc' && (input.hit('KeyE') || input.hit('Enter') || input.hit('Space'))) this.closeOverlay();
      else if (top === 'journal' && (input.hit('KeyJ') || input.hit('Tab') || input.hit('KeyI'))) this.closeOverlay();
      else if (top === 'keypad') {
        for (let i = 0; i <= 9; i++) if (input.hit('Digit' + i) || input.hit('Numpad' + i)) this.ui.keypadDigit(i);
        if (input.hit('Enter')) document.getElementById('btn-keypad-try').click();
      }
      this.ui.clickHint(false);
    } else {
      this.ui.clickHint(false);
    }
  }

  interact() {
    const it = this.currentInteractable;
    if (!it) return;
    this.audio.sfx('select');
    if (!it.npc && it.x !== undefined) {
      // things to look at are looked at; things to handle get a hand put out
      const label = it.label ? it.label() : '';
      const look = /^(Look|Watch|Read|Climb|Descend)|portrait/i.test(label);
      this.player.gestureTo(it.x, it.z, { reach: !look, height: it.reachH ?? 1.05 });
    }
    it.action();
  }

  findInteractable() {
    const p = this.player.pos;
    const fx = Math.sin(this.player.facing), fz = Math.cos(this.player.facing);
    let best = null, bestScore = Infinity;
    const consider = (it, x, z, r) => {
      const dx = x - p.x, dz = z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > r) return;
      const facing = d < 0.4 ? 1 : (dx * fx + dz * fz) / d;
      if (facing < -0.2) return;
      const score = d - facing * 0.6;
      if (score < bestScore) { bestScore = score; best = it; }
    };
    for (const it of this.interactables) {
      if (!this.visibleRooms.has(it.room)) continue;
      if (it.visible && !it.visible()) continue;
      consider(it, it.x, it.z, it.r);
    }
    for (const n of this.npcs.all) {
      if (n.hidden || n.kind === 'sentinel' || n.lying || n.dancing || n.musician) continue;
      if (!this.visibleRooms.has(n.room)) continue;
      if (n.id && DIALOGUES[n.id]) {
        consider({ npc: n, label: () => 'Speak with ' + n.name, action: () => this.startDialogue(n.id, n) }, n.pos.x, n.pos.z, 1.9);
      } else if (n.murmur) {
        consider({ npc: n, label: () => 'Listen to the guest', action: () => this.listen(n) }, n.pos.x, n.pos.z, 1.6);
      }
    }
    return best;
  }

  listen(n) {
    this.ui.bark('A masked guest', n.murmur, 5);
    n.lookTarget = this.player.pos;
    if (n.murmur.includes('girl here on Tuesday') && !this.flag('heard_girl')) {
      this.setFlag('heard_girl');
      this.gainXP(5);
    }
  }

  updateRoom(force = false) {
    const room = this.player.room;
    if (room !== this.lastRoom || force) {
      const changed = room !== this.lastRoom;
      this.lastRoom = room;
      const R = ROOMS[room];
      if (changed) {
        this.saveGame();
        const restricted = R.restricted && !(room === 'sanctum' && this.flag('sanctum_admitted'));
        // (not over a conversation: the name can wait for the next room)
        if (this.mode !== 'dialogue') this.ui.showLocation(R.name, restricted ? 'Private — guests are not permitted here' : '');
        if (!this.visited) this.visited = new Set();
        if (!this.visited.has(room)) {
          this.visited.add(room);
          if (room === 'sanctum') setTimeout(() => this.examine('Twelve robed figures kneel in a ring of candles about a man in scarlet and gold. Their chant rises and falls like breathing. No one turns to look at you. Yet.'), 1500);
          if (room === 'crypt') setTimeout(() => this.examine('Cold. Water drips somewhere in the dark. Among the tombs, candles burn around a stone bier — and on it, a figure in a white mask.'), 1200);
        }
      }
      this.visibleRooms = neighbours(room);
      this.applyVisibility();
    }
  }

  applyVisibility() {
    const vis = this.visibleRooms;
    for (const [id, g] of Object.entries(this.world.roomGroups)) g.visible = vis.has(id);
    for (const s of this.npcs.sentinels) s.char.root.visible = vis.has(s.room);
    // a room come into view brings its own shadows with it
    const key = [...vis].join();
    if (key !== this.shownRooms) this.lights.spot.light.shadow.needsUpdate = true;
    this.shownRooms = key;
  }

  isViolating() {
    const r = this.player.room;
    if (r === 'sanctum') return !this.flag('sanctum_admitted');
    return !!ROOMS[r]?.restricted;
  }

  update(dt) {
    const input = this.input;
    const playing = this.mode === 'play';
    if (playing && (this.saveTimer = (this.saveTimer || 0) + dt) > 45) this.saveGame();
    this.rig.handleInput(input, dt, playing);
    this.player.update(dt, input, this.rig.yaw, playing, this.rig.pitch);

    // keep the player out of other bodies
    for (const n of this.npcs.all) {
      if (n.hidden || n.lying || !this.visibleRooms.has(n.room)) continue;
      const dx = this.player.pos.x - n.pos.x, dz = this.player.pos.z - n.pos.z;
      const d = Math.hypot(dx, dz);
      const min = 0.62;
      if (d < min && d > 1e-4) {
        this.player.pos.x = n.pos.x + (dx / d) * min;
        this.player.pos.z = n.pos.z + (dz / d) * min;
        resolveCircle(this.player.pos, this.player.radius);
      }
    }
    this.player.char.root.position.copy(this.player.pos);
    this.player.room = roomAt(this.player.pos.x, this.player.pos.z) || this.player.room;
    this.updateRoom();
    for (const s of this.npcs.sentinels) s.char.root.visible = this.visibleRooms.has(s.room);

    this.npcs.update(dt, this.t, this);
    this.world.animateDoors(dt);
    const focus = this.player.headPos();
    this.lights.update(dt, this.t, focus, this.visibleRooms);
    // a soft key light hovering behind the player's shoulder, toward the
    // camera but swung well off its axis (to the left, across the room's
    // own light) and raised, so it models the coat's back and shoulders
    // (light from the lens flattens them; at a lesser swing and strength
    // the dark wool still read as a flat bag) and one side falls away
    // into shade
    const cx = this.camera.position.x - this.player.pos.x, cz = this.camera.position.z - this.player.pos.z;
    const cl = Math.hypot(cx, cz) || 1;
    const ka = -1.2, kc = Math.cos(ka), ks = Math.sin(ka);
    const kx = (cx * kc + cz * ks) / cl, kz = (-cx * ks + cz * kc) / cl;
    this.playerLight.position.set(this.player.pos.x + kx * 1.2, 2.55, this.player.pos.z + kz * 1.2);
    this.playerLight.target.position.set(this.player.pos.x, 1.15, this.player.pos.z);
    this.playerLight.target.updateMatrixWorld();

    if (this.dlg && this.dlg.npc) this.rig.focus = this.focusPoint(this.dlg.npc);
    if (this.sceneFocus) this.rig.focus = this.sceneFocus.headWorld();
    this.rig.update(dt, this.player);
    // in conversation the same lamp turns to the speaker: a warm key from
    // over the camera's shoulder, so a face turned from the candles still
    // reads, and the folds of a black cloak catch some light
    const kb = this.rig.blend, kf = this.rig.focus;
    if (kf && kb > 0.001) {
      const to = this._keyDir || (this._keyDir = new THREE.Vector3());
      to.copy(this.camera.position).sub(kf);
      to.y = 0;
      to.normalize();
      // swung off the lens axis, on the side away from the player, whose
      // head would otherwise sit in front of the lamp and flare the frame
      // (well round to the side and above, as a painter sets his sitter
      // by the window: the far cheek, the nose's side and the jaw fall into
      // shade and the face has a form; nearer the lens it lit the face
      // full on, flat and white as a doll's)
      const pp = this.player.pos;
      let kx = 0, kz = 0, far = -1, ka = 0;
      for (const a of [1.1, -1.1]) {
        const c = Math.cos(a), s = Math.sin(a);
        const x = kf.x + (to.x * c + to.z * s) * 1.25, z = kf.z + (-to.x * s + to.z * c) * 1.25;
        const d = Math.hypot(x - pp.x, z - pp.z);
        if (d > far) { far = d; kx = x; kz = z; ka = a; }
      }
      const tx = to.x, tz = to.z;
      this.playerLight.position.lerp(to.set(kx, kf.y + 0.55, kz), kb);
      this.playerLight.target.position.lerp(to.copy(kf).setY(kf.y - 0.3), kb);
      this.playerLight.target.updateMatrixWorld();
      // the rim: behind the speaker, across from the key, above the head
      const ra = -Math.sign(ka) * (Math.PI - 0.6), rc = Math.cos(ra), rs = Math.sin(ra);
      this.rimLight.position.set(kf.x + (tx * rc + tz * rs) * 1.1, kf.y + 0.5, kf.z + (-tx * rs + tz * rc) * 1.1);
      this.rimLight.target.position.copy(kf).setY(kf.y - 0.2);
      this.rimLight.target.updateMatrixWorld();
    }
    this.rimLight.intensity = kf && kb > 0.001 ? 7 * kb : 0;
    // (walking, and seen from behind, strong enough over the room's warm
    // bounce light to model the coat's back: the blades, the gathers over
    // the waist, the seams; at 6 the dark wool still read as a flat grey
    // slab from close behind. Seen from the front, where the white mask,
    // jabot and stockings need no help, it stays at 6. In conversation it
    // eases to the face's key, as before)
    const pf = this.player.facing;
    const behind = THREE.MathUtils.smoothstep(-(Math.sin(pf) * cx + Math.cos(pf) * cz) / cl, -0.2, 0.6);
    this.playerLight.intensity = (6 + 5 * behind) * (1 - kb) + 2.4 * kb;
    // and the room's own soft fill eased off behind the speaker, so the
    // face's shade side stays a shade
    this.scene.environmentIntensity = 0.45 * (1 - 0.3 * kb);
    WIG_KEY.value.copy(this.playerLight.position);
    // guests standing where the conversation camera sits, or between it and
    // the speaker, step out of shot; while walking, one the camera has
    // backed into, or who stands just in front of the lens hiding the
    // player, is not drawn either
    const cam = this.camera.position, foc = this.rig.focus;
    const talk = this.rig.blend > 0.05;
    const aim = talk ? foc : this.player.pos;
    const sx = aim ? aim.x - cam.x : 0, sz = aim ? aim.z - cam.z : 0;
    const sl = sx * sx + sz * sz || 1;
    for (const n of this.npcs.all) {
      const dx = n.pos.x - cam.x, dz = n.pos.z - cam.z;
      let block = false;
      // (one lying on a bier is below the lens, and never in the way)
      if (!(this.dlg && n === this.dlg.npc) && n !== this.sceneFocus && !n.lying && cam.y < 2.4) {
        const t = (dx * sx + dz * sz) / sl;
        const ex = dx - sx * t, ez = dz - sz * t;
        if (talk) block = dx * dx + dz * dz < 0.5 || (foc && t > 0 && t < 0.9 && ex * ex + ez * ez < 0.42 * 0.42);
        else block = dx * dx + dz * dz < 0.3 || (t > 0 && t < 0.8 && dx * dx + dz * dz < 2.2 * 2.2 && ex * ex + ez * ez < 0.32 * 0.32);
      }
      // dissolve out over a fifth of a second, back in a little slower;
      // sentinels have their room visibility reset every frame, so only
      // a figure we hid ourselves counts as one that would be drawn
      const shown = n.char.root.visible || (n.camHidden && !this.npcs.sentinels.includes(n));
      if (!shown) {
        n.camFade = block ? 0 : 1;
        n.camHidden = false;
        setDissolve(n.char, 1);
        continue;
      }
      const f = n.camFade ?? 1;
      n.camFade = block ? Math.max(0, f - dt * 5) : Math.min(1, f + dt * 3.5);
      n.char.root.visible = n.camFade > 0.02;
      n.camHidden = !n.char.root.visible;
      setDissolve(n.char, n.camFade);
    }
    if (this.rig.fovChanged) {
      this.rig.fovChanged = false;
      this.lensChanged();
    }

    if (playing && !this.inScene) this.rules(dt);
    this.updateHUD(dt);
    this.updateAudio(dt);
    this.updateFog(dt);
  }

  rules(dt) {
    const s = this.state;
    const p = this.player;
    // IV. In the Sanctum, the circle is not crossed.
    if (p.room === 'sanctum' && Math.hypot(p.pos.x, p.pos.z + 37) < 4.0) {
      this.caught('You have crossed the circle. The chant stops. Every mask in the Sanctum turns toward you.');
      return;
    }
    // II. No guest shall run within these halls.
    let noticed = false;
    if (p.mode === 'hurry' && p.moving && !ROOMS[p.room].restricted) {
      for (const n of this.npcs.all) {
        if (n.hidden || n.kind === 'sentinel' || n.lying || n.room !== p.room) continue;
        if (n.pos.distanceTo(p.pos) < 7) { noticed = true; break; }
      }
      if (noticed) {
        this.addSuspicion(4.5 * dt, null, true);
        this.hurryBark = (this.hurryBark || 0) - dt;
        if (this.hurryBark <= 0) {
          this.hurryBark = 7;
          const lines = ['"Running? At the Masque?"', '"How very… energetic."', '"Someone is in a hurry tonight."', '"One does not run in this house, darling."'];
          this.ui.bark('A guest', lines[Math.floor(Math.random() * lines.length)], 2.5);
        }
      }
    }
    // Suspicion fades while nobody is watching.
    if (!this.sentinelSeeing && !noticed) {
      this.unseen += dt;
      if (this.unseen > 2.5) {
        const rate = this.state.background === 'physician' ? 6 : 3;
        s.suspicion = Math.max(0, s.suspicion - rate * dt);
      }
    } else this.unseen = 0;
    if (s.suspicion >= 100) this.caught('You have been recognised.');
  }

  updateHUD() {
    const s = this.state;
    this.ui.setSuspicion(s.suspicion, s.warnings);
    if (this.mode === 'play') {
      const it = this.findInteractable();
      this.currentInteractable = it;
      this.ui.setPrompt(it ? it.label() : null);
    } else {
      this.currentInteractable = null;
      this.ui.setPrompt(null);
    }
    // sentinel awareness eyes
    const list = [];
    const v = new THREE.Vector3();
    for (const n of this.npcs.sentinels) {
      if ((n.eyeLevel || 0) < 0.04 || !n.char.root.visible) continue;
      v.set(n.pos.x, 2.25 * 1.08, n.pos.z).project(this.camera);
      if (v.z > 1) continue;
      list.push({ x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, level: n.eyeLevel });
    }
    this.ui.updateEyes(list);
  }

  updateAudio(dt) {
    const room = this.player.room;
    let waltz = 0, muffle = true, chant = 0, crypt = 0, ambient = 0.55;
    if (room === 'ballroom') {
      const d = Math.hypot(this.player.pos.x + 7.3, this.player.pos.z + 26.5);
      waltz = clamp(1.1 - d / 30, 0.45, 1);
      muffle = false;
      chant = this.flag('sanctum_admitted') ? 0.25 : 0.08;
    } else if (room === 'crypt') {
      crypt = 1;
      chant = 0.12;
      ambient = 0.35;
    } else if (room === 'sanctum') {
      chant = 1;
      waltz = 0.15;
    } else if (neighbours('ballroom').has(room)) {
      waltz = 0.4;
    } else {
      waltz = 0.15;
    }
    if (this.mode === 'ending') { waltz = 0; chant = 0; crypt = 0; }
    const tension = clamp(this.state.suspicion / 100 + (this.sentinelChasing ? 0.3 : 0), 0, 1);
    this.audio.mix({ ambient, waltz, waltzMuffle: muffle, chant, crypt, tension, dt });
  }

  updateFog(dt) {
    const R = ROOMS[this.player.room];
    const fog = this.scene.fog;
    fog.density = damp(fog.density, R.fog, 1.5, dt);
    this.fogColor.set(R.fogColor || 0x050304);
    fog.color.lerp(this.fogColor, 1 - Math.exp(-1.5 * dt));
    this.scene.background.copy(fog.color);
    this.hemi.intensity = damp(this.hemi.intensity, 0.6 * (R.ambient ?? 1) * (1 - 0.35 * (this.rig ? this.rig.blend : 0)), 1.5, dt);
    // the air itself: haze around the lights, and mist lying in the vaults
    const media = this.post.vol.material.uniforms.media.value;
    const k = 1 - Math.exp(-1.5 * dt);
    media.x += ((R.haze ?? 1) * 0.00022 - media.x) * k;
    media.y += ((R.mist || 0) - media.y) * k;
    media.z += ((R.mistHeight || 0.9) - media.z) * k;
    media.w += ((R.mistGlow || 0.3) - media.w) * k;
  }
}

const LOAD_STEPS = ['Lighting the candles…', 'Polishing the marble…', 'Hanging the portraits…', 'Masking the guests…'];
loadAssets((p) => {
  $('load-fill').style.width = `${Math.round(p * 92)}%`;
  $('load-text').textContent = LOAD_STEPS[Math.min(LOAD_STEPS.length - 1, Math.floor(p * LOAD_STEPS.length))];
}).then(async () => {
  // building the house takes a moment: say so, and let the page draw it first
  $('load-text').textContent = 'Opening the doors…';
  $('load-fill').style.width = '100%';
  await new Promise((r) => setTimeout(r, 60));
  // the inscriptions are painted into textures: have their faces ready first
  try {
    await Promise.race([document.fonts.load('600 86px Cinzel'), new Promise((r) => setTimeout(r, 1500))]);
  } catch (e) { /* fall back to the serif */ }
  const game = new Game();
  window.__game = game;
  window.__GI = GI; // (for tuning from the console)
});
