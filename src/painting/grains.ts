import { SPECIES } from '../grain/species.ts'
import type { Lighting } from '../grain/lighting.ts'
import type { World } from '../grain/world.ts'
import { CELL, ROWS, HALF_CELL, VARIANTS } from './atlas.ts'
import { toLinear, createProgram, uniforms, type GL } from './gl.ts'

/**
 * Paints the grains with instances. The light always comes from the top left, even if the grain turns. Each
 * one has its shadow underneath. Going through them from back to front, the shadow of each grain falls on the
 * ones behind it and the pile gains volume.
 */
const PER_GRAIN = 10

const VERTEX = `#version 300 es
layout(location=0) in vec4 aPlace;   // x, y, radius, angle
layout(location=1) in vec4 aTraits;  // z, species, variant, light
layout(location=2) in vec2 aLayer;    // 0 in front, 1 behind, from 2 to 3 in the air, and how buried it is
uniform vec2 uCanvas;
uniform vec2 uOrigin;
uniform float uOnlyLayer;
uniform float uDpr;
uniform bool uBacking;
uniform float uUnit[${ROWS}];
uniform float uCell;
out vec2 vLocal;
out vec2 vCell;
flat out vec4 vTraits;
flat out vec2 vRotation;
flat out float vScale;
flat out float vRaised;
flat out float vBuried;
flat out float vLevel;
void main(){
  int e = int(aTraits.y + .5);
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  float raised = max(0., aLayer.x - 2.);
  bool hidden = aPlace.z <= 0. || (uOnlyLayer >= 0. && abs((aLayer.x > 1.5 ? 0. : aLayer.x) - uOnlyLayer) > .5) || (uBacking && aLayer.y <= .01);
  float scale = aPlace.z * 1.05 / uUnit[e] * (1. + .16 * raised);
  // The square is not rotated, and both the grain and its shadow fit inside.
  vLocal = q * ${HALF_CELL.toFixed(2)} * (1. + .25 * raised);
  vec2 p = aPlace.xy + vLocal * scale;
  vRotation = vec2(cos(aPlace.w), sin(aPlace.w));
  vCell = vec2(aTraits.z, float(e));
  vTraits = aTraits;
  vScale = scale;
  vRaised = raised;
  vBuried = aLayer.y;
  vLevel = max(0., log2(uCell / (${(HALF_CELL * 2).toFixed(2)} * scale * uDpr)));
  vec2 c = (p - uOrigin) / uCanvas * 2. - 1.;
  gl_Position = hidden ? vec4(2., 2., 0., 1.) : vec4(c.x, -c.y, 0., 1.);
}`

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vLocal;
in vec2 vCell;
flat in vec4 vTraits;
flat in vec2 vRotation;
flat in float vScale;
flat in float vRaised;
flat in float vBuried;
flat in float vLevel;
uniform bool uBacking;
uniform sampler2D uAtlas;
uniform vec3 uColor[${ROWS}];
uniform vec3 uLight[${ROWS}];
uniform vec3 uDark[${ROWS}];
uniform vec3 uGloss[${ROWS}];     // strength, polish, variation
uniform vec3 uShadowTint;
uniform float uShadowStrength;
out vec4 outColor;

float hash(float n){ return fract(sin(n) * 43758.5453); }

vec4 read(vec2 local, float level){
  // From screen space to grain space (undoes the rotation).
  vec2 g = vec2(vRotation.x * local.x + vRotation.y * local.y, -vRotation.y * local.x + vRotation.x * local.y);
  vec2 uv = g / ${(HALF_CELL * 2).toFixed(2)} + .5;
  if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) return vec4(0.);
  vec2 size = vec2(${VARIANTS}., ${ROWS}.);
  vec2 a = (vCell + clamp(uv, .02, .98)) / size;
  return textureLod(uAtlas, a, level);
}

