// App controller: UI state ↔ engine.
import * as THREE from 'three';
import { DEFAULT_MASK } from './trace.js';
import { shapesFromOutlines, buildLogoGroup } from './geometry.js';
import { decodeImage, previewBitmap, ImageTooLargeError, LIMITS } from './imaging.js';
import { pipeline } from './pipeline.js';
import { initMaskUI } from './mask-ui.js';
import { initMaskEditor } from './mask-editor.js';
import { store, MAX_RECENT } from './store.js';
import { History, workSettings, serializeProject, readProjectFile, PROJECT_EXT } from './project.js';
import { MATERIALS, BEVEL_MATERIALS, createMaterials, disposeMaterials, materialBase } from './materials.js';
import { ANIMATIONS, getAnimation, poseAt, fitLoop, resetPose, stillTime, fx, intensity, migrateAnimationSettings } from './animations.js';
import { renderSequencePanel, sequenceParts, sequenceTimeline } from './sequence-ui.js';
import { initUpdates, updateRunning } from './update-ui.js';
import { PRESETS, PRESET_CATEGORIES, matchesPreset } from './presets.js';
import { Stage, LIGHTING, FLOORS, CAMERA_MOVES, BACKGROUNDS } from './stage.js';
import { ENVIRONMENTS } from './environments.js';
import { exportVideo, exportPngSequence, exportAvi, exportMov, exportPNG, exportGLB, exportSTL, download, checkVideoSupport, estimateBytes, animationFileName } from './exporter.js';
import { openSink, openSinkIn, pickFolder, saveBlobIn } from './filesink.js';
import { SIZES, GUIDES, sizeOf, evenClamp, migrateSettings } from './formats.js';
import { host, localizeKeys } from './host.js';
import { demoLogo, textLogo } from './sources.js';
import { cssFont, loadFont } from './fonts.js';
import { initFontPicker } from './font-ui.js';
import { parseVectorSvg, vectorVerdict, vectorLayout, vectorTexture, vectorOutlines, vectorPreview, uncoveredShare } from './vector.js';
import { renderLayersPanel } from './layers-ui.js';
import { initRelief, reliefOptions } from './relief-ui.js';
import { keysTimeline, DEFAULT_KEYS } from './keys.js';
import { renderKeysPanel } from './keys-ui.js';
import { buildPrint } from './print.js';
import { TEMPLATES } from './templates.js';
import { LOOK_EXT, NAME_MAX, lookFromState, lookSettings, matchesLook, serializeLook, readLookFile, sanitizeWork } from './looks.js';
import { DEFAULT_RELIEF } from './relief.js';

const $ = sel => document.querySelector(sel);

// ───────── state ─────────
const DEFAULTS = {
  depth: 0.4, bevel: 0.03, smooth: 2, scale: 1,
  material: 'logo', color: '#c8f55a', sideMode: 'logo', sideColor: '#1c1c24', bevelMat: 'side', bevelColor: '#ffd36b', tune: {},
  anim: 'rotate-y', animTab: 'preset', speed: 1, intensity: {},
  keys: structuredClone(DEFAULT_KEYS),
  mode: 'single', seqIntro: 'intro-pop', seqLoop: 'rotate-y', seqReps: 2, seqOutro: 'outro-shrink', seqTransition: 0.6, seqLoopSpeed: 1,
  lighting: 'studio', lightGain: 1, env: 'studio', envSpin: false, floor: 'shadow', bg: 'vignette', camMove: 'none', camAmount: 1,
  bloom: 0, bloomTh: 0.85, bloomRadius: 0.35, bloomAlpha: true, particles: false, density: 1,
  lightAz: 0, lightEl: 0, shine: false, shineGain: 1,
  format: 'mp4', aviCodec: 'mjpg', size: 'yt', customW: 1920, customH: 1080, fps: '30', seconds: 6, stlWidth: 100,
  motionBlur: '0', blurSamples: '8',
  printBase: 'none', printMargin: 3, printBaseThick: 2, printOrient: 'flat', printMinWall: 0.8,
  glbAnim: true, glbCamera: true,
};
/** Settings from older versions (sizes, chained intro / outro) brought up to date. */
/** Before 1.2, «Laterales: Color» only applied to «Colores del logo» (and there was no «Bisel»). */
const migrateSides = s => (s && s.bevelMat === undefined && s.sideMode === 'custom' && s.material && s.material !== 'logo' ? { ...s, sideMode: 'logo' } : s);
/** They come from files and storage, which can be damaged: a bad value is dropped and its default stays. */
const migrate = s => sanitizeWork(migrateSides(migrateAnimationSettings(migrateSettings(s))));
const STORE_KEY = 'imageto3d.settings.v1';
const FONT_KEY = 'imageto3d.textFont';   // the text generator's last font (per computer, not part of a work)
const state = { ...DEFAULTS };
try { Object.assign(state, migrate(JSON.parse(localStorage.getItem(STORE_KEY) || '{}'))); } catch { /* fresh start */ }
const save = () => {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch { /* ignore */ }
  markDirty();
};

// ───────── engine ─────────
const canvas = $('#canvas');
const stage = new Stage(canvas);
/** The stage the animations' effect hooks (animations.js fx) act on: the live one, except while
 *  a preset thumbnail is posed on the thumbnails' own stage. */
let fxStage = stage;
let source = null;     // { name, blob, thumbUrl, mask, meta, key, colorTex, outlines, shapeSet, before, after, vector, vectorNote }
let logo = null;       // THREE.Group of piece meshes
let materials = [];
let exporting = false, cancelExport = false, batching = false;
let exportRun = false;   // an export from its click to its end, the save dialog included (`exporting`: only while it draws)
let maskUI = null, maskEditor = null, reliefUI = null;

// ───────── source loading ─────────
// The image work (tracing, colour texture, mask preview) runs in a Web Worker; only the
// extrusion happens here. Every request bumps `pipeJob`, so a slow result that has been
// overtaken by a newer one is dropped instead of overwriting it.
let pipeJob = 0;
let loading = null;      // the image load in flight

/** Work on its way in (a file being read, a trace running): an export waits for it, so the logo
 *  never changes under it. */
const incoming = new Set();
function arriving(promise) {
  incoming.add(promise);
  promise.catch(() => {}).finally(() => incoming.delete(promise));
  return promise;
}
async function settled() { while (incoming.size) await Promise.allSettled([...incoming]); }

function setBusy(on) {
  clearTimeout(setBusy.t);
  // Short jobs never flash the spinner.
  if (on) setBusy.t = setTimeout(() => $('#stage').classList.add('busy'), 150);
  else $('#stage').classList.remove('busy');
}

const NO_SHAPE_MSG = 'No se encontró la forma del logo. Ajusta la máscara (modo de fondo y umbral) en «Recorte».';

/** Takes ownership of `bitmap`. `blob` is the original file, kept for saving projects. */
function loadSource(bitmap, options) {
  const job = traceSource(bitmap, options).finally(() => { if (loading === job) loading = null; });
  loading = job;
  return job;
}

async function traceSource(bitmap, { name, blob, thumbUrl = null, mask = DEFAULT_MASK }) {
  const job = ++pipeJob;
  const legacyVector = mask.vectorRev === 1;   // a project saved before 1.2 (see buildVector)
  setBusy(true);
  const t0 = performance.now();
  try {
    const before = await previewBitmap(bitmap);
    // An SVG is also read as vectors; the raster still goes to the worker, so "trace it as
    // an image" stays one switch away.
    const vecJob = blob?.type === 'image/svg+xml' ? buildVector(blob, legacyVector) : null;
    const r = await pipeline.load(bitmap, mask, state.smooth);
    const vec = await vecJob;
    if (job !== pipeJob) { r.color?.close(); r.after?.close(); before.close(); return false; }
    disposeSource();
    // The worker now holds this image, so it becomes the source even when nothing was
    // found: the mask controls are how the user fixes that.
    source = { name, blob, thumbUrl, mask: { ...DEFAULT_MASK, ...mask }, before,
      vector: vec?.parsed ? vec : null, vectorNote: vec?.note || null };
    applyAnalysis(r);
    rebuildMeshes();
    frameCamera();
    setThumb(thumbUrl);
    syncTitle();
    updateHud(performance.now() - t0);
    onSourceChanged();
    if (!r.outlines.length) toast(NO_SHAPE_MSG, 'error');
    return true;
  } catch (e) {
    console.error(e);
    if (job === pipeJob) toast('No se pudo procesar la imagen: ' + e.message, 'error');
    return false;
  } finally {
    if (job === pipeJob) setBusy(false);
  }
}

/** The SVG's own paths, layers and colour texture, or { note } saying why they can't be used. */
async function buildVector(blob, legacy = false) {
  try {
    const parsed = parseVectorSvg(await blob.text());
    // Before 1.2 an SVG was built from its fills alone, and one with text or without fills was
    // traced as an image: a project saved then opens exactly as it was (its layers, its edits).
    if (legacy) parsed.items = parsed.items.filter(it => it.kind === 'fill');
    const verdict = vectorVerdict(parsed, { legacy });
    if (!verdict.ok) return { note: verdict.reason };
    const L = vectorLayout(parsed);
    const tex = await vectorTexture(parsed, L);
    // A safety net for what SVGLoader does not model: if the browser draws much the outlines miss,
    // the SVG is traced as an image instead (as everything was before 1.2).
    if (!legacy && uncoveredShare(vectorOutlines(parsed, L, 2), tex.raster, L) > 0.04) return { note: 'tiene partes que no se pueden leer como vector' };
    return { parsed, L, color: tex.color, layers: tex.layers };
  } catch (e) {
    console.warn('SVG vector import failed:', e);
    return { note: 'no se pudo leer como vector' };
  }
}

/** True while the current source is built from SVG paths rather than traced. */
const usingVector = () => !!(source?.vector && source.mask.vector !== false);

/** Re-runs the pipeline for the current image: 'mask' redoes everything, 'outlines' only
 *  the smoothing / denoise / holes step. */
async function retrace(op) {
  // The worker already holds the image being loaded: retraced now, its shape would go to the old source.
  while (loading) await loading;
  if (!source) return;
  const job = ++pipeJob;
  setBusy(true);
  try {
    const r = op === 'mask'
      ? await pipeline.remask(source.mask, state.smooth)
      : await pipeline.outlines(state.smooth, source.mask);
    if (job !== pipeJob) { r.color?.close(); r.after?.close(); return; }
    const hadShape = !!source.outlines?.length;
    applyAnalysis(r);
    rebuildMeshes();
    if (!hadShape && r.outlines.length) frameCamera();
    updateHud();
    onSourceChanged();
    if (!r.outlines.length) toast(NO_SHAPE_MSG, 'error');
  } catch (e) {
    console.error(e);
    if (job === pipeJob) toast('No se pudo procesar la imagen: ' + e.message, 'error');
  } finally {
    if (job === pipeJob) setBusy(false);
  }
}

function applyAnalysis(r) {
  if (r.color) {
    source.colorTex?.image?.close?.();
    source.colorTex?.dispose();
    const tex = new THREE.Texture(r.color);
    tex.flipY = false;               // planar UVs run top→bottom like image rows
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = stage.renderer.capabilities.getMaxAnisotropy();
    tex.needsUpdate = true;
    source.colorTex = tex;
    source.meta = r.meta;
    source.key = r.key;
  }
  source.after?.close();
  source.after = r.after;
  source.outlines = r.outlines;
  if (usingVector()) applyVector();
  source.shapeSet = shapesFromOutlines(source.outlines, source.meta);
}

/** Swaps the traced result for the SVG's own: outlines, colour texture and preview. */
function applyVector() {
  const v = source.vector;
  if (source.colorTex?.image !== v.color) {
    source.colorTex?.image?.close?.();
    source.colorTex?.dispose();
    const tex = new THREE.Texture(v.color);
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = stage.renderer.capabilities.getMaxAnisotropy();
    tex.needsUpdate = true;
    source.colorTex = tex;
  }
  source.meta = { w: v.L.w, h: v.L.h, W: v.L.w + 2, H: v.L.h + 2 };
  source.outlines = vectorOutlines(v.parsed, v.L, state.smooth);
  source.after?.close();
  source.after = vectorPreview(v.color, source.outlines, v.L);
}

function disposeSource() {
  if (!source) return;
  source.colorTex?.image?.close?.();
  source.colorTex?.dispose();
  source.before?.close();
  source.after?.close();
  if (source.thumbUrl) URL.revokeObjectURL(source.thumbUrl);
}

/**
 * Frames the whole animation, not just the logo at rest: the clip is posed at 48 instants (with
 * the camera move of each) and the camera backs off just enough for every pose to stay inside
 * 92 % of the frame — never closer than the framing at rest. Shader effects (waves, dissolve)
 * can reach a little past the pieces' boxes: that is the margin. A keyframed camera is left out
 * on purpose: its zoom is meant, and it is relative to this framing («Capturar encuadre»). So
 * is an intro but its settling end, and an outro but its start: they come from and go out of the
 * frame on purpose (a meteor from afar). The camera never backs off more than FRAME_MAX_BACK.
 */
let userMovedCamera = false;
// 61 instants: prime and above every cycle count a clip can have (20), so the samples never fall
// on the same few phases of a fast spin (12 turns sampled 48 times would only see 0°, 90°…).
const FRAME_SAMPLES = 61, FRAME_FILL = 0.92, FRAME_MAX_BACK = 1.8;

/** Whether instant t of the clip belongs to the framing (not an entrance or exit off-frame). */
function framedInstant(t) {
  const tl = currentTimeline();
  if (tl?.kind === 'keys') return true;
  if (tl) {
    if (tl.introSecs > 0 && t < tl.introSecs) return t / tl.introSecs >= 0.8;
    const o = t - tl.introSecs - tl.mid;
    return !(tl.outroSecs > 0 && o > 0) || o / tl.outroSecs <= 0.2;
  }
  const anim = getAnimation(state.anim);
  return anim.kind !== 'intro' || t * state.speed / anim.duration >= 0.8;
}
function frameCamera() {
  userMovedCamera = false;
  stage.settleControls();
  // Framed at «Escala» 1: the scale then sizes the logo within that framing, and keeps doing so
  // through every reframe (changing animation, intensity…).
  const userScale = stage.root.scale.x;
  stage.root.scale.setScalar(1);
  stage.frame();
  if (!logo?.children.length) { stage.root.scale.setScalar(userScale); return; }
  const cam = stage.camera, target = stage.controls.target.clone();
  const dir = cam.position.clone().sub(target).normalize(), d0 = cam.position.distanceTo(target);
  // Every instant's pose, once: the corners of each visible piece's box, in world space.
  const clip = clipSeconds(), samples = [], c = new THREE.Vector3();
  for (let k = 0; k < FRAME_SAMPLES; k++) {
    const t = clip * k / FRAME_SAMPLES;
    if (!framedInstant(t)) continue;
    posePreview(t);
    stage.root.updateMatrixWorld(true);
    const pts = [];
    for (const piece of logo.children) {
      if (!piece.visible) continue;
      const g = piece.geometry, b = g.boundingBox || (g.computeBoundingBox(), g.boundingBox);
      for (let n = 0; n < 8; n++) {
        c.set(n & 1 ? b.max.x : b.min.x, n & 2 ? b.max.y : b.min.y, n & 4 ? b.max.z : b.min.z).applyMatrix4(piece.matrixWorld);
        pts.push(c.x, c.y, c.z);
      }
    }
    if (pts.length) samples.push({ cycle: t / clip, pts });   // an instant with nothing shown says nothing
  }
  const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2), tanH = tanV * cam.aspect;
  let d = d0;
  if (stage.cameraMove === 'none') {
    // The camera keeps its orientation at any distance, so each point needs at least
    // q·dir + |q·x| / (fill · tan(hfov/2)) (and the same vertically): no search needed.
    const x = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), y = dir.clone().cross(x);
    for (const s of samples) {
      for (let i = 0; i < s.pts.length; i += 3) {
        c.set(s.pts[i] - target.x, s.pts[i + 1] - target.y, s.pts[i + 2] - target.z);
        d = Math.max(d, c.dot(dir) + Math.max(Math.abs(c.dot(x)) / (FRAME_FILL * tanH), Math.abs(c.dot(y)) / (FRAME_FILL * tanV)));
      }
    }
  } else {
    // A camera move turns the camera with the distance: search it, on each instant's bounding box.
    const boxes = samples.map(s => {
      const b = new THREE.Box3();
      for (let i = 0; i < s.pts.length; i += 3) b.expandByPoint(c.set(s.pts[i], s.pts[i + 1], s.pts[i + 2]));
      return { cycle: s.cycle, corners: [0, 1, 2, 3, 4, 5, 6, 7].map(n => new THREE.Vector3(n & 1 ? b.max.x : b.min.x, n & 2 ? b.max.y : b.min.y, n & 4 ? b.max.z : b.min.z)) };
    });
    const fov = cam.fov;
    const fits = dist => boxes.every(s => {
      cam.position.copy(target).addScaledVector(dir, dist);
      cam.lookAt(target);
      stage.applyCameraMove(s.cycle);
      cam.updateMatrixWorld(true);
      cam.updateProjectionMatrix();
      const ok = s.corners.every(p => { const v = c.copy(p).project(cam); return v.z >= 1 || (Math.abs(v.x) <= FRAME_FILL && Math.abs(v.y) <= FRAME_FILL); });
      if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
      return ok;
    });
    if (!fits(d0)) {
      let lo = d0, hi = d0 * 1.6;
      while (!fits(hi) && hi < d0 * 12) { lo = hi; hi *= 1.6; }
      for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
      d = hi;
    }
  }
  stage.root.scale.setScalar(userScale);
  stage.root.updateMatrixWorld(true);
  cam.position.copy(target).addScaledVector(dir, Math.min(d, d0 * FRAME_MAX_BACK));
  cam.lookAt(target);
  stage.controls.update();
  posePreview();
}

