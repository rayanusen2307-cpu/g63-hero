import * as THREE from 'three';
import gsap from 'gsap';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { createGround } from './ground.js';
import { createBeams, createFog, createFlare, FinishShader } from './air.js';
import { poseAt, toPosition, END } from './path.js';

const BASE = import.meta.env.BASE_URL;
const BG = 0x050505;
const AIR = 1; // слой тумана и ореолов: в отражении он не нужен
const WHEEL_R = .43;
const STOP = 4, BRAKE_FROM = 1, START_Z = -30;

const PAINT = { color: 0x060607, metalness: .35, roughness: .32, clearcoat: 1, clearcoatRoughness: .06 };
const MATERIALS = {
  g_paint: PAINT,
  g_gloss: { color: 0x040404, roughness: .22, clearcoat: 1, clearcoatRoughness: .1 },
  g_rim: { color: 0x060606, metalness: .5, roughness: .28, clearcoat: 1, clearcoatRoughness: .1 },
  g_chrome: { color: 0x55585c, metalness: 1, roughness: .2 },
  g_trim: { color: 0x0a0a0a, metalness: .6, roughness: .35 },
  g_plastic: { color: 0x020202, roughness: .65, specularIntensity: .4 },
  g_tire: { color: 0x070707, roughness: .8 },
  g_window: { color: 0x020304, roughness: .02, transparent: true, opacity: .66, depthWrite: false },
  g_cabin: { color: 0x121213, roughness: .55 },
  g_cabin_trim: { color: 0x5a5c60, metalness: .9, roughness: .3 },
  g_glass: { color: 0x020203, roughness: .04, clearcoat: 1, clearcoatRoughness: .02 },
  g_lens: { color: 0xffffff, roughness: .03, transparent: true, opacity: .12, depthWrite: false },
  g_tail_glass: { color: 0x3a0402, roughness: .06, transparent: true, opacity: .45, depthWrite: false },
  g_led: { color: 0x111111, emissive: 0xf4f8ff },
  g_reflector: { color: 0x888888, metalness: .9, roughness: .2, emissive: 0xf4f8ff },
  g_tail_light: { color: 0x180100, roughness: .3, emissive: 0xff0803 } /* с учётом ACES на экране это #ff2a1a */,
  g_brake_a: { color: 0xe6c200, roughness: .4, clearcoat: 1, emissive: 0xe6c200 },
  g_brake_b: { color: 0x141414, metalness: .8, roughness: .5 },
  g_brake_c: { color: 0x6a6a6e, metalness: 1, roughness: .35 },
  g_under: { color: 0x010101, roughness: 1, specularIntensity: 0 },
  g_plate: { color: 0x0a0a0a, roughness: .5 },
};

/** Студия, которую видно только в отражениях на кузове: HDRI + узкий софтбокс над крышей + холодный контровой. */
function studioEnvironment(renderer, hdr) {
  const s = new THREE.Scene();
  const add = (geo, color, k, pos, rotY = 0) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...pos); m.rotation.y = rotY; s.add(m); return m;
  };
  const c = document.createElement('canvas'); c.width = 1; c.height = 128;
  const g = c.getContext('2d'), ramp = g.createLinearGradient(0, 0, 0, 128);
  ramp.addColorStop(0, '#000'); ramp.addColorStop(.12, '#fff'); ramp.addColorStop(.45, '#666'); ramp.addColorStop(.8, '#000');
  g.fillStyle = ramp; g.fillRect(0, 0, 1, 128);
  const gradient = new THREE.CanvasTexture(c); gradient.colorSpace = THREE.SRGBColorSpace;
  // тёплые тона студии убираем: картинка почти чёрно-белая
  const px = hdr.image.data;
  for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = px[i] * .3 + px[i + 1] * .6 + px[i + 2] * .1;
  hdr.needsUpdate = true;
  const dome = add(new THREE.SphereGeometry(50, 48, 24), 0xffffff, .2, [0, 0, 0]);
  dome.material.map = hdr;
  add(new THREE.BoxGeometry(1.1, .05, 12), 0xffffff, 9, [0, 6, 0]);
  add(new THREE.BoxGeometry(.05, 5, 1.6), 0xc4d6ff, 7, [8, 3.4, -8], Math.PI / 4);
  for (const x of [-12, 12]) { // длинные тусклые полосы: на них читаются плоские борта
    add(new THREE.BoxGeometry(.05, .5, 16), 0xe8eeff, 2.2, [x, 3.6, 0]);
    add(new THREE.PlaneGeometry(26, 3), 0xe8eeff, .3, [x, 1.05, 0], Math.PI / 2).material.map = gradient;
  }
  for (const z of [-13, 13]) add(new THREE.BoxGeometry(9, .45, .05), 0xffffff, .9, [0, 4.4, z]);
  // под машиной не студия, а тёмная дорога
  const road = add(new THREE.CircleGeometry(48, 48), 0xffffff, .012, [0, -1.1, 0]); road.rotation.x = -Math.PI / 2;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(s, 0, .1, 100, { size: 512 });
  pmrem.dispose();
  gradient.dispose();
  s.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  return rt.texture;
}

