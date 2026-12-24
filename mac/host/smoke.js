// Smoke test, run with --smoke-test (CI on a real Mac, or by hand): drives the engine like a
// user would and checks every result on disk. Prints a JSON report and exits 0 if all passed.
const fs = require('fs');
const path = require('path');

const MAGIC = {
  mp4: buf => buf.subarray(4, 8).toString('latin1') === 'ftyp',
  webm: buf => buf.readUInt32BE(0) === 0x1a45dfa3,
  mov: buf => buf.subarray(4, 12).toString('latin1') === 'ftypqt  ' && buf.includes(Buffer.from('moov')),
  png: buf => buf.subarray(1, 4).toString('latin1') === 'PNG',
  stl: buf => buf.length > 84 && buf.readUInt32LE(80) * 50 + 84 === buf.length,
};

async function runSmoke({ window, dir, waitFor, consoleErrors }) {
  const wc = window.webContents;
  const exec = code => wc.executeJavaScript(`(async () => { ${code} })()`, true);
  const report = { platform: process.platform, arch: process.arch, electron: process.versions.electron, chrome: process.versions.chrome, checks: [] };
  const check = (name, ok, detail = '') => { report.checks.push({ name, ok: !!ok, detail }); };

  // Environment the engine depends on.
  const env = await exec(`
    // The demo logo is traced after "ready": give it time.
    for (let i = 0; i < 120 && !(window.__app.logo?.children.length); i++) await new Promise(r => setTimeout(r, 250));
    const gl = document.createElement('canvas').getContext('webgl2');
    const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const out = { webgl2: !!gl, renderer: gl ? gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : null, videoEncoder: typeof VideoEncoder !== 'undefined' };
    for (const codec of ['avc1.640028', 'vp09.00.10.08']) {
      try { out[codec] = (await VideoEncoder.isConfigSupported({ codec, width: 1280, height: 720, bitrate: 4e6, framerate: 30 })).supported; }
      catch (e) { out[codec] = 'error: ' + e.message; }
    }
    out.hud = document.querySelector('#hud').textContent;
    out.pieces = window.__app.logo?.children.length || 0;
    return out;`);
  report.env = env;
  check('WebGL 2', env.webgl2, env.renderer);
  check('Logo de ejemplo trazado', env.pieces > 0, env.hud);
  check('Codificador H.264', env['avc1.640028'] === true, String(env['avc1.640028']));

  // An SVG through the vector importer.
  const svg = await exec(`
    const text = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120"><circle cx="60" cy="60" r="50" fill="#1e5bd8"/><path d="M60 25 L72 52 L101 52 L77 70 L86 98 L60 81 L34 98 L43 70 L19 52 L48 52 Z" fill="#fff"/><rect x="120" y="20" width="70" height="80" rx="12" fill="#f5c542"/></svg>';
    const dt = new DataTransfer(); dt.items.add(new File([text], 'prueba.svg', { type: 'image/svg+xml' }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    for (let i = 0; i < 60 && !/prueba/.test(document.querySelector('#hud').textContent); i++) await new Promise(r => setTimeout(r, 250));
    await new Promise(r => setTimeout(r, 500));
    return { hud: document.querySelector('#hud').textContent, pieces: window.__app.logo.children.length };`);
  check('SVG vectorial', /vectorial/.test(svg.hud) && svg.pieces === 3, svg.hud);
  check('Título de la ventana', window.getTitle() === 'prueba.svg — ImageTo3D', window.getTitle());

  // Exports: each one through the real export button, to the smoke folder, then checked on disk.
  const exportAs = async (format, setup = '') => {
    const saved = waitFor(m => m.type === 'saved' || m.type === 'file-error' || m.type === 'save-failed', 240000);
    await exec(`
      const q = s => document.querySelector(s), st = window.__app.state;
      q('#format [data-v=${format}]').click();
      const z = q('#size'); z.value = 'hd720'; z.dispatchEvent(new Event('change'));
      st.mode = 'single'; st.anim = 'rotate-y'; st.seconds = 2;
      ${setup}
      await new Promise(r => setTimeout(r, 300));
      q('#btn-export').click();`);
    const msg = await saved;
    if (msg.type !== 'saved') return { ok: false, detail: msg.message || msg.reason || msg.type };
    const buf = fs.readFileSync(msg.path);
    const ext = path.extname(msg.path).slice(1);
    return { ok: buf.length > 1000 && (MAGIC[ext] ? MAGIC[ext](buf) : true), detail: `${path.basename(msg.path)} · ${buf.length} bytes` };
  };
  for (const [name, format, setup] of [
    ['Vídeo MP4 (H.264)', 'mp4', ''],
    ['Vídeo WebM con transparencia', 'webm', "document.querySelector('#backgrounds [data-id=transparent]').click();"],
    ['Vídeo MOV (PNG + alfa)', 'mov', "document.querySelector('#backgrounds [data-id=transparent]').click();"],
    ['Vídeo MP4 con desenfoque de movimiento', 'mp4', "document.querySelector('#backgrounds [data-id=vignette]').click(); const mb = document.querySelector('#motion-blur'); mb.value = '180'; mb.dispatchEvent(new Event('change')); document.querySelector('#blur-samples [data-v=\"4\"]').click();"],
    ['Imagen PNG', 'png', "const mb = document.querySelector('#motion-blur'); mb.value = '0'; mb.dispatchEvent(new Event('change'));"],
    ['Modelo STL', 'stl', ''],
  ]) {
    try {
      const r = await exportAs(format, setup);
      check(name, r.ok, r.detail);
    } catch (e) {
      check(name, false, e.message);
    }
  }

  // A batch: a folder picked once, then two files written into it without dialogs.
  try {
    const before = new Set(fs.readdirSync(dir));
    const status = await exec(`
      const q = s => document.querySelector(s), wait = ms => new Promise(r => setTimeout(r, ms));
      q('#format [data-v=png]').click();
      q('#btn-batch').click();
      const svg = c => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="' + c + '"/></svg>';
      const dt = new DataTransfer();
      dt.items.add(new File([svg('#e33')], 'lote-a.svg', { type: 'image/svg+xml' }));
      dt.items.add(new File([svg('#3a3')], 'lote-b.svg', { type: 'image/svg+xml' }));
      q('#bt-drop').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      q('#bt-folder').click();
      for (let i = 0; i < 40 && q('#bt-start').disabled; i++) await wait(250);
      q('#bt-start').click();
      for (let i = 0; i < 480 && !/Terminado|Cancelado/.test(q('#bt-status').textContent); i++) await wait(250);
      const text = q('#bt-status').textContent;
      q('#bt-close').click();
      return text;`);
    const made = fs.readdirSync(dir).filter(f => !before.has(f));
    const pngs = made.filter(f => f.endsWith('.png') && MAGIC.png(fs.readFileSync(path.join(dir, f))));
    check('Exportar en lote', pngs.length === 2, `${status} · ${made.join(', ')}`);
  } catch (e) {
    check('Exportar en lote', false, e.message);
  }

  // The effect shaders compile and draw.
  const fx = await exec(`
    const A = await import('/js/animations.js');
    const { stage } = window.__app, m = stage.motion, ps = window.__app.logo.children;
    for (const id of ['deform-wave', 'outro-dissolve', 'intro-trace', 'intro-portal']) {
      const a = A.getAnimation(id); A.poseAt(a, (a.period || a.duration) * 0.45, m, ps, true); stage.render(0);
    }
    A.resetPose(m, ps);
    return true;`);
  check('Efectos (shaders)', fx && !consoleErrors.some(e => /shader|program|webgl/i.test(e)), consoleErrors.slice(0, 3).join(' | '));

  // Typed text: every bundled font loads from app://, and one picked in the picker becomes 3D.
  const text = await exec(`
    const q = s => document.querySelector(s), wait = ms => new Promise(r => setTimeout(r, ms));
    const { FONTS, cssFont } = await import('/js/fonts.js');
    const loaded = (await Promise.all(FONTS.map(f => document.fonts.load(cssFont(f, 100), 'Añ')))).filter(l => l.length).length;
    q('#text-input').value = 'Hola';
    q('#font-btn').click();
    q('.font-item[data-id=pacifico]').click();
    q('#btn-text').click();
    for (let i = 0; i < 60 && !/Hola/.test(q('#hud').textContent); i++) await wait(250);
    await wait(500);
    return { loaded, total: FONTS.length, hud: q('#hud').textContent, pieces: window.__app.logo.children.length, font: q('#font-btn').textContent };`);
  check('Fuentes del texto', text.loaded === text.total, `${text.loaded} de ${text.total}`);
  check('Texto 3D con fuente', /Texto/.test(text.hud) && text.pieces > 0 && text.font === 'Pacifico', `${text.font} · ${text.hud}`);

  await checkWork({ exec, dir, check });

  report.consoleErrors = consoleErrors.slice(0, 10);
  report.ok = report.checks.every(c => c.ok);
  return report;
}