// Dragging a slider fires many changes; only one retrace runs at a time and, while it
// runs, further requests collapse into a single follow-up (a 'mask' one wins, as it
// includes the 'outlines' step).
let retraceRunning = false, retraceNext = null;
function requestRetrace(op) {
  retraceNext = retraceNext === 'mask' || op === 'mask' ? 'mask' : 'outlines';
  if (retraceRunning) return;
  retraceRunning = true;
  arriving((async () => {
    try {
      while (retraceNext) { const next = retraceNext; retraceNext = null; await retrace(next); }
    } finally {
      retraceRunning = false;
    }
  })());
}

function rebuildOutlines() { requestRetrace('outlines'); }

/** Anything that mirrors the current source (previews, autosave) refreshes from here. */
function onSourceChanged() {
  maskUI?.refresh();
  maskEditor?.refresh();
  reliefUI?.refresh();
  renderLayers();
  markDirty();
}

// ───────── layers ─────────
/** The current source's layers: an SVG's (paint-order colour runs) or the traced colours. */
function sourceLayers() {
  if (!source) return [];
  const count = layer => source.outlines?.filter(o => (o.layer ?? 0) === layer).length || 0;
  const pieces = n => `${n} pieza${n === 1 ? '' : 's'}`;
  if (usingVector()) return source.vector.layers.map((l, i) => ({ index: i, color: l.color, gradient: !!l.gradient, detail: pieces(count(i)) }));
  return (source.meta?.layers || []).map((l, i) => ({ index: i, color: l.color, detail: `${Math.round(l.share * 100)} %` }));
}

/** Per-layer settings, only while the logo actually has several layers. */
function layerStyleOf(layer) {
  return { depth: 1, visible: true, material: null, ...(source?.mask.layerStyle?.[layer] || {}) };
}
const hasLayers = () => sourceLayers().length > 1;

function renderLayers() {
  const box = $('#layers-panel');
  if (!box) return;
  $('#layers-sec').hidden = !source;
  if (!source) return;
  renderLayersPanel(box, {
    layers: sourceLayers(),
    raster: !usingVector(),
    split: !!source.mask.split,
    colors: source.mask.colors ?? 'auto',
  }, layerStyleOf, {
    // Changing how layers are found renumbers them: their settings start over.
    split: on => { Object.assign(source.mask, { split: on, layerStyle: {} }); requestRetrace('mask'); markDirty(); },
    colors: v => { Object.assign(source.mask, { colors: v, layerStyle: {} }); requestRetrace('mask'); markDirty(); },
    style: (layer, patch, geometry) => {
      const all = { ...(source.mask.layerStyle || {}) };
      all[layer] = { ...layerStyleOf(layer), ...patch };
      source.mask.layerStyle = all;
      if (geometry) { rebuildMeshes(); updateHud(); } else applyMaterials();
      renderLayers();
      markDirty();
    },
  });
}

function rebuildMeshes() {
  if (!source) return;
  const old = logo;
  logo = buildLogoGroup(source.shapeSet, { depth: state.depth, bevel: state.bevel, smoothness: state.smooth,
    layerStyle: hasLayers() ? layerStyleOf : null, relief: reliefOptions(source) });
  applyMaterials();
  stage.setLogo(logo);
  updatePrint();
  updateFloorForAnim();
  if (old) old.traverse(o => o.geometry?.dispose());
  invalidateThumbs();
}

// ───────── animated GLB ─────────
/** The active animation, sampled exactly as the video export does, and the camera with it. */
function glbAnimation() {
  const seconds = clipSeconds(), tl = currentTimeline(), anim = getAnimation(state.anim);
  const fit = fitLoop(anim, seconds, state.speed);
  const [w, h] = exportDims();
  return {
    seconds, fps: 30, aspect: w / h,
    pose: (t, motion, pieces) => {
      aimView(t / seconds);
      return tl ? tl.pose(t, motion, pieces) : poseAt(anim, t * fit.speed, motion, pieces, true);
    },
    // The user's framing plus the camera move and any keyframed camera at that instant (the
    // pose just set it), read and undone like a rendered frame does.
    camera: state.glbCamera ? t => {
      const cam = stage.camera, p = cam.position.clone(), q = cam.quaternion.clone(), fov = cam.fov;
      if (stage.cameraMove !== 'none') stage.applyCameraMove(t / seconds);
      if (stage.fx.cameraWanted) stage.applyCameraKeys(stage.fx.cameraWanted);
      const out = { position: cam.position.clone(), quaternion: cam.quaternion.clone(), fov: cam.fov };
      cam.position.copy(p);
      cam.quaternion.copy(q);
      if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
      return out;
    } : null,
  };
}

// ───────── 3D print (STL) ─────────
const printOpts = () => ({ widthMm: state.stlWidth, base: state.printBase, margin: state.printMargin,
  baseThick: state.printBaseThick, orient: state.printOrient, minWall: state.printMinWall });
const makePrint = () => (logo ? buildPrint(logo, printOpts()) : null);

/** The check under the STL options: the list, the map of thin walls and a view of the part. */
let printTimer = 0;
function updatePrint() {
  clearTimeout(printTimer);
  if (state.format !== 'stl' || !logo) return;
  printTimer = setTimeout(() => {
    const part = makePrint();
    const box = $('#print-report');
    if (!part) { box.textContent = 'No hay logo que imprimir.'; return; }
    const mark = { ok: '✓', warn: '⚠', info: 'ℹ' };
    box.replaceChildren(...part.checks.map(c => {
      const row = document.createElement('div');
      row.className = 'chk ' + c.level;
      const i = document.createElement('i');
      i.textContent = mark[c.level];
      row.append(i, document.createTextNode(c.text));
      return row;
    }));
    const mapCanvas = $('#print-map'), mg = mapCanvas.getContext('2d');
    mg.clearRect(0, 0, mapCanvas.width, mapCanvas.height);
    const k = Math.min(mapCanvas.width / part.map.width, mapCanvas.height / part.map.height) * 0.92;
    mg.drawImage(part.map, (mapCanvas.width - part.map.width * k) / 2, (mapCanvas.height - part.map.height * k) / 2, part.map.width * k, part.map.height * k);
    renderPrintPreview(part.group, $('#print-preview'));
  }, 200);
}

/** The part on its bed, seen from above at three-quarters (it stands in for the logo a moment). */
function renderPrintPreview(group, target) {
  const size = group.userData.size;
  const s = 3.1 / Math.max(size.x, size.y, size.z);   // a little under the logo size: seen at an angle it reaches further
  const holder = new THREE.Group();
  const face = new THREE.MeshStandardMaterial({ color: '#dfe3ea', roughness: 0.55 });
  const base = new THREE.MeshStandardMaterial({ color: '#8f9bb0', roughness: 0.6 });
  group.children.forEach((m, i) => { m.material = i === group.children.length - 1 && state.printBase !== 'none' ? base : face; m.castShadow = true; });
  holder.add(group);
  holder.rotation.x = -Math.PI / 2;          // the bed's z (up) becomes the scene's y
  holder.scale.setScalar(s);
  holder.position.y = -size.z * s / 2;
  holder.userData.size = new THREE.Vector3(size.x * s, size.z * s, size.y * s);
  const prev = stage.logo;
  stage.setLogo(holder);
  const restore = stage.beginFixedSize(target.width, target.height);
  stage.motion.rotation.set(0.55, -0.5, 0);
  stage.render(0);
  const g = target.getContext('2d');
  g.clearRect(0, 0, target.width, target.height);
  g.drawImage(stage.renderer.domElement, 0, 0, target.width, target.height);
  stage.motion.rotation.set(0, 0, 0);
  restore();
  stage.setLogo(prev);
  group.children.forEach(m => m.geometry.dispose());
  face.dispose();
  base.dispose();
}

/** The logo at rest, turned three-quarters, drawn into a 2D canvas (the relief editor's preview). */
function renderStillInto(target) {
  if (!logo) return;
  const restore = stage.beginFixedSize(target.width, target.height);
  resetPose(stage.motion, logo.children);
  stage.motion.rotation.set(-0.3, 0.55, 0);
  stage.render(0);
  const g = target.getContext('2d');
  g.clearRect(0, 0, target.width, target.height);
  g.drawImage(stage.renderer.domElement, 0, 0, target.width, target.height);
  stage.motion.rotation.set(0, 0, 0);
  restore();
}

/** Pushes every scene setting in `state` to the engine (used by presets and on start-up). */
function applySceneToEngine() {
  applySceneTo(stage);
  syncTransparency();
  applyMaterials();
}

/** The scene settings of `state` (light, reflections, background, floor, bloom…) on a stage:
 *  the live one, or the thumbnails' own. */
function applySceneTo(st) {
  st.setLighting(state.lighting, state.lightGain);
  st.setEnvironment(state.env, state.color);
  st.envSpin = !!state.envSpin;
  st.setBackground((BACKGROUNDS.find(b => b.id === state.bg) || BACKGROUNDS[0]).spec);
  st.setFloor(state.floor);
  st.setBloom(state.bloom, state.bloomTh, state.bloomRadius);
  st.bloomInAlpha = state.bloomAlpha !== false;
  st.setLightAngle(state.lightAz, state.lightEl);
  st.setShine(state.shine, state.shineGain);
  st.setParticles(state.particles, state.density);
  st.cameraMove = state.camMove;
  st.cameraAmount = state.camAmount;
  updateFloorForAnim(st);
}

/** The checkerboard behind the viewport and the export notes follow the "Transparente" background. */
function syncTransparency() {
  $('#viewport').classList.toggle('transparent', stage.transparent);
  $('#bloom-alpha-row').hidden = !stage.transparent;
  updateExportEstimate();
}

/** «Color de marca» reflections follow the colour, once the picker settles (each bake costs some ms). */
let brandEnvTimer = 0;
function syncBrandEnvironment() {
  if (state.env !== 'brand') return;
  clearTimeout(brandEnvTimer);
  brandEnvTimer = setTimeout(() => stage.setEnvironment('brand', state.color), 120);
}

function applyMaterials() {
  if (!logo) return;
  const old = materials;
  materials = dressLogo(logo.children, stage);
  if (old.length) disposeMaterials(old);
}

/** Gives each piece its material for the current `state` (decorated for stage `st`) and returns
 *  every material made, so the caller can dispose them when they are replaced. */
function dressLogo(pieces, st) {
  st.fx.resetDissolve();   // its particles copy the materials' colours
  const opts = { logoMap: source?.colorTex, color: state.color, sideMode: state.sideMode, sideColor: state.sideColor, bevelMat: state.bevelMat, bevelColor: state.bevelColor };
  const base = createMaterials(state.material, { ...opts, tune: tuneOf(state.material) });
  // With layers, each piece is one colour. A layer with its own material takes that colour as
  // the tint (plastic in that colour…), and "logo colours" are drawn flat in it, faces and
  // side walls: sampling the artwork right at a layer's edge would mix in the neighbour's
  // colour and leave a thin line. Only an SVG gradient keeps the artwork on its face.
  const sets = new Map();
  const layerInfo = sourceLayers();
  const forLayer = layer => {
    if (!hasLayers()) return base;
    const info = layerInfo[layer] || {}, color = info.color || state.color;
    const id = layerStyleOf(layer).material || state.material;
    const key = id + color;
    if (sets.has(key)) return sets.get(key);
    // As dim as the textured walls are (×0.72), so a layered logo reads the same.
    const flat = id === 'logo' && state.sideMode !== 'custom';
    const sides = flat ? { sideMode: 'custom', sideColor: '#' + new THREE.Color(color).multiplyScalar(0.72).getHexString() } : {};
    const mats = createMaterials(id, { ...opts, ...sides, ...(layerStyleOf(layer).material ? { color } : {}), tune: tuneOf(id) });
    if (id === 'logo' && !info.gradient) {
      const m = mats[0], tint = tuneOf(id).tint;
      m.map = null;
      m.color.set(color);
      if (tint) m.color.multiply(new THREE.Color(tint));
      if (m.emissiveMap) { m.emissiveMap = null; m.emissive.copy(m.color); }
      m.needsUpdate = true;
    }
    if (flat && state.sideMode === 'gradient') mats[1].userData.gradTo = new THREE.Color(state.sideColor);
    sets.set(key, mats);
    return mats;
  };
  pieces.forEach(m => { m.material = forLayer(m.userData.layer ?? 0); });
  const made = [...new Set([...base, ...[...sets.values()].flat()])];
  made.forEach(m => st.decorateMaterial(m));
  return made;
}

/** The work can't be replaced or undone while it is being exported: says so and returns true. */
function refusedByExport() {
  if (!exportRun && !batch.running) return false;
  toast('Espera a que termine la exportación, o cancélala.', 'error');
  return true;
}

function openFile(file) {
  return refusedByExport() ? undefined : arriving(readFile(file));
}

async function readFile(file) {
  if (file?.name?.toLowerCase().endsWith('.' + LOOK_EXT)) return importLook(file);
  const generation = ++openGeneration;
  if (file?.name?.toLowerCase().endsWith('.' + PROJECT_EXT)) return openProjectFile(file, generation);
  if (!file || !file.type.startsWith('image/')) { toast('Ese archivo no es una imagen.', 'error'); return; }
  let decoded;
  try {
    decoded = await decodeImage(file);
  } catch (e) {
    console.error(e);
    toast(e instanceof ImageTooLargeError ? e.message : 'No se pudo leer la imagen.', 'error');
    return;
  }
  const { bitmap, width, height } = decoded;
  await keepWork();
  if (generation !== openGeneration) { bitmap.close(); return; }   // something else was opened meanwhile
  const ok = await loadSource(bitmap, { name: file.name, blob: file, thumbUrl: URL.createObjectURL(file) });
  if (!ok) return;
  startProject();
  if (usingVector()) {
    const layers = new Set(source.outlines.map(o => o.layer)).size;
    const r = source.vector.parsed.report, extra = [r.strokes && `${r.strokes} trazo${r.strokes > 1 ? 's' : ''}`, r.texts && `${r.texts} texto${r.texts > 1 ? 's' : ''}`].filter(Boolean);
    toast(`«${file.name}» importado como vector: ${source.outlines.length} formas en ${layers} capa${layers > 1 ? 's' : ''}` +
      (extra.length ? ` (con ${extra.join(' y ')}, dibujados con sus grosores y fuentes)` : ''));
    return;
  }
  if (source.vectorNote) { toast(`«${file.name}»: ${source.vectorNote}, así que se traza como imagen.`); return; }
  const reduced = Math.max(width, height) > LIMITS.workSide;
  toast(reduced
    ? `«${file.name}» (${width}×${height}) reducido a ${LIMITS.workSide} px para trabajar y convertido a 3D`
    : `«${file.name}» convertido a 3D`);
}

/** Text and the demo logo are drawn on a canvas and go through the same pipeline. */
async function loadCanvas(canvas, name, withThumb) {
  const [bitmap, blob] = await Promise.all([createImageBitmap(canvas), new Promise(r => canvas.toBlob(r, 'image/png'))]);
  return loadSource(bitmap, { name, blob, thumbUrl: withThumb ? URL.createObjectURL(blob) : null });
}

/** Builds DOM from [tag, text] parts with textContent only: file names and typed
 *  text reach the UI, and must never be parsed as HTML. */
function setParts(el, parts) {
  el.replaceChildren(...parts.map(p => {
    if (typeof p === 'string') return document.createTextNode(p);
    const n = document.createElement(p[0]);
    n.textContent = p[1];
    return n;
  }));
}

