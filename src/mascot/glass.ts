export const MAX_IMPULSES = 6;

export const GLSL_NOISE = /* glsl */ `
float h31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

export const GLSL_VERT = /* glsl */ `
uniform float uTime;
uniform float uLiquid;
uniform vec4 uImp[${MAX_IMPULSES}];
uniform float uImpAmp[${MAX_IMPULSES}];
varying vec3 vObjN;

float dewDisp(vec3 n) {
  float d = 0.0;
  // slow liquid wobble
  d += uLiquid * (0.016 * sin(3.0 * n.x + uTime * 2.1) * sin(2.0 * n.y + uTime * 1.7)
                + 0.009 * sin(5.0 * n.z - uTime * 2.6 + n.y * 3.0)
                + 0.01 * (vnoise(n * 2.5 + uTime * 0.6) - 0.5));
  // ripples travelling out from each impulse
  for (int i = 0; i < ${MAX_IMPULSES}; i++) {
    float a = uImpAmp[i];
    if (a < 0.0001) continue;
    float age = uImp[i].w;
    float ang = acos(clamp(dot(n, uImp[i].xyz), -1.0, 1.0));
    float front = (1.0 - smoothstep(age * 3.2 - 0.5, age * 3.2 + 0.25, ang));
    d += a * sin(ang * 7.0 - age * 18.0) * exp(-age * 2.2) * front * 0.07;
    d -= a * exp(-age * 9.0) * exp(-ang * ang * 5.0) * 0.16;
  }
  return d;
}

vec3 dewSurface(vec3 n, out vec3 p) {
  p = n * (1.0 + dewDisp(n));
  vec3 t = normalize(cross(n, abs(n.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 b = cross(n, t);
  float e = 0.015;
  vec3 n1 = normalize(n + t * e), n2 = normalize(n + b * e);
  vec3 p1 = n1 * (1.0 + dewDisp(n1));
  vec3 p2 = n2 * (1.0 + dewDisp(n2));
  return normalize(cross(p1 - p, p2 - p));
}
`;

export const GLSL_FRAG = /* glsl */ `
uniform float uFrost;
uniform vec3 uFrostDir;
uniform vec3 uRim;
varying vec3 vObjN;

float dewFrostMask(vec3 n) {
  float s = dot(n, uFrostDir) + (vnoise(n * 5.0) - 0.5) * 0.7 + (vnoise(n * 17.0) - 0.5) * 0.25;
  float th = 1.6 - uFrost * 3.4;
  return smoothstep(th - 0.08, th + 0.08, s);
}
`;
