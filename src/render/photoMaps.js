// Photographed surfaces (Poly Haven, CC0: assets/tex/ph-*.webp, see THIRD_PARTY_NOTICES.md): a
// colour, normal and roughness set that takes over a material's procedural maps once it has
// loaded. Until then (and offline, or if a file is missing) the procedural maps stay, so nothing
// waits on the network. The photographs bring what noise cannot: real scratches, joints, stains.
import * as THREE from 'three';

/** Sets shipped with the app, with the real-world size (m) one repeat of the photograph covers. */
export const PHOTO_SETS = Object.freeze({
  floor: Object.freeze({ sizeM: 2.0 }), // worn, sealed concrete (Poly Haven "Concrete Floor Worn 001")
  tiles: Object.freeze({ sizeM: 2.0 }), // concrete pavers (Poly Haven "Concrete Tiles 02")
});

const BASE = new URL('../../assets/tex/', import.meta.url);
const cache = new Map();

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`photo map ${file}`));
    img.src = new URL(file, BASE).href;
  });
}

function texture(img, srgb, repeat) {
  const t = new THREE.Texture(img);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  t.userData.shared = true;
  t.needsUpdate = true;
  return t;
}

/** The three images of a set (cached; rejects when one is missing). */
export function requestPhotoSet(name) {
  if (!PHOTO_SETS[name] || typeof Image === 'undefined') return Promise.reject(new Error('no photo set'));
  let p = cache.get(name);
  if (!p) {
    p = Promise.all(['diff', 'nor', 'rough'].map((k) => loadImage(`ph-${name}-${k}.webp`)));
    cache.set(name, p);
  }
  return p;
}

/**
 * Puts a photographed set on a MeshStandardMaterial when it has loaded.
 * @param {THREE.MeshStandardMaterial} material
 * @param {'floor'|'tiles'} name
 * @param {object} [o]
 * @param {number} [o.tileM]    metres one UV unit of the mesh covers (the procedural tile size)
 * @param {number|number[]} [o.tint]  colour multiplied onto the photograph (hex, or linear [r, g, b])
 * @param {number} [o.normal]   normal strength
 * @returns {Promise<boolean>} true when the photographs are on the material
 */
export function applyPhotoSet(material, name, { tileM = 1, tint = null, normal = 1 } = {}) {
  // ?photo=0: keep the procedural surfaces (comparisons).
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('photo') === '0') return Promise.resolve(false);
  return requestPhotoSet(name).then(([diff, nor, rough]) => {
    const repeat = tileM / PHOTO_SETS[name].sizeM;
    material.map = texture(diff, true, repeat);
    material.normalMap = texture(nor, false, repeat);
    material.normalScale.set(normal, normal);
    material.roughnessMap = texture(rough, false, repeat);
    // A tint may lift a channel above 1: the photographs are darker than the venue's graded surfaces.
    if (Array.isArray(tint)) material.color.setRGB(tint[0], tint[1], tint[2]);
    else if (tint !== null) material.color.setHex(tint);
    material.userData.photoSet = name;
    material.needsUpdate = true;
    return true;
  }, () => false);
}