function setThumb(url) {
  const drop = $('#drop');
  if (!url) { drop.classList.remove('has-thumb'); return; }
  drop.classList.add('has-thumb');
  const img = document.createElement('img');
  img.src = url;
  img.alt = '';
  const small = document.createElement('small');
  small.textContent = 'Clic o arrastra para cambiar';
  drop.replaceChildren(img, small);
}

/** The window's title names the work, like any document app (the desktop hosts set it). */
function syncTitle() {
  host.post({ type: 'title', text: source ? `${source.name.slice(0, 120)} — ImageTo3D` : 'ImageTo3D' });
}

function updateHud(ms) {
  if (!logo) return;
  let tris = 0;
  logo.children.forEach(m => { tris += m.geometry.attributes.position.count / 3; });
  const parts = [`${source.name} · `, ...(usingVector() ? [['b', 'vectorial'], ' · '] : []),
    ['b', String(logo.children.length)], ' piezas · ', ['b', `${Math.round(tris / 1000)}k`], ' triángulos'];
  if (ms != null) parts.push(' · ', ['b', String(Math.round(ms))], ' ms');
  setParts($('#hud'), parts);
}

// ───────── preview loop and playback bar ─────────
// The preview plays the clip exactly as it exports: one clock, the playhead (seconds into the
// clip), poses the logo, the camera move and the particles, and wraps at the end of the clip.
// It can be paused, scrubbed and stepped frame by frame; a PNG is the frame under it.
const play = { t: 0, playing: true, scrubbing: false };
let last = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (exporting || !logo) return;
  const clip = clipSeconds();
  if (play.playing && !play.scrubbing) play.t += dt;
  play.t = ((play.t % clip) + clip) % clip;
  stage.controls.update();
  stage.render(posePreview());
  syncPlaybar();
}

/** The camera's yaw at the instant about to be posed (fx.view): «Giro frontal» turns its front
 *  to it. Set before every pose from the clip instant (0..1) that frame will render at. */
let viewYaw = 0;
const aimView = (cycle, st = stage) => { viewYaw = st.viewYaw(cycle); };

/** Poses the logo at instant `t` of the clip (the playhead) exactly as the export does, and
 *  returns the camera / particle phase for that instant. */
function posePreview(t = play.t) {
  const tl = currentTimeline(), clip = clipSeconds();
  const u = ((t % clip) + clip) % clip;
  aimView(u / clip);
  if (tl) tl.pose(u, stage.motion, logo.children);
  else {
    const anim = getAnimation(state.anim);
    poseAt(anim, u * fitLoop(anim, clip, state.speed).speed, stage.motion, logo.children, true);
  }
  return u / clip;
}

const fpsNow = () => Number(state.fps) || 30;
const frameCount = () => Math.max(1, Math.round(clipSeconds() * fpsNow()));
const secsText = s => s.toFixed(2).replace('.', ',') + ' s';

function setPlaying(on) {
  play.playing = on;
  const b = $('#pb-play');
  b.textContent = on ? '❚❚' : '▶';
  b.setAttribute('aria-label', on ? 'Pausar' : 'Reproducir');
}

/** Moves the playhead to a frame (the export's own instants, t = i / fps) and pauses. */
function stepFrames(n) {
  setPlaying(false);
  const N = frameCount(), f = Math.floor(play.t * fpsNow() + 1e-6);
  play.t = (((f + n) % N) + N) % N / fpsNow();
}

/** The parts of the clip under the playhead: intro / loop / outro, as the sequence bar draws them. */
function clipSegments() {
  const tl = currentTimeline(), clip = clipSeconds();
  if (tl?.kind === 'keys') return [['keys', clip, 'Keyframes']];
  if (tl) {
    const p = sequenceParts(state);
    return [['intro', tl.introSecs, 'Intro'], ['loop', tl.mid, p.loop ? `× ${state.seqReps}` : 'Quieto'], ['outro', tl.outroSecs, 'Salida']];
  }
  const anim = getAnimation(state.anim);
  if (anim.kind === 'intro') {
    const d = Math.min(clip, anim.duration / state.speed);
    return [['intro', d, anim.label], ['still', clip - d, 'Quieto']];
  }
  if (!anim.period) return [['still', clip, anim.label]];
  const n = fitLoop(anim, clip, state.speed).cycles;
  return [['loop', clip, `${anim.label} · ${n} ciclo${n > 1 ? 's' : ''}`]];
}

let playbarKey = '';
function syncPlaybar() {
  const clip = clipSeconds(), segs = clipSegments();
  const key = JSON.stringify(segs.map(s => [s[0], s[1].toFixed(3), s[2]]));
  if (key !== playbarKey) {
    playbarKey = key;
    $('#pb-segs').replaceChildren(...segs.filter(s => s[1] > 1e-6).map(([cls, len, label]) => {
      const seg = document.createElement('span');
      seg.className = `pb-seg ${cls}`;
      seg.style.flexGrow = String(len);
      seg.textContent = label;
      seg.title = `${label} · ${secsText(len)}`;
      return seg;
    }));
  }
  const u = play.t / clip;
  $('#pb-head').style.left = (u * 100) + '%';
  const f = Math.min(frameCount() - 1, Math.floor(play.t * fpsNow() + 1e-6));
  const text = `${secsText(play.t).slice(0, -2)} / ${secsText(clip)} · fotograma ${f + 1}/${frameCount()}`;
  const out = $('#pb-time');
  if (out.textContent !== text) {
    out.textContent = text;
    const track = $('#pb-track');
    track.setAttribute('aria-valuemax', clip.toFixed(2));
    track.setAttribute('aria-valuenow', play.t.toFixed(2));
    track.setAttribute('aria-valuetext', text);
  }
}

// ───────── composition guides ─────────
// Only over the viewport (an SVG), never in what is rendered. G or the button cycles through
// them; the TikTok / Reels / Shorts interface zones are offered for vertical formats.
let guide = 'none';
function availableGuides() {
  const [w, h] = sizeOf(state);
  return GUIDES.filter(g => !g.vertical || w / h < 0.75);
}

function cycleGuides() {
  const list = availableGuides(), i = list.findIndex(g => g.id === guide);
  guide = list[(i + 1) % list.length].id;
  drawGuides();
}

function drawGuides() {
  const g = availableGuides().find(x => x.id === guide) || GUIDES[0];
  guide = g.id;
  const svg = $('#guides'), btn = $('#pb-guides');
  btn.textContent = g.id === 'none' ? 'Guías' : `Guías: ${g.label}`;
  btn.classList.toggle('on', g.id !== 'none');
  // An <svg> has no 'hidden' property (HTML elements do): the attribute it is.
  svg.toggleAttribute('hidden', g.id === 'none');
  if (g.id === 'none') return;
  const ns = 'http://www.w3.org/2000/svg', el = (tag, attrs) => {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const parts = [
    // Thirds, the action-safe (90 %) and title-safe (80 %) areas.
    ...[100 / 3, 200 / 3].flatMap(p => [el('line', { x1: p, y1: 0, x2: p, y2: 100 }), el('line', { x1: 0, y1: p, x2: 100, y2: p })]),
    el('rect', { class: 'safe', x: 5, y: 5, width: 90, height: 90 }),
    el('rect', { class: 'safe title', x: 10, y: 10, width: 80, height: 80 }),
    ...(g.zones || []).map(([x, y, w, h]) => el('rect', { class: 'zone', x, y, width: w, height: h })),
  ];
  svg.replaceChildren(...parts);
}

function initPlaybar() {
  const track = $('#pb-track');
  $('#pb-play').onclick = () => setPlaying(!play.playing);
  const seek = e => {
    const r = track.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    // Snapped to a frame: what is shown is a frame the export renders.
    play.t = Math.min(frameCount() - 1, Math.round(u * clipSeconds() * fpsNow())) / fpsNow();
  };
  track.addEventListener('pointerdown', e => { play.scrubbing = true; track.setPointerCapture(e.pointerId); seek(e); });
  track.addEventListener('pointermove', e => { if (play.scrubbing) seek(e); });
  const end = () => { play.scrubbing = false; };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);
  track.addEventListener('keydown', e => {
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setPlaying(false); play.t = e.key === 'Home' ? 0 : (frameCount() - 1) / fpsNow(); }
  });
  setPlaying(true);
  $('#pb-guides').onclick = cycleGuides;
  drawGuides();
}

// ───────── layout: letterboxed viewport in the export aspect ─────────
function layoutViewport() {
  const box = $('#stage').getBoundingClientRect();
  const [aw, ah] = sizeOf(state);
  // The stage's padding (20 px each side), and below the viewport the playback bar and its gap.
  const availW = box.width - 40, availH = box.height - 40 - $('#playbar').offsetHeight - 10;
  let w = availW, h = w * ah / aw;
  if (h > availH) { h = availH; w = h * aw / ah; }
  w = Math.max(50, Math.floor(w)); h = Math.max(50, Math.floor(h));
  const vp = $('#viewport');
  vp.style.width = w + 'px'; vp.style.height = h + 'px';
  $('#playbar').style.width = Math.min(availW, Math.max(w, 420)) + 'px';
  drawGuides();   // the vertical-video zones come and go with the format
  stage.setSize(w, h);
}
new ResizeObserver(layoutViewport).observe($('#stage'));

// ───────── export ─────────
function exportDims() {
  return sizeOf(state);
}

// Animated outputs share one path: video (MP4 / WebM) or a PNG sequence in a ZIP.
const ANIMATED = { mp4: 'vídeo MP4', webm: 'vídeo WebM', mov: 'vídeo MOV', avi: 'vídeo AVI', 'avi-rgba': 'AVI sin compresión', pngseq: 'secuencia PNG' };
// Outputs without an alpha channel: a transparent background comes out black.
const NO_ALPHA = new Set(['mp4', 'avi']);
/** What will be written: the format, with AVI split by codec (Motion JPEG or RGB + alpha). */
const outputKind = () => state.format === 'avi' && state.aviCodec === 'rgba' ? 'avi-rgba' : state.format;

/**
 * Exports the current logo in the current format. Interactive by default (save dialog,
 * progress window, notices). A batch passes `out` instead:
 *   fileName(ext) → the file's name;  open(name) → a sink (or null: no streaming);
 *   save(blob, name) → stores a finished file;  onProgress(p);  errors are thrown.
 * Resolves to 'ok', 'cancelled' or 'error'.
 */
async function runExport(out = null) {
  if (exportRun) return 'error';
  if (updateRunning()) { toast(UPDATING_MSG, 'error'); return 'error'; }
  exportRun = true;
  // A batch locks the interface itself, for all its files.
  const unlock = out ? null : lockUI();
  try {
    await settled();
    return await exportLogo(out);
  } finally {
    exportRun = false;
    unlock?.();
  }
}

const UPDATING_MSG = 'Se está instalando una actualización: la app se va a cerrar. Exporta cuando vuelva a abrirse.';

/** Keeps the keyboard and mouse off the controls behind an export; returns the undo. */
function lockUI() {
  const parts = document.querySelectorAll('.topbar, .layout'), focused = document.activeElement;
  parts.forEach(el => { el.inert = true; });
  return () => {
    parts.forEach(el => { el.inert = false; });
    focused?.focus({ preventScroll: true });
  };
}

async function exportLogo(out) {
  if (!logo) return 'error';
  if (!logo.children.length) { if (out) throw new Error(NO_SHAPE_MSG); toast(NO_SHAPE_MSG, 'error'); return 'error'; }
  const fmt = state.format, kind = outputKind();
  const nameFor = fallback => (out?.fileName ? out.fileName(fallback.split('.').pop()) : fallback);
  const deliver = (blob, name) => (out?.save ? out.save(blob, nameFor(name)) : download(blob, name));
  try {
    if (fmt === 'glb') {
      exporting = true;   // the preview waits: the exporter borrows the live geometry
      let r;
      try { r = await exportGLB(logo, state.scale, state.glbAnim ? glbAnimation() : null); } finally { exporting = false; }
      await deliver(r.blob, r.filename);
      if (state.glbAnim && !out) toast(r.tracks ? `GLB animado: ${r.frames} fotogramas, ${r.tracks} pistas${state.glbCamera ? ' (con cámara)' : ''}.` : 'La animación actual no mueve el logo: el GLB va sin pistas.');
      return 'ok';
    }
    if (fmt === 'stl') {
      const part = makePrint();
      if (!part) throw new Error(NO_SHAPE_MSG);
      const r = exportSTL(part.group, state.stlWidth);
      await deliver(r.blob, r.filename);
      return 'ok';
    }

    const [w, h] = exportDims();
    const anim = getAnimation(state.anim);
    const fps = Number(state.fps), seconds = clipSeconds();
    let sink = null;
    if (ANIMATED[kind]) {
      const support = await checkVideoSupport(stage.renderer, kind, w, h, fps);
      if (!support.ok) throw new Error(support.reason);
      if (host.isDesktop && (!out || out.open)) {
        // Where to save is asked first, then the file streams to disk as it renders.
        sink = await (out?.open || openSink)(nameFor(animationFileName(kind, w, h)));
        if (!sink) return 'cancelled';
      } else if (estimateBytes(kind, w, h, fps, seconds, stage.transparent) > 1.5 * 1024 ** 3) {
        throw new Error('Eso pasaría de 1,5 GB y en el navegador se monta entero en memoria. Acórtalo o usa la app de escritorio.');
      }
    }
    exporting = true;
    const restore = stage.beginFixedSize(w, h);
    try {
      if (fmt === 'png') {
        const r = await exportPNG({
          canvas, width: w, height: h,
          // The frame under the playhead, with the camera and light of that instant.
          renderFrame: () => stage.render(posePreview(out?.t ?? play.t)),
        });
        await deliver(r.blob, r.filename);
        return 'ok';
      }

      const fit = fitLoop(anim, seconds, state.speed);
      const tl = currentTimeline();
      const blur = motionBlur();
      // A seamless loop wraps round its ends (its last frame flows into the first); a clip with
      // a start and an end holds at them.
      const loops = tl ? (tl.kind === 'keys' ? tl.keys.loop : !tl.introSecs && !tl.outroSecs && !!tl.fit) : anim.kind === 'loop';
      const edge = tt => (loops ? ((tt % seconds) + seconds) % seconds : Math.max(0, Math.min(seconds, tt)));
      cancelExport = false;
      if (!out) showProgress(`Renderizando ${ANIMATED[kind]}${stage.transparent && !NO_ALPHA.has(kind) ? ' con transparencia' : ''}${blur ? ` y desenfoque de movimiento (${blur.n} muestras)` : ''} · ${w}×${h} · ${fps} fps…`);
      const started = performance.now();
      const job = {
        canvas, renderer: stage.renderer, kind: fmt, codec: state.aviCodec, alpha: stage.transparent, width: w, height: h, fps, seconds, sink,
        renderFrame: (i, t) => {
          const poseTo = tt => {
            aimView(tt / seconds);
            return tl ? tl.pose(tt, stage.motion, logo.children) : poseAt(anim, tt * fit.speed, stage.motion, logo.children, true);
          };
          if (!blur) { poseTo(t); stage.render(t / seconds); return; }
          // Motion blur: the shutter stays open blur.angle° of the frame, centred on its instant.
          const times = Array.from({ length: blur.n }, (_, k) => edge(t + ((k + 0.5) / blur.n - 0.5) * blur.angle / 360 / fps));
          stage.renderBlurred(times.map(tt => tt / seconds), k => poseTo(times[k]));
        },
        onProgress: p => (out?.onProgress ? out.onProgress(p) : setProgress(p, started)),
        isCancelled: () => cancelExport,
      };
      try {
        const r = fmt === 'pngseq' ? await exportPngSequence(job) : fmt === 'avi' ? await exportAvi(job) : fmt === 'mov' ? await exportMov(job) : await exportVideo(job);
        if (!r) { await sink?.abort(); if (!out) toast('Exportación cancelada'); return 'cancelled'; }
        // The rate is remembered per plain frame, so the estimate scales it by the blur's samples.
        rememberRenderRate(kind, w * h * seconds * fps * (blur ? blur.n * 0.8 : 1), performance.now() - started);
        updateExportEstimate();
        // Streamed files are announced by the host ("saved", with "Mostrar en carpeta").
        if (r.blob) await deliver(r.blob, animationFileName(kind, w, h));
        return 'ok';
      } catch (e) {
        await sink?.abort().catch(() => {});
        throw e;
      }
    } finally {
      restore();
      stage.disposeBlur();   // the blur's render targets (hundreds of MB at 4K) only live during an export
      exporting = false;
      if (!out) hideProgress();
    }
  } catch (e) {
    console.error(e);
    if (out) throw e;
    toast('Error al exportar: ' + (e.message || e), 'error');
    return 'error';
  }
}

