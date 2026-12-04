// The strings of the quartet: violin, viola and cello, and their bows.
// Each instrument is built along +y (tail at 0, scroll at the top) with its
// belly facing +z, so a player's rig can hold it by one matrix.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const cache = new Map();
const cached = (k, fn) => {
  if (!cache.has(k)) cache.set(k, fn());
  return cache.get(k);
};
const flat = (g) => {
  const n = g.index ? g.toNonIndexed() : g;
  for (const a of Object.keys(n.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(a)) n.deleteAttribute(a);
  return n;
};
const paint = (g, c) => {
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2]; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
};

// The right half of a violin's outline, in millimetres from the tail: the
// lower bout, the corners and the waisted C-bouts, the upper bout.
const OUTLINE = [
  [0, 0], [48, 5], [82, 22], [99, 52], [103, 86], [97, 118], [86, 138], [90, 146], [70, 150], [58, 163], [55, 178],
  [59, 194], [72, 204], [80, 207], [79, 214], [84, 234], [84, 258], [77, 292], [60, 326], [32, 349], [0, 356],
];

// Body: top and back arched over ribs, purfled edge overhanging a little,
// varnish shaded from amber at the centre to brown at the edges.
function bodyGeometry(L, rib, arch) {
  const k = L / 356;
  const shape = new THREE.Shape();
  const right = OUTLINE.map(([x, y]) => new THREE.Vector2(x * k, y * k));
  const left = right.slice(1, -1).reverse().map((p) => new THREE.Vector2(-p.x, p.y));
  shape.moveTo(0, 0);
  shape.splineThru([...right.slice(1), ...left, new THREE.Vector2(0, 0)]);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: rib, curveSegments: 10, steps: 1,
    bevelEnabled: true, bevelThickness: rib * 0.1, bevelSize: L * 0.006, bevelSegments: 2,
  });
  // the half-width at each height, for the arching
  const halfW = (y) => {
    let w = 0;
    for (let i = 0; i < right.length - 1; i++) {
      const a = right[i], b = right[i + 1];
      if ((y >= a.y && y <= b.y) || (y >= b.y && y <= a.y)) w = Math.max(w, a.x + (b.x - a.x) * ((y - a.y) / ((b.y - a.y) || 1)));
    }
    return w || 1e-3;
  };
  g.translate(0, 0, -rib / 2);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = Math.min(1, Math.abs(x) / (halfW(y) * 1.02));
    const lift = arch * (1 - r * r) * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, y / L))), 0.4);
    if (Math.abs(z) > rib * 0.45) p.setZ(i, z + Math.sign(z) * lift);
    // amber in the middle, darkening to the edges and the ribs
    const c = 0.3 + 0.7 * (1 - r * r) * (Math.abs(z) > rib * 0.45 ? 1 : 0.35);
    col[i * 3] = 0.3 * c + 0.02; col[i * 3 + 1] = 0.085 * c + 0.006; col[i * 3 + 2] = 0.022 * c + 0.003;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return { g, halfW, k };
}

// The scroll: a spiral of shrinking turns either side of the pegbox.
function scrollGeometry(s) {
  const parts = [];
  for (const side of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 3;
      const r = s * (1 - i / 52);
      pts.push(new THREE.Vector3(side * s * 0.35, Math.cos(a) * r, -Math.sin(a) * r));
    }
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, s * 0.32, 6, false));
  }
  const core = new THREE.SphereGeometry(s * 0.9, 12, 10);
  core.scale(0.75, 1, 1);
  parts.push(core);
  return mergeGeometries(parts.map(flat));
}