/** The user's work is never lost or mixed: projects, recents, damaged files, exports in progress. */
async function checkWork({ exec, dir, check }) {
  const HELPERS = `
    const q = s => document.querySelector(s), wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (test, ms = 20000) => { for (let t = 0; t < ms && !(await test()); t += 50) await wait(50); };
    const state = window.__app.state, { store } = await import('/js/store.js');
    const names = async () => (await store.list()).map(p => p.name);
    const drop = file => { const dt = new DataTransfer(); dt.items.add(file); window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); };
    const picture = async (name, w, h, type = 'image/png') => {
      const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
      if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
      g.fillStyle = '#36c'; g.beginPath(); g.arc(w / 2, h / 2, Math.min(w, h) * 0.4, 0, 7); g.fill();
      return new File([await c.convertToBlob({ type })], name, { type });
    };
    const open = async file => { drop(file); await until(() => window.__app.source.name === file.name); await wait(100); };
    const material = id => q('#materials [data-id=' + id + ']').click();`;
  const run = async (name, body, ok) => {
    try {
      const r = await exec(HELPERS + body);
      check(name, ok(r), JSON.stringify(r));
    } catch (e) {
      check(name, false, e.message);
    }
  };

  await run('Un cambio no se pierde al abrir otro archivo', `
    await open(await picture('uno.png', 400, 400));
    material('plastic');
    await wait(2000);
    material('gold');
    await open(await picture('dos.png', 300, 300));
    material('ruby');
    q('#btn-recent').click();
    await until(() => !q('#recent-menu').hidden && [...document.querySelectorAll('.recent-name')].some(n => n.textContent === 'uno.png'));
    [...document.querySelectorAll('.recent-open')].find(b => b.textContent.includes('uno.png')).click();
    await until(() => window.__app.source.name === 'uno.png' && state.material === 'gold');
    return { open: window.__app.source.name, material: state.material, dos: (await store.list()).find(p => p.name === 'dos.png').settings.material };`,
  r => r.open === 'uno.png' && r.material === 'gold' && r.dos === 'ruby');

  await run('El proyecto quitado de recientes se vuelve a guardar', `
    await wait(1800);
    q('#btn-recent').click();
    await until(() => q('.recent.current .recent-name')?.textContent === 'uno.png');
    q('.recent.current .recent-del').click();
    await until(async () => !(await names()).includes('uno.png'));
    const removed = !(await names()).includes('uno.png');
    material('copper');
    await until(async () => (await names()).includes('uno.png'), 6000);
    return { removed, back: (await names()).includes('uno.png') };`,
  r => r.removed && r.back);

  await run('Un proyecto dañado se abre con valores válidos', `
    const { serializeProject } = await import('/js/project.js');
    const settings = { ...state, speed: 0, seconds: 'x', scale: 'y', depth: null, material: 'nada' };
    drop(new File([await serializeProject({ name: 'roto.png', settings, mask: {}, camera: { p: [null, 0, 'x'], t: [0, 0, 0] }, image: { name: 'roto.png', blob: await picture('roto.png', 300, 300) } })], 'roto.i3d'));
    await until(() => window.__app.source.name === 'roto.png');
    await wait(300);
    const { speed, seconds, scale, depth, material: m } = state, { rotation } = window.__app.stage.motion, cam = window.__app.stage.camera.position;
    return { speed, seconds, scale, depth, m, finite: [rotation.x, rotation.y, rotation.z, cam.x, cam.y, cam.z].every(Number.isFinite) };`,
  r => r.speed === 0.1 && r.seconds === 6 && r.scale === 1 && r.depth === 0.4 && r.m === 'logo' && r.finite);

  await run('Todos los ajustes pasan la validación sin cambiar', `
    const { sanitizeWork } = await import('/js/looks.js');
    const { PRESETS } = await import('/js/presets.js'), { TEMPLATES } = await import('/js/templates.js');
    const changed = set => { const clean = sanitizeWork(set); return Object.keys(set).filter(k => JSON.stringify(clean[k]) !== JSON.stringify(set[k])); };
    const bad = [{ id: 'state', set: { ...state } }, ...PRESETS, ...TEMPLATES].flatMap(x => changed(x.set).map(k => x.id + '.' + k));
    return { keys: Object.keys(state).length, bad };`,
  r => r.keys > 40 && !r.bad.length);

  await run('La última imagen soltada es la que queda', `
    const decode = window.createImageBitmap;
    window.createImageBitmap = async (from, ...rest) => { if (from.name === 'lenta.png') await wait(1200); return decode.call(window, from, ...rest); };
    drop(await picture('lenta.png', 300, 300));
    await open(await picture('ultima.png', 300, 300));
    await wait(2500);
    window.createImageBitmap = decode;
    return window.__app.source.name;`,
  r => r === 'ultima.png');

  await run('Cambiar el suavizado mientras carga una imagen no las mezcla', `
    const c = new OffscreenCanvas(600, 200);
    c.getContext('2d').fillRect(50, 50, 500, 100);
    await open(new File([await c.convertToBlob({ type: 'image/png' })], 'ancha.png', { type: 'image/png' }));
    await wait(500);
    drop(await picture('redonda.png', 4000, 4000));
    await until(() => q('#stage').classList.contains('busy'));   // read, and now being traced
    const s = q('.slider[data-key=smooth] input');
    s.value = s.value === '3' ? '4' : '3';
    s.dispatchEvent(new Event('input'));
    await until(() => window.__app.source.name === 'redonda.png' && !q('#stage').classList.contains('busy'));
    await wait(1500);
    const { x, y } = window.__app.logo.userData.size;
    return { open: window.__app.source.name, ratio: +(x / y).toFixed(2) };`,
  r => r.open === 'redonda.png' && r.ratio === 1);

  await run('Una foto grande girada (EXIF) no se deforma', `
    const jpg = new Uint8Array(await (await picture('foto.jpg', 5000, 3000, 'image/jpeg')).arrayBuffer());
    const exif = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    const { decodeImage } = await import('/js/imaging.js');
    const { bitmap, width, height } = await decodeImage(new File([jpg.slice(0, 2), new Uint8Array(exif), jpg.slice(2)], 'foto.jpg', { type: 'image/jpeg' }));
    return { bitmap: [bitmap.width, bitmap.height], shown: [width, height] };`,
  r => r.shown.join() === '3000,5000' && Math.abs(r.bitmap[0] / r.bitmap[1] - 0.6) < 0.001);

  await run('STL de pie con muchos detalles', `
    const c = new OffscreenCanvas(2000, 2000), g = c.getContext('2d');
    g.beginPath();
    for (let i = 0; i < 1400; i++) { const r = i % 2 ? 940 : 700, a = i / 700 * Math.PI; g.lineTo(1000 + Math.cos(a) * r, 1000 + Math.sin(a) * r); }
    g.fill();
    await open(new File([await c.convertToBlob({ type: 'image/png' })], 'puas.png', { type: 'image/png' }));
    const { buildPrint } = await import('/js/print.js');
    const part = buildPrint(window.__app.logo, { widthMm: 100, base: 'none', margin: 3, baseThick: 2, orient: 'stand', minWall: 0.8 });
    return { checks: part.checks.length, vertices: window.__app.logo.children[0].geometry.attributes.position.count };`,
  r => r.checks > 0 && r.vertices > 150000);

  await run('El suelo queda por debajo de los keyframes', `
    const { keysTimeline } = await import('/js/keys.js');
    const low = points => keysTimeline({ ease: 'linear', loop: false, points }, 4).lowest({ x: 4, y: 1, z: 0.5 });
    return { still: low([{}, {}, {}]), turned: low([{}, { rz: 90 }, { rz: 180 }]), down: low([{}, { py: -2 }, {}]), hidden: low([{ py: -3, op: 0 }, { py: 0 }, {}]) < 3 };`,
  r => r.still === 0.5 && r.turned > 2 && r.down === 2.5 && r.hidden);

  await run('Nada cambia el trabajo durante una exportación', `
    await open(await picture('mio.png', 400, 400));
    material('gold'); await wait(600); material('ruby'); await wait(600);
    q('#format [data-v=mp4]').click();
    Object.assign(state, { mode: 'single', anim: 'rotate-y', seconds: 20 });
    q('#btn-export').click();
    await until(() => !q('#progress').hidden);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    drop(await picture('soltado.png', 300, 300));
    await wait(800);
    const during = { exporting: !q('#progress').hidden, open: window.__app.source.name, material: state.material, locked: q('.layout').inert };
    q('#btn-cancel').click();
    await until(() => q('#progress').hidden && !q('.layout').inert);
    return { ...during, unlocked: !q('.layout').inert };`,
  r => r.exporting && r.open === 'mio.png' && r.material === 'ruby' && r.locked && r.unlocked);

  // Exporting over an existing file: it is replaced only by a complete one.
  const target = path.join(dir, 'mismo-nombre.mp4');
  const write = (text, end) => exec(`
    const { openSink } = await import('/js/filesink.js');
    const sink = await openSink('mismo-nombre.mp4');
    sink.write(0, new TextEncoder().encode('${text}'));
    await sink.${end}();`);
  try {
    fs.writeFileSync(target, 'el de antes');
    await write('a medias', 'abort');
    const cancelled = fs.readFileSync(target, 'utf8');
    await write('nuevo', 'close');
    const closed = fs.readFileSync(target, 'utf8'), left = fs.readdirSync(dir).filter(f => f.endsWith('.part'));
    check('Cancelar no borra el archivo que se iba a reemplazar', cancelled === 'el de antes' && closed === 'nuevo' && !left.length, `${cancelled} → ${closed}`);
  } catch (e) {
    check('Cancelar no borra el archivo que se iba a reemplazar', false, e.message);
  }
}

