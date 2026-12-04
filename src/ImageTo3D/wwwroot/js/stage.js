// Renderer, scene, lighting, floors, background, bloom, particles and camera moves.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { Effects } from './effects.js';
import { environmentScene, disposeEnvironmentScene } from './environments.js';

const TAU = Math.PI * 2;
/** A fixed pseudo-random 0..1 per index: the same scene renders the same in every session. */
const hash = n => { const s = Math.sin(n * 91.345 + 47.853) * 43758.5453; return s - Math.floor(s); };

export const LIGHTING = [
  { id: 'studio', label: 'Estudio' },
  { id: 'soft', label: 'Suave' },
  { id: 'dramatic', label: 'Dramática' },
  { id: 'neon', label: 'Neón' },
  { id: 'sunset', label: 'Atardecer' },
  { id: 'flat', label: 'Plana' },
];

export const FLOORS = [
  { id: 'none', label: 'Ninguno' },
  { id: 'shadow', label: 'Sombra' },
  { id: 'mirror', label: 'Espejo' },
  { id: 'grid', label: 'Rejilla' },
  { id: 'spot', label: 'Foco' },
];

export const CAMERA_MOVES = [
  { id: 'none', label: 'Fija' },
  { id: 'sway', label: 'Balanceo' },
  { id: 'orbit', label: 'Órbita 360°' },
  { id: 'push', label: 'Acercar/alejar' },
  { id: 'crane', label: 'Grúa' },
  { id: 'spiral', label: 'Espiral' },
  { id: 'vertigo', label: 'Vértigo' },
  { id: 'truck', label: 'Travelling' },
  { id: 'handheld', label: 'Cámara en mano' },
  { id: 'low-arc', label: 'Contrapicado' },
  { id: 'top-down', label: 'Cenital' },
  { id: 'push-arc', label: 'Arco y acercar' },
  // Product shots
  { id: 'macro', label: 'Macro' },
  { id: 'orbit-arc', label: 'Órbita parcial' },
  { id: 'parallax', label: 'Paralaje' },
];

export const BACKGROUNDS = [
  { id: 'vignette', label: 'Viñeta', css: 'radial-gradient(#23242e,#07070a)', spec: { type: 'radial', a: '#23242e', b: '#060609' } },
  { id: 'black', label: 'Negro', css: '#050507', spec: { type: 'solid', a: '#050507' } },
  { id: 'white', label: 'Blanco', css: '#f4f4f6', spec: { type: 'radial', a: '#ffffff', b: '#d9dae0' } },
  { id: 'graphite', label: 'Grafito', css: '#2a2b30', spec: { type: 'solid', a: '#2a2b30' } },
  { id: 'indigo', label: 'Índigo', css: 'radial-gradient(#5a3ff0,#1a0f5c)', spec: { type: 'radial', a: '#5a3ff0', b: '#140b47' } },
  { id: 'blue', label: 'Azul', css: 'linear-gradient(160deg,#2b6cff,#0a1a4a)', spec: { type: 'linear', a: '#2b6cff', b: '#0a1a4a' } },
  { id: 'teal', label: 'Turquesa', css: 'linear-gradient(160deg,#2dd4bf,#0b3b4a)', spec: { type: 'linear', a: '#2dd4bf', b: '#0b3b4a' } },
  { id: 'sunset', label: 'Atardecer', css: 'linear-gradient(160deg,#ff9a5a,#7a1f5c)', spec: { type: 'linear', a: '#ff9a5a', b: '#5a1546' } },
  { id: 'pink', label: 'Rosa', css: 'radial-gradient(#ff7aa8,#7a1238)', spec: { type: 'radial', a: '#ff7aa8', b: '#5e0d2b' } },
  { id: 'lime', label: 'Lima', css: '#c8f55a', spec: { type: 'radial', a: '#d8ff7a', b: '#8fb52a' } },
  { id: 'cream', label: 'Crema', css: '#f5ead6', spec: { type: 'radial', a: '#fff8ea', b: '#e2d2b4' } },
  { id: 'green', label: 'Verde croma', css: '#00b140', spec: { type: 'solid', a: '#00b140' } },   // chroma key
  // The reflection environment itself, blurred: the logo sits in the light it reflects.
  { id: 'environment', label: 'Entorno (lo que se refleja, desenfocado)', css: 'radial-gradient(circle at 50% 30%,#d9dde6,#5d6170 45%,#14151b)', spec: { type: 'environment' } },
  // Checkerboard in the UI; renders with alpha 0 around the logo (PNG, WebM and PNG sequence keep it).
  { id: 'transparent', label: 'Transparente', css: 'repeating-conic-gradient(#3a3a46 0 25%, #22222a 0 50%) 0 0 / 10px 10px', spec: { type: 'transparent' } },
];

