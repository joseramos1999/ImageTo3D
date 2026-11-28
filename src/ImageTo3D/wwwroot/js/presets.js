// "Predeterminadas": complete looks (animation + material + scene) applied in one click.
// Every preset sets every scene key, so the result is the same whatever was on before.
import { MATERIALS } from './materials.js';

export const PRESET_BASE = {
  anim: 'rotate-y', speed: 1, mode: 'single',
  material: 'logo', color: '#c8f55a', sideMode: 'logo', sideColor: '#1c1c24', bevelMat: 'side', bevelColor: '#ffd36b',
  lighting: 'studio', lightGain: 1, env: 'studio', envSpin: false, floor: 'shadow', bg: 'vignette',
  bloom: 0, bloomTh: 0.85, bloomRadius: 0.35, particles: false, density: 1, camMove: 'none', camAmount: 1,
  lightAz: 0, lightEl: 0, shine: false, shineGain: 1,
};

/** Styles of the presets, for the filter above the cards (in this order). */
export const PRESET_CATEGORIES = [
  { id: 'lux', label: 'Lujo' },
  { id: 'neon', label: 'Neón' },
  { id: 'brand', label: 'Corporativo' },
  { id: 'social', label: 'Redes' },
  { id: 'cine', label: 'Cine' },
  { id: 'tech', label: 'Tecnología' },
  { id: 'fun', label: 'Divertido' },
  { id: 'nature', label: 'Naturaleza' },
  { id: 'retro', label: 'Retro' },
  { id: 'minimal', label: 'Minimalista' },
];

/** Intro → loop (× reps) → outro, with the usual soft joins. */
const seq = (seqIntro, seqLoop, seqOutro = 'none', seqReps = 1) => ({ mode: 'sequence', seqIntro, seqLoop, seqReps, seqOutro, seqTransition: 0.6 });