void main(){
  int e = int(vTraits.y + .5);
  if (uBacking) {
    // What is right at the back is shadow, so that the background cannot be seen between grains.
    float a = smoothstep(1.42, 1.0, length(vLocal)) * vBuried;
    outColor = vec4(vec3(.105, .075, .085) * a, a);
    return;
  }
  vec4 m = read(vLocal, vLevel);
  // The shadow is the silhouette itself, blurred and shifted away from the light.
  float reach = 1. + 2.2 * vRaised;
  float s = max(read(vLocal - vec2(.10, .16) * reach, 3.2).a * .85, read(vLocal - vec2(.18, .30) * reach, 3.8).a * .55);
  vec2 border = abs(vLocal) / (${HALF_CELL.toFixed(2)} * (1. + .25 * vRaised));
  s *= smoothstep(1., .72, max(border.x, border.y));
  float shadow = s * uShadowStrength * mix(1., .6, vRaised);

  if (m.a < .004) {
    outColor = vec4(uShadowTint * shadow, shadow);
    return;
  }
  vec2 nx = (m.rg / m.a) * 2. - 1.;
  float mark = m.b / m.a;
  vec3 n = vec3(nx.x * vRotation.x - nx.y * vRotation.y, nx.x * vRotation.y + nx.y * vRotation.x, 0.);
  n.z = sqrt(max(0., 1. - dot(n.xy, n.xy)));

  float id = vTraits.x * 917.3 + vTraits.z * 13.7;
  float u1 = hash(id), u2 = hash(id + 3.1);

  vec3 base = uColor[e];
  base = mix(base, uDark[e], clamp((.5 - mark) * 2., 0., 1.));
  // Hue and lightness change from grain to grain, as in a real sack.
  float variation = uGloss[e].z;
  base = mix(base, uDark[e], .42 * variation * u1 * u1);
  if (e != 2 && e != 5) base = mix(base, uLight[e], .22 * variation * u2 * u2);
  base *= 1. + (hash(id + 7.7) - .5) * .34 * variation;
  base = mix(base, uLight[e], clamp((mark - .5) * 2., 0., 1.) * .92);

  const vec3 L = vec3(-.424, -.640, .641);
  float nl = dot(n, L);
  float diffuse = pow(clamp(nl * .56 + .44, 0., 1.), 1.7);
  float sky = .5 - .5 * n.y;
  vec3 light = vec3(1.05, 1.0, .94) * diffuse * 1.34
           + mix(vec3(.12, .10, .09), vec3(.24, .27, .33), sky) * .80;

  float polish = uGloss[e].y, strength = uGloss[e].x;
  // The reflection is a window at the top left and a faint one at the bottom right.
  vec3 r = vec3(2. * n.z * n.xy, 2. * n.z * n.z - 1.);
  vec2 q = r.xy / (1. + max(r.z, -.6));
  float edge = mix(.30, .055, polish);
  vec2 d = abs(q - vec2(-.30, -.44)) - vec2(.13, .10) * mix(1.3, 1., polish);
  float window = 1. - smoothstep(-edge, edge, max(d.x, d.y));
  float bounce = smoothstep(.75, .0, length(q - vec2(.42, .60))) * .10;
  float rim = pow(1. - n.z, 3.) * .24 * smoothstep(.06, .34, n.z);
  vec3 gloss = vec3(1., .99, .96) * (window * strength * .82 + bounce * strength) + vec3(.62, .70, .84) * rim * (.35 + strength * .65) * sky;

  // What is at the back or buried gets less light, and the rim darkens.
  float depth = mix(.50, 1., smoothstep(0., .62, vTraits.x)) * vTraits.w;
  depth = mix(depth, 1.05, vRaised);
  float rimShade = mix(.62, 1., smoothstep(.0, .55, n.z));

  vec3 color = base * light * depth * rimShade + gloss * mix(.55, 1., depth);
  // The slightly translucent grains glow along the edge of the light.
  color += base * base * uLight[e] * .16 * smoothstep(.1, -.5, nl) * depth * (e < 2 ? 1. : 0.);
  color = color / (1. + color * .12) * 1.06;
  color = mix(12.92 * color, 1.055 * pow(max(color, 0.), vec3(1. / 2.4)) - .055, step(.0031308, color));
  float outside = (1. - m.a) * shadow;
  outColor = vec4(clamp(color, 0., 1.) * m.a + uShadowTint * outside, m.a + outside);
}`

export class GrainPainter {
  private readonly gl: GL
  private readonly atlas: WebGLTexture
  private readonly p: WebGLProgram
  private readonly u: Record<string, WebGLUniformLocation | null>
  private readonly vao: WebGLVertexArrayObject
  private readonly vbo: WebGLBuffer
  private data = new Float32Array(0)
  private instances = 0

  constructor(gl: GL, atlas: WebGLTexture) {
    this.gl = gl
    this.atlas = atlas
    this.p = createProgram(gl, VERTEX, FRAGMENT)
    this.u = uniforms(gl, this.p)
    this.vao = gl.createVertexArray()!
    this.vbo = gl.createBuffer()!
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo)
    const stride = PER_GRAIN * 4
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, stride, 0)
    gl.vertexAttribDivisor(0, 1)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 16)
    gl.vertexAttribDivisor(1, 1)
    gl.enableVertexAttribArray(2)
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 32)
    gl.vertexAttribDivisor(2, 1)
    gl.bindVertexArray(null)

    gl.useProgram(this.p)
    gl.uniform1i(this.u['uAtlas']!, 0)
    gl.uniform1f(this.u['uCell']!, CELL)
    gl.uniform1fv(this.u['uUnit']!, SPECIES.map((s) => s.unit))
    gl.uniform3fv(this.u['uColor']!, SPECIES.flatMap((s) => toLinear(s.color)))
    gl.uniform3fv(this.u['uLight']!, SPECIES.flatMap((s) => toLinear(s.light)))
    gl.uniform3fv(this.u['uDark']!, SPECIES.flatMap((s) => toLinear(s.dark)))
    gl.uniform3fv(this.u['uGloss']!, SPECIES.flatMap((s) => [s.gloss, s.polish, s.variation]))
  }

  /**
   * Copies the state of the world to the card. Once per frame. The raised ones (in the hand or in flight,
   * with their height from 0 to 1) are painted on top of everything.
   */
  load(world: World, lighting: Pick<Lighting, 'light' | 'buried'> | null, raised?: ReadonlyMap<number, number>): void {
    const { gl } = this
    const n = world.limit
    if (this.data.length < n * PER_GRAIN) this.data = new Float32Array(world.capacity * PER_GRAIN)
    const d = this.data
    let k = 0
    for (let i = 0; i < n; i++) {
      if (!world.alive[i] || world.layer[i] === 4 || raised?.has(i)) continue
      k = this.write(d, k, world, i, lighting, world.behind(i) ? 1 : 0)
    }
    if (raised) for (const [i, height] of raised) k = this.write(d, k, world, i, null, 2 + height)
    this.instances = k / PER_GRAIN
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo)
    gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, k), gl.DYNAMIC_DRAW)
  }

  private write(d: Float32Array, k: number, world: World, i: number, h: Pick<Lighting, 'light' | 'buried'> | null, layer: number): number {
    d[k] = world.x[i]!
    d[k + 1] = world.y[i]!
    d[k + 2] = world.r[i]!
    d[k + 3] = world.angle[i]!
    d[k + 4] = world.z[i]!
    d[k + 5] = world.species[i]!
    d[k + 6] = world.variant[i]!
    d[k + 7] = h ? 0.55 + 0.6 * h.light[i]! : 1
    d[k + 8] = layer
    d[k + 9] = h ? h.buried[i]! : 0
    return k + PER_GRAIN
  }

  paint(options: {
    x: number
    y: number
    width: number
    height: number
    dpr: number
    /** With -1, all the layers. */
    layer?: number
    tint?: readonly [number, number, number]
    strength?: number
  }): void {
    if (this.instances === 0) return
    const { gl, u } = this
    gl.useProgram(this.p)
    gl.bindVertexArray(this.vao)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.atlas)
    gl.uniform2f(u['uCanvas']!, options.width, options.height)
    gl.uniform2f(u['uOrigin']!, options.x, options.y)
    gl.uniform1f(u['uOnlyLayer']!, options.layer ?? -1)
    const t = options.tint ?? [0.055, 0.07, 0.2]
    gl.uniform3f(u['uShadowTint']!, t[0], t[1], t[2])
    gl.uniform1f(u['uShadowStrength']!, options.strength ?? 0.62)
    gl.uniform1f(u['uDpr']!, options.dpr)
    gl.uniform1i(u['uBacking']!, 1)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.instances)
    gl.uniform1i(u['uBacking']!, 0)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.instances)
    gl.bindVertexArray(null)
  }
}