/** The export's motion blur: { angle (shutter, degrees), n (renders per frame) }, or null. */
function motionBlur() {
  const angle = Math.min(360, Math.max(0, Number(state.motionBlur) || 0));
  const n = [4, 8, 16].includes(Number(state.blurSamples)) ? Number(state.blurSamples) : 8;
  return angle > 0 ? { angle, n } : null;
}

function showProgress(title) { $('#progress-title').textContent = title; setProgress(0); $('#progress').hidden = false; }
function hideProgress() { $('#progress').hidden = true; }
function setProgress(p, started) {
  $('#progress-bar').style.width = (p * 100).toFixed(1) + '%';
  let text = Math.round(p * 100) + '%';
  const elapsed = started ? (performance.now() - started) / 1000 : 0;
  if (p > 0.03 && p < 1 && elapsed > 1) text += ` · quedan ${formatDuration(elapsed / p * (1 - p))}`;
  $('#progress-text').textContent = text;
}

const formatDuration = s => s < 60 ? `${Math.max(1, Math.round(s))} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
const formatBytes = b => b < 1024 ** 3 ? `${Math.max(1, Math.round(b / 1024 ** 2))} MB` : `${(b / 1024 ** 3).toFixed(1)} GB`;

// Render speed of the last export of each kind (output pixels per second), to predict the next.
const RATE_KEY = 'imageto3d.renderRate.';
function rememberRenderRate(kind, pixels, ms) {
  try { localStorage.setItem(RATE_KEY + kind, String(pixels / (ms / 1000))); } catch { /* ignore */ }
}

const FORMAT_NOTES = {
  webm: 'Con el fondo «Transparente» el vídeo lleva canal alfa: navegadores, OBS, DaVinci Resolve, Shotcut, Kdenlive.',
  mov: 'QuickTime con fotogramas PNG: sin pérdidas y, con el fondo «Transparente», con canal alfa. Lo importan con la transparencia Final Cut Pro, Premiere, After Effects, DaVinci Resolve y Motion, en Mac y en Windows. Ocupa como la secuencia PNG.',
  pngseq: 'Una imagen PNG por fotograma, en un ZIP: transparencia sin pérdidas para Premiere, After Effects o DaVinci, y mucho más ligera que el AVI sin compresión.',
  avi: 'AVI con Motion JPEG: se abre en casi cualquier reproductor o editor, también en programas antiguos. Ocupa más que un MP4.',
  'avi-rgba': 'Sin compresión, RGB + alfa (32 bits): lo mismo que After Effects con el códec «Ninguno» y Canales «RGB + alfa». After Effects, Premiere y DaVinci lo importan con la transparencia (si After Effects pregunta, alfa «Directo»). Ocupa mucho: unos 8 MB por fotograma en 1080p.',
};

/** Size / frames / time estimate and the hardware check, under the animation options. */
async function updateExportEstimate() {
  const el = $('#export-estimate'), note = $('#format-note');
  if (!el) return;
  const kind = outputKind();
  note.textContent = FORMAT_NOTES[kind] || '';
  note.classList.remove('warn');
  if (stage.transparent && NO_ALPHA.has(kind)) {
    note.textContent = kind === 'avi'
      ? 'El AVI en Motion JPEG no admite transparencia: el fondo saldrá negro. Para conservarla elige «Sin compresión + alfa» (After Effects, Premiere, DaVinci).'
      : 'El MP4 no admite transparencia: el fondo saldrá negro. Para conservarla usa WebM, AVI sin compresión o Secuencia PNG.';
    note.classList.add('warn');
  }
  if (!ANIMATED[kind]) return;
  const seconds = clipSeconds();
  const [w, h] = exportDims(), fps = Number(state.fps), frames = Math.round(seconds * fps);
  const parts = [`≈ ${formatBytes(estimateBytes(kind, w, h, fps, seconds, stage.transparent))}`, `${frames} fotogramas`];
  const rate = Number(localStorage.getItem(RATE_KEY + kind));
  const blur = motionBlur();
  if (rate > 0) parts.push(`unos ${formatDuration(w * h * frames / rate * (blur ? blur.n * 0.8 : 1))} de render`);
  if (blur) parts.push(`desenfoque: ${blur.n} renders por fotograma`);
  el.textContent = parts.join(' · ');
  el.classList.remove('warn');
  const support = await checkVideoSupport(stage.renderer, kind, w, h, fps);
  if (outputKind() !== kind) return;
  $('#btn-export').disabled = !support.ok;
  if (!support.ok) { el.textContent = support.reason; el.classList.add('warn'); }
}

// ───────── toasts ─────────
function toast(text, kind = 'info', action) {
  const el = document.createElement('div');
  el.className = 'toast' + (kind === 'error' ? ' error' : '');
  el.textContent = text;
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => { action.run(); el.remove(); };
    el.appendChild(b);
  }
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'error' ? 7000 : 5000);
}

host.on('saved', msg => toast('Guardado en ' + msg.path, 'info', { label: 'Mostrar en carpeta', run: () => host.post({ type: 'reveal', path: msg.path }) }));
host.on('save-failed', msg => toast('No se pudo guardar el archivo (' + msg.reason + ')', 'error'));

// ───────── projects, recents, undo / redo ─────────
// The work (image + mask + settings) is autosaved to IndexedDB a moment after every
// change, which is both the "Recientes" list and the recovery after a restart or a
// crash. Undo / redo keeps snapshots of settings and mask for the current project.
const history = new History();
let projectId = null;          // IndexedDB id of the current work (null: the demo, never stored)
let historyTimer = 0, autosaveTimer = 0, restoring = false;
// Bumped by every explicit open, so a start-up session restore still in flight backs off
// (e.g. a project double-clicked in Explorer must win over the last session).
let openGeneration = 0;

function snapshot() {
  return source ? { settings: workSettings(state), mask: { ...source.mask } } : null;
}

function flushHistory() {
  if (!historyTimer) return;
  clearTimeout(historyTimer);
  historyTimer = 0;
  if (restoring) return;
  const s = snapshot();
  if (s && history.push(s)) syncUndoUI();
}

/** Something about the work changed: record it for undo and schedule an autosave. */
function markDirty() {
  if (batching) return;   // a batch's images are not the user's work
  clearTimeout(historyTimer);
  historyTimer = setTimeout(flushHistory, 400);
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(autosave, 1500);
}

function cameraState() {
  return { p: stage.camera.position.toArray(), t: stage.controls.target.toArray(), moved: userMovedCamera };
}

function applyCamera(c) {
  const point = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (!point(c?.p) || !point(c?.t)) return;
  stage.camera.position.fromArray(c.p);
  stage.controls.target.fromArray(c.t);
  stage.controls.update();
  // Placed by hand, it stays through later changes of animation. Saves from before 1.2 don't say:
  // a camera off the automatic direction (or aim) was placed by hand.
  userMovedCamera = c.moved ?? (() => {
    const p = new THREE.Vector3().fromArray(c.p), t = new THREE.Vector3().fromArray(c.t);
    return t.length() > 1e-3 || p.sub(t).normalize().angleTo(new THREE.Vector3(0, 0.1, 1).normalize()) > 0.02;
  })();
}

/** A small JPEG of what the viewport shows, for the recent-projects menu. */
async function viewportThumb() {
  const c = new OffscreenCanvas(256, 144), g = c.getContext('2d');
  const k = Math.max(256 / canvas.width, 144 / canvas.height);
  const w = canvas.width * k, h = canvas.height * k;
  g.drawImage(canvas, (256 - w) / 2, (144 - h) / 2, w, h);
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
}

/** The open work as «Recientes» stores it (its image goes apart). */
const workRecord = () => ({
  id: projectId, name: source.name, updatedAt: Date.now(),
  settings: workSettings(state), mask: { ...source.mask }, camera: cameraState(), imageName: source.name,
});

let saving = null;   // the last autosave, perhaps still being stored
function autosave() { saving = storeWork(); }

async function storeWork() {
  clearTimeout(autosaveTimer);
  autosaveTimer = 0;
  if (!source || !projectId || batching) return;
  if (exporting) { autosaveTimer = setTimeout(autosave, 1500); return; }
  // All taken before the first await: by the time it is stored, another work may be open.
  const src = source, rec = workRecord(), thumb = viewportThumb().catch(() => null);
  try {
    if (src.storedAs !== rec.id) { await store.putImage(rec.id, src.blob); src.storedAs = rec.id; }
    await store.putProject({ ...rec, thumb: await thumb });
    await store.prune();
  } catch (e) {
    console.warn('autosave failed:', e);
  }
}

/** Stores what the autosave still has pending: the open work is about to be replaced (or closed). */
async function keepWork() {
  flushHistory();
  if (autosaveTimer) autosave();
  await saving;
}

/** A closing page may have no time for IndexedDB: the last state also goes to localStorage,
 *  written at once, and openStored takes it when it is newer than the autosave. */
const UNSAVED_KEY = 'imageto3d.unsaved';
function keepOnClose() {
  if (source && projectId && !batching) {
    try { localStorage.setItem(UNSAVED_KEY, JSON.stringify(workRecord())); } catch { /* no room: the last autosave stands */ }
  }
  return keepWork();
}
function unsavedOf(meta) {
  try {
    const kept = JSON.parse(localStorage.getItem(UNSAVED_KEY));
    return kept?.id === meta.id && kept.updatedAt > meta.updatedAt ? kept : null;
  } catch { return null; }
}

/** New work: fresh project id and an empty undo history. */
function startProject(id = crypto.randomUUID()) {
  projectId = id;
  history.clear();
  syncUndoUI();
  if (source.storedAs !== id) autosave();   // its image is stored at once: until then it can't be recovered
  markDirty();
}

/** Applies a whole set of work settings at once (projects, undo / redo). */
function applySettings(s) {
  const prev = { ...state };
  Object.assign(state, workSettings({ ...DEFAULTS, ...migrate(s) }));
  stage.setUserScale(state.scale);
  applySceneToEngine();
  syncSceneUI();
  segSyncs.forEach(fn => fn());
  syncSizeUI();
  syncBlurUI();
  syncExportOpts();
  if (String(sizeOf(prev)) !== String(sizeOf(state))) layoutViewport();
  if (logo && (prev.depth !== state.depth || prev.bevel !== state.bevel)) rebuildMeshes();
  if (source && prev.smooth !== state.smooth) requestRetrace('outlines');
  save();
}

async function openProjectData(p, id, generation) {
  let decoded;
  try {
    decoded = await decodeImage(new File([p.image.blob], p.image.name, { type: p.image.blob.type }));
  } catch (e) {
    toast(e instanceof ImageTooLargeError ? e.message : 'No se pudo leer la imagen del proyecto.', 'error');
    return false;
  }
  await keepWork();
  if (generation !== openGeneration) { decoded.bitmap.close(); return false; }
  // Settings first, so the first trace already uses the project's smoothing. Until the image is
  // in too this is neither work: nothing is stored under the old one's id.
  const before = { id: projectId, settings: workSettings(state) };
  projectId = null;
  applySettings(p.settings);
  const ok = await loadSource(decoded.bitmap, {
    name: p.name, blob: p.image.blob, thumbUrl: URL.createObjectURL(p.image.blob), mask: p.mask,
  });
  if (!ok) {
    if (generation === openGeneration) { applySettings(before.settings); projectId = before.id; }
    return false;
  }
  if (id) source.storedAs = id;   // the image is already in IndexedDB under this id
  applyCamera(p.camera);
  startProject(id);
  return true;
}

async function openProjectFile(file, generation) {
  try {
    const p = await readProjectFile(file);
    if (await openProjectData(p, undefined, generation)) toast(`Proyecto «${p.name}» abierto`);
  } catch (e) {
    toast(e.message, 'error');
  }
}

const openStored = (id, generation = ++openGeneration) => arriving(readStored(id, generation));

async function readStored(id, generation) {
  const rec = await store.get(id);
  if (!rec || generation !== openGeneration) return false;
  const m = unsavedOf(rec.meta) || rec.meta;
  // An autosave from before 1.2 has no vectorRev: it opens with the rules it was made with.
  return openProjectData({ name: m.name, settings: m.settings, mask: { ...m.mask, vectorRev: m.mask?.vectorRev ?? 1 }, camera: m.camera, image: { name: m.imageName, blob: rec.blob } }, id, generation);
}

async function saveProjectFile() {
  if (!source) return;
  flushHistory();
  const text = await serializeProject({
    name: source.name, settings: workSettings(state), mask: source.mask, camera: cameraState(),
    image: { name: source.name, blob: source.blob },
  });
  const base = source.name.replace(/\.[a-z0-9]+$/i, '').replace(/[\\/:*?"<>|«»]+/g, '').trim() || 'proyecto';
  download(new Blob([text], { type: 'application/json' }), `${base}.${PROJECT_EXT}`);
}

async function restoreEntry(entry) {
  if (!entry || !source) return;
  restoring = true;
  clearTimeout(historyTimer);
  historyTimer = 0;
  try {
    if (JSON.stringify(entry.mask) !== JSON.stringify(source.mask)) {
      // Replaced, not merged: keys the snapshot lacks (layer settings added since) must go.
      source.mask = { ...DEFAULT_MASK, ...entry.mask };
      requestRetrace('mask');
    }
    const prev = { ...state };
    applySettings(entry.settings);
    const FRAMING = ['anim', 'mode', 'keys', 'intensity', 'speed', 'seconds', 'camMove', 'camAmount', 'seqIntro', 'seqLoop', 'seqOutro', 'seqReps', 'seqLoopSpeed', 'depth', 'bevel'];
    if (logo && !userMovedCamera && (String(sizeOf(prev)) !== String(sizeOf(state)) || FRAMING.some(k => JSON.stringify(prev[k]) !== JSON.stringify(state[k])))) frameCamera();
    maskUI.refresh();
  } finally {
    restoring = false;
    syncUndoUI();
  }
}

function undo() { if (refusedByExport()) return; flushHistory(); restoreEntry(history.undo()); }
function redo() { if (refusedByExport()) return; flushHistory(); restoreEntry(history.redo()); }

function syncUndoUI() {
  $('#btn-undo').disabled = !history.canUndo;
  $('#btn-redo').disabled = !history.canRedo;
}

async function toggleRecentMenu(open) {
  const menu = $('#recent-menu'), btn = $('#btn-recent');
  if (open === undefined) open = menu.hidden;
  menu.querySelectorAll('img').forEach(i => URL.revokeObjectURL(i.src));
  menu.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (!open) return;
  await keepWork();
  let list = [];
  try { list = await store.list(); } catch { /* no storage: empty list */ }
  const items = list.map(p => {
    const row = document.createElement('div');
    row.className = 'recent' + (p.id === projectId ? ' current' : '');
    const open = document.createElement('button');
    open.className = 'recent-open';
    const img = document.createElement('img');
    img.alt = '';
    if (p.thumb) img.src = URL.createObjectURL(p.thumb);
    const name = document.createElement('span');
    name.className = 'recent-name';
    name.textContent = p.name;
    const when = document.createElement('span');
    when.className = 'recent-when';
    when.textContent = new Date(p.updatedAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
    open.append(img, name, when);
    open.onclick = async () => { toggleRecentMenu(false); if (p.id !== projectId && !(await openStored(p.id))) toast('No se pudo abrir ese proyecto.', 'error'); };
    const del = document.createElement('button');
    del.className = 'recent-del';
    del.title = 'Quitar de recientes';
    del.setAttribute('aria-label', `Quitar ${p.name} de recientes`);
    del.textContent = '×';
    del.onclick = async () => {
      // The open work goes on under a new id: it comes back to the list with its next change.
      if (p.id === projectId) { projectId = crypto.randomUUID(); clearTimeout(autosaveTimer); autosaveTimer = 0; }
      await store.remove(p.id);
      row.remove();
    };
    row.append(open, del);
    return row;
  });
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'note';
    empty.textContent = 'Aún no hay proyectos. Se guardan solos mientras trabajas.';
    items.push(empty);
  } else {
    const limit = document.createElement('p');
    limit.className = 'note';
    limit.textContent = `Se conservan los ${MAX_RECENT} últimos. Usa «Guardar» para tener los demás en un archivo.`;
    items.push(limit);
  }
  menu.replaceChildren(...items);
}

/** Keys for the playback bar: not while typing, on a slider or select, or in a dialog. */
const TYPING = 'input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button]), select, textarea, [contenteditable]';
const playbackKeysFor = e => !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest?.(TYPING) &&
  !document.querySelector('.modal:not([hidden])');

function initShortcuts() {
  addEventListener('keydown', e => {
    if (e.key === 'Escape') { toggleRecentMenu(false); return; }
    if (playbackKeysFor(e)) {
      // Space plays / pauses even with a button focused (that button is not pressed).
      if (e.key === ' ') { e.preventDefault(); if (!e.repeat) setPlaying(!play.playing); return; }
      if (e.key === 'g' || e.key === 'G') { e.preventDefault(); cycleGuides(); return; }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.target.closest?.('input[type=range], [role=slider]:not(#pb-track)')) {
        e.preventDefault();
        stepFrames((e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1));
        return;
      }
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    // Typing in a text box keeps its own undo.
    const t = e.target;
    if (t.matches?.('input[type=text], textarea, select')) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
    else if (k === 's') { e.preventDefault(); saveProjectFile(); }
    else if (k === 'o') { e.preventDefault(); $('#file').click(); }
  });
  // A focused button fires its click on Space's keyup: that press was the playback key.
  addEventListener('keyup', e => { if (e.key === ' ' && playbackKeysFor(e)) e.preventDefault(); });
}

/** Start-up: reopen the last work, or show the demo logo the very first time. */
async function restoreLastSession() {
  const generation = ++openGeneration;
  try {
    const [last] = await store.list();
    if (generation !== openGeneration) return;
    if (last && await openStored(last.id, generation)) return;
    if (generation !== openGeneration) return;
  } catch (e) {
    console.warn('no previous session:', e);
  }
  await loadCanvas(demoLogo(), 'Logo de ejemplo', false);
  projectId = null;
}

// ───────── UI wiring ─────────
const FORMAT = {
  x: v => Number(v).toFixed(2) + 'x',
  '%': v => Math.round(v * 100) + '%',
  s: v => v + ' s',
  mm: v => v + ' mm',
  off: v => Number(v) === 0 ? 'Off' : Number(v).toFixed(2),
};
const ON_CHANGE = {
  depth: rebuildMeshes, bevel: () => { rebuildMeshes(); syncColorRows(); }, smooth: rebuildOutlines,
  scale: () => { stage.setUserScale(state.scale); stage.fitShadow(); },
  lightGain: () => stage.setLighting(state.lighting, state.lightGain),
  bloom: () => stage.setBloom(state.bloom, state.bloomTh, state.bloomRadius),
  bloomTh: () => stage.setBloom(state.bloom, state.bloomTh, state.bloomRadius),
  bloomRadius: () => stage.setBloom(state.bloom, state.bloomTh, state.bloomRadius),
  shineGain: () => stage.setShine(state.shine, state.shineGain),
  camAmount: () => { stage.cameraAmount = state.camAmount; if (logo && !userMovedCamera) frameCamera(); },
  density: () => stage.setParticles(state.particles, state.density),
  seconds: () => { updateLoopNote(); updateExportEstimate(); },
  stlWidth: updatePrint, printMargin: updatePrint, printBaseThick: updatePrint, printMinWall: updatePrint,
  speed: () => { updateLoopNote(); updateExportEstimate(); if (state.animTab === 'seq') renderAnimationList(); },
};

const sliderSync = {};   // key → re-reads state into the slider

function initSliders() {
  document.querySelectorAll('.slider[data-key]').forEach(el => {
    const key = el.dataset.key, fmt = FORMAT[el.dataset.fmt] || (v => String(v));
    el.innerHTML = `<div class="lbl"><span>${el.dataset.label}</span><span></span></div>
      <input type="range" min="${el.dataset.min}" max="${el.dataset.max}" step="${el.dataset.step}">`;
    const input = el.querySelector('input'), out = el.querySelector('.lbl span:last-child');
    const paint = () => {
      const p = (input.value - input.min) / (input.max - input.min) * 100;
      input.style.setProperty('--p', p + '%');
      out.textContent = fmt(input.value);
    };
    sliderSync[key] = () => { input.value = state[key]; paint(); };
    sliderSync[key]();
    let pending = 0;
    input.addEventListener('input', () => {
      state[key] = Number(input.value);
      paint();
      markDirty();   // here, not in the frame callback below: frames pause in a hidden window
      // Geometry rebuilds are throttled to one per frame while dragging.
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => { ON_CHANGE[key]?.(); save(); });
    });
    input.addEventListener('dblclick', () => { input.value = DEFAULTS[key]; input.dispatchEvent(new Event('input')); });
  });
}

/** Marks the picked option of a group: `.on` for the eye, aria-pressed for screen readers. */
function markPicked(container, id) {
  container.querySelectorAll(':scope > [data-id]').forEach(b => {
    const on = b.dataset.id === id;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

/** A toggle button for a group of options (keyboard and screen reader friendly). */
function optionButton(cls, id, picked) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls + (picked ? ' on' : '');
  b.dataset.id = id;
  b.setAttribute('aria-pressed', String(picked));
  return b;
}

function chips(container, items, key, onPick, render = it => it.label) {
  const el = $(container);
  el.innerHTML = '';
  items.forEach(it => {
    const b = optionButton('chip', it.id, state[key] === it.id);
    b.innerHTML = render(it);
    b.onclick = () => {
      state[key] = it.id;
      markPicked(el, it.id);
      onPick(it);
      save();
    };
    el.appendChild(b);
  });
}

const segSyncs = [];   // re-read state into every segmented control

function segmented(id, key, onPick = () => {}) {
  const el = $(id);
  const sync = () => el.querySelectorAll('button').forEach(b => {
    const on = b.dataset.v === String(state[key]);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  segSyncs.push(sync);
  el.querySelectorAll('button').forEach(b => b.onclick = () => { state[key] = b.dataset.v; sync(); onPick(b.dataset.v); save(); });
  sync();
}

function initMaterials() {
  const el = $('#materials');
  el.innerHTML = '';
  MATERIALS.forEach(m => {
    const b = optionButton('swatch', m.id, state.material === m.id);
    const dot = document.createElement('i');
    dot.style.background = m.swatch;
    b.append(dot, m.label);
    b.onclick = () => {
      state.material = m.id;
      markPicked(el, m.id);
      applyMaterials();
      syncColorRows();
      save();
    };
    el.appendChild(b);
  });
}

// ───────── «Ajustar material» ─────────
// Per material id (state.tune[id]): roughness, metal, clearcoat, emission and a tint, each
// starting from what the material has untouched. Picking a look (preset, template) clears it.
const TUNE_SLIDERS = [
  { key: 'roughness', label: 'Rugosidad', min: 0, max: 1, step: 0.01 },
  { key: 'metalness', label: 'Metal', min: 0, max: 1, step: 0.01 },
  { key: 'clearcoat', label: 'Barniz', min: 0, max: 1, step: 0.01 },
  { key: 'emissive', label: 'Emisión (brillo propio)', min: 0, max: 2, step: 0.05 },
];
const tuneOf = id => state.tune?.[id] || {};
const tuneBases = new Map();
const tuneBase = id => { if (!tuneBases.has(id)) tuneBases.set(id, materialBase(id)); return tuneBases.get(id); };
const tuneRows = {};
let tuneTimer = 0;

function setTune(patch) {
  const t = { ...tuneOf(state.material), ...patch };
  Object.keys(t).forEach(k => t[k] == null && delete t[k]);
  state.tune = { ...(state.tune || {}), [state.material]: t };
  if (!Object.keys(t).length) delete state.tune[state.material];
  $('#tune').classList.toggle('changed', !!state.tune[state.material]);
  // Dragging fires many changes: the materials are rebuilt at most every 30 ms.
  clearTimeout(tuneTimer);
  tuneTimer = setTimeout(() => { applyMaterials(); save(); }, 30);
}

function initTune() {
  const box = $('#tune-sliders');
  for (const s of TUNE_SLIDERS) {
    const el = document.createElement('div');
    el.className = 'slider';
    el.innerHTML = `<div class="lbl"><span>${s.label}</span><span></span></div><input type="range" min="${s.min}" max="${s.max}" step="${s.step}" aria-label="${s.label}">`;
    const input = el.querySelector('input'), out = el.querySelector('.lbl span:last-child');
    const paint = () => { input.style.setProperty('--p', ((input.value - s.min) / (s.max - s.min) * 100) + '%'); out.textContent = Number(input.value).toFixed(2); };
    input.addEventListener('input', () => { paint(); setTune({ [s.key]: Number(input.value) }); });
    input.addEventListener('dblclick', () => { setTune({ [s.key]: null }); syncTuneUI(); });
    tuneRows[s.key] = { el, input, paint };
    box.append(el);
  }
  $('#tune-tint').addEventListener('input', e => setTune({ tint: e.target.value.toLowerCase() === '#ffffff' ? null : e.target.value }));
  $('#tune-reset').onclick = () => {
    if (state.tune) { state.tune = { ...state.tune }; delete state.tune[state.material]; }
    applyMaterials(); syncTuneUI(); save();
  };
  syncTuneUI();
}

/** The panel shows the current material's values: its tuning, else what it has untouched. */
function syncTuneUI() {
  if (!tuneRows.roughness) return;
  const base = tuneBase(state.material), t = tuneOf(state.material);
  for (const s of TUNE_SLIDERS) {
    const row = tuneRows[s.key], v = t[s.key] ?? base[s.key];
    row.el.hidden = v == null;
    if (v == null) continue;
    row.input.value = String(v);
    row.paint();
  }
  // Materials that take «Color» are tinted by it; the rest (gold, chrome…) by the tint here.
  $('#tune-tint-row').hidden = !!MATERIALS.find(x => x.id === state.material)?.tint;
  $('#tune-tint').value = t.tint || '#ffffff';
  $('#tune').classList.toggle('changed', Object.keys(t).length > 0);
}

function syncColorRows() {
  const m = MATERIALS.find(x => x.id === state.material);
  $('#color-row').hidden = !m?.tint && state.env !== 'brand';
  $('#color-row label').textContent = m?.tint ? 'Color' : 'Color de marca';
  $('#color').value = state.color;
  $('#side-color').value = state.sideColor;
  syncTuneUI();
  $('#side-mode [data-v=logo]').textContent = state.material === 'logo' ? 'Del logo' : 'Del material';
  $('#side-color').hidden = state.sideMode === 'logo';
  $('#bevel-row').hidden = state.bevel <= 1e-4;
  $('#bevel-mat').value = state.bevelMat;
  $('#bevel-color').value = state.bevelColor;
  $('#bevel-color').hidden = state.bevelMat !== 'color' && state.bevelMat !== 'neon';
}

// ───────── «Intensidad» of each animation ─────────
// state.intensity[animId]: ×0.25 … ×2 (animations.js scales its poses). The slider under the
// chips edits the selected animation's; the sequence panel has one per part.
const intensityOf = id => { const v = Number(state.intensity?.[id] ?? 1); return Number.isFinite(v) ? Math.min(2, Math.max(0.25, v)) : 1; };
intensity.of = intensityOf;

function setIntensity(id, v) {
  state.intensity = { ...(state.intensity || {}), [id]: v };
  if (Math.abs(v - 1) < 1e-6) delete state.intensity[id];
  if (logo && !userMovedCamera) frameCamera();   // a bigger motion may need more room
  save();
}

function initIntensity() {
  const el = $('#anim-intensity');
  el.innerHTML = `<div class="lbl"><span>Intensidad <span class="hint-inline">cuánto se mueve</span></span><span></span></div>
    <input type="range" min="0.25" max="2" step="0.05" aria-label="Intensidad de la animación">`;
  const input = el.querySelector('input'), out = el.querySelector('.lbl > span:last-child');
  const paint = () => { input.style.setProperty('--p', ((input.value - 0.25) / 1.75 * 100) + '%'); out.textContent = Number(input.value).toFixed(2) + 'x'; };
  input.addEventListener('input', () => { paint(); setIntensity(state.anim, Number(input.value)); });
  input.addEventListener('dblclick', () => { input.value = 1; paint(); setIntensity(state.anim, 1); });
  syncIntensity.input = input;
  syncIntensity.paint = paint;
}

/** The slider shows the selected single animation's intensity (loop and intro tabs only). */
function syncIntensity() {
  const el = $('#anim-intensity'), input = syncIntensity.input;
  el.hidden = !(state.animTab === 'loop' || state.animTab === 'intro') || state.anim === 'none';
  if (!input || el.hidden) return;
  input.value = String(intensityOf(state.anim));
  syncIntensity.paint();
}

function renderAnimationList() {
  const el = $('#animations');
  el.classList.toggle('presets', state.animTab === 'preset');
  el.classList.toggle('seq', state.animTab === 'seq');
  syncModeMarks();
  syncIntensity();
  if (state.animTab === 'preset') { renderPresets(); return; }
  if (state.animTab === 'seq') {
    renderSequencePanel(el, state, {
      change: patch => { Object.assign(state, patch); useSequence(); },
      intensityOf,
      setIntensity: (id, v) => { setIntensity(id, v); renderAnimationList(); },
      use: useSequence,
    });
    return;
  }
  if (state.animTab === 'keys') {
    renderKeysPanel(el, state, {
      change: keys => { state.keys = keys; useKeys(); },
      // While dragging: the preview follows, nothing is saved or redrawn yet.
      live: keys => { state.keys = keys; if (state.mode !== 'keys') { state.mode = 'keys'; onAnimationChanged(); } else updateFloorForAnim(); },
      use: useKeys,
      captureCamera,
    });
    return;
  }
  chips('#animations', ANIMATIONS.filter(a => a.kind === state.animTab || a.id === 'none'), 'anim', a => {
    state.mode = 'single';   // picking a single animation leaves the sequence
    onAnimationChanged();
    syncIntensity();
  }, a => a.pieces ? `${a.label}<span class="pc" title="Anima cada pieza por separado">▦</span>` : a.label);
}

/**
 * «Capturar encuadre»: the camera as the user left it, as keyframe values relative to the
 * automatic framing (the inverse of Stage.applyCameraKeys). The view then goes back to that
 * framing, so at the key's instant the clip shows exactly what was captured.
 */
function captureCamera() {
  const rad = THREE.MathUtils.radToDeg, cam = stage.camera;
  // What the viewport shows: the user's camera, plus the keyed camera at the playhead when the
  // keyframes are what is playing.
  const wasKeys = state.mode === 'keys';
  // The keys are relative to the keyframes' own framing, whatever was in use before.
  state.mode = 'keys';
  const saved = { p: cam.position.clone(), q: cam.quaternion.clone() };
  posePreview();
  if (wasKeys && stage.fx.cameraWanted) stage.applyCameraKeys(stage.fx.cameraWanted);
  const now = new THREE.Spherical().setFromVector3(cam.position.clone().sub(stage.controls.target));
  cam.position.copy(saved.p);
  cam.quaternion.copy(saved.q);
  frameCamera();
  const base = new THREE.Spherical().setFromVector3(stage.camera.position.clone().sub(stage.controls.target));
  const wrap = a => ((a + 180) % 360 + 360) % 360 - 180;
  const clamp = (v, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v)) * 100) / 100;
  return {
    zoom: clamp(base.radius / Math.max(0.01, now.radius), 0.4, 3),
    orbit: clamp(wrap(rad(now.theta - base.theta)), -180, 180),
    height: clamp(rad(base.phi - now.phi), -60, 60),
  };
}

/** Makes the keyframes the active animation (after any change in their panel). */
function useKeys() {
  const editing = state.mode === 'keys';
  state.mode = 'keys';
  onAnimationChanged(editing);
  if (state.animTab === 'keys') renderAnimationList();
  save();
}

/** Makes the "Secuencia" the active animation (after any change in its panel). */
function useSequence() {
  const editing = state.mode === 'sequence';
  state.mode = 'sequence';
  onAnimationChanged(editing);
  if (state.animTab === 'seq') renderAnimationList();
  save();
}

/** `keepTime`: an edit of the animation in use (keyframes, sequence) keeps the playhead. */
function onAnimationChanged(keepTime = false) {
  if (!keepTime) play.t = 0;
  // The new animation is framed whole, unless the user has placed the camera by hand. Editing
  // keyframes doesn't reframe: their camera keys («Capturar encuadre») are relative to it.
  if (logo && !userMovedCamera && !(keepTime && state.mode === 'keys')) frameCamera();
  updateFloorForAnim();
  syncModeMarks();
  syncDurationUI();
  updateLoopNote();
  updateExportEstimate();
}

/** A dot on the tab whose animation is in use: the sequence, or the single loop / intro. */
function syncModeMarks() {
  const single = getAnimation(state.anim).kind;
  document.querySelectorAll('#anim-tabs button').forEach(b => {
    b.classList.toggle('in-use', state.mode === 'keys' ? b.dataset.v === 'keys' : isSequence() ? b.dataset.v === 'seq' : b.dataset.v === single);
  });
}

const isSequence = () => state.mode === 'sequence';

/**
 * In sequence mode, the clip as intro → loop × N → outro (see timelineOf); null for a
 * single animation (which keeps its seamless-loop behaviour over "Duración").
 */
function currentTimeline() {
  if (state.mode === 'keys') return keysTimeline(state.keys, state.seconds);
  return isSequence() ? sequenceTimeline(state) : null;
}

/** The clip's length: built from the sequence's parts, or the "Duración" setting. */
function clipSeconds() {
  const tl = currentTimeline();
  return tl ? Math.max(0.5, tl.clip) : state.seconds;
}

/** The floor drops for animations that sweep below the logo; with keyframes, as low as they take it. */
function updateFloorForAnim(st = stage) {
  if (state.mode === 'keys') { st.updateFloorHeight(false, currentTimeline().lowest(st.logoSize)); return; }
  const p = isSequence() ? sequenceParts(state) : null;
  st.updateFloorHeight(!!(p ? (p.intro?.tall || p.loop?.tall || p.outro?.tall) : getAnimation(state.anim).tall), 0);
}

/** "Duración" is a setting for single animations; a sequence's length comes from its parts. */
function syncDurationUI() {
  $('.slider[data-key="seconds"]').hidden = isSequence();
}

/** A representative pose for stills and thumbnails (rendered at instant 0.1 of the clip), on
 *  `st` (the live stage, or the thumbnails' own with its copy of the logo). */
function poseStill(st = stage, pieces = logo.children) {
  aimView(0.1, st);
  if (state.mode === 'keys') { const tl = currentTimeline(); return tl.pose(tl.clip * 0.5, st.motion, pieces); }
  if (isSequence()) {
    const p = sequenceParts(state), a = p.loop || p.intro || p.outro;
    if (!a) return resetPose(st.motion, pieces);
    return poseAt(a, a.kind === 'outro' ? 0 : stillTime(a), st.motion, pieces, true);
  }
  const anim = getAnimation(state.anim);
  poseAt(anim, stillTime(anim), st.motion, pieces, true);
}

function initAnimations() {
  segmented('#anim-tabs', 'animTab', renderAnimationList);
  renderAnimationList();
}

// ───────── presets ("Predeterminadas") ─────────
const thumbs = new Map();   // preset id → { url, gen }: its image with the user's logo (see «thumbnails»)

// ───────── «Mis looks» (looks.js) ─────────
// Saved in IndexedDB, listed before the built-in presets with thumbnails of the user's logo,
// applied like a preset, renamed, exported / imported as .i3dlook and offered in the batch.
let myLooks = [];   // { id, name, createdAt, set }
const lookItems = () => myLooks.map(l => ({ id: 'look:' + l.id, label: l.name, set: lookSettings(l.set), look: l }));
const presetItems = () => [...lookItems(), ...PRESETS];
// The style filter above the cards: '' (all), 'mine' (the user's looks) or a preset style.
const PRESET_CAT_KEY = 'imageto3d.presetCat';
let presetCat = (() => { try { return localStorage.getItem(PRESET_CAT_KEY) || ''; } catch { return ''; } })();
const setPresetCat = id => { presetCat = id; try { localStorage.setItem(PRESET_CAT_KEY, id); } catch { /* ignore */ } };
/** The filter in effect: «Mis looks» with none left, or a style that no longer exists, show all. */
const activePresetCat = () => (presetCat === 'mine' ? (myLooks.length ? 'mine' : '') : PRESET_CATEGORIES.some(c => c.id === presetCat) ? presetCat : '');
const shownPresets = () => {
  const cat = activePresetCat();
  return cat === 'mine' ? lookItems() : cat ? PRESETS.filter(p => p.cat === cat) : presetItems();
};
const untuned = () => !Object.keys(state.tune || {}).length && !Object.keys(state.intensity || {}).length;
const itemMatches = item => (item.look ? matchesLook(item.look.set, state) : matchesPreset(item, state) && untuned());

async function loadLooks() {
  try { myLooks = await store.looks(); } catch { myLooks = []; }
  if (state.animTab === 'preset') renderPresets();
}

async function saveLook(name) {
  const look = { id: crypto.randomUUID(), name: name.slice(0, NAME_MAX), createdAt: Date.now(), set: lookFromState(state) };
  try { await store.putLook(look); } catch { toast('No se pudo guardar el look.', 'error'); return; }
  myLooks.push(look);
  setPresetCat('');
  renderPresets();
  toast(`Look «${look.name}» guardado: está el primero en Predeterminadas.`);
}

async function updateLook(look, patch) {
  Object.assign(look, patch);
  try { await store.putLook(look); } catch { toast('No se pudo guardar el look.', 'error'); }
  renderPresets();
}

async function deleteLook(look) {
  try { await store.removeLook(look.id); } catch { /* gone anyway from the list */ }
  myLooks = myLooks.filter(l => l !== look);
  forgetThumb('look:' + look.id);
  renderPresets();
  toast(`Look «${look.name}» borrado.`, 'info', { label: 'Deshacer', run: async () => { await store.putLook(look); myLooks.push(look); myLooks.sort((a, b) => a.createdAt - b.createdAt); renderPresets(); } });
}

function exportLook(look) {
  const base = look.name.replace(/[\\/:*?"<>|«»]+/g, '').trim() || 'look';
  download(new Blob([serializeLook(look.name, look.set)], { type: 'application/json' }), `${base}.${LOOK_EXT}`);
}

async function importLook(file) {
  try {
    const { name, set } = await readLookFile(file);
    const look = { id: crypto.randomUUID(), name, createdAt: Date.now(), set };
    await store.putLook(look);
    myLooks.push(look);
    setPresetCat('');
    state.animTab = 'preset';
    segSyncs.forEach(fn => fn());
    renderAnimationList();
    toast(`Look «${name}» importado.`, 'info', { label: 'Aplicarlo', run: () => { const item = lookItems().find(i => i.look === look); if (item) applyPreset(item); } });
  } catch (e) {
    toast(e.message || 'No se pudo importar el look.', 'error');
  }
}

/** A name box in place of a card's name (new look, rename): Enter keeps it, Escape cancels. */
function nameField(initial, done) {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'look-name';
  input.maxLength = NAME_MAX;
  input.value = initial;
  input.setAttribute('aria-label', 'Nombre del look');
  let finished = false;
  const finish = ok => { if (finished) return; finished = true; done(ok ? input.value.trim() : null); };
  input.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', e => e.stopPropagation());
  return input;
}

function renderPresets() {
  const el = $('#animations');
  el.innerHTML = '';
  // Tools: save the current look, import one.
  const tools = document.createElement('div');
  tools.className = 'preset-tools';
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'btn small';
  add.textContent = '＋ Guardar look';
  add.title = 'Guarda la escena, el material y la animación actuales como un look tuyo';
  add.onclick = () => {
    const field = nameField(`Mi look ${myLooks.length + 1}`, name => { if (name) saveLook(name); else renderPresets(); });
    tools.replaceChildren(field);
    field.focus();
    field.select();
  };
  const imp = document.createElement('button');
  imp.type = 'button';
  imp.className = 'btn small';
  imp.textContent = 'Importar…';
  imp.title = `Añade un look de un archivo .${LOOK_EXT}`;
  imp.onclick = () => $('#look-file').click();
  tools.append(add, imp);
  el.appendChild(tools);

  // Style filter: all, the user's looks (when there are any), then each style.
  const filter = document.createElement('div');
  filter.className = 'preset-filter';
  filter.setAttribute('role', 'group');
  filter.setAttribute('aria-label', 'Estilo');
  const shown = shownPresets(), active = activePresetCat();
  for (const [id, label, count] of [
    ['', 'Todas', presetItems().length],
    ...(myLooks.length ? [['mine', '★ Mis looks', myLooks.length]] : []),
    ...PRESET_CATEGORIES.map(c => [c.id, c.label, PRESETS.filter(p => p.cat === c.id).length]),
  ]) {
    const chip = document.createElement('button');
    chip.type = 'button';
    const on = id === active;
    chip.className = 'chip' + (on ? ' on' : '');
    chip.setAttribute('aria-pressed', String(on));
    chip.append(label);
    const pc = document.createElement('span');
    pc.className = 'pc';
    pc.textContent = count;
    chip.append(pc);
    chip.onclick = () => { setPresetCat(id); renderPresets(); };
    filter.append(chip);
  }
  el.appendChild(filter);
  // While their thumbnails are made (in the background: the cards can be used meanwhile).
  const progress = document.createElement('div');
  progress.className = 'thumbs-progress';
  progress.hidden = true;
  const txt = document.createElement('span');
  txt.className = 'txt';
  const bar = document.createElement('span');
  bar.className = 'bar';
  bar.append(document.createElement('i'));
  progress.append(txt, bar);
  el.appendChild(progress);

  for (const p of shown) {
    const wrap = document.createElement('div');
    wrap.className = 'preset-wrap';
    const card = document.createElement('button');
    const picked = itemMatches(p);
    card.type = 'button';
    card.className = 'preset' + (picked ? ' on' : '') + (p.look ? ' mine' : '');
    card.dataset.id = p.id;
    card.setAttribute('aria-pressed', String(picked));
    const thumb = document.createElement('span');
    thumb.className = 'thumb';
    fillThumb(thumb, thumbs.get(p.id), 'preset');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = p.label;   // a look's name is the user's text: never parsed as HTML
    card.append(thumb, name);
    card.onclick = () => applyPreset(p);
    wrap.append(card);
    if (p.look) {
      const look = p.look, actions = document.createElement('div');
      actions.className = 'look-actions';
      for (const [icon, label, run] of [
        ['✎', 'Cambiar el nombre', () => {
          // In a box of its own: inside the card (a button) a space typed would press it.
          const field = nameField(look.name, v => { if (v && v !== look.name) updateLook(look, { name: v.slice(0, NAME_MAX) }); else renderPresets(); });
          const editing = document.createElement('div');
          editing.className = 'preset editing';
          editing.append(thumb.cloneNode(true), field);
          card.replaceWith(editing);
          field.focus();
          field.select();
        }],
        ['⤓', `Exportar como .${LOOK_EXT}`, () => exportLook(look)],
        ['✕', 'Borrar este look', () => deleteLook(look)],
      ]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn icon small';
        b.textContent = icon;
        b.title = label;
        b.setAttribute('aria-label', `${label}: ${look.name}`);
        b.onclick = e => { e.stopPropagation(); run(); };
        actions.append(b);
      }
      wrap.append(actions);
    }
    el.appendChild(wrap);
  }
  updateThumbProgress();
  kickThumbs();
}

function applyPreset(p) {
  // A look carries its own tuning and intensities; a built-in preset starts from none.
  Object.assign(state, { tune: {}, intensity: {} }, p.set);
  play.t = 0;
  applySceneToEngine();
  syncSceneUI();
  segSyncs.forEach(fn => fn());
  if (logo && !userMovedCamera) frameCamera();
  save();
}

// ───────── batch export ─────────
// Several images, one scene: each is loaded with an automatic cut-out, framed and exported
// in the current format (or a preset's / template's), named after its file. On the desktop the
// files go straight into a folder picked once; in a browser they download one by one. The
// user's own logo, settings and project come back at the end, untouched.
const batch = { files: [], folder: null, running: false, cancel: false };
const FORMAT_NAMES = { mp4: 'MP4', webm: 'WebM', mov: 'MOV', avi: 'AVI', pngseq: 'secuencia PNG (ZIP)', png: 'PNG', glb: 'GLB', stl: 'STL' };

function openBatch() {
  if (exportRun) return;
  const sel = $('#bt-apply'), keep = sel.value;
  sel.replaceChildren(new Option('Los ajustes actuales', 'current'));
  for (const [label, items, prefix] of [
    ['Mis looks', lookItems(), ''],
    ...PRESET_CATEGORIES.map(c => [`Predeterminados · ${c.label}`, PRESETS.filter(p => p.cat === c.id), 'preset:']),
    ['Plantillas', TEMPLATES, 'template:'],
  ]) {
    if (!items.length) continue;
    const g = document.createElement('optgroup');
    g.label = label;
    items.forEach(x => g.append(new Option(x.label, prefix + x.id)));
    sel.append(g);
  }
  if (keep) sel.value = keep;
  $('#bt-dest-row').hidden = !host.isDesktop;
  renderBatch();
  $('#batch').hidden = false;
  $('#bt-drop').focus();
}

function batchChoice() {
  const v = $('#bt-apply').value;
  if (v.startsWith('look:')) return lookItems().find(p => p.id === v) || null;
  if (v.startsWith('preset:')) return PRESETS.find(p => 'preset:' + p.id === v) || null;
  if (v.startsWith('template:')) return TEMPLATES.find(t => 'template:' + t.id === v) || null;
  return null;
}

function renderBatch() {
  const list = $('#bt-list');
  list.replaceChildren(...batch.files.map((item, i) => {
    const row = document.createElement('div');
    row.className = 'batch-item ' + (item.state || '');
    const name = document.createElement('span');
    name.textContent = item.file.name;
    const st = document.createElement('span');
    st.className = 'st';
    st.textContent = item.status;
    const rm = document.createElement('button');
    rm.className = 'btn icon small rm';
    rm.textContent = '✕';
    rm.title = 'Quitar de la lista';
    rm.setAttribute('aria-label', `Quitar ${item.file.name}`);
    rm.disabled = batch.running;
    rm.onclick = () => { batch.files.splice(i, 1); renderBatch(); };
    row.append(name, st, rm);
    return row;
  }));
  const choice = batchChoice(), s = { ...state, ...(choice?.set || {}) };
  const [w, h] = sizeOf(s), fmt = s.format;
  const what = fmt === 'stl' ? ` de ${s.stlWidth} mm` : fmt === 'glb' ? '' : ` de ${w}×${h}`;
  $('#bt-summary').textContent = `Cada imagen se recorta en automático y se exporta como ${FORMAT_NAMES[fmt] || fmt}${what}, con el nombre de su archivo` +
    (host.isDesktop ? ' en la carpeta elegida (sin sobrescribir nada).' : '; el navegador irá descargándolas.');
  $('#bt-folder-path').textContent = batch.folder || 'Sin carpeta: elige dónde guardar los archivos.';
  const left = batch.files.filter(f => f.state !== 'done').length;
  const start = $('#bt-start');
  start.disabled = batch.running || !left || (host.isDesktop && !batch.folder);
  start.textContent = `Exportar ${left} archivo${left === 1 ? '' : 's'}`;
  $('#bt-cancel').hidden = !batch.running;
  $('#bt-apply').disabled = batch.running;
  $('#bt-folder').disabled = batch.running;
}

function addBatchFiles(files) {
  for (const f of files) if (f.type.startsWith('image/')) batch.files.push({ file: f, status: 'Pendiente', state: '' });
  renderBatch();
}

async function runBatch() {
  const queue = batch.files.filter(f => f.state !== 'done');
  if (batch.running || !queue.length || (host.isDesktop && !batch.folder)) return;
  if (updateRunning()) { toast(UPDATING_MSG, 'error'); return; }
  batch.running = true;
  batch.cancel = false;
  const unlock = lockUI();
  await settled();
  await keepWork();
  batching = true;
  const saved = {
    state: structuredClone(state), cam: cameraState(), projectId,
    source: source && { name: source.name, blob: source.blob, mask: structuredClone(source.mask), storedAs: source.storedAs },
  };
  const choice = batchChoice();
  // The playhead holds still for the batch; a PNG is taken at a fixed instant (see stillInstant).
  const savedPlay = { t: play.t, playing: play.playing };
  setPlaying(false);
  if (choice) {
    applySettings({ ...state, tune: {}, intensity: {}, ...choice.set });
    state.format = choice.set.format ?? state.format;
    syncExportOpts();
    onAnimationChanged();
  }
  // Per image: the automatic cut, plus the current SVG / colour-layer choice and an inflated
  // relief (a painted one belongs to its own image).
  const m = saved.source?.mask || {};
  const relief = choice?.relief ?? (m.relief?.mode === 'inflate' ? { ...m.relief, map: null } : null);
  const mask = { ...DEFAULT_MASK, vector: m.vector ?? true, split: !!m.split, colors: m.colors ?? 'auto', ...(relief ? { relief } : {}) };

  let done = 0, failed = 0;
  const bar = p => { $('#bt-bar').style.width = (p * 100).toFixed(1) + '%'; };
  bar(0);
  for (const [k, item] of queue.entries()) {
    if (batch.cancel) break;
    const set = (status, cls = '') => { item.status = status; item.state = cls; renderBatch(); };
    $('#bt-status').textContent = `${k + 1} de ${queue.length}: ${item.file.name}`;
    set('Cargando…');
    try {
      const decoded = await decodeImage(item.file);
      const ok = await loadSource(decoded.bitmap, { name: item.file.name, blob: item.file, mask });
      if (!ok || !source?.outlines?.length) throw new Error('no se encontró la forma del logo');
      frameCamera();
      const base = item.file.name.replace(/\.[^.]+$/, '') || 'logo';
      const r = await runExport({
        fileName: ext => `${base}.${ext}`,
        t: stillInstant(choice, savedPlay),
        open: host.isDesktop
          ? async name => {
            const sink = await openSinkIn(batch.folder, name);
            const close = sink.close.bind(sink);
            sink.close = () => close({ quiet: true });
            return sink;
          }
          : null,
        save: host.isDesktop ? (blob, name) => saveBlobIn(batch.folder, name, blob) : (blob, name) => download(blob, name),
        onProgress: p => {
          item.status = `Exportando ${Math.round(p * 100)} %`;
          const st = document.querySelectorAll('#bt-list .batch-item .st')[batch.files.indexOf(item)];
          if (st) st.textContent = item.status;
          bar((k + p) / queue.length);
        },
      });
      if (r === 'cancelled') { set('Cancelado', 'failed'); break; }
      set('Hecho ✓', 'done');
      done++;
    } catch (e) {
      console.error(e);
      set('Error: ' + (e.message || e), 'failed');
      failed++;
    }
    bar((k + 1) / queue.length);
  }

  // Back to the user's own work.
  applySettings(saved.state);
  Object.assign(state, { format: saved.state.format, animTab: saved.state.animTab });
  if (saved.source) {
    try {
      const decoded = await decodeImage(new File([saved.source.blob], saved.source.name, { type: saved.source.blob.type }));
      await loadSource(decoded.bitmap, { name: saved.source.name, blob: saved.source.blob, thumbUrl: URL.createObjectURL(saved.source.blob), mask: saved.source.mask });
      source.storedAs = saved.source.storedAs;
    } catch (e) { console.error(e); }
  }
  projectId = saved.projectId;
  applyCamera(saved.cam);
  segSyncs.forEach(fn => fn());
  syncExportOpts();
  onAnimationChanged();
  play.t = savedPlay.t;
  setPlaying(savedPlay.playing);
  renderAnimationList();
  batching = false;
  batch.running = false;
  unlock();
  $('#bt-status').textContent = batch.cancel ? `Cancelado: ${done} hecho${done === 1 ? '' : 's'}.` : `Terminado: ${done} hecho${done === 1 ? '' : 's'}${failed ? `, ${failed} con error` : ''}.`;
  renderBatch();
  toast(`Lote: ${done} de ${queue.length} exportado${queue.length === 1 ? '' : 's'}${failed ? `, ${failed} con error` : ''}${host.isDesktop && done ? ` en ${batch.folder}` : ''}.`);
}

/**
 * The instant a batch takes its PNGs at: the user's own (paused) playhead when the current
 * settings are kept, else the logo at rest — the end of the intro, or the start of a loop.
 */
function stillInstant(choice, savedPlay) {
  const last = (frameCount() - 1) / fpsNow();
  if (!choice && !savedPlay.playing) return Math.min(savedPlay.t, last);
  const tl = currentTimeline();
  let t = 0;
  if (tl?.kind === 'keys') t = tl.keys.loop ? 0 : last;   // the final key (a loop: its start)
  else if (tl) t = tl.introSecs;
  else {
    const anim = getAnimation(state.anim);
    if (anim.kind === 'intro') t = anim.duration / state.speed;
  }
  return Math.min(t, last);
}

// ───────── templates ─────────
const templateThumbs = new Map();   // template id → { url, gen }, like the presets' (thumbnails below)

/** The template gallery: cards with the user's logo in each template's scene. */
function openTemplates() {
  const grid = $('#tp-grid');
  grid.replaceChildren(...TEMPLATES.map(t => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'template';
    card.dataset.id = t.id;
    const thumb = document.createElement('span');
    thumb.className = 'thumb';
    fillThumb(thumb, templateThumbs.get(t.id), 'template');
    const info = document.createElement('span');
    info.className = 'info';
    for (const [cls, text] of [['name', t.label], ['tag', t.tag], ['desc', t.desc]]) {
      const s = document.createElement('span');
      s.className = cls;
      s.textContent = text;
      info.append(s);
    }
    card.append(thumb, info);
    card.onclick = () => applyTemplate(t);
    return card;
  }));
  $('#templates').hidden = false;
  grid.querySelector('.template')?.focus();
  kickThumbs();   // the gallery's thumbnails go before the presets' (see nextThumb)
}

function applyTemplate(t) {
  const patch = { ...t.set, tune: {}, intensity: {} };
  applySettings({ ...state, ...patch });
  state.format = patch.format ?? state.format;      // not a work setting: applySettings leaves it
  // Show what the template set: its sequence, or the tab of its animation.
  state.animTab = state.mode === 'sequence' ? 'seq' : getAnimation(state.anim).kind === 'intro' ? 'intro' : 'loop';
  if (t.relief && source) {
    source.mask.relief = { ...DEFAULT_RELIEF, ...(source.mask.relief || {}), ...t.relief };
    rebuildMeshes();
  }
  segSyncs.forEach(fn => fn());
  Object.values(sliderSync).forEach(fn => fn());
  syncExportOpts();
  reliefUI?.sync();
  onAnimationChanged();
  renderAnimationList();
  frameCamera();
  markDirty();
  save();
  $('#templates').hidden = true;
  toast(`Plantilla «${t.label}» aplicada: ${t.tag}.`);
}

/** Re-reads `state` into every scene control after many keys changed at once. */
function syncSceneUI() {
  markPicked($('#materials'), state.material);
  markPicked($('#lighting'), state.lighting);
  markPicked($('#environments'), state.env);
  $('#env-spin').checked = !!state.envSpin;
  markPicked($('#floors'), state.floor);
  markPicked($('#cameras'), state.camMove);
  markPicked($('#backgrounds'), state.bg);
  if (state.animTab === 'preset') document.querySelectorAll('#animations .preset').forEach(card => {
    const item = presetItems().find(p => p.id === card.dataset.id);
    const on = !!item && itemMatches(item);
    card.classList.toggle('on', on);
    card.setAttribute('aria-pressed', String(on));
  });
  else renderAnimationList();
  Object.values(sliderSync).forEach(fn => fn());
  $('#color').value = state.color;
  $('#particles').checked = state.particles;
  $('#shine').checked = state.shine;
  $('#bloom-alpha').checked = state.bloomAlpha !== false;
  syncLightPad();
  syncModeMarks();
  syncDurationUI();
  syncColorRows();
  updateLoopNote();
}

// ───────── thumbnails (presets, «Mis looks», templates) ─────────
// Drawn on a stage of their own: a second, small WebGL renderer with a copy of the logo (the
// same geometry, its own materials), so the live view never switches scene, resizes or
// recompiles for them. One at a time with a pause between them, the cards in sight first; the
// shaders compile in the background (compileAsync) and each image is encoded off the main
// thread (toBlob), so neither the preview nor the computer stalls while they are made. A new
// logo leaves the old images in place, dimmed, until each is redrawn.
const PRESET_THUMB = [320, 180], TEMPLATE_THUMB = [384, 216];
let thumbsGen = 0;          // bumped by a new logo: every image made before is out of date
let thumbsHold = 0;         // no new thumbnail before this time (dragging a slider rebuilds the logo many times)
let thumbsRunning = false;
let thumbStage = null, thumbLogo = null, thumbLogoOf = null;
const thumbMats = new Map();   // 'preset:id' / 'template:id' → its materials on that stage, kept: they keep its shaders compiled
const thumbFresh = (map, id) => map.get(id)?.gen === thumbsGen;
const pause = ms => new Promise(r => setTimeout(r, ms));
// Not requestAnimationFrame: it never fires while the window is hidden.
const whenIdle = () => new Promise(r => (window.requestIdleCallback ? requestIdleCallback(() => r(), { timeout: 300 }) : setTimeout(r, 30)));

function invalidateThumbs() {
  thumbsGen++;
  thumbsHold = performance.now() + 400;
  document.querySelectorAll('#animations .preset .thumb, #tp-grid .template .thumb').forEach(el => el.classList.add('stale'));
  updateThumbProgress();
  kickThumbs();
}

/** Keeps an image: an object URL (the one it replaces is released) and the logo it shows. */
function storeThumb(map, id, url) {
  const old = map.get(id);
  if (old?.url) URL.revokeObjectURL(old.url);
  map.set(id, { url, gen: thumbsGen });
}

/** A preset gone (a deleted look): its image and its materials on the thumbnails' stage. */
function forgetThumb(id) {
  storeThumb(thumbs, id, '');
  thumbs.delete(id);
  const mats = thumbMats.get('preset:' + id);
  if (mats) { disposeMaterials(mats); thumbMats.delete('preset:' + id); }
}

const thumbSlot = (kind, id) => document.querySelector(kind === 'template'
  ? `#tp-grid .template[data-id="${id}"] .thumb` : `#animations .preset[data-id="${id}"] .thumb`);