const RAW = [
  { id: 'gold-lux', label: 'Oro de lujo', cat: 'lux',
    set: { anim: 'turntable', material: 'gold', lighting: 'dramatic', env: 'softbox', floor: 'mirror', bg: 'black', bloom: 0.25, bloomTh: 0.8, particles: true, density: 0.8, shine: true } },
  { id: 'chrome-y2k', label: 'Cromo Y2K', cat: 'retro',
    set: { anim: 'zoom-spin', material: 'chrome', lightGain: 1.1, floor: 'grid', bg: 'indigo', bloom: 0.3, bloomTh: 0.75, shine: true } },
  { id: 'neon-night', label: 'Neón nocturno', cat: 'neon',
    set: { anim: 'float', material: 'neon', color: '#ff2fa8', lighting: 'neon', env: 'neon', floor: 'mirror', bg: 'black', bloom: 0.55, bloomTh: 0.75 } },
  { id: 'corporate', label: 'Corporativo', cat: 'brand',
    set: { mode: 'sequence', seqIntro: 'intro-rise', seqLoop: 'breathe', seqReps: 1, seqOutro: 'none', seqTransition: 0.6, lighting: 'soft', floor: 'shadow', bg: 'white' } },
  { id: 'glass', label: 'Cristal', cat: 'minimal',
    set: { anim: 'levitate', material: 'glass', color: '#7fd3ff', floor: 'mirror', bg: 'blue', bloom: 0.2 } },
  { id: 'diamond', label: 'Diamante', cat: 'lux',
    set: { anim: 'rotate-y', material: 'diamond', lightGain: 1.2, floor: 'mirror', bg: 'indigo', bloom: 0.45, bloomTh: 0.7, particles: true, density: 1.2 } },
  { id: 'hologram', label: 'Holograma', cat: 'tech',
    set: { anim: 'tilt-spin', material: 'holo', lighting: 'neon', floor: 'grid', bg: 'indigo', bloom: 0.5, bloomTh: 0.7, camMove: 'sway' } },
  { id: 'epic', label: 'Intro épica', cat: 'cine',
    set: { mode: 'sequence', seqIntro: 'intro-assemble', seqLoop: 'float', seqReps: 1, seqOutro: 'outro-disassemble', seqTransition: 0.6, lighting: 'dramatic', floor: 'mirror', bg: 'vignette', bloom: 0.2, particles: true, camMove: 'push' } },
  { id: 'toy', label: 'Juguete', cat: 'fun',
    set: { anim: 'bounce', material: 'plastic', color: '#ff4d5e', lighting: 'soft', floor: 'shadow', bg: 'cream' } },
  { id: 'sunset', label: 'Atardecer', cat: 'nature',
    set: { anim: 'swing', material: 'sunset', lighting: 'sunset', floor: 'mirror', bg: 'sunset', bloom: 0.3 } },
  { id: 'chroma', label: 'Pantalla verde', cat: 'social',
    set: { anim: 'rotate-y', floor: 'none', bg: 'green' } },
  { id: 'gallery', label: 'Galería', cat: 'minimal',
    set: { anim: 'drift', material: 'marble', lighting: 'soft', floor: 'shadow', bg: 'graphite', camMove: 'crane' } },
  { id: 'explosion', label: 'Explosión', cat: 'cine',
    set: { anim: 'explode', lighting: 'dramatic', floor: 'shadow', bg: 'vignette', bloom: 0.15 } },
  { id: 'cinema', label: 'Cine', cat: 'cine',
    set: { mode: 'sequence', seqIntro: 'intro-spin', seqLoop: 'levitate', seqReps: 1, seqOutro: 'outro-dolly', seqTransition: 0.6, material: 'titanium', lighting: 'dramatic', floor: 'mirror', bg: 'black', particles: true, density: 0.6, camMove: 'crane', shine: true } },
  { id: 'party', label: 'Fiesta', cat: 'fun',
    set: { anim: 'dance', material: 'rainbow', lighting: 'neon', floor: 'spot', bg: 'pink', bloom: 0.4, bloomTh: 0.7, particles: true, density: 1.5 } },
  { id: 'elegant', label: 'Elegante', cat: 'lux',
    set: { anim: 'flip-pause', material: 'obsidian', floor: 'mirror', bg: 'white', shine: true, shineGain: 0.7 } },
  { id: 'space', label: 'Espacio', cat: 'cine',
    set: { mode: 'sequence', seqIntro: 'intro-orbit', seqLoop: 'zero-g', seqReps: 1, seqOutro: 'outro-vortex', seqTransition: 0.6, material: 'titanium', lighting: 'dramatic', floor: 'none', bg: 'black', bloom: 0.25, bloomTh: 0.8, particles: true, density: 1.5, camMove: 'spiral' } },
  { id: 'retro-tv', label: 'Tele retro', cat: 'retro',
    set: { mode: 'sequence', seqIntro: 'intro-glitch', seqLoop: 'glance', seqReps: 1, seqOutro: 'outro-tv-off', seqTransition: 0.6, material: 'plastic', color: '#ffd23f', lighting: 'studio', floor: 'none', bg: 'black', bloom: 0.3, bloomTh: 0.75 } },
  { id: 'sculpture', label: 'Escultura', cat: 'lux',
    set: { mode: 'sequence', seqIntro: 'intro-sculpt', seqLoop: 'cylinder', seqReps: 1, seqOutro: 'outro-melt', seqTransition: 0.6, material: 'marble', lighting: 'soft', floor: 'mirror', bg: 'graphite', shine: true, shineGain: 0.6 } },
  { id: 'candy', label: 'Golosina', cat: 'fun',
    set: { mode: 'sequence', seqIntro: 'intro-meteor', seqLoop: 'backflip', seqReps: 2, seqOutro: 'outro-bubbles', seqTransition: 0.6, material: 'plastic', color: '#ff7ad9', lighting: 'soft', floor: 'shadow', bg: 'pink' } },
  { id: 'summer', label: 'Verano', cat: 'nature',
    set: { mode: 'sequence', seqIntro: 'intro-boomerang', seqLoop: 'flag', seqReps: 2, seqOutro: 'outro-wind', seqTransition: 0.6, material: 'ocean', lighting: 'sunset', floor: 'shadow', bg: 'sunset', camMove: 'sway' } },

  // ── Lujo ──
  { id: 'rose-gold', label: 'Oro rosa', cat: 'lux',
    set: { anim: 'turntable', speed: 0.8, material: 'rosegold', lighting: 'soft', env: 'studio', floor: 'mirror', bg: 'cream', bloom: 0.15, particles: true, density: 0.6, shine: true, shineGain: 0.8 } },
  { id: 'royal-ruby', label: 'Rubí real', cat: 'lux',
    set: { ...seq('intro-shine', 'levitate'), material: 'ruby', lightGain: 1.3, env: 'studio', floor: 'mirror', bg: 'vignette', bloom: 0.3, bloomTh: 0.72, particles: true, density: 0.8, camMove: 'sway' } },
  { id: 'emerald', label: 'Esmeralda', cat: 'lux',
    set: { anim: 'rotate-y-front', material: 'emerald', lightGain: 1.2, env: 'lightbox', floor: 'mirror', bg: 'graphite', bloom: 0.3, bloomTh: 0.72, camMove: 'sway' } },
  { id: 'pearl', label: 'Perla', cat: 'lux',
    set: { anim: 'breathe', material: 'pearl', lighting: 'soft', env: 'softbox', floor: 'mirror', bg: 'vignette', bloom: 0.1, shine: true, shineGain: 0.6 } },
  { id: 'copper-craft', label: 'Cobre artesano', cat: 'lux',
    set: { anim: 'coin-flip', speed: 0.9, material: 'copper', lighting: 'sunset', env: 'sunset', floor: 'mirror', bg: 'graphite', shine: true, camMove: 'parallax' } },
  { id: 'jewel-box', label: 'Joyería', cat: 'lux',
    set: { ...seq('intro-materialize', 'turntable', 'outro-dissolve'), material: 'diamond', lightGain: 1.2, env: 'studio', envSpin: true, floor: 'mirror', bg: 'vignette', bloom: 0.25, bloomTh: 0.8, particles: true, density: 1.4, camMove: 'push' } },
  { id: 'gold-coin', label: 'Moneda de oro', cat: 'lux',
    set: { anim: 'coin-flip', material: 'gold', lightGain: 1.2, env: 'softbox', floor: 'shadow', bg: 'graphite', bloom: 0.2, shine: true } },
  { id: 'platinum', label: 'Platino', cat: 'lux',
    set: { anim: 'rotate-y', speed: 0.6, material: 'chrome', lighting: 'soft', env: 'studio', envSpin: true, floor: 'mirror', bg: 'white', shine: true, shineGain: 0.5 } },
  { id: 'black-gold', label: 'Negro y oro', cat: 'lux',
    set: { anim: 'flip-pause', material: 'obsidian', bevelMat: 'gold', lightGain: 1.3, env: 'softbox', floor: 'mirror', bg: 'vignette', particles: true, density: 0.5, shine: true } },
  { id: 'velvet', label: 'Terciopelo', cat: 'lux',
    set: { anim: 'levitate', material: 'velvet', color: '#7a2fc0', bevelMat: 'gold', lighting: 'dramatic', lightGain: 1.3, lightAz: -40, lightEl: 25, floor: 'mirror', bg: 'graphite', shine: true, shineGain: 0.5 } },

  // ── Neón ──
  { id: 'cyber-pink', label: 'Rosa cyber', cat: 'neon',
    set: { anim: 'swing', material: 'neon', color: '#ff3df2', lighting: 'neon', env: 'neon', floor: 'grid', bg: 'indigo', bloom: 0.55, bloomTh: 0.72, bloomRadius: 0.45, camMove: 'sway' } },
  { id: 'neon-sign', label: 'Rótulo azul', cat: 'neon',
    set: { ...seq('intro-neon', 'glow-breathe', 'outro-neon'), material: 'neon', color: '#2fd8ff', lighting: 'neon', env: 'neon', floor: 'mirror', bg: 'black', bloom: 0.3, bloomTh: 0.8, bloomRadius: 0.4 } },
  { id: 'acid-lime', label: 'Lima ácida', cat: 'neon',
    set: { anim: 'pulse', material: 'neon', color: '#b6ff2e', lighting: 'neon', floor: 'mirror', bg: 'black', bloom: 0.25, bloomTh: 0.82, camMove: 'push' } },
  { id: 'night-city', label: 'Ciudad de noche', cat: 'neon',
    set: { anim: 'drift', material: 'chrome', lighting: 'neon', env: 'city', envSpin: true, floor: 'mirror', bg: 'environment', bloom: 0.35, bloomTh: 0.7, camMove: 'truck' } },
  { id: 'club', label: 'Club', cat: 'neon',
    set: { anim: 'equalizer', material: 'neon', color: '#8a5bff', lighting: 'neon', env: 'neon', floor: 'spot', bg: 'black', bloom: 0.75, bloomTh: 0.6, particles: true, density: 2, camMove: 'handheld' } },
  { id: 'ignite', label: 'Encendido', cat: 'neon',
    set: { ...seq('intro-ignite', 'glow-breathe', 'outro-ignite'), material: 'neon', color: '#ff5a3d', lighting: 'neon', floor: 'mirror', bg: 'black', bloom: 0.5, bloomTh: 0.72 } },
  { id: 'laser', label: 'Láser', cat: 'neon',
    set: { ...seq('intro-trace', 'spin-pulse', 'outro-trace'), material: 'wire', color: '#3dff9e', lighting: 'neon', floor: 'grid', bg: 'black', bloom: 0.4, bloomTh: 0.7 } },

  // ── Corporativo ──
  { id: 'clean-white', label: 'Blanco limpio', cat: 'brand',
    set: { anim: 'levitate', speed: 0.8, lighting: 'soft', floor: 'shadow', bg: 'white', camMove: 'crane', camAmount: 0.6 } },
  { id: 'keynote', label: 'Presentación', cat: 'brand',
    set: { ...seq('intro-rise', 'float', 'outro-fade'), env: 'softbox', floor: 'mirror', bg: 'graphite', shine: true, shineGain: 0.6 } },
  { id: 'startup', label: 'Startup', cat: 'brand',
    set: { ...seq('intro-pop', 'nod', 'outro-shrink'), lighting: 'soft', floor: 'shadow', bg: 'cream' } },
  { id: 'business-card', label: 'Tarjeta', cat: 'brand',
    set: { anim: 'flip-pause', material: 'matte', color: '#1d2b53', lighting: 'soft', floor: 'shadow', bg: 'white' } },
  { id: 'signature', label: 'Firma', cat: 'brand',
    set: { ...seq('intro-wipe', 'breathe', 'outro-wipe'), floor: 'none', bg: 'white', shine: true, shineGain: 0.5 } },
  { id: 'trust-blue', label: 'Azul confianza', cat: 'brand',
    set: { anim: 'swing', speed: 0.7, material: 'metal', color: '#3a7bff', bevelMat: 'chrome', env: 'softbox', floor: 'mirror', bg: 'blue', shine: true } },
  { id: 'official-stamp', label: 'Sello oficial', cat: 'brand',
    set: { ...seq('intro-stamp', 'breathe'), lighting: 'flat', floor: 'shadow', bg: 'cream' } },

  // ── Redes ──
  { id: 'viral-pop', label: 'Pop viral', cat: 'social',
    set: { ...seq('intro-pop', 'tada', 'outro-zoom', 2), material: 'plastic', color: '#ff2d55', floor: 'none', bg: 'lime', camMove: 'push' } },
  { id: 'no-bg', label: 'Sin fondo', cat: 'social',
    set: { anim: 'bounce-spin', floor: 'none', bg: 'transparent', bloom: 0.2 } },
  { id: 'call-to-action', label: 'Llamada a la acción', cat: 'social',
    set: { ...seq('intro-jack', 'heartbeat', 'outro-jack', 2), floor: 'shadow', bg: 'pink' } },
  { id: 'story', label: 'Historia', cat: 'social',
    set: { ...seq('intro-slide', 'wobble', 'outro-slide'), lighting: 'soft', floor: 'none', bg: 'teal' } },
  { id: 'surprise', label: 'Sorpresa', cat: 'social',
    set: { ...seq('intro-unfold', 'rubber-band', 'outro-fold'), material: 'plastic', color: '#ffb020', lighting: 'soft', floor: 'shadow', bg: 'cream' } },
  { id: 'perfect-loop', label: 'Bucle perfecto', cat: 'social',
    set: { anim: 'spin-all', speed: 1.2, floor: 'shadow', bg: 'vignette', camMove: 'orbit' } },
  { id: 'ta-da', label: '¡Tachán!', cat: 'social',
    set: { anim: 'tada', speed: 1.3, floor: 'spot', bg: 'indigo', particles: true, density: 1.2 } },

  // ── Cine ──
  { id: 'premiere', label: 'Estreno', cat: 'cine',
    set: { ...seq('intro-lightspeed', 'levitate', 'outro-lightspeed'), material: 'titanium', lighting: 'dramatic', env: 'softbox', floor: 'mirror', bg: 'black', bloom: 0.35, bloomTh: 0.7, particles: true, camMove: 'push-arc', shine: true } },
  { id: 'trailer', label: 'Tráiler', cat: 'cine',
    set: { ...seq('intro-dolly', 'drift', 'outro-dolly'), material: 'metal', color: '#c0c4cc', lighting: 'dramatic', lightAz: 60, lightEl: 20, floor: 'mirror', bg: 'black', camMove: 'vertigo', shine: true } },
  { id: 'portal', label: 'Portal', cat: 'cine',
    set: { ...seq('intro-portal', 'float', 'outro-portal'), material: 'chrome', lighting: 'neon', env: 'neon', floor: 'none', bg: 'indigo', bloom: 0.5, bloomTh: 0.65, particles: true, density: 1.2 } },
  { id: 'impact', label: 'Impacto', cat: 'cine',
    set: { ...seq('intro-meteor', 'levitate', 'outro-explode'), material: 'copper', lighting: 'dramatic', floor: 'shadow', bg: 'vignette', bloom: 0.3, particles: true, density: 1.5, camMove: 'handheld', camAmount: 0.6 } },
  { id: 'smoke-mirrors', label: 'Humo y espejos', cat: 'cine',
    set: { ...seq('intro-smoke', 'levitate', 'outro-smoke'), material: 'chrome', env: 'studio', floor: 'mirror', bg: 'graphite', bloom: 0.15, shine: true } },
  { id: 'heroic', label: 'Heroico', cat: 'cine',
    set: { ...seq('intro-emerge', 'levitate', 'outro-fly-up'), material: 'gold', lighting: 'dramatic', lightEl: 45, floor: 'mirror', bg: 'sunset', bloom: 0.35, particles: true, camMove: 'low-arc' } },
  { id: 'noir', label: 'Cine negro', cat: 'cine',
    set: { anim: 'glance', material: 'metal', color: '#d0d0d0', lighting: 'dramatic', lightAz: -70, lightEl: 30, floor: 'shadow', bg: 'black', camMove: 'truck' } },

  // ── Tecnología ──
  { id: 'circuit', label: 'Circuito', cat: 'tech',
    set: { anim: 'helix', material: 'carbon', bevelMat: 'neon', bevelColor: '#38e8ff', floor: 'grid', bg: 'black', bloom: 0.6, bloomTh: 0.6 } },
  { id: 'scanner', label: 'Escáner', cat: 'tech',
    set: { anim: 'turntable', material: 'wire', color: '#5ab4f5', lighting: 'neon', floor: 'grid', bg: 'black', bloom: 0.35, bloomTh: 0.7, shine: true } },
  { id: 'system-error', label: 'Error de sistema', cat: 'tech',
    set: { ...seq('intro-glitch-slices', 'glitch-slices', 'outro-glitch'), lighting: 'neon', floor: 'none', bg: 'black', bloom: 0.35, bloomTh: 0.7 } },
  { id: 'lab', label: 'Laboratorio', cat: 'tech',
    set: { anim: 'satellite', material: 'titanium', env: 'lightbox', floor: 'mirror', bg: 'graphite', camMove: 'orbit', camAmount: 0.7 } },
  { id: 'ai-core', label: 'Núcleo IA', cat: 'tech',
    set: { anim: 'pulse', material: 'holo', lighting: 'neon', env: 'neon', envSpin: true, floor: 'none', bg: 'indigo', bloom: 0.45, bloomTh: 0.68, particles: true, density: 2 } },
  { id: 'printer-3d', label: 'Impresora 3D', cat: 'tech',
    set: { ...seq('intro-print', 'turntable'), material: 'plastic', color: '#ff8a00', floor: 'grid', bg: 'graphite' } },
  { id: 'robot', label: 'Robot', cat: 'tech',
    set: { ...seq('intro-assemble', 'head-shake', 'outro-disassemble'), material: 'metal', color: '#9aa4b2', floor: 'grid', bg: 'graphite', camMove: 'push', camAmount: 0.6 } },
  { id: 'blueprint', label: 'Plano técnico', cat: 'tech',
    set: { anim: 'turntable', material: 'wire', color: '#ffffff', lighting: 'flat', floor: 'grid', bg: 'blue' } },

  // ── Divertido ──
  { id: 'bubblegum', label: 'Chicle', cat: 'fun',
    set: { anim: 'deform-jelly', material: 'plastic', color: '#7ef9ff', lighting: 'soft', floor: 'shadow', bg: 'pink' } },
  { id: 'balloon', label: 'Globo', cat: 'fun',
    set: { anim: 'pendulum', speed: 0.8, material: 'plastic', color: '#ff3b3b', lighting: 'soft', floor: 'shadow', bg: 'cream', shine: true, shineGain: 0.7 } },
  { id: 'confetti', label: 'Confeti', cat: 'fun',
    set: { ...seq('intro-burst', 'dance', 'outro-burst'), material: 'rainbow', floor: 'spot', bg: 'indigo', bloom: 0.3, particles: true, density: 2.5 } },
  { id: 'cartoon', label: 'Dibujo animado', cat: 'fun',
    set: { anim: 'bounce', speed: 1.3, material: 'matte', color: '#ffd23f', lighting: 'flat', floor: 'shadow', bg: 'blue' } },
  { id: 'kids', label: 'Infantil', cat: 'fun',
    set: { ...seq('intro-bounce-in', 'bounce', 'outro-bubbles'), material: 'plastic', color: '#4dd0ff', lighting: 'soft', floor: 'shadow', bg: 'lime' } },
  { id: 'slime', label: 'Slime', cat: 'fun',
    set: { anim: 'jelly', material: 'glass', color: '#7dff6a', lightGain: 1.2, env: 'lightbox', floor: 'shadow', bg: 'pink', bloom: 0.15 } },

  // ── Naturaleza ──
  { id: 'ocean', label: 'Océano', cat: 'nature',
    set: { anim: 'wave', material: 'ocean', lighting: 'soft', floor: 'mirror', bg: 'teal', camMove: 'sway' } },
  { id: 'forest', label: 'Bosque', cat: 'nature',
    set: { anim: 'rock', material: 'matte', color: '#2f8f4e', lighting: 'sunset', floor: 'shadow', bg: 'cream', particles: true, density: 0.8 } },
  { id: 'desert', label: 'Desierto', cat: 'nature',
    set: { anim: 'drift', material: 'matte', color: '#d9a066', lighting: 'sunset', lightAz: 70, lightEl: 10, floor: 'shadow', bg: 'sunset', camMove: 'truck' } },
  { id: 'ice', label: 'Hielo', cat: 'nature',
    set: { anim: 'float', speed: 0.7, material: 'glass', color: '#bfefff', env: 'lightbox', floor: 'mirror', bg: 'indigo', bloom: 0.2, particles: true, density: 1.4 } },
  { id: 'lava', label: 'Lava', cat: 'nature',
    set: { ...seq('intro-rise', 'heartbeat', 'outro-melt'), material: 'neon', color: '#ff4d00', sideMode: 'gradient', sideColor: '#3a0a00', lighting: 'sunset', floor: 'mirror', bg: 'black', bloom: 0.35, bloomTh: 0.72 } },
  { id: 'aurora', label: 'Aurora', cat: 'nature',
    set: { anim: 'ripple', material: 'pearl', lighting: 'neon', env: 'neon', floor: 'mirror', bg: 'indigo', bloom: 0.4, bloomTh: 0.7, particles: true } },
  { id: 'sunrise', label: 'Amanecer', cat: 'nature',
    set: { ...seq('intro-rise', 'breathe'), material: 'sunset', lighting: 'sunset', lightEl: 5, floor: 'mirror', bg: 'sunset', bloom: 0.4, bloomTh: 0.7, camMove: 'crane' } },

  // ── Retro ──
  { id: 'synthwave', label: 'Synthwave', cat: 'retro',
    set: { anim: 'rotate-y', speed: 0.8, material: 'chrome', sideMode: 'gradient', sideColor: '#ff2fa8', lighting: 'neon', env: 'sunset', floor: 'grid', bg: 'pink', bloom: 0.5, bloomTh: 0.65 } },
  { id: 'arcade', label: 'Arcade', cat: 'retro',
    set: { ...seq('intro-tiles', 'bounce', 'outro-split'), material: 'plastic', color: '#ffe600', floor: 'none', bg: 'black' } },
  { id: 'vaporwave', label: 'Vaporwave', cat: 'retro',
    set: { anim: 'figure8', material: 'marble', lighting: 'neon', floor: 'grid', bg: 'teal', bloom: 0.3 } },
  { id: 'vhs', label: 'VHS', cat: 'retro',
    set: { anim: 'glitch', floor: 'none', bg: 'blue', bloom: 0.2, camMove: 'handheld', camAmount: 0.5 } },
  { id: 'disco', label: 'Disco', cat: 'retro',
    set: { anim: 'spin-pulse', material: 'chrome', lighting: 'neon', envSpin: true, floor: 'spot', bg: 'black', bloom: 0.5, bloomTh: 0.6, particles: true, density: 2.5 } },
  { id: 'typewriter', label: 'Máquina de escribir', cat: 'retro',
    set: { ...seq('intro-typewriter', 'typewriter', 'outro-backspace'), material: 'matte', color: '#2b2b2b', lighting: 'soft', floor: 'shadow', bg: 'cream' } },
  { id: 'polaroid', label: 'Polaroid', cat: 'retro',
    set: { ...seq('intro-cardflip', 'swing', 'outro-cardflip'), lighting: 'soft', floor: 'shadow', bg: 'cream', camMove: 'parallax' } },

  // ── Minimalista ──
  { id: 'paper', label: 'Papel', cat: 'minimal',
    set: { anim: 'rotate-x', speed: 0.7, material: 'matte', color: '#f4f1ea', sideMode: 'custom', sideColor: '#d8d2c4', lighting: 'soft', floor: 'shadow', bg: 'graphite' } },
  { id: 'monochrome', label: 'Monocromo', cat: 'minimal',
    set: { anim: 'rotate-y', speed: 0.5, material: 'matte', color: '#111111', lighting: 'soft', floor: 'shadow', bg: 'white' } },
  { id: 'zen', label: 'Zen', cat: 'minimal',
    set: { anim: 'breathe', speed: 0.6, material: 'velvet', color: '#5d4a3c', lighting: 'soft', floor: 'shadow', bg: 'cream' } },
  { id: 'swiss', label: 'Suizo', cat: 'minimal',
    set: { anim: 'flip', speed: 0.8, material: 'matte', color: '#e63a2e', sideMode: 'custom', sideColor: '#111111', lighting: 'flat', floor: 'none', bg: 'white' } },
  { id: 'concrete', label: 'Hormigón', cat: 'minimal',
    set: { anim: 'rotate-y-front', speed: 0.7, material: 'matte', color: '#9a9a9a', lighting: 'soft', lightAz: 35, lightEl: 25, floor: 'shadow', bg: 'graphite' } },
];

