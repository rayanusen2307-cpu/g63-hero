import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

/** Мокрый асфальт: зеркальный рендер сцены, размытый по карте шероховатости (лужи 0.05, сухое 0.6). */
export function createGround([map, normalMap, roughnessMap], renderer) {
  const SIZE = 160;
  map.colorSpace = THREE.SRGBColorSpace;
  for (const t of [map, normalMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(SIZE / 2.4, SIZE / 2.4);
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  }
  const mesh = new Reflector(new THREE.PlaneGeometry(SIZE, SIZE), { textureWidth: 512, textureHeight: 512, multisample: 0, clipBias: .001 });
  const rt = mesh.getRenderTarget();
  rt.texture.generateMipmaps = true;
  rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
  const uniforms = {
    tMirror: { value: rt.texture },
    mirrorMatrix: mesh.material.uniforms.textureMatrix,
    carZ: { value: 0 },
    tail: { value: 0 },
  };
  mesh.material.dispose();
  const material = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, normalScale: new THREE.Vector2(.8, .8), metalness: 0 });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 mirrorMatrix; varying vec4 vMirror; varying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMirror = mirrorMatrix * vec4(position, 1.0); vGround = (modelMatrix * vec4(position, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tMirror; uniform float carZ, tail; varying vec4 vMirror; varying vec2 vGround;
        float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
          return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p){ return vnoise(p)*.55 + vnoise(p*2.1+7.)*.28 + vnoise(p*4.7+3.)*.17; }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float puddle = smoothstep(.44, .62, fbm(vGround * vec2(.42, .3) + 11.));
        roughnessFactor = mix(clamp(roughnessFactor, .38, .6), .05, puddle);
        diffuseColor.rgb *= mix(.55, .2, puddle);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, puddle * .96));`)
      .replace('#include <opaque_fragment>', `
        vec2 q = abs(vGround - vec2(0., carZ)) - vec2(.75, 2.05);
        float body = length(max(q, 0.)) + min(max(q.x, q.y), 0.);
        outgoingLight = outgoingLight / (1. + outgoingLight * 4.) * mix(.04, 1., smoothstep(-.35, 1., body)); // точечный блик в луже не должен уходить в тысячи

        // красный отсвет фонарей на дороге
        vec2 r = vGround - vec2(0., carZ - 3.1);
        outgoingLight += vec3(1., .035, .015) * diffuseColor.rgb * tail * 7. * exp(-dot(r * vec2(.75, .55), r * vec2(.75, .55))) * smoothstep(1.2, -.6, r.y);

        vec2 muv = vMirror.xy / vMirror.w;
        vec3 bump = normal - nonPerturbedNormal;
        muv += bump.xy * vec2(.05, .09) * (1. - puddle * .5);
        float spread = roughnessFactor * .3, lod = roughnessFactor * 5.;
        float jitter = h21(gl_FragCoord.xy) - .5;
        vec3 mirror = vec3(0.); float total = 0.;
        for (int i = 0; i < 12; i++) {
          float o = (float(i) + .5 + jitter) / 6. - 1.;
          float w = exp(-2.6 * o * o);
          mirror += min(textureLod(tMirror, muv + vec2(0., o * spread), lod).rgb, vec3(14.)) * w; total += w;
        }
        float cosV = saturate(dot(nonPerturbedNormal, normalize(vViewPosition)));
        float fresnel = .04 + .96 * pow(1. - cosV, 5.);
        outgoingLight += mirror / total * fresnel * mix(.6, 1., puddle);
        #include <opaque_fragment>`);
  };
  mesh.material = material;
  mesh.rotation.x = -Math.PI / 2;
  return {
    mesh,
    update(z, tail) { uniforms.carZ.value = z; uniforms.tail.value = tail; },
    resize(w, h) { rt.setSize(w, h); },
  };
}