/** Puts a kept image in its card's slot (dimmed while it shows an older logo). */
function fillThumb(el, t, kind) {
  if (!el || !t?.url) return;
  if (kind === 'template') {
    el.classList.add('ready');
    el.style.backgroundImage = `url(${t.url})`;
  } else {
    let img = el.querySelector('img');
    if (!img) { img = document.createElement('img'); img.alt = ''; el.append(img); }
    img.src = t.url;
  }
  el.classList.toggle('stale', t.gen !== thumbsGen);
}

/** The line under the style filter while the shown presets' thumbnails are being made. */
function updateThumbProgress() {
  const box = document.querySelector('#animations .thumbs-progress');
  if (!box) return;
  const shown = shownPresets(), done = shown.filter(p => thumbFresh(thumbs, p.id)).length;
  box.hidden = !logo || done >= shown.length;
  if (box.hidden) return;
  box.querySelector('.txt').textContent = `${exporting ? 'Miniaturas en pausa mientras se exporta' : 'Preparando miniaturas'} · ${done} de ${shown.length}`;
  box.querySelector('.bar i').style.width = `${(100 * done / shown.length).toFixed(1)}%`;
}

/** The scrolling box around an element (the side panel), for what is in sight. */
function scrollBoxOf(el) {
  for (let n = el?.parentElement; n; n = n.parentElement) {
    const o = getComputedStyle(n).overflowY;
    if (o === 'auto' || o === 'scroll') return n;
  }
  return null;
}