function gradientCanvas(spec, w = 1024, h = 1024) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  let g;
  if (spec.type === 'radial') g = ctx.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h / 2, Math.hypot(w, h) * 0.55);
  else g = ctx.createLinearGradient(0, 0, w * 0.35, h);
  g.addColorStop(0, spec.a); g.addColorStop(1, spec.b || spec.a);
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // A touch of noise stops 8-bit banding in smooth gradients (very visible in video).
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  let seed = 12345;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const n = (seed / 2147483647 - 0.5) * 3;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function radialTexture(stops, size = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => g.addColorStop(o, col));
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Reflector variant whose reflection fades out radially into the background
// (the stock shader paints an opaque mirror with a hard horizon).
const FadingReflectorShader = {
  name: 'FadingReflectorShader',
  uniforms: {
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
    fadeNear: { value: 1.5 }, fadeFar: { value: 9 }, strength: { value: 0.55 },
  },
  vertexShader: /* glsl */`
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec2 vLocal;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vLocal = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: /* glsl */`
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float fadeNear, fadeFar, strength;
    varying vec4 vUv;
    varying vec2 vLocal;
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec4 base = texture2DProj(tDiffuse, vUv);
      float fade = 1.0 - smoothstep(fadeNear, fadeFar, length(vLocal));
      gl_FragColor = vec4(base.rgb * color, strength * fade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

// OutputPass (tone mapping + sRGB) for colours premultiplied by their alpha, which is what the
// composer holds over a transparent background: the scene clears to alpha 0 and the bloom adds
// light with alpha = its brightest channel. Tone mapping applies to the straight colour and the
// canvas takes it premultiplied again; opaque pixels (alpha ≥ 1) come out as with OutputPass.
const PREMULTIPLIED_OUTPUT_FRAGMENT = /* glsl */`
  precision highp float;
  uniform sampler2D tDiffuse;
  #include <tonemapping_pars_fragment>
  #include <colorspace_pars_fragment>
  varying vec2 vUv;
  void main() {
    vec4 c = texture2D( tDiffuse, vUv );
    float a = clamp( c.a, 0.0, 1.0 );
    vec3 rgb = c.a < 1.0 ? c.rgb / max( c.a, 1e-4 ) : c.rgb;
    #ifdef LINEAR_TONE_MAPPING
      rgb = LinearToneMapping( rgb );
    #elif defined( REINHARD_TONE_MAPPING )
      rgb = ReinhardToneMapping( rgb );
    #elif defined( CINEON_TONE_MAPPING )
      rgb = CineonToneMapping( rgb );
    #elif defined( ACES_FILMIC_TONE_MAPPING )
      rgb = ACESFilmicToneMapping( rgb );
    #elif defined( AGX_TONE_MAPPING )
      rgb = AgXToneMapping( rgb );
    #elif defined( NEUTRAL_TONE_MAPPING )
      rgb = NeutralToneMapping( rgb );
    #elif defined( CUSTOM_TONE_MAPPING )
      rgb = CustomToneMapping( rgb );
    #endif
    #ifdef SRGB_TRANSFER
      rgb = sRGBTransferOETF( vec4( rgb, 1.0 ) ).rgb;
    #endif
    gl_FragColor = vec4( rgb * a, a );
  }`;

function gridTexture() {
  const size = 1024, cells = 32;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = 'rgba(255,255,255,1)';
  for (let i = 0; i <= cells; i++) {
    ctx.lineWidth = i % 4 === 0 ? 2.2 : 1;
    ctx.globalAlpha = i % 4 === 0 ? 0.55 : 0.25;
    const p = i * size / cells;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
  }
  // Fade to nothing towards the edges.
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-in';
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.55, 'rgba(0,0,0,0.6)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

export class Stage {
  /**
   * `thumbnail`: a second, small stage of its own for the thumbnails of presets and templates
   * (app.js): its own renderer and scene, so drawing them never switches, resizes or recompiles
   * the live view. It draws at its canvas's pixel size, with smaller shadows and mirror, keeps
   * more reflection environments baked (the presets use many) and every floor it has made.
   */
  constructor(canvas, { thumbnail = false } = {}) {
    this.canvas = canvas;
    this.thumbnail = thumbnail;
    this.shadowSize = thumbnail ? 1024 : 2048;
    this.mirrorSize = thumbnail ? 512 : 1536;
    this.envCacheSize = thumbnail ? 14 : 6;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(thumbnail ? 1 : Math.min(2, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.localClippingEnabled = true;   // for reveal animations (sweep, emerge, print)
    this.renderer.shadowMap.type = THREE.PCFShadowMap;   // r18x: PCF is soft, `radius` controls the blur

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 200);
    this.camera.position.set(0, 1, 12);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 3;
    this.controls.maxDistance = 60;

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMaps = new Map();   // baked environments, most recently used last
    this.envSpin = false;
    this.setEnvironment('studio');

    // root (user scale) → motion (animated) → logo pieces
    this.root = new THREE.Group();
    this.motion = new THREE.Group();
    this.root.add(this.motion);
    this.scene.add(this.root);

    this.lights = new THREE.Group();
    this.scene.add(this.lights);
    this.floorGroup = new THREE.Group();
    this.scene.add(this.floorGroup);

    this.composer = this.makeComposer();

    this.logo = null;
    this.logoSize = new THREE.Vector3(4, 2, 0.4);
    this.floorY = -1.5;
    this.floorId = 'none';
    this.cameraMove = 'none';
    this.lightingId = 'studio';
    this.lightGain = 1;
    this.bgSpec = BACKGROUNDS[0].spec;
    this.bloomInAlpha = true;   // with a transparent background the halo is kept as light with alpha
    this.shineUniforms = { uShinePos: { value: 0 }, uShineWidth: { value: 0.35 }, uShineStrength: { value: 0 } };
    this.particles = null;
    this.fx = new Effects(this);
    this.setLighting('studio', 1);
    this.setBackground(this.bgSpec);
  }

  makeComposer() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x || 1, size.y || 1, { type: THREE.HalfFloatType, samples: 4 });
    const composer = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(this.scene, this.camera);
    composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x || 1, size.y || 1), 0, 0.45, 0.85);
    this.bloom.enabled = false;
    composer.addPass(this.bloom);
    const output = new OutputPass();
    output.material.fragmentShader = PREMULTIPLIED_OUTPUT_FRAGMENT;
    output.material.needsUpdate = true;
    composer.addPass(output);
    return composer;
  }

  setSize(w, h) {
    this.viewW = w; this.viewH = h;
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Temporarily renders at an exact pixel size (exports). Returns a restore fn. */
  beginFixedSize(w, h) {
    const prevRatio = this.renderer.getPixelRatio(), pw = this.viewW, ph = this.viewH;
    // Above ~4 MP the 4x multisampled half-float targets cost ~265 MB each of GPU memory;
    // at that resolution 2x antialiasing looks the same and halves it.
    const samples = w * h > 4e6 ? 2 : 4;
    this.setSamples(samples);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(1);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    return () => {
      this.setSamples(4);
      this.renderer.setPixelRatio(prevRatio);
      this.setSize(pw, ph);
    };
  }

  setSamples(n) {
    for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (rt.samples === n) continue;
      rt.samples = n;
      rt.dispose();   // reallocated with the new sample count on next use
    }
  }

  setLogo(group) {
    if (this.logo) this.motion.remove(this.logo);
    this.fx.reset();
    this.logo = group;
    if (group) {
      this.motion.add(group);
      this.logoSize.copy(group.userData.size);
    }
    this.updateFloorHeight();
  }

  /** See animations.js fx.clip: a world-space plane on the logo materials (null clears). */
  setLogoClip(axis, value = 0, keepAbove = false) {
    if (!this.logo) return;
    if (!axis && !this.clipActive) return;
    let planes = null;
    if (axis) {
      this.clipPlane ||= new THREE.Plane();
      const s = this.root.scale.x, sign = keepAbove ? 1 : -1;
      const n = new THREE.Vector3(axis === 'x' ? sign : 0, axis === 'y' ? sign : 0, axis === 'z' ? sign : 0);
      this.clipPlane.set(n, -sign * value * s);
      planes = [this.clipPlane];
    }
    this.clipActive = !!axis;
    for (const mesh of this.logo.children) {
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (m.clippingPlanes !== planes) { m.clippingPlanes = planes; m.clipShadows = true; }
      }
    }
  }

  setUserScale(s) {
    this.root.scale.setScalar(s);
    this.updateFloorHeight();
  }

  /** Floor sits under the logo; animations that rotate it end-over-end need more room. */
  updateFloorHeight(tall = this.tallAnim) {
    this.tallAnim = tall;
    const s = this.root.scale.x, sz = this.logoSize;
    const reach = tall ? Math.hypot(sz.x, sz.y, sz.z) / 2 : sz.y / 2 + 0.15;
    this.floorY = -(reach * s) - 0.35;
    this.floorGroup.position.y = this.floorY;
    if (this.keyLight) this.fitShadow();
  }

  /** Places the camera so the logo fills the frame comfortably. */
  frame(round = false) {
    this.camera.position.copy(this.framePosition(round));
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  /** Ends a glide still dying out from the user's last drag, which would carry on from a new framing. */
  settleControls() {
    const damping = this.controls.enableDamping;
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = damping;
  }

  /** Where frame() puts the camera (aiming at the origin), without moving it. */
  framePosition(round = false) {
    const s = this.root.scale.x, sz = this.logoSize;
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    const margin = 1.3;
    const d0 = Math.hypot(sz.x, sz.y), fw = round ? d0 : sz.x, fh = round ? d0 : sz.y;   // round: frame the swept circle
    const dv = (fh * s / 2 * margin) / Math.tan(vfov / 2);
    const dh = (fw * s / 2 * margin) / Math.tan(hfov / 2);
    const d = Math.max(dv, dh, 4) + sz.z * s / 2;
    return new THREE.Vector3(0, d * 0.1, d);
  }

  // ── Lighting ──
  setLighting(id, gain = this.lightGain) {
    this.lightingId = id; this.lightGain = gain;
    // Each light that casts a shadow holds a shadow map on the GPU (2048² for the key light):
    // freed here, or every change of lighting would leave one behind until garbage collection.
    this.lights.traverse(o => { if (o.isLight) o.dispose(); });
    this.lights.clear();
    const dir = (color, intensity, x, y, z) => {
      const l = new THREE.DirectionalLight(color, intensity * gain);
      l.position.set(x, y, z);
      this.lights.add(l);
      return l;
    };
    const point = (color, intensity, x, y, z) => {
      const l = new THREE.PointLight(color, intensity * gain, 0, 2);
      l.position.set(x, y, z);
      this.lights.add(l);
      return l;
    };
    let env = 1, key;
    switch (id) {
      case 'soft':
        env = 1.25;
        this.lights.add(new THREE.HemisphereLight(0xffffff, 0x404050, 0.9 * gain));
        key = dir(0xffffff, 1.1, 2, 6, 5);
        break;
      case 'dramatic':
        env = 0.45;
        key = dir(0xfff1dc, 3.4, 5, 6, 4);
        dir(0x7fa7ff, 3.2, -5, 2, -5);
        dir(0xffffff, 0.25, -4, 0, 6);
        break;
      case 'neon':
        env = 0.3;
        key = dir(0xffffff, 0.5, 0, 6, 5);
        point(0xff2fa8, 60, -4.5, 1.2, 3);
        point(0x23e6ff, 60, 4.5, 1.2, 3);
        point(0x8a5cff, 30, 0, 3, -4);
        break;
      case 'sunset':
        env = 0.6;
        key = dir(0xffb070, 3, -6, 3, 4);
        dir(0x6a7dff, 1.4, 6, 2, -3);
        this.lights.add(new THREE.HemisphereLight(0xffcfa0, 0x2a2040, 0.4 * gain));
        break;
      case 'flat':
        env = 1;
        this.lights.add(new THREE.AmbientLight(0xffffff, 1.6 * gain));
        key = dir(0xffffff, 0.6, 0, 3, 8);
        break;
      default: // studio — kept moderate so "logo colors" stay true to the artwork
        env = 0.85;
        key = dir(0xffffff, 1.6, 3, 5, 6);
        dir(0xdfe8ff, 0.5, -5, 2, 4);
        dir(0xffffff, 1.6, 0, 4, -6);
    }
    this.scene.environmentIntensity = env * gain;
    this.envBase = env * gain;
    this.keyLight = key;
    key.castShadow = true;
    key.shadow.mapSize.set(this.shadowSize, this.shadowSize);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 6;
    this.lights.add(key.target);
    this.fitShadow();
  }

  fitShadow() {
    const cam = this.keyLight.shadow.camera;
    const r = Math.max(this.logoSize.x, this.logoSize.y) * this.root.scale.x * 0.9 + 1;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
    cam.near = 0.1; cam.far = 40;
    cam.updateProjectionMatrix();
  }

  // ── Reflection environment ──
  /**
   * Bakes (once, then cached) the reflection environment `id` (environments.js); 'brand' is
   * tinted with `color`. Shown as the background too when that is «Entorno».
   */
  setEnvironment(id, color = '#ffffff') {
    const key = id === 'brand' ? id + color : id;
    let rt = this.envMaps.get(key);
    if (rt) this.envMaps.delete(key);
    else {
      const { scene, sigma } = environmentScene(id, color);
      rt = this.pmrem.fromScene(scene, sigma);
      disposeEnvironmentScene(scene);
    }
    this.envMaps.set(key, rt);
    const tex = rt.texture;
    // A handful is plenty (each is a few MB of GPU memory); the oldest goes, render target and all.
    while (this.envMaps.size > this.envCacheSize) {
      const [oldKey, old] = this.envMaps.entries().next().value;
      this.envMaps.delete(oldKey);
      old.dispose();
    }
    this.envId = id;
    this.scene.environment = tex;
    if (this.bgSpec?.type === 'environment') this.scene.background = tex;
  }

  // ── Background ──
  setBackground(spec) {
    if (spec === this.bgSpec && (this.scene.background || this.transparent)) return;
    this.bgSpec = spec;
    this.transparent = spec.type === 'transparent';
    if (this.bgTexture) { this.bgTexture.dispose(); this.bgTexture = null; }
    this.scene.backgroundBlurriness = 0;
    this.scene.backgroundIntensity = 1;
    if (this.transparent) {
      this.scene.background = null;
    } else if (spec.type === 'environment') {
      this.scene.background = this.scene.environment;
      this.scene.backgroundBlurriness = 0.4;
      this.scene.backgroundIntensity = 0.7;
    } else if (spec.type === 'solid') {
      this.scene.background = new THREE.Color(spec.a);
    } else {
      this.bgTexture = new THREE.CanvasTexture(gradientCanvas(spec));
      this.bgTexture.colorSpace = THREE.SRGBColorSpace;
      this.scene.background = this.bgTexture;
    }
  }

  // ── Floors ──
  setFloor(id) {
    if (id === this.floorId && (this.floorGroup.children.length || id === 'none')) return;
    this.floorId = id;
    if (this.thumbnail) {
      // The thumbnails' stage goes through the floors over and over: each one is kept once
      // made, so its shaders stay compiled (three drops a shader no material uses any more).
      this.floorGroup.clear();
      this.floorCache ||= new Map();
      if (!this.floorCache.has(id)) this.floorCache.set(id, this.makeFloor(id));
      const meshes = this.floorCache.get(id);
      if (meshes.length) this.floorGroup.add(...meshes);
      return;
    }
    this.floorGroup.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
      if (o.getRenderTarget) o.getRenderTarget().dispose();
    });
    this.floorGroup.clear();
    const meshes = this.makeFloor(id);
    if (meshes.length) this.floorGroup.add(...meshes);
  }

  /** The meshes of floor `id` (children of floorGroup: withBackdrop looks at them one by one). */
  makeFloor(id) {
    const out = [];
    const plane = (size = 40) => new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
    const shadow = (opacity = 0.42) => {
      const m = new THREE.Mesh(plane(), new THREE.ShadowMaterial({ opacity }));
      m.receiveShadow = true;
      m.position.y = 0.002;
      out.push(m);
    };

    switch (id) {
      case 'shadow': shadow(); break;
      case 'mirror': {
        const mirror = new Reflector(new THREE.PlaneGeometry(40, 40), {
          textureWidth: this.mirrorSize, textureHeight: this.mirrorSize, color: 0xffffff, clipBias: 0.003, shader: FadingReflectorShader,
        });
        mirror.material.transparent = true;
        mirror.material.depthWrite = false;
        mirror.rotateX(-Math.PI / 2);
        out.push(mirror);
        shadow(0.3);
        break;
      }
      case 'grid': {
        const grid = new THREE.Mesh(plane(26), new THREE.MeshBasicMaterial({
          map: gridTexture(), transparent: true, depthWrite: false, color: 0x9aa0b4, opacity: 0.45,
        }));
        out.push(grid);
        shadow(0.5);
        break;
      }
      case 'spot': {
        const spot = new THREE.Mesh(plane(16), new THREE.MeshBasicMaterial({
          map: radialTexture([[0, 'rgba(255,255,255,0.28)'], [0.35, 'rgba(255,255,255,0.09)'], [1, 'rgba(255,255,255,0)']]),
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        }));
        out.push(spot);
        shadow(0.55);
        break;
      }
    }
    return out;
  }

  // ── Bloom ──
  setBloom(strength, threshold = 0.85, radius = 0.35) {
    this.bloom.strength = strength;
    this.bloom.threshold = threshold;
    this.bloom.radius = radius;
    this.bloom.enabled = strength > 0.001;
  }

  /**
   * Turns the whole light rig (and the reflections) around the logo: azimuth spins it,
   * elevation raises or lowers it, in degrees. Every lighting preset keeps its character
   * and only changes where its highlights fall.
   */
  setLightAngle(azimuthDeg = 0, elevationDeg = 0) {
    this.lightAzDeg = azimuthDeg;
    this.lightElDeg = elevationDeg;
    const az = THREE.MathUtils.degToRad(azimuthDeg), el = THREE.MathUtils.degToRad(-elevationDeg);
    this.lights.rotation.set(el, az, 0, 'YXZ');
    this.lights.updateMatrixWorld(true);
    this.scene.environmentRotation.set(el, az, 0, 'YXZ');
  }

  /**
   * "Destello": a bright diagonal band that sweeps across the logo once per cycle, then
   * rests, so loops still close seamlessly. It is added in the logo materials' shaders
   * (see decorateMaterial), so it reads the same on metal, plastic or the logo's colours.
   */
  setShine(on, gain = 1) {
    this.shineOn = on;
    this.shineGain = gain;
    if (!on) this.shineUniforms.uShineStrength.value = 0;
  }

  updateShine(cycle) {
    const u = this.shineUniforms;
    const s = this.root.scale.x;
    const half = (Math.abs(this.logoSize.x) + Math.abs(this.logoSize.y) * 0.35) * s * 0.5 + 0.8;
    // An animation driving the band (a light sweep) wins over the «Destello» option.
    const o = this.fx.shineOverride;
    if (o) {
      u.uShinePos.value = -half + 2 * half * o.position;
      u.uShineWidth.value = 0.35 * s;
      u.uShineStrength.value = o.strength;
      return;
    }
    if (!this.shineOn) { u.uShineStrength.value = 0; return; }
    const q = Math.min(1, cycle / 0.45);   // sweep during the first 45 % of the cycle, then rest
    u.uShinePos.value = -half + 2 * half * (q * q * (3 - 2 * q));
    u.uShineWidth.value = 0.35 * s;
    u.uShineStrength.value = 1.6 * this.shineGain * Math.sin(Math.PI * q);
  }

  /** Adds the shine band to a logo material (uniforms shared, so no recompiles per frame), and
   *  the side walls' gradient when the material asks for one (userData.gradTo, materials.js). */
  decorateMaterial(material) {
    const uniforms = this.shineUniforms, gradTo = material.userData.gradTo;
    material.onBeforeCompile = shader => {
      this.fx.inject(shader);
      Object.assign(shader.uniforms, uniforms);
      if (gradTo) {
        shader.uniforms.uGradTo = { value: gradTo };
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aDepthT;\nvarying float vDepthT;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepthT = aDepthT;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uGradTo;\nvarying float vDepthT;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uGradTo, smoothstep(0.0, 1.0, vDepthT));')
          // A glowing material (neon) glows in the gradient's colour too, as bright as before.
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nfloat gradE = max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b));\ntotalEmissiveRadiance = mix(totalEmissiveRadiance, uGradTo * gradE, smoothstep(0.0, 1.0, vDepthT));');
      }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vShineWorld;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvShineWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vShineWorld;\nuniform float uShinePos, uShineWidth, uShineStrength;')
        .replace('#include <opaque_fragment>',
          'float shineBand = 1.0 - smoothstep(0.0, uShineWidth, abs(dot(vShineWorld.xy, normalize(vec2(1.0, 0.35))) - uShinePos));\n' +
          'outgoingLight += vec3(shineBand * shineBand * uShineStrength);\n#include <opaque_fragment>');
    };
    material.customProgramCacheKey = () => (gradTo ? 'shine|grad' : 'shine');
    material.needsUpdate = true;
  }


  // ── Particles (seamless: positions are periodic in the camera cycle) ──
  setParticles(on, density = 1, color = '#ffffff') {
    if (on === !!this.particles && (!on || density === this.particleDensity)) return;
    this.particleDensity = density;
    if (this.particles) {
      this.scene.remove(this.particles);
      this.particles.geometry.dispose();   // the material is kept for next time: its shader stays compiled
      this.particles = null;
    }
    if (!on) return;
    const n = Math.round(260 * density);
    const pos = new Float32Array(n * 3);
    const seeds = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      // Fixed per particle: more density adds particles, it doesn't reshuffle the others.
      seeds[i * 4] = (hash(i * 4 + 1) - 0.5) * 18;
      seeds[i * 4 + 1] = (hash(i * 4 + 2) - 0.4) * 10;
      seeds[i * 4 + 2] = (hash(i * 4 + 3) - 0.7) * 12;
      seeds[i * 4 + 3] = hash(i * 4 + 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.particleMaterial ||= new THREE.PointsMaterial({
      size: 0.09, map: radialTexture([[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']], 64),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    });
    this.particleMaterial.color.set(color);
    this.particles = new THREE.Points(geo, this.particleMaterial);
    this.particles.userData.seeds = seeds;
    this.particles.frustumCulled = false;
    this.scene.add(this.particles);
  }

  updateParticles(cycle) {
    if (!this.particles) return;
    const s = this.particles.userData.seeds, p = this.particles.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const ph = s[i * 4 + 3] * TAU, k = 1 + (i % 2);
      p.array[i * 3] = s[i * 4] + Math.sin(TAU * cycle * k + ph) * 0.35;
      p.array[i * 3 + 1] = s[i * 4 + 1] + Math.sin(TAU * cycle + ph * 1.7) * 0.6;
      p.array[i * 3 + 2] = s[i * 4 + 2] + Math.cos(TAU * cycle * k + ph) * 0.35;
    }
    p.needsUpdate = true;
  }

  /**
   * Renders one frame. `cycle` (0..1) is the camera-move / particle phase.
   * The camera move is applied on top of the user's orbit and undone afterwards.
   */
  render(cycle = 0, { transparent = false } = {}) {
    const undo = this.prepareFrame(cycle);
    this.withBackdrop(transparent || this.transparent, () => this.composer.render());
    undo();
  }

  /**
   * Sets up instant `cycle` (0..1 of the clip) over the posed logo: effects, particles, the shine
   * band, the camera move and keyframed camera, the turning reflections. Returns the undo
   * for what belongs to the user's view (camera, environment rotation).
   */
  prepareFrame(cycle) {
    this.fx.update();
    this.updateParticles(cycle);
    this.updateShine(cycle);
    const cam = this.camera;
    const savedPos = cam.position.clone(), savedQuat = cam.quaternion.clone(), savedFov = cam.fov;
    if (this.cameraMove !== 'none') this.applyCameraMove(cycle);
    if (this.fx.cameraWanted) this.applyCameraKeys(this.fx.cameraWanted);
    // «Reflejos en movimiento»: the environment turns once per clip (the lights stay put), so
    // even a still logo gleams. The background, when it is the environment, turns with it.
    const envRot = this.scene.environmentRotation, envY = envRot.y;
    if (this.envSpin) envRot.y = envY + TAU * cycle;
    this.scene.backgroundRotation.copy(envRot);
    return () => {
      envRot.y = envY;
      cam.position.copy(savedPos);
      cam.quaternion.copy(savedQuat);
      if (cam.fov !== savedFov) { cam.fov = savedFov; cam.updateProjectionMatrix(); }
    };
  }

  /**
   * Runs draw() over the frame's backdrop. With alpha: the scene clears to nothing and keeps its
   * alpha through the composer, so the bloom's halo survives as semi-transparent light (unless
   * «Halo en la transparencia» is off). Of the floor only its shadow survives (a mirror or grid
   * floating in nothing looks wrong).
   */
  withBackdrop(alpha, draw) {
    if (!alpha) { draw(); return; }
    const bg = this.scene.background, bloomOn = this.bloom.enabled;
    const hidden = this.floorGroup.children.filter(o => o.visible && !o.material?.isShadowMaterial);
    hidden.forEach(o => { o.visible = false; });
    this.scene.background = null;
    this.renderer.setClearColor(0x000000, 0);
    if (!this.bloomInAlpha) this.bloom.enabled = false;
    try { draw(); } finally {
      this.bloom.enabled = bloomOn;
      this.scene.background = bg;
      hidden.forEach(o => { o.visible = true; });
    }
  }

  /**
   * Motion blur, as a camera's shutter does it: one frame is the average of samples.length
   * renders, each with the logo posed at its own instant (pose(k)) and set up at cycles[k]. The
   * scene renders are averaged in a half-float target (premultiplied colour and alpha, so it
   * also works over a transparent background), then the bloom and the output run once on the
   * average. Deterministic like everything else: the instants are fixed by the frame's time.
   */
  renderBlurred(cycles, pose, { transparent = false } = {}) {
    const read = this.composer.readBuffer, w = read.width, h = read.height;
    if (!this.blur || this.blur.w !== w || this.blur.h !== h || this.blur.samples !== read.samples) {
      this.disposeBlur();
      const opts = { type: THREE.HalfFloatType };
      this.blur = {
        w, h, samples: read.samples,
        scene: new THREE.WebGLRenderTarget(w, h, { ...opts, samples: read.samples }),
        sum: new THREE.WebGLRenderTarget(w, h, opts),
        add: new FullScreenQuad(new THREE.ShaderMaterial({
          uniforms: { tDiffuse: { value: null }, weight: { value: 1 } },
          vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: 'uniform sampler2D tDiffuse; uniform float weight; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv) * weight; }',
          blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
          blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true,
        })),
        copy: new FullScreenQuad(new THREE.ShaderMaterial({
          uniforms: { tDiffuse: { value: null } },
          vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }',
          blending: THREE.NoBlending, depthTest: false, depthWrite: false,
        })),
      };
    }
    const b = this.blur, r = this.renderer, n = cycles.length;
    const prevTarget = r.getRenderTarget(), autoClear = r.autoClear;
    this.withBackdrop(transparent || this.transparent, () => {
      for (let k = 0; k < n; k++) {
        pose(k);
        const undo = this.prepareFrame(cycles[k]);
        r.autoClear = true;
        r.setRenderTarget(b.scene);
        r.clear();
        r.render(this.scene, this.camera);
        undo();
        r.autoClear = false;
        r.setRenderTarget(b.sum);
        if (k === 0) { r.setClearColor(0x000000, 0); r.clear(); }
        b.add.material.uniforms.tDiffuse.value = b.scene.texture;
        b.add.material.uniforms.weight.value = 1 / n;
        b.add.render(r);
      }
      // The average takes the place of the composer's own scene render: bloom and output follow.
      r.setRenderTarget(read);
      b.copy.material.uniforms.tDiffuse.value = b.sum.texture;
      b.copy.render(r);
      r.autoClear = autoClear;
      this.renderPass.enabled = false;
      try { this.composer.render(); } finally { this.renderPass.enabled = true; }
    });
    r.autoClear = autoClear;
    r.setRenderTarget(prevTarget);
  }

  disposeBlur() {
    if (!this.blur) return;
    for (const t of [this.blur.scene, this.blur.sum]) t.dispose();
    for (const q of [this.blur.add, this.blur.copy]) { q.material.dispose(); q.dispose(); }
    this.blur = null;
  }

  /**
   * Where the camera looks at the logo from at instant `cycle`, the camera move included (tried
   * and undone, like a rendered frame does): its yaw around the logo in radians, 0 = straight in
   * front, positive toward +x. Straight above or below it has none, and says 0. (animations.js
   * fx.view: «Giro frontal» turns its front to the camera with it.)
   */
  viewYaw(cycle) {
    const cam = this.camera, pos = cam.position.clone(), quat = cam.quaternion.clone(), fov = cam.fov;
    if (this.cameraMove !== 'none') this.applyCameraMove(cycle);
    const d = cam.position.clone().sub(this.root.getWorldPosition(new THREE.Vector3()));   // the logo's pivot
    cam.position.copy(pos);
    cam.quaternion.copy(quat);
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    return Math.hypot(d.x, d.z) < 1e-6 ? 0 : Math.atan2(d.x, d.z);
  }

  /** Keyframed camera (keys.js): closer / farther, around and up or down, on top of the rest. */
  applyCameraKeys({ zoom = 1, orbit = 0, height = 0 }) {
    const cam = this.camera, target = this.controls.target;
    const sph = new THREE.Spherical().setFromVector3(cam.position.clone().sub(target));
    sph.radius /= Math.max(0.1, zoom);
    sph.theta += orbit;
    sph.phi = THREE.MathUtils.clamp(sph.phi - height, 0.12, Math.PI - 0.12);
    cam.position.copy(target).add(new THREE.Vector3().setFromSpherical(sph));
    cam.lookAt(target);
  }

  /**
   * Moves the camera for this instant on top of the user's own framing (undone after the
   * frame). Every move is periodic in the cycle so loops close; `cameraAmount` scales them.
   */
  applyCameraMove(cycle) {
    const cam = this.camera, target = this.controls.target.clone();
    const sph = new THREE.Spherical().setFromVector3(cam.position.clone().sub(target));
    const w = TAU * cycle, k = this.cameraAmount ?? 1;
    const ease = 0.5 - 0.5 * Math.cos(w);            // 0 → 1 → 0 over the cycle
    const clampPhi = p => THREE.MathUtils.clamp(p, 0.12, Math.PI - 0.12);
    const look = target.clone();
    switch (this.cameraMove) {
      case 'sway': sph.theta += Math.sin(w) * 0.4 * k; break;
      case 'orbit': sph.theta += w; break;
      case 'push': sph.radius *= 1 - 0.22 * k * ease; break;
      case 'crane': sph.phi = clampPhi(sph.phi - Math.sin(w) * 0.35 * k); break;
      case 'spiral':
        sph.theta += w;
        sph.phi = clampPhi(sph.phi - Math.sin(w) * 0.3 * k);
        sph.radius *= 1 - 0.12 * k * ease;
        break;
      case 'vertigo': {
        // Dolly zoom: the lens widens while the camera closes in by just enough to keep the
        // logo the same size, so only the space around it stretches.
        const fov0 = THREE.MathUtils.degToRad(cam.fov);
        const fov1 = THREE.MathUtils.clamp(fov0 * (1 + 0.9 * k * ease), 0.05, 2.6);
        sph.radius *= Math.tan(fov0 / 2) / Math.tan(fov1 / 2);
        cam.fov = THREE.MathUtils.radToDeg(fov1);
        cam.updateProjectionMatrix();
        break;
      }
      case 'truck': {
        // Slide sideways; the aim follows at half the distance, for parallax.
        const right = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2, sph.theta + Math.PI / 2);
        const shift = Math.sin(w) * sph.radius * 0.18 * k;
        target.addScaledVector(right, shift);
        look.addScaledVector(right, shift * 0.5);
        break;
      }
      case 'handheld': {
        // Several small incommensurate-looking sines (integer harmonics, so still periodic).
        const n = (a, b, c) => (Math.sin(w * a + b) * 0.6 + Math.sin(w * c + b * 1.7) * 0.4);
        sph.theta += n(3, 0.3, 7) * 0.012 * k;
        sph.phi = clampPhi(sph.phi + n(4, 1.1, 9) * 0.01 * k);
        sph.radius *= 1 + n(2, 2.3, 5) * 0.01 * k;
        look.x += n(5, 0.7, 11) * 0.03 * k;
        look.y += n(6, 1.9, 13) * 0.03 * k;
        break;
      }
      case 'low-arc':
        sph.phi = clampPhi(Math.PI / 2 + 0.28 * k);   // just below the logo, looking up
        sph.theta += Math.sin(w) * 0.5 * k;
        break;
      case 'top-down': {
        // From overhead down to the front at mid-cycle, then back up.
        const top = Math.PI / 2 - (Math.PI / 2 - 0.2) * Math.min(1, k);
        sph.phi = clampPhi(top + (Math.PI / 2 - 0.1 - top) * ease);
        break;
      }
      case 'push-arc':
        sph.theta += Math.sin(w) * 0.6 * k;
        sph.radius *= 1 - 0.25 * k * ease;
        break;
      case 'macro': {
        // Close in on the surface and glide along it, slightly from the side, then pull back.
        const near = ease * Math.min(1, k);
        sph.radius *= 1 - 0.62 * near;
        sph.theta += 0.35 * near;
        const right = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2, sph.theta + Math.PI / 2);
        const glide = Math.sin(w) * this.logoSize.x * this.root.scale.x * 0.3 * k;
        target.addScaledVector(right, glide);
        look.addScaledVector(right, glide);
        break;
      }
      case 'orbit-arc': {
        // A quarter orbit from one side to the other and back, easing at both ends.
        sph.theta += (ease - 0.5) * 1.4 * k;
        sph.phi = clampPhi(sph.phi - 0.12 * k * Math.sin(w));
        break;
      }
      case 'parallax': {
        // The camera slides while aiming at a point behind the logo, so nearer things (layers
        // in relief, the floor, particles) slide past farther ones.
        const right = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2, sph.theta + Math.PI / 2);
        const shift = Math.sin(w) * sph.radius * 0.11 * k;
        target.addScaledVector(right, shift);
        const back = target.clone().sub(cam.position).normalize();
        look.addScaledVector(back, sph.radius * 0.9).addScaledVector(right, shift * 0.15);
        sph.phi = clampPhi(sph.phi - 0.05 * k * Math.cos(w));
        break;
      }
    }
    cam.position.copy(target).add(new THREE.Vector3().setFromSpherical(sph));
    cam.lookAt(look);
  }
}
