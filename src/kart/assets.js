// Loads the baked models and texture arrays once; every kart instance shares what comes out of here.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pack } from '../core/pack.js';
import { assetBlob, assetUrl } from '../core/files.js';
import { KARTS } from './catalog.js';

const LAYERS = 16;
export const WHEELS = [[0.55, -0.12, 0.75], [-0.55, -0.12, 0.75], [0.55, -0.12, -0.75], [-0.55, -0.12, -0.75]];
export const assets = { textures: null, driver: null, karts: new Map() };
let pending = null;

async function pixels(name) {
  const bitmap = await createImageBitmap(await assetBlob(`kart/${name}`), { colorSpaceConversion: 'none' });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  return g.getImageData(0, 0, canvas.width, canvas.height);
}

function tiled(texture, srgb) {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

async function array(name, srgb) {
  const img = await pixels(name);
  return tiled(new THREE.DataArrayTexture(new Uint8Array(img.data.buffer), img.width, img.height / LAYERS, LAYERS), srgb);
}

async function textures() {
  const [color, normal, orm, grunge] = await Promise.all([array('color.webp', true), array('normal.webp'), array('orm.webp'), pixels('grunge.webp')]);
  return { color, normal, orm, grunge: tiled(new THREE.DataTexture(new Uint8Array(grunge.data.buffer), grunge.width, grunge.height)) };
}

// Quantised attributes become plain floats so that parts can be transformed and merged.
function unpack(mesh, scale) {
  const src = mesh.geometry, out = new THREE.BufferGeometry();
  const floats = (attr, size, k) => {
    const a = new Float32Array(attr.count * size);
    for (let i = 0; i < attr.count; i++) for (let c = 0; c < size; c++) a[i * size + c] = attr.getComponent(i, c) * k;
    return new THREE.BufferAttribute(a, size);
  };
  out.setAttribute('position', floats(src.attributes.position, 3, scale));
  out.setAttribute('normal', floats(src.attributes.normal, 3, 1));
  out.setAttribute('kuv', floats(src.attributes.uv, 2, 1 / 256));
  out.setAttribute('data', floats(src.attributes._data, 4, 1));
  if (src.attributes._joint) {
    out.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from({ length: src.attributes._joint.count * 4 }, (_, i) => src.attributes._joint.getComponent(i >> 2, i & 3)), 4));
    out.setAttribute('skinWeight', floats(src.attributes._weight, 4, 1 / 255));
  }
  out.setIndex(new THREE.BufferAttribute(new Uint32Array(src.index.array), 1));
  return out;
}

async function model(name) {
  const gltf = await new GLTFLoader().loadAsync(await assetUrl(`kart/${name}.glb`));
  const parts = {};
  gltf.scene.traverse((o) => { if (o.isMesh) { parts[o.name] = unpack(o, 4); o.geometry.dispose(); } });
  return { parts, info: gltf.scene.userData };
}

// One wheel is stored; the four copies are skinned to their own bones so a whole kart body is a single draw.
function corners(wheel) {
  return WHEELS.map(([x, y, z], i) => {
    const g = wheel.clone();
    if (x < 0) g.rotateY(Math.PI);
    g.translate(x, y, z);
    const n = g.attributes.position.count;
    const joint = new Uint16Array(n * 4), weight = new Float32Array(n * 4);
    for (let v = 0; v < n; v++) { joint[v * 4] = 4 + i * 3; weight[v * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(joint, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
    return g;
  });
}

// Only what a shadow needs, in plain floats so that differently packed parts can be merged.
function outline(geometry) {
  const g = new THREE.BufferGeometry(), n = geometry.attributes.position.count;
  for (const [name, size, Type] of [['position', 3, Float32Array], ['skinIndex', 4, Uint16Array], ['skinWeight', 4, Float32Array]]) {
    const from = geometry.attributes[name], to = new THREE.BufferAttribute(new Type(n * size), size);
    for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) to.setComponent(i, k, from.getComponent(i, k));
    g.setAttribute(name, to);
  }
  g.setIndex(geometry.index ? [...geometry.index.array] : [...Array(n).keys()]);
  return g;
}

async function kart(id) {
  const { parts, info } = await model(id);
  const lods = [0, 1, 2].map((l) => ({
    detail: mergeGeometries([parts[`body${l}`], ...corners(parts[`wheel${l}`])]),
    paint: parts[`paint${l}`],
  }));
  for (let l = 0; l < 3; l++) { parts[`body${l}`].dispose(); parts[`wheel${l}`].dispose(); }
  parts.plate.setAttribute('uv', parts.plate.getAttribute('kuv'));
  assets.karts.set(id, { lods, plate: parts.plate, info });
}

// The driver's bones follow the kart's own in one skeleton.
function seated(geometry, after) {
  const g = new THREE.BufferGeometry(), from = geometry.attributes.skinIndex;
  for (const [name, a] of Object.entries(geometry.attributes)) g.setAttribute(name, a);
  g.setAttribute('skinIndex', new THREE.BufferAttribute(from.array.map((i) => i + after), 4));
  g.setIndex(geometry.index);
  return g;
}

// Seen from further off, kart and driver are one mesh and one draw, without the clear coat. So are their shadows.
function board(kart, driver) {
  kart.lods.forEach((lod, l) => {
    const rider = seated(driver.parts[`driver${l}`], kart.info.bones.length);
    if (l) lod.whole = mergeGeometries([lod.detail, lod.paint, rider]); else kart.rider = rider;
    lod.shadow = mergeGeometries([lod.detail, lod.paint, rider].map(outline));
  });
}

export function loadKarts() {
  pending ??= (async () => {
    const [tex, driver] = await Promise.all([textures(), model('driver'), ...KARTS.map((k) => kart(k.id))]);
    for (const k of assets.karts.values()) board(k, driver);
    for (const k of assets.karts.values()) for (const g of [k.plate, k.rider, ...k.lods.flatMap((l) => [l.detail, l.paint, l.whole, l.shadow])]) if (g) pack(g, 'half');
    assets.textures = tex;
    assets.driver = driver;
  })().catch((e) => { pending = null; throw e; });
  return pending;
}