/** The next thumbnail to make: the open template gallery's, then the shown presets', those in sight first. */
function nextThumb() {
  if (!logo) return null;
  if (!$('#templates').hidden) {
    const t = TEMPLATES.find(t => !thumbFresh(templateThumbs, t.id));
    if (t) return { kind: 'template', item: t };
  }
  if (state.animTab !== 'preset') return null;
  const missing = shownPresets().filter(p => !thumbFresh(thumbs, p.id));
  if (!missing.length) return null;
  const cards = document.querySelectorAll('#animations .preset');
  const view = scrollBoxOf(cards[0])?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight };
  const inSight = new Set();
  cards.forEach(card => {
    const r = card.getBoundingClientRect();
    if (r.height && r.bottom > Math.max(0, view.top) && r.top < Math.min(innerHeight, view.bottom)) inSight.add(card.dataset.id);
  });
  return { kind: 'preset', item: missing.find(p => inSight.has(p.id)) || missing[0] };
}

/** Starts making the missing thumbnails, if it isn't already: one at a time, paused during exports. */
async function kickThumbs() {
  if (thumbsRunning) return;
  thumbsRunning = true;
  try {
    for (let job; (job = nextThumb());) {
      const wait = Math.max(thumbsHold - performance.now(), exporting ? 500 : 0);
      if (wait > 0) { updateThumbProgress(); await pause(wait); continue; }
      try {
        await makeThumb(job);
      } catch (e) {
        console.error(e);
        if (!thumbStage) break;   // no WebGL for a second renderer: the cards stay without images
        // Not tried again for this logo: an empty image counts as made.
        storeThumb(job.kind === 'template' ? templateThumbs : thumbs, job.item.id, '');
      }
      updateThumbProgress();
      await pause(12);
      await whenIdle();
    }
  } finally {
    thumbsRunning = false;
    updateThumbProgress();
  }
}

