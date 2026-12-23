import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

// Final grade after tone mapping: saturation, a per-era tint and a soft
// vignette.
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    saturation: { value: 1 },
    tint: { value: new THREE.Vector3(1, 1, 1) },
    vignette: { value: 0.32 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float saturation;
    uniform vec3 tint;
    uniform float vignette;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, saturation) * tint;
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - vignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      gl_FragColor = c;
    }
  `,
};

// Depth of field for films: what is nearer or farther than `focus` softens.
// Runs right after the scene is drawn, on the scene's own depth. A spiral of
// taps, each counted only if it is itself out of focus enough to reach here,
// so a sharp subject doesn't smear over the background.
const FocusShader = {
  uniforms: {
    tDiffuse: { value: null },
    tDepth: { value: null },
    near: { value: 0.1 },
    far: { value: 1000 },
    focus: { value: 10 },
    amount: { value: 0 },
    aspect: { value: 1 },
  },
  vertexShader: GradeShader.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform float near;
    uniform float far;
    uniform float focus;
    uniform float amount;
    uniform float aspect;
    varying vec2 vUv;
    const int TAPS = 28;
    const float MAX_R = 0.0028; // of the screen height: a hint, not a haze
    float distAt(vec2 uv) {
      float z = texture2D(tDepth, uv).r;
      return near * far / (far - z * (far - near));
    }
    float blurAt(vec2 uv) {
      float d = distAt(uv);
      // Sharp for a band around the subject, then opening up either way.
      float c = d > focus ? (d - focus * 1.35) / (d * 0.9) : (focus * 0.7 - d) / (focus * 0.6);
      return clamp(c, 0.0, 1.0) * amount;
    }
    void main() {
      float here = blurAt(vUv);
      vec3 sum = texture2D(tDiffuse, vUv).rgb;
      float n = 1.0;
      for (int i = 1; i < TAPS; i++) {
        float r = sqrt(float(i) / float(TAPS));
        float a = float(i) * 2.39996;
        vec2 uv = vUv + vec2(cos(a) / aspect, sin(a)) * r * MAX_R;
        float w = smoothstep(r - 0.15, r + 0.05, min(blurAt(uv), max(here, blurAt(uv) * 0.6)));
        // Cap highlights so a spark doesn't turn into a bright disc.
        sum += min(texture2D(tDiffuse, uv).rgb, vec3(6.0)) * w;
        n += w;
      }
      gl_FragColor = vec4(sum / n, 1.0);
    }
  `,
};

// Post-processing chain: scene (MSAA, half float) -> bloom -> tone map and
// sRGB output -> grade. Returns null where quality turns post off.
export function makePost(renderer, scene, camera, q) {
  if (!q.post) return null;
  const size = renderer.getSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: q.msaa });
  target.depthTexture = new THREE.DepthTexture(size.x, size.y);
  target.resolveDepthBuffer = false; // only films read the depth
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const focus = new ShaderPass(FocusShader);
  focus.enabled = false;
  const drawFocus = focus.render;
  focus.render = function (r, writeBuffer, readBuffer, ...rest) {
    const u = this.uniforms;
    u.tDepth.value = readBuffer.depthTexture;
    u.near.value = camera.near;
    u.far.value = camera.far;
    u.aspect.value = camera.aspect;
    drawFocus.call(this, r, writeBuffer, readBuffer, ...rest);
  };
  composer.addPass(focus);
  let bloom = null;
  if (q.bloom) {
    bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.45, 0.4, 1.6);
    composer.addPass(bloom);
  }
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  return {
    composer,
    bloom,
    grade,
    setSize(w, h) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
    },
    // Films blur what is out of focus; `amount` 0 turns it off.
    setFocus(distance, amount) {
      focus.enabled = amount > 0;
      focus.uniforms.focus.value = distance;
      focus.uniforms.amount.value = amount;
      for (const t of [composer.renderTarget1, composer.renderTarget2]) t.resolveDepthBuffer = focus.enabled;
    },
    setEra(L) {
      grade.uniforms.saturation.value = L.sat;
      grade.uniforms.tint.value.set(...L.tint);
    },
    render(dt) {
      composer.render(dt);
    },
  };
}
