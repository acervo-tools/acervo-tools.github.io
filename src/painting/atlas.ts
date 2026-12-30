import { createProgram, uniforms, type GL } from './gl.ts'

/**
 * Atlas of grains. Each cell is a grain modelled with distance functions and seen from a different angle. The
 * rays are traced only once, at the start, and what is stored is the normal instead of the colour. That way
 * each grain turns with the light always in the same place.
 *
 * In R and G goes the normal. In B goes the mark, with 0.5 as neutral, higher in the eye or the germ and
 * lower in the crease. In A goes the coverage. Everything is multiplied by A so that the smaller levels do
 * not bleed.
 */
export const VARIANTS = 8
export const ROWS = 6
/** Side of each cell, in pixels. */
export const CELL = 128
/** Half a cell, in units of the model. */
export const HALF_CELL = 1.5

const VERTEX = `#version 300 es
out vec2 v;
void main(){
  vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  v = p * 2. - 1.;
  gl_Position = vec4(v, 0., 1.);
}`

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 v;
uniform int uSpecies;
uniform mat3 uRotation;
uniform float uSeed;
uniform float uPixel;
out vec4 outColor;

float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float ellipsoid(vec3 p, vec3 r){ float a = length(p / r), b = length(p / (r * r)); return a * (a - 1.) / b; }
float join(float a, float b, float k){ float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float carve(float a, float b, float k){ return -join(-a, b, k); }

vec3 bend(vec3 p, float c){ p.y += c * p.x * p.x - c * .3; return p; }

float shape(vec3 p){
  float s = uSeed;
  if (uSpecies == 0) {                       // maize, a tooth that is wide at the crown and narrow at the tip
    float t = clamp((p.x + .86) / 1.6, 0., 1.);
    float width = mix(.27, .68, smoothstep(0., .78, t));
    float depth = mix(.24, .40, smoothstep(0., .55, t));
    vec3 q = abs(vec3((p.x + .02) / .86, p.y / width, p.z / depth));
    float f = pow(pow(q.x, 3.4) + pow(q.y, 2.9) + pow(q.z, 2.3), .36);
    float d = (f - 1.) * .30;
    d = carve(d, ellipsoid(p - vec3(1.0, 0., 0.), vec3(.24, .34, .16)), .22);
    d += .016 * (noise(p * 3.4 + s) - .5);
    return d * .8;
  }
  if (uSpecies == 1) {                       // pea, a ball with the odd soft dent
    float d = length(p) - .79;
    d += .05 * (noise(p * 1.9 + s * 3.) - .5) + .014 * (noise(p * 5. + s) - .5);
    return d * .9;
  }
  if (uSpecies == 2) {                       // bean, a curved capsule, fatter at one end, with its eye
    vec3 q = bend(p, .25);
    float r = .465 + .035 * q.x + .03 * q.x * q.x;
    float d = length(vec3(q.x - clamp(q.x, -.44, .44), q.y * .98, q.z * 1.08)) - r;
    d = carve(d, ellipsoid(q - vec3(.02, -.60, 0.), vec3(.34, .18, .30)), .18);
    return d * .8;
  }
  if (uSpecies == 3) {                       // chickpea, a ball with a beak, a groove and cheeks
    float d = ellipsoid(p + vec3(.06, 0., 0.), vec3(.78, .75, .76));
    d = join(d, ellipsoid(p - vec3(.72, .13, 0.), vec3(.27, .13, .15)), .42);
    float groove = exp(-p.z * p.z * 38.) * smoothstep(-.35, .35, p.y + .25 * p.x);
    d += .085 * groove;
    float waist = exp(-pow(p.x + .02 - .25 * p.y, 2.) * 16.) * smoothstep(.1, .7, abs(p.z));
    d += .03 * waist;
    d += .055 * (noise(p * 3.1 + s * 2.) - .5) + .018 * (noise(p * 8. + s) - .5);
    return d * .7;
  }
  if (uSpecies == 4) {                       // lentil, two caps that meet in a thin edge
    float d = -join(-(length(p - vec3(0., 0., -1.02)) - 1.36), -(length(p + vec3(0., 0., -1.02)) - 1.36), .07);
    d += .02 * (noise(p * 3. + s) - .5);
    return d * .85;
  }
  // black bean, oval and solid, with a small white eye
  vec3 q = bend(p, .13);
  float d = length(vec3(q.x - clamp(q.x, -.30, .30), q.y, q.z * 1.05)) - (.55 + .02 * q.x);
  d = carve(d, ellipsoid(q - vec3(0., -.66, 0.), vec3(.24, .13, .22)), .12);
  return d * .85;
}

float mark(vec3 p){
  float s = uSeed;
  if (uSpecies == 0) {
    float tip = smoothstep(-.60, -.80, p.x);
    vec2 g = (p.xy - vec2(-.16, 0.)) / vec2(.52, .27);
    float germ = smoothstep(1.05, .72, length(g)) * smoothstep(.05, .2, p.z);
    float crown = smoothstep(.45, .85, p.x) * .35;
    return .5 + .5 * max(max(tip, germ * .7), crown) - .1 * noise(p * 6. + s);
  }
  if (uSpecies == 1) return .5 + .16 * (noise(p * 2.6 + s) - .5) + .3 * smoothstep(.17, .1, length(p - vec3(.0, .78, .1)));
  if (uSpecies == 2) {
    vec3 q = bend(p, .25);
    float o = length(vec2((q.x - .02) / .17, q.z / .062));
    float below = step(q.y, -.1);
    return .5 + .5 * smoothstep(1., .75, o) * below - .4 * smoothstep(1.9, 1.05, o) * smoothstep(.8, 1.02, o) * below + .1 * (noise(p * 3. + s) - .5);
  }
  if (uSpecies == 3) {
    float groove = exp(-p.z * p.z * 30.) * smoothstep(-.35, .35, p.y + .25 * p.x);
    return .52 - .3 * groove + .22 * (noise(p * 4. + s * 2.) - .5) + .1 * (noise(p * 13. + s) - .5);
  }
  if (uSpecies == 4) {
    float speckle = smoothstep(.54, .82, noise(p * 8. + s * 5.) * .65 + noise(p * 17. + s) * .35);
    float rim = smoothstep(.70, .86, length(p.xy));
    return .5 - .42 * speckle + .22 * rim + .1 * (noise(p * 3. + s) - .5);
  }
  vec3 q = bend(p, .13);
  float o = length(vec2(q.x / .135, q.z / .055));
  return .5 + .5 * smoothstep(1., .72, o) * step(q.y, -.1);
}

void main(){
  vec2 uv = v * ${HALF_CELL.toFixed(2)};
  vec3 ray = uRotation * vec3(0., 0., -1.);
  vec3 origin = uRotation * vec3(uv, 1.7);
  float t = 0., closest = 1e9, tMin = 0.;
  for (int i = 0; i < 72; i++) {
    float d = shape(origin + ray * t);
    if (d < closest) { closest = d; tMin = t; }
    if (d < .0008 || t > 3.4) break;
    t += d;
  }
  // What the ray touches is solid. Only the edge is blurred.
  float alpha = closest < .0012 ? 1. : smoothstep(uPixel, 0., closest);
  if (alpha <= 0.) { outColor = vec4(0.); return; }
  vec3 p = origin + ray * tMin;
  vec2 e = vec2(1., -1.) * .004;
  vec3 n = normalize(e.xyy * shape(p + e.xyy) + e.yyx * shape(p + e.yyx) + e.yxy * shape(p + e.yxy) + e.xxx * shape(p + e.xxx));
  n = transpose(uRotation) * n;
  outColor = vec4(n.xy * .5 + .5, clamp(mark(p), 0., 1.), 1.) * alpha;
}`

type Matrix = [number, number, number, number, number, number, number, number, number]

/** Compound rotation (columns), first around x, then around y, then around z. */
function spin(ax: number, ay: number, az: number): Matrix {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(ax), Math.sin(ax), Math.cos(ay), Math.sin(ay), Math.cos(az), Math.sin(az)]
  return [
    cy * cz, cy * sz, -sy,
    sx * sy * cz - cx * sz, sx * sy * sz + cx * cz, sx * cy,
    cx * sy * cz + sx * sz, cx * sy * sz - sx * cz, cx * cy,
  ]
}

/** View of each variant. In the long ones the long axis always stays horizontal. */
function viewMatrix(species: number, k: number): Matrix {
  const g = k * 2.399963
  switch (species) {
    case 0:
      return spin([0.15, 0.5, -0.35, 3.0, 2.6, -0.1, 1.0, 3.5][k]!, [0.1, -0.25, 0.3, 0.15, -0.3, 0.35, 0.1, -0.1][k]!, 0)
    case 1:
      return spin(g, g * 1.7, 0)
    case 2:
      // Nearly always lying on its side, which is the silhouette that gives it away.
      return spin([0.0, 0.35, -0.4, 3.14, 2.75, -0.9, 3.6, 0.75][k]!, [0.05, 0.2, -0.2, 0.0, 0.15, 0.1, -0.15, -0.1][k]!, 0)
    case 3:
      return spin([0.3, -0.5, 1.0, 2.2, -1.2, 0.0, 2.8, 0.7][k]!, [0.2, -0.4, 0.5, 0.2, -0.3, 0.9, -0.2, -0.8][k]!, 0)
    case 4:
      return spin([0.12, 0.45, 0.8, -0.6, 1.1, -0.25, -0.95, 0.3][k]!, 0, 0)
    default:
      return spin([0.0, 0.6, -0.5, 3.14, 2.4, -1.1, 3.9, 1.0][k]!, [0.1, 0.15, -0.2, 0.0, 0.2, -0.1, 0.1, -0.15][k]!, 0)
  }
}

export function createAtlas(gl: GL, cell = CELL): WebGLTexture {
  const width = cell * VARIANTS
  const height = cell * ROWS
  const texture = gl.createTexture()!
  gl.bindTexture(gl.TEXTURE_2D, texture)
  const levels = Math.floor(Math.log2(cell)) - 1
  gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, width, height)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  const p = createProgram(gl, VERTEX, FRAGMENT)
  const u = uniforms(gl, p)
  const framebuffer = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  gl.useProgram(p)
  gl.disable(gl.BLEND)
  gl.uniform1f(u['uPixel']!, (2 * HALF_CELL) / cell)
  for (let f = 0; f < ROWS; f++) {
    gl.uniform1i(u['uSpecies']!, f)
    for (let k = 0; k < VARIANTS; k++) {
      gl.viewport(k * cell, f * cell, cell, cell)
      gl.uniformMatrix3fv(u['uRotation']!, false, viewMatrix(f, k))
      gl.uniform1f(u['uSeed']!, k * 1.37 + f)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.deleteFramebuffer(framebuffer)
  gl.deleteProgram(p)
  gl.deleteVertexArray(vao)
  return texture
}