/** Resolves when the GPU has run everything sent to `gl` so far, without blocking meanwhile
 *  (a fence, looked at between tasks: its state only changes then). */
async function gpuFinished(gl) {
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) return;
  gl.flush();
  for (let i = 0; i < 250 && gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED; i++) await pause(4);
  gl.deleteSync(sync);
}

/** A copy of the logo for the thumbnails' stage: the same geometry and per-piece facts (shared,
 *  read-only); its materials are its own once dressed. Object3D.clone would copy userData as
 *  JSON, slow for the outlines and wrong for their Float32Arrays. */
function copyLogo(src) {
  const group = new THREE.Group();
  group.userData = src.userData;
  for (const m of src.children) {
    const c = new THREE.Mesh(m.geometry, m.material);
    c.position.copy(m.position);
    c.quaternion.copy(m.quaternion);
    c.scale.copy(m.scale);
    c.castShadow = m.castShadow;
    c.receiveShadow = m.receiveShadow;
    c.renderOrder = m.renderOrder;
    c.userData = m.userData;
    group.add(c);
  }
  return group;
}

/** The thumbnails' stage at that size, holding a copy of the current logo. */
function thumbStageFor(w, h) {
  if (!thumbStage) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    thumbStage = new Stage(c, { thumbnail: true });
  }
  if (thumbStage.viewW !== w || thumbStage.viewH !== h) thumbStage.setSize(w, h);
  if (thumbLogoOf !== logo) {
    thumbLogoOf = logo;
    thumbLogo = copyLogo(logo);
    thumbStage.setLogo(thumbLogo);
  }
  return thumbStage;
}

/** One preset's (or template's) thumbnail with the user's logo, on the thumbnails' stage. */
async function makeThumb({ kind, item }) {
  const gen = thumbsGen, template = kind === 'template';
  const ts = thumbStageFor(...(template ? TEMPLATE_THUMB : PRESET_THUMB));
  // The item's scene, materials and still pose go onto that stage with its settings in
  // `state`, which gets the user's back before anything else can run.
  const saved = { ...state };
  let mats;
  try {
    Object.assign(state, { tune: {}, intensity: {} }, item.set);
    applySceneTo(ts);
    ts.setUserScale(stage.root.scale.x);
    mats = dressLogo(thumbLogo.children, ts);
    ts.frame();
    fxStage = ts;
    // A template shows the logo at rest: its loop may be mid-flash or mid-flicker at the still instant.
    if (template) resetPose(ts.motion, thumbLogo.children);
    else poseStill(ts, thumbLogo.children);
  } finally {
    fxStage = stage;
    Object.assign(state, saved);
  }
  // Compiled for where the scene is drawn, the composer's buffer: a shader for the screen would
  // be another variant (tone mapping and colour space go in the output pass) and of no use.
  const r = ts.renderer, target = r.getRenderTarget();
  let compiled;
  try {
    r.setRenderTarget(ts.composer.readBuffer);
    compiled = r.compileAsync(ts.scene, ts.camera);
  } finally {
    r.setRenderTarget(target);
  }
  try { await compiled; } catch { /* compiled when drawn instead */ }
  // This item's previous materials go only now: the new ones hold the same shaders.
  const key = kind + ':' + item.id, old = thumbMats.get(key);
  thumbMats.set(key, mats);
  if (old) disposeMaterials(old);
  if (gen !== thumbsGen) return;
  ts.render(0.1);
  // Read only once the GPU has drawn it: reading at once would wait for it right here.
  await gpuFinished(r.getContext());
  if (gen !== thumbsGen) return;
  const blob = await new Promise(res => ts.canvas.toBlob(res, ts.transparent ? 'image/png' : 'image/jpeg', 0.82));
  if (gen !== thumbsGen || !blob) return;
  const map = template ? templateThumbs : thumbs;
  storeThumb(map, item.id, URL.createObjectURL(blob));
  fillThumb(thumbSlot(kind, item.id), map.get(item.id), kind);
}

// Light direction pad: horizontal = azimuth (−180°…180°), vertical = elevation (−40°…70°).
const AZ = [-180, 180], EL = [-40, 70];

function initLightPad() {
  const pad = $('#light-pad');
  const setFrom = e => {
    const r = pad.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const v = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    applyLight(AZ[0] + u * (AZ[1] - AZ[0]), EL[1] - v * (EL[1] - EL[0]));
  };
  let dragging = false;
  pad.addEventListener('pointerdown', e => { dragging = true; pad.setPointerCapture(e.pointerId); setFrom(e); });
  pad.addEventListener('pointermove', e => { if (dragging) setFrom(e); });
  pad.addEventListener('pointerup', () => { dragging = false; });
  pad.addEventListener('dblclick', () => applyLight(0, 0));
  pad.addEventListener('keydown', e => {
    const step = e.shiftKey ? 15 : 5;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (!moves[e.key]) return;
    e.preventDefault();
    applyLight(state.lightAz + moves[e.key][0], state.lightEl + moves[e.key][1]);
  });
  syncLightPad();
}