// One instrument as three merged geometries by material: varnished wood,
// ebony fittings, and the pale parts (strings, bridge).
export function instrumentGeometry(kind = 'violin') {
  return cached('inst-' + kind, () => {
    const S = { violin: 1, viola: 1.12, cello: 2.1 }[kind];
    const L = 0.356 * S, rib = kind === 'cello' ? 0.12 : 0.03 * S, arch = kind === 'cello' ? 0.024 : 0.014 * S;
    const { g: body, halfW } = bodyGeometry(L, rib, arch);
    const top = rib / 2 + arch;
    const wood = [body], ebony = [], pale = [];
    const neckLen = L * 0.37;
    // the neck and the pegbox
    const neck = new THREE.BoxGeometry(L * 0.07, neckLen, rib * 0.6 * (kind === 'cello' ? 0.6 : 1));
    neck.translate(0, L + neckLen / 2, rib * 0.15);
    wood.push(paint(neck, [0.2, 0.06, 0.018]));
    const box = new THREE.BoxGeometry(L * 0.06, L * 0.2, L * 0.07);
    box.translate(0, L + neckLen + L * 0.1, rib * 0.1);
    wood.push(paint(box, [0.18, 0.055, 0.016]));
    const scroll = scrollGeometry(L * 0.05);
    scroll.translate(0, L + neckLen + L * 0.24, rib * 0.1);
    wood.push(paint(scroll, [0.2, 0.06, 0.018]));
    // pegs through the pegbox
    for (let i = 0; i < 4; i++) {
      const peg = new THREE.CylinderGeometry(L * 0.007, L * 0.009, L * 0.16, 8);
      peg.rotateZ(Math.PI / 2);
      peg.translate((i % 2 ? 1 : -1) * L * 0.03, L + neckLen + L * (0.04 + i * 0.04), rib * 0.1);
      ebony.push(peg);
    }
    // the fingerboard, running from the nut out over the belly
    const fbLen = L * 0.76;
    const fb = new THREE.BoxGeometry(L * 0.075, fbLen, L * 0.016);
    const fp = fb.attributes.position;
    for (let i = 0; i < fp.count; i++) if (fp.getY(i) < 0) fp.setX(i, fp.getX(i) * 1.45); // wider toward the bridge
    fb.computeVertexNormals();
    fb.translate(0, L + neckLen - fbLen / 2, top + L * 0.04);
    ebony.push(fb);
    // bridge, tailpiece, chinrest (or endpin)
    const bridgeY = L * 0.43;
    const bridge = new THREE.BoxGeometry(L * 0.12, L * 0.006, L * 0.08);
    bridge.translate(0, bridgeY, top + L * 0.04);
    pale.push(bridge);
    const tail = new THREE.CylinderGeometry(L * 0.04, L * 0.022, L * 0.3, 10);
    tail.scale(1, 1, 0.3);
    tail.translate(0, L * 0.18, top + L * 0.02);
    ebony.push(tail);
    if (kind === 'cello') {
      const pin = new THREE.CylinderGeometry(0.005, 0.003, 0.32, 8);
      pin.translate(0, -0.15, 0);
      pale.push(pin);
    } else {
      const chin = new THREE.SphereGeometry(L * 0.11, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
      chin.scale(1, 0.45, 0.35);
      chin.rotateX(Math.PI / 2);
      chin.translate(-L * 0.08, L * 0.05, top);
      ebony.push(chin);
    }
    // f-holes: dark slots either side of the bridge
    for (const sd of [-1, 1]) {
      const f = new THREE.SphereGeometry(1, 8, 6);
      f.scale(L * 0.008, L * 0.1, L * 0.003);
      f.rotateZ(sd * 0.12);
      const fx = sd * L * 0.13;
      f.translate(fx, bridgeY, rib / 2 + arch * (1 - (fx / halfW(bridgeY)) ** 2) + 0.0005);
      ebony.push(f);
    }
    // strings, from the tailpiece over the bridge to the nut
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * L * 0.017;
      const a = new THREE.Vector3(x * 1.3, L * 0.32, top + L * 0.03), b = new THREE.Vector3(x * 1.6, bridgeY, top + L * 0.085), c = new THREE.Vector3(x * 0.7, L + neckLen, top + L * 0.06);
      for (const [p, q] of [[a, b], [b, c]]) {
        const d = q.clone().sub(p);
        const s = new THREE.CylinderGeometry(L * 0.0011, L * 0.0011, d.length(), 4, 1, true);
        s.translate(0, d.length() / 2, 0);
        s.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
        s.translate(p.x, p.y, p.z);
        pale.push(s);
      }
    }
    return {
      wood: mergeGeometries(wood.map((g) => flat(g.attributes.color ? g : paint(g, [0.2, 0.06, 0.018])))),
      ebony: mergeGeometries(ebony.map(flat)),
      pale: mergeGeometries(pale.map(flat)),
      length: L, neck: neckLen, top, bridgeY,
    };
  });
}

// A bow along +y from the frog (0) to the tip: the stick cambered toward the
// hair, a pale ribbon of hair, the ebony frog with its silver ferrule.
export function bowGeometry(len = 0.75) {
  return cached('bow-' + len, () => {
    const stick = [], hair = [], frog = [];
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      pts.push(new THREE.Vector3(0, t * len, 0.018 - 0.008 * Math.sin(Math.PI * t) + 0.004 * t));
    }
    stick.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0042, 6, false));
    const head = new THREE.BoxGeometry(0.006, 0.02, 0.02);
    head.translate(0, len - 0.004, 0.012);
    stick.push(head);
    const h = new THREE.BoxGeometry(0.009, len - 0.03, 0.0008);
    h.translate(0, len / 2 + 0.01, 0.002);
    hair.push(h);
    const f = new THREE.BoxGeometry(0.012, 0.045, 0.02);
    f.translate(0, 0.02, 0.01);
    frog.push(f);
    return { stick: mergeGeometries(stick.map(flat)), hair: mergeGeometries(hair.map(flat)), frog: mergeGeometries(frog.map(flat)) };
  });
}

let MATS = null;
export function instrumentMaterials() {
  if (MATS) return MATS;
  MATS = {
    // an old Italian varnish: red-brown, deep, with a hard gloss over it
    wood: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 0.9 }),
    ebony: new THREE.MeshPhysicalMaterial({ color: 0x0a0807, roughness: 0.3, clearcoat: 0.4, clearcoatRoughness: 0.3 }),
    pale: new THREE.MeshStandardMaterial({ color: 0xc8bca0, roughness: 0.5, metalness: 0.3 }),
    stick: new THREE.MeshPhysicalMaterial({ color: 0x3a1608, roughness: 0.35, clearcoat: 0.8 }),
    hair: new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 0.8 }),
  };
  return MATS;
}

export function instrumentMesh(kind) {
  const g = instrumentGeometry(kind), m = instrumentMaterials();
  const o = new THREE.Group();
  o.add(new THREE.Mesh(g.wood, m.wood), new THREE.Mesh(g.ebony, m.ebony), new THREE.Mesh(g.pale, m.pale));
  o.userData = g;
  return o;
}

export function bowMesh(len) {
  const g = bowGeometry(len), m = instrumentMaterials();
  const o = new THREE.Group();
  o.add(new THREE.Mesh(g.stick, m.stick), new THREE.Mesh(g.hair, m.hair), new THREE.Mesh(g.frog, m.ebony));
  return o;
}