export async function start({ canvas, progress, still, shot, onSkip }) {
  const mobile = matchMedia('(max-width: 767px)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  let ratio = Math.min(devicePixelRatio, mobile ? 1.5 : 2);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.FogExp2(BG, .028);
  const camera = new THREE.PerspectiveCamera(24, 1, .1, 200);
  camera.layers.enable(AIR);

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: mobile ? 2 : 4 }));
  const finish = new ShaderPass(FinishShader);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), .32, .55, 2.6));
  composer.addPass(new OutputPass());
  composer.addPass(finish);

  // --- загрузка: асфальт первым, чтобы тёмная сцена была видна сразу
  const tex = new THREE.TextureLoader();
  const ground = createGround(await Promise.all(['diff', 'nor_gl', 'rough'].map(n => tex.loadAsync(`${BASE}textures/asphalt/${n}.webp`))), renderer);
  scene.add(ground.mesh);

  // --- всё, чем управляет таймлайн
  const s = { t: 0, head: 0, tail: 0, env: 0, top: .4 };
  const car = new THREE.Group(), sprung = new THREE.Group();
  car.add(sprung); scene.add(car);
  const wheels = [], envMats = [];
  let mats = {};

  const top = new THREE.SpotLight(0xeef3ff, 0, 30, .62, 1, 2);
  top.castShadow = true; top.shadow.mapSize.setScalar(mobile ? 1024 : 2048); top.shadow.bias = -.0004; top.shadow.normalBias = .02;
  top.shadow.camera.near = 5; top.shadow.camera.far = 10;
  top.position.set(0, 9, 0); scene.add(top, top.target);
  const rim = new THREE.SpotLight(0xdfe8ff, 0, 60, .5, 1, 2); // контровой: всегда напротив камеры, проявляет мокрый асфальт
  rim.target = car; scene.add(rim);

  const heads = [-1, 1].map(x => {
    const l = new THREE.SpotLight(0xf4f8ff, 0, 45, .34, .9, 2);
    l.position.set(x * .64, .93, 2.25); l.target.position.set(x * .9, -.35, 11);
    sprung.add(l, l.target); return l;
  });
  const beams = createBeams(), fog = createFog();
  const flares = [-1, 1].map(x => { const f = createFlare(); f.position.set(x * .64, .93, 2.32); sprung.add(f); return f; });
  const glows = [-1, 1].map(x => { const f = createFlare(0xff0803, .95); f.position.set(x * .72, .8, -2.2); sprung.add(f); return f; });
  sprung.add(beams.group); scene.add(fog.mesh);
  [beams.group, fog.mesh, ...flares, ...glows].forEach(o => o.traverse(c => c.layers.set(AIR)));

  // --- камера
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  let snap = null, snapMix = 1, portrait = false;
  const pose = () => {
    let p = poseAt(s.t);
    if (snap) { const end = poseAt(END); p = snap.map((v, i) => v + (end[i] - v) * snapMix); }
    return p;
  };
  // вращение: рука двигает цель, камера плавно её догоняет, на отпускании цель улетает по инерции
  const orbit = { yaw: 0, lift: 0, midYaw: 0, midLift: 0, toYaw: 0, toLift: 0, vx: 0, id: null, x: 0, y: 0, at: 0 };
  const UP = new THREE.Vector3(0, 1, 0), aim = new THREE.Vector3();
  function follow(dt) {
    const k = still ? 1 : 1 - Math.exp(-13 * dt); // две ступени: скорость тоже нарастает плавно
    orbit.midYaw += (orbit.toYaw - orbit.midYaw) * k; orbit.yaw += (orbit.midYaw - orbit.yaw) * k;
    orbit.midLift += (orbit.toLift - orbit.midLift) * k; orbit.lift += (orbit.midLift - orbit.lift) * k;
  }
  const viewDir = new THREE.Vector3(), nose = new THREE.Vector3();
  function placeCamera(idle) {
    const p = pose();
    p[0] += Math.sin(idle * .42) * 1.3 + pointer.sx * .7;
    p[2] += pointer.sy * .05 + orbit.lift;
    p[1] = Math.sqrt(Math.max(p[1] ** 2 - orbit.lift ** 2, 25)); // дистанция до машины не меняется
    if (portrait) { p[1] = Math.max(p[1] * 1.25, 14.5); p[3] *= .2; p[5] *= s.t < STOP ? 1 : .2; }
    camera.position.set(...toPosition(p));
    camera.position.applyAxisAngle(UP, orbit.yaw);
    camera.lookAt(aim.set(p[3], p[4], p[5]).applyAxisAngle(UP, orbit.yaw));
  }

  function apply(time, dt) {
    // путь машины: равнозамедленное движение, колёса катятся без проскальзывания
    const k = THREE.MathUtils.clamp((s.t - BRAKE_FROM) / (STOP - BRAKE_FROM), 0, 1);
    car.position.z = START_Z * (1 - k) ** 2;
    for (const w of wheels) w.rotation.x = car.position.z / WHEEL_R;
    const after = Math.max(s.t - STOP, 0);
    sprung.rotation.x = .014 * (s.t < STOP ? THREE.MathUtils.smoothstep(s.t, BRAKE_FROM, 3) : Math.exp(-3.2 * after) * Math.cos(7.5 * after));

    pointer.sx += (pointer.x - pointer.sx) * Math.min(dt * 2, 1);
    pointer.sy += (pointer.y - pointer.sy) * Math.min(dt * 2, 1);
    placeCamera(Math.max(time, 0));

    if (mats.g_led) {
      mats.g_reflector.emissiveIntensity = s.head * 9;
      mats.g_tail_light.emissiveIntensity = s.tail * 1.5;
      mats.g_brake_a.emissiveIntensity = s.top * .22;
    }
    for (const m of envMats) m.envMapIntensity = s.env * (m === mats.g_window ? .3 : m === mats.g_glass ? .5 : 1);
    heads.forEach(l => (l.intensity = s.head * 700));
    top.intensity = s.top * 90; top.target.position.copy(car.position); top.position.z = car.position.z;

    viewDir.copy(camera.position).sub(car.position).setY(0).normalize();
    rim.position.copy(car.position).addScaledVector(viewDir, -13).setY(4.2); rim.intensity = s.top * (portrait ? 10 : 170); // на телефоне на асфальте лежит заголовок
    const facing = Math.max(viewDir.dot(nose.set(0, 0, 1)), 0);
    // дневные огни: загораются, когда после интро машину поворачивают носом к себе
    if (mats.g_led) mats.g_led.emissiveIntensity = Math.max(s.head * 14, s.t > 12 ? facing * 5 : 0);
    flares.forEach(f => (f.material.opacity = s.head * facing ** 6 * .5));
    const behind = Math.max(-viewDir.z, 0);
    glows.forEach(f => (f.material.opacity = s.tail * behind ** 2 * .4));
    beams.update(time, s.head * (1 - .6 * facing ** 4));
    fog.update(time, car.position, camera, .35 + s.top * .65);
    ground.update(car.position.z, s.tail);
    finish.uniforms.time.value = time % 10;
  }

  function resize() {
    const w = innerWidth, h = innerHeight, aspect = w / h;
    portrait = w < 768 && aspect < 1;
    // горизонтальный угол держим как у объектива 50 мм, на телефоне шире
    camera.aspect = aspect;
    camera.fov = portrait ? 42 : Math.min(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(12)) * Math.max(16 / 9 / aspect, 1)) * 180 / Math.PI, 50);
    if (portrait) camera.setViewOffset(w, h, 0, h * .2, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio); renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio); composer.setSize(w, h);
    const q = ratio * (mobile ? .5 : .75);
    ground.resize(Math.round(w * q), Math.round(h * q));
  }
  resize();

  // --- цикл: стоит на паузе в скрытой вкладке, сам снижает разрешение на слабой видеокарте
  let last = 0, clock = 0, idle = 0, slow = 0, tl = null, playing = false;
  function frame(now) {
    const real = (now - last) / 1000, dt = Math.min(real, .05); last = now;
    // таймлайн шагает вместе с рендером: у двух отдельных таймеров кадры расходятся и видны рывки
    if (playing) tl.time(Math.min(tl.time() + dt, END));
    if (!still) { clock += dt; if (s.t >= END && snapMix >= 1 && orbit.id === null) idle += dt; }
    follow(dt);
    apply(clock, dt); placeCamera(idle);
    composer.render();
    slow = slow * .95 + (real > .021 ? 1 : 0) * .05;
    if (slow > .8 && ratio > .8 && (clock > 2 || still)) { ratio = Math.max(ratio * .8, .8); slow = 0; resize(); }
  }
  const renderOnce = () => { apply(3, 0); placeCamera(0); composer.render(); };
  const live = shot === null;
  const run = () => {
    const on = live && !document.hidden;
    last = performance.now();
    renderer.setAnimationLoop(on ? frame : null);
  };
  if (live) { run(); document.addEventListener('visibilitychange', run); } else renderOnce();
  addEventListener('resize', () => { resize(); if (!live) renderOnce(); });

  // --- модель и свет
  let glbPart = 0;
  const [gltf, hdr, ao] = await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(BASE + 'models/g63.glb', e => { if (e.total) progress((glbPart = e.loaded / e.total) * .9); }),
    new HDRLoader().setDataType(THREE.FloatType).loadAsync(BASE + 'hdri/studio.hdr'),
    tex.loadAsync(BASE + 'models/ao.webp'),
  ]);
  hdr.mapping = THREE.UVMapping;
  ao.flipY = false; ao.channel = 1; ao.anisotropy = 4;
  const env = studioEnvironment(renderer, hdr); hdr.dispose();

  mats = {};
  for (const node of [...gltf.scene.children]) {
    (/body|glass|cabin/.test(node.name) ? sprung : car).add(node);
    if (node.name.startsWith('wheel')) wheels.push(node);
    node.traverse(o => {
      if (!o.isMesh) return;
      const name = o.material.name;
      o.castShadow = node.name !== 'glass' && node.name !== 'cabin'; o.receiveShadow = true;
      if (MATERIALS[name]) {
        if (!mats[name]) {
          const m = mats[name] = new THREE.MeshPhysicalMaterial({ ...MATERIALS[name], name, side: /paint|tail|led|reflector|lens/.test(name) ? THREE.DoubleSide : THREE.FrontSide });
          // блики от точечных ламп на лаке ниже порога блума: светятся только фары и фонари
          if (!MATERIALS[name].emissive) m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = min(outgoingLight, vec3(1.6));\n#include <opaque_fragment>'); };
        }
        o.material = mats[name];
      } else { // логотипы и сетка: свои текстуры
        o.material.alphaTest = .4; o.material.transparent = false; o.material.metalness = .8; o.material.roughness = .35; mats[name] = o.material;
      }
      if (node.name === 'body') { mats[name].aoMap = ao; mats[name].aoMapIntensity = 1; }
    });
  }
  for (const m of Object.values(mats)) if (m !== mats.g_under) { m.envMap = env; envMats.push(m); }
  await renderer.compileAsync(scene, camera);
  // прогрев: текстуры и шейдеры уходят на видеокарту до старта интро; заодно меряем запас на сглаживание
  const gl = renderer.getContext(), px = new Uint8Array(4);
  const bench = () => { const t = performance.now(); apply(0, 0); composer.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
  bench(); bench();
  if (!mobile && ratio < 1.5 && Math.max(bench(), bench()) < 6) { ratio = 1.5; resize(); bench(); }
  progress(1);

  // --- таймлайн: 15 секунд, один раз
  tl = gsap.timeline({ paused: true })
    .to(s, { t: END, duration: END, ease: 'none' }, 0)
    .call(() => document.documentElement.classList.add('ready-to-rotate'), null, 14)
    .to(s, { head: 1, duration: .7, ease: 'power2.out' }, 1)
    .to(s, { env: .3, duration: 1, ease: 'sine.in' }, 1)
    .to(s, { env: 1.9, top: 1, duration: 2.4, ease: 'sine.inOut' }, 1.9)
    .to(s, { tail: 1, duration: .3 }, 1.2)
    .to(s, { head: 1.25, duration: .8, ease: 'sine.inOut' }, 6.6)
    .to(s, { head: .55, duration: .8, ease: 'sine.inOut' }, 8)
    .to(s, { head: 0, duration: 1.4, ease: 'sine.inOut' }, 11.6);

  if (!live) {
    orbit.yaw = (new URLSearchParams(location.search).get('yaw') ?? 0) * Math.PI / 180;
    tl.time(shot >= 15 ? END : shot); renderOnce(); return;
  }
  if (still) tl.time(END); else playing = true;
  run();

  const events = ['pointerdown', 'wheel', 'touchmove', 'keydown'];
  const skip = e => {
    if (e.type === 'keydown' && e.key !== 'Escape') return;
    events.forEach(n => removeEventListener(n, skip));
    onSkip();
    if (s.t >= END) return;
    snap = poseAt(s.t); snapMix = 0; playing = false;
    gsap.to(tl, { time: END, duration: .6, ease: 'power2.inOut', onUpdate() { snapMix = this.ratio; } });
  };
  events.forEach(n => addEventListener(n, skip, { passive: true }));

  // --- вращение мышью, пальцем и стрелками
  addEventListener('pointerdown', e => {
    if (e.button || !e.isPrimary || e.target.closest('a, button, #menu')) return;
    Object.assign(orbit, { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, vx: 0 });
    document.documentElement.classList.add('dragging');
  });
  addEventListener('pointermove', e => {
    if (e.pointerId !== orbit.id) return;
    const dx = -(e.clientX - orbit.x) * (mobile ? .009 : .0055), dt = Math.max(e.timeStamp - orbit.at, 1);
    orbit.toYaw += dx;
    orbit.toLift = THREE.MathUtils.clamp(orbit.toLift + (e.clientY - orbit.y) * .008, -.35, 3.2);
    orbit.vx = orbit.vx * .6 + dx / dt * .4;
    Object.assign(orbit, { x: e.clientX, y: e.clientY, at: e.timeStamp });
    document.documentElement.classList.add('rotated');
  });
  const release = e => {
    if (e.pointerId !== orbit.id) return;
    if (!still && e.timeStamp - orbit.at < 80) orbit.toYaw += THREE.MathUtils.clamp(orbit.vx * 380, -2.2, 2.2);
    orbit.id = null;
    document.documentElement.classList.remove('dragging');
  };
  addEventListener('pointerup', release); addEventListener('pointercancel', release);
  addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') orbit.toYaw -= .4; else if (e.key === 'ArrowRight') orbit.toYaw += .4;
  });
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !still) { pointer.x = e.clientX / innerWidth * 2 - 1; pointer.y = e.clientY / innerHeight * 2 - 1; } });
}