function applyLight(az, el) {
  state.lightAz = Math.round(Math.max(AZ[0], Math.min(AZ[1], az)));
  state.lightEl = Math.round(Math.max(EL[0], Math.min(EL[1], el)));
  stage.setLightAngle(state.lightAz, state.lightEl);
  syncLightPad();
  save();
}

function syncLightPad() {
  const u = (state.lightAz - AZ[0]) / (AZ[1] - AZ[0]), v = (EL[1] - state.lightEl) / (EL[1] - EL[0]);
  const dot = $('#light-dot');
  dot.style.left = (u * 100) + '%';
  dot.style.top = (v * 100) + '%';
  $('#light-read').textContent = `${state.lightAz}° · ${state.lightEl >= 0 ? '+' : ''}${state.lightEl}°`;
  $('#light-pad').setAttribute('aria-valuetext', `giro ${state.lightAz} grados, altura ${state.lightEl} grados`);
}

function initBackgrounds() {
  const el = $('#backgrounds');
  BACKGROUNDS.forEach(bg => {
    const b = optionButton('bg', bg.id, state.bg === bg.id);
    b.style.background = bg.css;
    b.title = bg.label;
    b.setAttribute('aria-label', bg.label);
    b.onclick = () => {
      state.bg = bg.id;
      markPicked(el, bg.id);
      stage.setBackground(bg.spec);
      syncTransparency();
      save();
    };
    el.appendChild(b);
  });
}

function initSize() {
  const sel = $('#size');
  SIZES.forEach(s => sel.add(new Option(s.label, s.id)));
  const changed = () => { layoutViewport(); frameCamera(); updateExportEstimate(); save(); };
  sel.addEventListener('change', () => {
    if (sel.value === 'custom' && state.size !== 'custom') {
      // Start the custom size from whatever was selected, so only one number needs changing.
      [state.customW, state.customH] = sizeOf(state);
    }
    state.size = sel.value;
    syncSizeUI();
    changed();
  });
  for (const [id, key] of [['#custom-w', 'customW'], ['#custom-h', 'customH']]) {
    $(id).addEventListener('change', e => {
      state[key] = evenClamp(e.target.value);
      e.target.value = state[key];
      changed();
    });
  }
  syncSizeUI();
}

function syncSizeUI() {
  $('#size').value = state.size;
  $('#custom-size').hidden = state.size !== 'custom';
  $('#custom-w').value = evenClamp(state.customW);
  $('#custom-h').value = evenClamp(state.customH);
}

function syncBlurUI() {
  $('#motion-blur').value = state.motionBlur;
  $('#blur-samples-row').hidden = !motionBlur();
}

function syncExportOpts() {
  document.querySelectorAll('.export-opts').forEach(el => { el.hidden = !el.dataset.for.split(' ').includes(state.format); });
  const label = {
    mp4: 'Exportar vídeo MP4', webm: 'Exportar vídeo WebM', mov: 'Exportar vídeo MOV', avi: 'Exportar vídeo AVI', pngseq: 'Exportar secuencia PNG (ZIP)',
    png: 'Exportar imagen PNG', glb: 'Exportar modelo GLB', stl: 'Exportar STL (impresión 3D)',
  };
  $('#btn-export').textContent = label[state.format];
  $('#btn-export').disabled = false;
  updateExportEstimate();
  updatePrint();
}

function updateLoopNote() {
  const anim = getAnimation(state.anim);
  const el = $('#loop-note');
  const s = n => n.toFixed(1).replace('.', ',') + ' s';
  el.classList.remove('warn');
  const tl = currentTimeline();
  if (tl?.kind === 'keys') {
    el.textContent = `Keyframes: inicio → medio → final en ${s(tl.clip)}${tl.keys.loop ? ', y vuelta al inicio (bucle perfecto)' : ''}.`;
    return;
  }
  if (tl) {
    // Sequence: the length comes from its parts.
    const p = sequenceParts(state), parts = [];
    if (p.intro) parts.push(`intro ${s(tl.introSecs)}`);
    if (p.loop) parts.push(`«${p.loop.label}» × ${state.seqReps}${(state.seqLoopSpeed ?? 1) !== 1 ? ` a ${state.seqLoopSpeed.toFixed(2)}x` : ''} (${s(tl.mid)})`);
    else if (p.still && tl.mid > 0) parts.push(`quieto ${s(tl.mid)}`);
    if (p.outro) parts.push(`salida ${s(tl.outroSecs)}`);
    el.textContent = parts.length
      ? `Duración ${s(tl.clip)}, marcada por la secuencia: ${parts.join(' → ')}.`
      : 'La secuencia está vacía: elige una intro, un bucle o una salida en la pestaña Secuencia.';
    el.classList.toggle('warn', !parts.length);
    return;
  }
  if (anim.kind === 'intro') { el.textContent = `Intro de ${s(anim.duration / state.speed)} y luego se queda quieto.`; return; }
  if (!anim.period) { el.textContent = ''; return; }
  const fit = fitLoop(anim, state.seconds, state.speed);
  el.textContent = `Bucle perfecto: ${fit.cycles} ciclo${fit.cycles > 1 ? 's' : ''} en ${state.seconds} s (velocidad ajustada a ${fit.speed.toFixed(2)}x).`;
}

function initDragDrop() {
  const stageEl = $('#stage');
  let depth = 0;
  window.addEventListener('dragenter', e => { e.preventDefault(); if (++depth === 1) stageEl.classList.add('dragging'); });
  window.addEventListener('dragleave', e => { e.preventDefault(); if (--depth === 0) stageEl.classList.remove('dragging'); });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    e.preventDefault();
    depth = 0;
    stageEl.classList.remove('dragging');
    if (!$('#batch').hidden) return;   // the batch window takes dropped files for its queue
    const file = e.dataTransfer?.files?.[0];
    if (file) openFile(file);
  });
  window.addEventListener('paste', e => {
    if (batch.running || document.querySelector('.modal:not([hidden])')) return;
    const file = [...(e.clipboardData?.items || [])].find(i => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile();
    if (file) { openFile(file); return; }
    // An SVG copied as code (Figma «Copy as SVG», Illustrator, icon sites) arrives as text;
    // in a text box it is just text.
    if (e.target.matches?.('input, textarea, [contenteditable]')) return;
    const text = (e.clipboardData?.getData('image/svg+xml') || e.clipboardData?.getData('text/plain') || '').trim();
    if (!/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(text)) return;
    e.preventDefault();
    openFile(new File([text], 'SVG pegado.svg', { type: 'image/svg+xml' }));
  });
}

function init() {
  localizeKeys();
  initSliders();
  fx.clip = (axis, value, keepAbove) => fxStage.setLogoClip(axis, value, keepAbove);
  fx.deform = (type, amount, phase) => fxStage.fx.deform(type, amount, phase);
  fx.dissolve = (amount, style) => fxStage.fx.dissolve(amount, style);
  fx.outline = (progress, opacity) => fxStage.fx.outline(progress, opacity);
  fx.portal = progress => fxStage.fx.portal(progress);
  fx.shine = (position, strength) => fxStage.fx.shine(position, strength);
  fx.opacity = value => fxStage.fx.opacity(value);
  fx.glow = value => fxStage.fx.glow(value);
  fx.camera = value => fxStage.fx.camera(value);
  fx.light = value => fxStage.fx.light(value);
  fx.view = () => viewYaw;
  const commitMask = op => { requestRetrace(op); markDirty(); };
  maskEditor = initMaskEditor({ getSource: () => source, commit: commitMask });
  reliefUI = initRelief({
    getSource: () => source,
    rebuild: () => { rebuildMeshes(); updateHud(); },
    changed: markDirty,
    renderPreview: renderStillInto,
  });
  maskUI = initMaskUI({ getSource: () => source, isVector: usingVector, commit: commitMask, openEditor: () => maskEditor.open() });
  initMaterials();
  initTune();
  initIntensity();
  initAnimations();
  loadLooks();
  $('#look-file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importLook(f); };
  initBackgrounds();
  chips('#lighting', LIGHTING, 'lighting', l => stage.setLighting(l.id, state.lightGain));
  chips('#environments', ENVIRONMENTS, 'env', e => { stage.setEnvironment(e.id, state.color); syncColorRows(); });
  $('#env-spin').checked = !!state.envSpin;
  $('#env-spin').addEventListener('change', e => { state.envSpin = e.target.checked; stage.envSpin = state.envSpin; save(); });
  chips('#floors', FLOORS, 'floor', f => stage.setFloor(f.id));
  chips('#cameras', CAMERA_MOVES, 'camMove', c => { stage.cameraMove = c.id; if (logo && !userMovedCamera) frameCamera(); });
  segmented('#side-mode', 'sideMode', () => { applyMaterials(); syncColorRows(); });
  segmented('#format', 'format', syncExportOpts);
  initSize();
  segmented('#fps', 'fps', updateExportEstimate);
  segmented('#avi-codec', 'aviCodec', updateExportEstimate);
  segmented('#blur-samples', 'blurSamples', updateExportEstimate);
  $('#motion-blur').value = state.motionBlur;
  $('#motion-blur').addEventListener('change', e => { state.motionBlur = e.target.value; syncBlurUI(); updateExportEstimate(); save(); });
  syncBlurUI();
  segmented('#print-base', 'printBase', updatePrint);
  for (const [id, key] of [['#glb-anim', 'glbAnim'], ['#glb-camera', 'glbCamera']]) {
    $(id).checked = !!state[key];
    $(id).addEventListener('change', e => { state[key] = e.target.checked; save(); });
  }
  segmented('#print-orient', 'printOrient', updatePrint);

  $('#color').value = state.color;
  $('#color').addEventListener('input', e => { state.color = e.target.value; applyMaterials(); syncBrandEnvironment(); save(); });
  $('#side-color').value = state.sideColor;
  BEVEL_MATERIALS.forEach(b => $('#bevel-mat').add(new Option(b.label, b.id)));
  $('#bevel-mat').addEventListener('change', e => { state.bevelMat = e.target.value; applyMaterials(); syncColorRows(); save(); });
  $('#bevel-color').addEventListener('input', e => { state.bevelColor = e.target.value; applyMaterials(); save(); });
  $('#side-color').addEventListener('input', e => { state.sideColor = e.target.value; applyMaterials(); save(); });
  $('#particles').checked = state.particles;
  $('#particles').addEventListener('change', e => { state.particles = e.target.checked; stage.setParticles(state.particles, state.density); save(); });
  $('#bloom-alpha').checked = state.bloomAlpha !== false;
  $('#bloom-alpha').addEventListener('change', e => { state.bloomAlpha = e.target.checked; stage.bloomInAlpha = state.bloomAlpha; save(); });
  $('#shine').checked = state.shine;
  $('#shine').addEventListener('change', e => { state.shine = e.target.checked; stage.setShine(state.shine, state.shineGain); save(); });
  initLightPad();
  initPlaybar();
  // A click on the view starts and ends the controls without moving anything: only a real move counts.
  let dragFrom = null;
  stage.controls.addEventListener('start', () => { dragFrom = stage.camera.position.clone(); });
  stage.controls.addEventListener('end', () => { if (dragFrom && dragFrom.distanceTo(stage.camera.position) > 1e-3) { userMovedCamera = true; markDirty(); } dragFrom = null; });
  stage.controls.addEventListener('change', () => { if (dragFrom && dragFrom.distanceTo(stage.camera.position) > 1e-3) userMovedCamera = true; });
  syncDurationUI();

  const fileInput = $('#file');
  $('#btn-open').onclick = () => fileInput.click();
  $('#drop').onclick = () => fileInput.click();
  fileInput.onchange = () => { openFile(fileInput.files[0]); fileInput.value = ''; };
  // The text the generator made last ({ text, project }): while it is the open work, choosing
  // another font remakes it in place (the same project) instead of adding one per font tried.
  let lastText = null;
  const makeText = inPlace => arriving(drawText(inPlace));
  const drawText = async (inPlace = false) => {
    const text = $('#text-input').value.trim();
    if (!text) return;
    const generation = ++openGeneration;
    const font = fontPicker.font;
    await keepWork();
    const loaded = await loadFont(font, text);
    if (generation !== openGeneration) return;   // another font or file came in meanwhile
    if (!loaded && /[a-z0-9À-ɏ]/i.test(text)) toast(`No se pudo cargar la fuente ${font.family}: el texto sale con otra.`, 'error');
    const keep = inPlace && lastText?.text === text && lastText.project === projectId;
    const ok = await loadCanvas(textLogo(text, cssFont(font, 400), state.color), `Texto «${text}»`, true);
    if (!ok) return;
    startProject(keep ? projectId : undefined);
    lastText = { text, project: projectId };
  };
  const fontPicker = initFontPicker({ button: $('#font-btn'), panel: $('#font-picker'), input: $('#text-input') },
    (() => { try { return localStorage.getItem(FONT_KEY); } catch { return null; } })(),
    font => {
      try { localStorage.setItem(FONT_KEY, font.id); } catch { /* ignore */ }
      if (lastText && lastText.project === projectId && $('#text-input').value.trim()) makeText(true);
    });
  $('#btn-text').onclick = () => makeText();
  $('#text-input').addEventListener('keydown', e => { if (e.key === 'Enter') makeText(); });
  $('#btn-export').onclick = () => runExport();
  $('#btn-save').onclick = saveProjectFile;
  $('#btn-undo').onclick = undo;
  $('#btn-redo').onclick = redo;
  $('#btn-recent').onclick = e => { e.stopPropagation(); toggleRecentMenu(); };
  $('#btn-templates').onclick = openTemplates;
  $('#btn-batch').onclick = openBatch;
  const closeBatch = () => { if (!batch.running) $('#batch').hidden = true; };
  $('#bt-close').onclick = closeBatch;
  $('#batch').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeBatch(); } });
  $('#bt-apply').onchange = renderBatch;
  $('#bt-drop').onclick = () => $('#bt-files').click();
  $('#bt-drop').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#bt-files').click(); } };
  $('#bt-files').onchange = e => { addBatchFiles([...e.target.files]); e.target.value = ''; };
  // Dropped here, files join the batch instead of replacing the logo (the window's own drop).
  const drop = $('#bt-drop');
  drop.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); addBatchFiles([...(e.dataTransfer?.files || [])]); });
  $('#bt-folder').onclick = async () => { const f = await pickFolder(); if (f) { batch.folder = f; renderBatch(); } };
  $('#bt-start').onclick = runBatch;
  $('#bt-cancel').onclick = () => { batch.cancel = true; cancelExport = true; };
  $('#tp-close').onclick = () => { $('#templates').hidden = true; };
  $('#templates').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); $('#templates').hidden = true; } });
  $('#templates').addEventListener('pointerdown', e => { if (e.target === $('#templates')) $('#templates').hidden = true; });
  document.addEventListener('click', e => { if (!$('#recent-menu').hidden && !e.target.closest('#recent-menu')) toggleRecentMenu(false); });
  initShortcuts();
  syncUndoUI();
  host.on('open-project', msg => openFile(new File([msg.text], msg.name)));
  // Last chance to keep the latest changes when the window closes.
  addEventListener('pagehide', keepOnClose);
  // WebView2 ends the page without a pagehide: the Windows host asks, and waits for the answer.
  host.on('closing', async () => { await keepOnClose(); host.post({ type: 'closing-ready' }); });
  $('#btn-cancel').onclick = () => { cancelExport = true; };
  canvas.addEventListener('dblclick', () => { frameCamera(); markDirty(); });
  setTimeout(() => { $('.hint').style.opacity = 0; }, 6000);
  initDragDrop();

  stage.setUserScale(state.scale);
  applySceneToEngine();
  syncColorRows();
  syncExportOpts();
  updateLoopNote();
  layoutViewport();

  initUpdates({
    toast,
    beforeInstall: keepWork,
    isBusy: () => exportRun || batch.running,
  });
  restoreLastSession();
  requestAnimationFrame(tick);
  window.__engineReady = true;
  host.post({ type: 'ready' });
}

try {
  init();
} catch (e) {
  console.error(e);
  host.post({ type: 'engine-error', message: e.message || String(e) });
}

// Handy for debugging from DevTools (F12 in debug builds).
// `tick` draws one preview frame by hand (a background page gets no animation frames).
window.__app = { state, stage, THREE, get logo() { return logo; }, get source() { return source; }, resetPose, play, tick };