/** On a machine with no GPU (GitHub's Intel Macs) the engine cannot start: check that the app
 *  runs, serves the engine, has its host bridge and the H.264 encoder, and that it is WebGL
 *  that failed — not that it rendered. */
async function runSmokeNoGpu({ window, engineError }) {
  const wc = window.webContents;
  const report = { platform: process.platform, arch: process.arch, electron: process.versions.electron, chrome: process.versions.chrome, noGpu: true, engineError, checks: [] };
  const check = (name, ok, detail = '') => { report.checks.push({ name, ok: !!ok, detail }); };
  const env = await wc.executeJavaScript(`(async () => {
    const out = { url: location.href, bridge: typeof window.imageto3dHost?.postMessage === 'function', webgl2: !!document.createElement('canvas').getContext('webgl2') };
    out.files = await Promise.all(['/index.html', '/js/app.js', '/js/host.js', '/fonts/fonts.css'].map(async f => { try { return (await fetch(f)).ok; } catch { return false; } }));
    const { FONTS, cssFont } = await import('/js/fonts.js');
    out.fonts = (await Promise.all(FONTS.map(f => document.fonts.load(cssFont(f, 100), 'Añ')))).filter(l => l.length).length + ' de ' + FONTS.length;
    try { out.h264 = (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, bitrate: 4e6, framerate: 30 })).supported; }
    catch (e) { out.h264 = 'error: ' + e.message; }
    return out;
  })()`, true);
  report.env = env;
  check('La app arranca y abre el motor', env.url === 'app://imageto3d/index.html', env.url);
  check('Archivos del motor servidos', env.files.every(Boolean), env.files.join(', '));
  check('Puente con el host', env.bridge);
  check('Fuentes del texto', /^(\d+) de \1$/.test(env.fonts), env.fonts);
  check('Codificador H.264', env.h264 === true, String(env.h264));
  check('Sin GPU: falla solo WebGL', !env.webgl2 && /WebGL context/i.test(engineError), engineError);
  report.ok = report.checks.every(c => c.ok);
  return report;
}

module.exports = { runSmoke, runSmokeNoGpu };
