import * as THREE from 'three';

const NOISE = `
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ return vnoise(p)*.5 + vnoise(p*2.03+5.)*.27 + vnoise(p*4.1+9.)*.15 + vnoise(p*8.3+1.)*.08; }`;
const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false };

/** Два конуса света фар в тумане. */
export function createBeams() {
  const L = 13, geo = new THREE.CylinderGeometry(.09, 2.1, L, 40, 1, true).translate(0, -L / 2, 0).rotateX(-Math.PI / 2);
  const material = new THREE.ShaderMaterial({
    ...additive, side: THREE.DoubleSide, uniforms: { time: { value: 0 }, power: { value: 0 } },
    vertexShader: `varying vec3 vN, vV, vP; varying float vA;
      void main(){ vP = position; vA = position.z / ${L.toFixed(1)}; vec4 mv = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float time, power; varying vec3 vN, vV, vP; varying float vA; ${NOISE}
      void main(){ float edge = pow(abs(dot(normalize(vN), normalize(vV))) + 1e-4, 2.2);
        float a = edge * pow(clamp(1. - vA, 0., 1.), 2.4) * smoothstep(0., .03, vA) * (.45 + fbm(vP.zy * .7 + vec2(-time * .25, vP.x)) * 1.1);
        gl_FragColor = vec4(vec3(.9, .95, 1.) * a * power * .16, 1.); }`,
  });
  const group = new THREE.Group();
  for (const x of [-1, 1]) { const m = new THREE.Mesh(geo, material); m.position.set(x * .64, .93, 2.25); m.rotation.set(.05, x * .03, 0); group.add(m); }
  return { group, update(t, k) { material.uniforms.time.value = t; material.uniforms.power.value = k; } };
}

/** Медленный туман: полотно всегда стоит за машиной относительно камеры. */
export function createFog() {
  const material = new THREE.ShaderMaterial({
    ...additive, uniforms: { time: { value: 0 }, shift: { value: 0 }, power: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float time, shift, power; varying vec2 vUv; ${NOISE}
      void main(){ vec2 p = vec2(vUv.x * 5. + shift, vUv.y * 2.2);
        float n = fbm(p + vec2(time * .05, fbm(p * .8 - time * .03) * 1.4));
        vec2 e = smoothstep(0., .4, vUv) * smoothstep(1., .45, vUv);
        gl_FragColor = vec4(vec3(.86, .92, 1.) * smoothstep(.38, .95, n) * e.x * e.y * power * .055, 1.); }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(26, 7), material);
  const dir = new THREE.Vector3();
  return {
    mesh,
    update(t, car, camera, k) {
      dir.copy(car).sub(camera.position).setY(0).normalize();
      mesh.position.copy(car).addScaledVector(dir, 5).setY(3);
      mesh.rotation.y = Math.atan2(-dir.x, -dir.z);
      material.uniforms.time.value = t; material.uniforms.shift.value = -mesh.rotation.y * 2; material.uniforms.power.value = k;
    },
  };
}

/** Мягкий ореол вокруг фары, виден только когда она светит в камеру. */
export function createFlare(color = 0xffffff, size = 1.5) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.12, 'rgba(255,255,255,.5)'); r.addColorStop(.4, 'rgba(255,255,255,.1)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color, ...additive }));
  f.scale.setScalar(size);
  return f;
}

/** Виньетка и едва заметное зерно. */
export const FinishShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; vec2 d = vUv - .5;
      c *= 1. - smoothstep(.12, .62, dot(d, d) * 1.5) * .75;
      float n = fract(sin(dot(gl_FragCoord.xy + time * 61.7, vec2(12.9898, 78.233))) * 43758.5453) - .5;
      gl_FragColor = vec4(c + n * .016, 1.); }`,
};
