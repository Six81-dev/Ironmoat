// The intro's shaders. `uT` is seconds since the tap.

const NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
    return s;
  }
`;

const OUT = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

// Hot metal: red, orange, yellow, then white.
const HEAT = /* glsl */ `
  vec3 heatColor(float h) { return vec3(2.6 * pow(h, 1.4), 1.35 * pow(h, 3.2), 0.85 * pow(h, 7.0)); }
`;

export const letterShader = {
  vertexShader: /* glsl */ `
    attribute float face;
    uniform vec4 uMapBox; // left, bottom, width, height
    varying vec3 vPos;
    varying vec3 vNor;
    varying vec2 vMap;
    varying float vFace;
    varying float vDeep;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vPos = w.xyz;
      vNor = mat3(modelMatrix) * normal;
      vMap = (position.xy - uMapBox.xy) / uMapBox.zw;
      vMap.y = 1.0 - vMap.y;
      vFace = face;
      vDeep = -position.z;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uMap;
    uniform float uT;
    uniform float uFront;   // how far across this letter the heat has come (x)
    uniform float uHeat;    // the whole letter's heat
    uniform float uCool;    // 0 white hot .. 1 cold
    uniform float uGild;    // x of the edge of light that turns steel to gold
    varying vec3 vPos;
    varying vec3 vNor;
    varying vec2 vMap;
    varying float vFace;
    varying float vDeep;
    ${NOISE}
    ${HEAT}
    // A dark hall: cold light from above, a forge below, two tall windows.
    vec3 hall(vec3 r) {
      vec3 c = mix(vec3(0.05, 0.06, 0.09), vec3(0.75, 0.95, 1.35), smoothstep(0.0, 0.85, r.y));
      c += vec3(1.5, 0.6, 0.18) * smoothstep(0.05, 0.8, -r.y);
      c += vec3(1.5, 1.45, 1.35) * smoothstep(0.16, 0.05, abs(r.x + 0.45 - 0.2 * r.y));
      c += vec3(0.9, 1.0, 1.25) * smoothstep(0.1, 0.03, abs(r.x - 0.55 - 0.25 * r.y));
      return c;
    }
    void main() {
      vec4 m = texture2D(uMap, vMap);
      float edge = m.b * 0.8;               // units from the nearest edge
      vec3 n = normalize(vNor);
      if (vFace > 0.5) {
        vec2 lean = m.rg * 2.0 - 1.0;
        // Beaten metal: broad dents, and a fine grain.
        vec2 q = vPos.xy * 2.6;
        lean += 0.10 * vec2(vnoise(q) - vnoise(q + vec2(0.35, 0.0)), vnoise(q) - vnoise(q + vec2(0.0, 0.35)));
        lean += 0.012 * (vnoise(vPos.xy * vec2(6.0, 60.0)) - 0.5);
        n = normalize(vec3(lean * 0.95, 1.0));
      }
      vec3 v = normalize(cameraPosition - vPos);
      vec3 r = reflect(-v, n);
      float fres = pow(1.0 - max(0.0, dot(n, v)), 4.0);

      // What the metal is: raw iron, then tempered steel (straw, violet, blue
      // as real steel turns), then gold behind the edge of light.
      float grain = fbm(vPos.xy * 0.8 + 3.0);
      vec3 iron = vec3(0.11, 0.115, 0.13);
      float band = uCool * 1.5 - 0.45 + grain * 0.5 + 0.08 * vPos.y - edge * 0.25;
      vec3 temper = mix(vec3(0.75, 0.30, 0.07), vec3(0.36, 0.06, 0.52), smoothstep(0.2, 0.55, band));
      temper = mix(temper, vec3(0.05, 0.22, 0.80), smoothstep(0.6, 1.0, band));
      vec3 gold = mix(vec3(1.0, 0.24, 0.008), vec3(1.0, 0.36, 0.03), smoothstep(-2.6, 2.6, vPos.y));
      float gilt = smoothstep(0.25, -0.25, vPos.x + 0.45 * vPos.y - uGild);
      vec3 metal = mix(uCool > 0.0 ? temper : iron, gold, gilt);

      vec3 light = hall(r);
      // The ring of light sweeps the metal too.
      vec3 col = metal * light * (vFace > 0.5 ? 0.85 : 0.4) + metal * (0.16 + 0.12 * n.y);
      col += light * fres * 0.25;
      // The rim catches the light, as on the picture.
      if (vFace > 0.5) col += (metal * 1.4 + 0.1) * smoothstep(0.04, 0.0, edge) * (0.25 + 0.8 * gilt);
      else col *= 1.0 - 0.75 * smoothstep(0.0, 0.55, vDeep);

      // Heat comes in from the edges behind the fuse, and leaves the thin
      // parts first.
      float came = smoothstep(0.0, 1.1, uFront - vPos.x - edge * 1.6 + (grain - 0.5) * 0.7);
      float h = uHeat * came;
      h *= 1.0 - uCool * (1.05 + 0.6 * (1.0 - smoothstep(0.0, 0.4, edge)));
      h = clamp(h + (grain - 0.5) * 0.22 * step(0.01, h), 0.0, 1.0);
      if (vFace < 0.5) h *= 0.8;
      col = col * (1.0 - 0.8 * h) + heatColor(h);

      // The edge of light itself.
      float sweep = vPos.x + 0.45 * vPos.y - uGild;
      col += vec3(4.0, 3.0, 1.8) * exp(-sweep * sweep * 40.0) + vec3(1.1, 0.42, 0.08) * exp(-sweep * sweep * 3.0);
      gl_FragColor = vec4(col, 1.0);
      ${OUT}
    }
  `,
};

export const edgeShader = {
  vertexShader: /* glsl */ `
    attribute float across;
    attribute float reach;
    varying float vAcross;
    varying float vReach;
    varying vec3 vPos;
    void main() {
      vAcross = across;
      vReach = reach;
      vec4 w = modelMatrix * vec4(position, 1.0);
      vPos = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uT;
    uniform float uBurnt;   // how far round the fuse has got
    uniform float uEmber;   // the glow of the edges as a whole
    varying float vAcross;
    varying float vReach;
    varying vec3 vPos;
    void main() {
      float a = abs(vAcross);
      float line = exp(-a * a * 60.0);
      float soft = exp(-a * a * 7.0) * (1.0 - a);
      float gap = uBurnt - vReach;
      float lit = uBurnt > 0.0 ? smoothstep(-0.004, 0.004, gap) : 0.0;
      float head = lit * exp(-max(0.0, gap) * 22.0) * step(uBurnt, 0.999);
      vec3 c = (vec3(3.0, 1.0, 0.18) * line + vec3(0.9, 0.24, 0.03) * soft) * (uEmber * 0.35 + lit * uEmber);
      c += (vec3(7.0, 5.5, 3.6) * line + vec3(3.0, 1.3, 0.35) * soft) * head * 1.6;
      gl_FragColor = vec4(c, 1.0);
      ${OUT}
    }
  `,
};

// Stone for the wall, drawn once to a texture: height (r), cracks (g), burnt
// stains (b).
export const stoneShader = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vUv;
    ${NOISE}
    vec2 cell(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
      q += dot(q, q.yzx + 33.33);
      return fract((q.xx + q.yz) * q.zy);
    }
    float cracks(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      float a = 9.0, b = 9.0;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(x, y);
        float d = length(g + cell(i + g) - f);
        if (d < a) { b = a; a = d; } else if (d < b) b = d;
      }
      return b - a;
    }
    void main() {
      vec2 p = (vUv - 0.5) * vec2(40.0, 20.0);
      float h = fbm(p * 0.55) * 0.6 + fbm(p * 2.7 + 9.0) * 0.4;
      vec2 bend = vec2(fbm(p * 1.3 + 4.0), fbm(p * 1.3 + 31.0)) - 0.5;
      float c = cracks(p * 0.3 + bend * 0.75);
      float fine = cracks(p * 0.75 + bend * 0.9 + 7.0);
      float g = max(smoothstep(0.03, 0.0, c), 0.4 * smoothstep(0.03, 0.0, fine) * smoothstep(0.5, 0.62, fbm(p * 0.5 + 80.0)));
      float stain = smoothstep(0.42, 0.72, fbm(p * 0.35 + 50.0));
      gl_FragColor = vec4(h, g, stain, 1.0);
    }
  `,
};

