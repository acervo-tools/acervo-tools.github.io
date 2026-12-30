import { createProgram, uniforms, type GL } from './gl.ts'

/**
 * The porcelain tray and bowls, seen from above. They do not move, so they are painted once per size. They
 * are a relief, with its lip, its wall and its bottom, and on top of it the same light the grain has.
 */
const VERTEX = `#version 300 es
void main(){
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.;
  gl_Position = vec4(q, 0., 1.);
}`

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uCanvas;
uniform float uDpr;
uniform int uSamples;
uniform vec4 uTray;      // centre, half width, half height
uniform float uCorner;
uniform float uRim;
uniform vec3 uBowl[2];    // centre, radius
out vec4 outColor;

const float PI = 3.14159265;
const vec3 L = vec3(-.424, -.640, .641);
const vec3 LS = vec3(-.36, -.545, 1.);   // the shadow, a little shorter than the light, like the one of the grain

float hash(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec3 p){
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float dome(float x){ return sqrt(max(0., 1. - x * x)); }

/* How far it is to the outer edge, positive inside. */
float insideTray(vec2 p){
  vec2 q = abs(p - uTray.xy) - uTray.zw + uCorner;
  return uCorner - length(max(q, 0.)) - min(max(q.x, q.y), 0.);
}
vec3 nearestBowl(vec2 p){ return distance(p, uBowl[0].xy) < distance(p, uBowl[1].xy) ? uBowl[0] : uBowl[1]; }

/* A thin round lip, and a wall that flattens out little by little down to the bottom. */
float trayHeight(float d){
  if (d <= 0.) return 0.;
  float c = uRim, H = c * .95, e = c * .2;
  if (d < e) return H + e * .9 * (dome(d / e - 1.) - 1.);
  float k = clamp((d - e) / (c * 1.45), 0., 1.);
  return mix(H, c * .12, k * k * k * (k * (6. * k - 15.) + 10.));
}
float bowlHeight(float u, float R){
  if (u >= 1.) return 0.;
  float t = .05, H = R * .36, bottom = R * .05;
  if (u > 1. - t) return H + R * t * .42 * dome((u - 1. + t * .5) / (t * .5));
  return bottom + (H - bottom) * pow(u / (1. - t), 2.5);
}
float height(vec2 p){
  vec3 c = nearestBowl(p);
  return max(trayHeight(insideTray(p)), bowlHeight(distance(p, c.xy) / c.z, c.z));
}

/* How much sun reaches it. It walks towards the light in case something is in the way. */
float sunAt(vec2 p, float z){
  float s = 1., top = uBowl[0].z * .42;
  float t = 1.2;
  for (int i = 0; i < 30; i++) {
    float zr = z + LS.z * t;
    if (zr > top) break;
    s = min(s, .5 + (zr - height(p + LS.xy * t)) / (t * .42 + 1.5));
    if (s <= 0.) return 0.;
    t *= 1.16; t += .35;
  }
  s = clamp(s, 0., 1.);
  return s * s * (3. - 2. * s);
}
/* How much sky it sees. The bowls take no light away from the tray, because they are outside it. */
float openness(vec2 p, float z, float scale, bool alone){
  float o = 0.;
  for (int i = 0; i < 10; i++) {
    float a = (float(i) + .5) * .6283185;
    vec2 u = vec2(cos(a), sin(a));
    float m = 0.;
    for (int k = 1; k <= 3; k++) {
      float d = scale * (k == 1 ? .09 : k == 2 ? .26 : .62);
      m = max(m, ((alone ? trayHeight(insideTray(p + u * d)) : height(p + u * d)) - z) / d);
    }
    o += m / sqrt(1. + m * m);
  }
  return 1. - o * .1;
}

/* The room, bright at the top and with the window on the left. */
vec3 room(vec3 r){
  vec2 q = r.xy / (1. + max(r.z, -.6));
  float sky = smoothstep(.75, -.75, q.y * .8 + q.x * .5);
  vec3 c = mix(vec3(.25, .265, .30), vec3(.80, .825, .865), sky);
  c += vec3(1.25, 1.2, 1.12) * smoothstep(.52, .0, length((q - vec2(-.30, -.44)) * vec2(1., 1.15)));
  c += vec3(.22, .23, .26) * smoothstep(.34, .0, length(q - vec2(.42, .55)));
  return c * mix(.45, 1., smoothstep(-.2, .5, r.z));
}

/* The shadow on the page, which is three copies of the silhouette, each one further off and softer. */
float silhouette(vec2 p){
  float clear = 1.;
  float H = uRim * 1.15;
  for (int i = 0; i < 3; i++) {
    float k = .30 + .45 * float(i), b = H * (.35 + .75 * float(i));
    clear *= 1. - .17 * smoothstep(-b, b, insideTray(p + LS.xy * H * k));
  }
  clear *= 1. - .26 * exp(min(0., insideTray(p)) / (H * .30));
  for (int j = 0; j < 2; j++) {
    vec3 c = uBowl[j];
    float R = c.z, A = R * .36;
    for (int i = 0; i < 3; i++) {
      float k = .22 + .38 * float(i), b = A * (.16 + .42 * float(i));
      clear *= 1. - .19 * smoothstep(-b, b, R * .985 - distance(p + LS.xy * A * k, c.xy));
    }
    clear *= 1. - .24 * exp(min(0., R - distance(p, c.xy)) / (R * .05));
  }
  return 1. - clear;
}

/* What is reflected in the glaze, which is the same window as on the grain, with a net curtain. */
float windowGlow(vec2 q){
  vec2 d = q - vec2(-.31, -.45);
  d = vec2(d.x * .92 - d.y * .39, d.x * .39 + d.y * .92);
  vec2 k = abs(d) - vec2(.10, .055);
  float away = length(max(k, 0.)) + min(max(k.x, k.y), 0.) - .075;
  return (1. - smoothstep(-.045, .040, away)) * (.72 + .28 * smoothstep(.12, -.12, d.y)) + .16 * smoothstep(.34, .0, away);
}

vec4 pointColor(vec2 p){
  bool onTray = insideTray(p) > 0.;
  vec3 c = nearestBowl(p);
  if (!onTray && distance(p, c.xy) >= c.z) {
    // On the page only the shadow is left.
    float a = silhouette(p);
    return vec4(vec3(.055, .07, .20) * a, a);
  }
  float e = .55, z = height(p);
  vec3 n = normalize(vec3(height(p - vec2(e, 0.)) - height(p + vec2(e, 0.)), height(p - vec2(0., e)) - height(p + vec2(0., e)), 2. * e));
  float sun = sunAt(p, z + .4);
  float ao = openness(p, z, onTray ? uRim * 4. : c.z * .8, onTray);
  // The light and the eye are not at infinity, so it changes a little from one side to the other.
  vec2 away = (p - mix(uTray.xy, uBowl[0].xy, .3)) / (uTray.z * 2.);

  // Thrown by hand. The glaze is never completely flat, and each piece has its own way.
  float piece = onTray ? 0. : c.x < uTray.x ? 1. : 2.;
  vec2 o = vec2(noise(vec3(p * .021, 2. + piece)) - .5, noise(vec3(p * .021, 7. + piece)) - .5);
  vec3 m = normalize(n + vec3(o * .035, 0.));
  // Some light gets into the clay, so the shadows never close up completely.
  float diffuse = pow(clamp(dot(m, L) * .50 + .50, 0., 1.), 1.45) * mix(.52, 1., sun);
  float sky = .5 - .5 * m.y;
  vec3 light = vec3(1.04, 1.0, .955) * diffuse * 1.02 + mix(vec3(.17, .16, .155), vec3(.27, .295, .345), sky) * .95;
  light *= mix(.50, 1., ao) * (1. - dot(away, vec2(.08, .12)));
  // Down in the hollow the glaze gathers and turns colder.
  vec3 glaze = mix(vec3(.70, .765, .80), vec3(.90, .89, .865), smoothstep(.55, 1., ao));

  vec3 r = normalize(vec3(2. * m.z * m.xy + away * .30, 2. * m.z * m.z - 1.));
  vec2 q = r.xy / (1. + max(r.z, -.6));
  float grazing = .045 + .60 * pow(1. - m.z, 4.);
  vec3 color = glaze * light * (1. - grazing * .5) + room(r) * grazing * mix(.4, 1., ao);
  color += vec3(1., .99, .97) * windowGlow(q) * .50 * mix(.35, 1., sun);
  color += vec3(.80, .88, 1.) * smoothstep(.30, .0, length(q - vec2(.44, .58))) * .10;
  color = color / (1. + color * .12) * 1.06;
  color = mix(12.92 * color, 1.055 * pow(max(color, 0.), vec3(1. / 2.4)) - .055, step(.0031308, color));
  return vec4(clamp(color, 0., 1.), 1.);
}

void main(){
  vec2 p = vec2(gl_FragCoord.x, uCanvas.y * uDpr - gl_FragCoord.y);
  vec4 sum = vec4(0.);
  for (int i = 0; i < uSamples; i++) for (int j = 0; j < uSamples; j++)
    sum += pointColor((p + (vec2(i, j) + .5) / float(uSamples) - .5) / uDpr);
  outColor = sum / float(uSamples * uSamples);
}`

/** The colour of the shadow a grain casts on the porcelain. */
export const SHADOW = [0.075, 0.075, 0.12] as const

interface Measures {
  width: number
  height: number
  dpr: number
  tray: { x: number; y: number; width: number; height: number; corner: number; rim: number }
  bowls: ReadonlyArray<{ x: number; y: number; width: number }>
}

export class PorcelainPainter {
  private readonly gl: GL
  private readonly p: WebGLProgram
  private readonly u: Record<string, WebGLUniformLocation | null>
  private readonly vao: WebGLVertexArrayObject

  constructor(gl: GL) {
    this.gl = gl
    this.p = createProgram(gl, VERTEX, FRAGMENT)
    this.u = uniforms(gl, this.p)
    this.vao = gl.createVertexArray()!
  }

  paint(m: Measures): void {
    const { gl, u } = this
    const b = m.tray
    gl.useProgram(this.p)
    gl.bindVertexArray(this.vao)
    gl.uniform2f(u['uCanvas']!, m.width, m.height)
    gl.uniform1f(u['uDpr']!, m.dpr)
    gl.uniform1i(u['uSamples']!, m.dpr >= 1.5 ? 2 : 3)
    gl.uniform4f(u['uTray']!, b.x + b.width / 2, b.y + b.height / 2, b.width / 2, b.height / 2)
    gl.uniform1f(u['uCorner']!, b.corner)
    gl.uniform1f(u['uRim']!, b.rim)
    gl.uniform3fv(u['uBowl']!, m.bowls.flatMap((c) => [c.x + c.width / 2, c.y + c.width / 2, c.width / 2]))
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 3)
    gl.bindVertexArray(null)
  }
}