// Sequence presets play their loop at its normal speed unless they say otherwise.
export const PRESETS = RAW.map(p => ({ ...p, set: { ...PRESET_BASE, ...(p.set.mode === 'sequence' ? { seqLoopSpeed: 1 } : {}), ...p.set } }));
export const PRESET_KEYS = Object.keys(PRESET_BASE);
// A sequence preset also fixes its parts; a single-animation preset leaves the user's sequence alone.
const SEQ_KEYS = ['seqIntro', 'seqLoop', 'seqReps', 'seqOutro', 'seqTransition', 'seqLoopSpeed'];

/** True when the current state is exactly this preset (so its card shows as selected). */
export function matchesPreset(preset, state) {
  const s = preset.set;
  const tinted = MATERIALS.find(m => m.id === s.material)?.tint;
  const keys = s.mode === 'sequence' ? [...PRESET_KEYS.filter(k => k !== 'anim'), ...SEQ_KEYS] : PRESET_KEYS;
  return keys.every(k => {
    // A colour only matters where it is used: the tint, custom sides, a coloured bevel.
    if (k === 'color' && !tinted) return true;
    if (k === 'sideColor' && s.sideMode === 'logo') return true;
    if (k === 'bevelColor' && s.bevelMat !== 'color' && s.bevelMat !== 'neon') return true;
    return String(state[k]) === String(s[k]);
  });
}