export const wallShader = {
  vertexShader: /* glsl */ `
    varying vec3 vPos;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vPos = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uMap;
    uniform sampler2D uStone;
    uniform vec4 uMapBox;
    uniform float uFire;    // light thrown by the hot letters
    uniform float uGlow;    // the settled glow of the gold
    uniform float uLit;     // x the fire has come to
    uniform float uShock;   // seconds since the strike, below 0 before it
    varying vec3 vPos;
    void main() {
      vec2 suv = vPos.xy / vec2(40.0, 20.0) + 0.5;
      vec4 s = texture2D(uStone, suv);
      vec2 e = vec2(1.0 / 1024.0, 1.0 / 512.0);
      float hx = texture2D(uStone, suv + vec2(e.x, 0.0)).r - texture2D(uStone, suv - vec2(e.x, 0.0)).r;
      float hy = texture2D(uStone, suv + vec2(0.0, e.y)).r - texture2D(uStone, suv - vec2(0.0, e.y)).r;
      vec3 n = normalize(vec3(-hx * 7.0, -hy * 7.0, 1.0));
      vec2 muv = (vPos.xy - uMapBox.xy) / uMapBox.zw;
      vec2 in1 = step(vec2(0.0), muv) * step(muv, vec2(1.0));
      float around = texture2D(uMap, vec2(muv.x, 1.0 - muv.y)).a * in1.x * in1.y;

      vec3 stone = mix(vec3(0.20, 0.20, 0.21), vec3(0.34, 0.33, 0.32), s.r) * (1.0 - 0.75 * s.g) * (1.0 - 0.45 * s.b);
      stone *= 1.0 - 0.55 * smoothstep(0.15, 0.6, around); // scorched close in
      float r = length(vPos.xy * vec2(0.62, 1.0));
      float pool = exp(-r * r * 0.028);
      // A cold light rakes the wall from above.
      vec3 col = stone * vec3(0.20, 0.27, 0.42) * max(0.0, dot(n, normalize(vec3(-0.45, 0.8, 0.5)))) * (0.35 + 0.65 * pool);
      float come = smoothstep(1.8, -1.2, vPos.x - uLit);
      float bump = 0.55 + 0.9 * max(0.0, dot(n, normalize(vec3(-vPos.xy * 0.12, 0.7))));
      col += stone * vec3(3.4, 1.15, 0.24) * uFire * come * (around * 2.3 + around * around * 3.0) * bump;
      col += stone * vec3(2.2, 0.95, 0.28) * uGlow * around * 1.7 * bump;

      if (uShock > 0.0) {
        // A ring of light runs out over the stone and fills the cracks.
        float R = 15.0 * (1.0 - exp(-uShock * 2.6));
        float ring = exp(-pow((r - R) * 1.5, 2.0)) * exp(-uShock * 3.2);
        col += stone * vec3(6.0, 2.3, 0.6) * ring;
        float reached = smoothstep(R + 0.3, R - 1.2, r);
        float hot = exp(-uShock * 1.15) * exp(-r * 0.17) * reached;
        col += (vec3(5.0, 1.5, 0.25) * hot * hot + vec3(1.6, 0.25, 0.02) * hot) * s.g * 1.6;
      }
      gl_FragColor = vec4(col, 1.0);
      ${OUT}
    }
  `,
};

// Sparks and embers. Each is a streak from where it is to where it was a
// moment ago, worked out from how it was thrown.
export const sparkShader = {
  vertexShader: /* glsl */ `
    attribute vec3 from;
    attribute vec3 thrown;
    attribute vec4 life;    // born, lives for, size, drag
    attribute float fall;
    uniform float uT;
    uniform float uAspect;
    uniform float uPixel;   // one pixel, in clip units
    varying vec2 vAt;
    varying float vAge;
    vec3 where(float t) {
      float k = (1.0 - exp(-life.w * t)) / life.w;
      return from + thrown * k + vec3(0.0, -fall * t * t, 0.0);
    }
    void main() {
      float t = uT - life.x;
      vAge = t / life.y;
      vAt = position.xy;
      if (t < 0.0 || vAge > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      vec4 a = projectionMatrix * viewMatrix * vec4(where(t), 1.0);
      vec4 b = projectionMatrix * viewMatrix * vec4(where(max(0.0, t - 0.028)), 1.0);
      if (a.w < 0.3 || b.w < 0.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      vec2 asp = vec2(uAspect, 1.0);
      vec2 pa = a.xy / a.w * asp, pb = b.xy / b.w * asp;
      vec2 d = pa - pb;
      float len = length(d);
      d = len > 1e-5 ? d / len : vec2(1.0, 0.0);
      float w = max(life.z / a.w, uPixel * 1.4);
      vec2 p = mix(pb - d * w, pa + d * w, position.x * 0.5 + 0.5) + vec2(-d.y, d.x) * w * position.y;
      gl_Position = vec4(p / asp * a.w, a.z, a.w);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vAt;
    varying float vAge;
    void main() {
      float s = exp(-vAt.y * vAt.y * 5.0) * smoothstep(-1.0, 0.6, vAt.x) * smoothstep(1.0, 0.75, vAt.x);
      float left = 1.0 - vAge;
      vec3 c = mix(vec3(2.2, 0.35, 0.03), vec3(6.0, 3.6, 1.6), left * left);
      gl_FragColor = vec4(c * s * smoothstep(0.0, 0.35, left), 1.0);
      ${OUT}
    }
  `,
};

// A flare facing the camera: a core, a long streak, and four thin points.
export const flareShader = {
  vertexShader: /* glsl */ `
    uniform vec3 uAt;
    uniform vec2 uSize;
    varying vec2 vAt;
    void main() {
      vAt = position.xy;
      vec4 p = viewMatrix * vec4(uAt, 1.0);
      p.xy += position.xy * uSize;
      gl_Position = projectionMatrix * p;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uPower;
    uniform float uStar;
    uniform float uHaze;
    uniform vec3 uColor;
    varying vec2 vAt;
    void main() {
      float r = length(vAt);
      float fade = smoothstep(1.0, 0.2, r);
      float glow = exp(-r * r * 9.0) * uHaze + exp(-r * r * 300.0) * 2.0;
      float streak = exp(-vAt.y * vAt.y * 1400.0) * exp(-abs(vAt.x) * 2.6);
      float up = exp(-vAt.x * vAt.x * 1400.0) * exp(-abs(vAt.y) * 4.0) * uStar;
      gl_FragColor = vec4(uColor * (glow + 1.6 * streak + 1.6 * up) * fade * uPower, 1.0);
      ${OUT}
    }
  `,
};
