import { toLinear, createProgram, uniforms, type GL } from './gl.ts'

/** Paints a twisted thread, which is a wide strip with its relief, its twist and its shadow. */
const VERTEX = `#version 300 es
layout(location=0) in vec4 aPoint;   // x, y, distance travelled, side
uniform vec2 uCanvas;
uniform vec2 uShift;
out vec2 vThread;
void main(){
  vThread = aPoint.zw;
  vec2 c = (aPoint.xy + uShift) / uCanvas * 2. - 1.;
  gl_Position = vec4(c.x, -c.y, 0., 1.);
}`

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vThread;
uniform float uThickness;
uniform float uWidth;       // how much wider the strip is than the thread
uniform bool uOnlyShadow;
uniform vec3 uColor;
uniform vec3 uShadow;
uniform float uTip;        // how far it is seen
out vec4 outColor;
void main(){
  float v = vThread.y * uWidth;
  // How far it is to the nearest tip, in half thicknesses.
  float toTip = min(vThread.x, uTip - vThread.x) / (uThickness * .5);
  if (toTip < 0.) discard;
  if (uOnlyShadow) {
    float a = smoothstep(uWidth, .35, abs(v)) * .42 * smoothstep(0., 1.5, toTip);
    outColor = vec4(uShadow * a, a);
    return;
  }
  // Where the thread passes over itself, the loop on top darkens the one below.
  float halo = smoothstep(1.9, .9, abs(v)) * .5 * smoothstep(.6, 2.4, toTip);
  float px = fwidth(v);
  // The tips are round.
  float edge = length(vec2(v, max(0., 1. - toTip)));
  float inside = 1. - smoothstep(1. - px, 1. + px, edge);
  float vv = clamp(v, -1., 1.);
  float height = sqrt(max(0., 1. - vv * vv));
  // Three twisted strands.
  float phase = vThread.x / uThickness * 1.15 + asin(vv) * .95;
  float strand = abs(fract(phase / 1.5708 / 1.35) - .5) * 2.;
  float groove = smoothstep(.0, .55, 1. - strand);
  float fibre = sin(phase * 21. + vv * 9.) * .5 + .5;
  float light = .60 + .40 * height - .16 * vv;
  light *= mix(.70, 1.04, groove) * mix(.955, 1.02, fibre);
  vec3 c = uColor * light;
  c = mix(c, c * vec3(.80, .86, 1.04), 1. - height);
  c = mix(12.92 * c, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c));
  float a = inside + (1. - inside) * halo;
  outColor = vec4(clamp(c, 0., 1.) * inside + uShadow * (1. - inside) * halo, a);
}`

const WIDTH = 2.2
/** How many pieces each stretch of the cord is split into, so that tight loops come out round. */
const SUBDIVISIONS = 3

export class ThreadPainter {
  private readonly gl: GL
  private readonly p: WebGLProgram
  private readonly u: Record<string, WebGLUniformLocation | null>
  private readonly vao: WebGLVertexArrayObject
  private readonly vbo: WebGLBuffer
  private data = new Float32Array(0)
  private fx = new Float32Array(0)
  private fy = new Float32Array(0)

  constructor(gl: GL) {
    this.gl = gl
    this.p = createProgram(gl, VERTEX, FRAGMENT)
    this.u = uniforms(gl, this.p)
    this.vao = gl.createVertexArray()!
    this.vbo = gl.createBuffer()!
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0)
    gl.bindVertexArray(null)
  }

  /** The same points with others in between, along the curve that goes through all of them (Catmull-Rom). */
  private refine(x: Float32Array, y: Float32Array, from: number, to: number): [Float32Array, Float32Array] {
    const n = (to - from - 1) * SUBDIVISIONS + 1
    if (this.fx.length < n) {
      this.fx = new Float32Array(n)
      this.fy = new Float32Array(n)
    }
    for (const [source, target] of [[x, this.fx], [y, this.fy]] as const) {
      for (let i = from; i < to - 1; i++) {
        const [p1, p2] = [source[i]!, source[i + 1]!]
        const p0 = i > from ? source[i - 1]! : 2 * p1 - p2
        const p3 = i + 2 < to ? source[i + 2]! : 2 * p2 - p1
        for (let k = 0; k < SUBDIVISIONS; k++) {
          const u = k / SUBDIVISIONS
          target[(i - from) * SUBDIVISIONS + k] = p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)))
        }
      }
      target[n - 1] = source[to - 1]!
    }
    return [this.fx, this.fy]
  }

  /**
   * Paints the points [from, to). `fraction` is how much of the way is seen, and that is how the thread gets
   * written little by little.
   */
  paint(
    x: Float32Array,
    y: Float32Array,
    [from, to]: readonly [number, number],
    thickness: number,
    view: { width: number; height: number },
    what: 'shadow' | 'thread',
    fraction = 1,
    color = '#EFF3F6',
  ): void {
    if (to - from < 2) return
    const n = (to - from - 1) * SUBDIVISIONS + 1
    ;[x, y] = this.refine(x, y, from, to)
    const { gl, u } = this
    if (this.data.length < n * 8) this.data = new Float32Array(n * 8)
    const d = this.data
    const halfWidth = (thickness / 2) * WIDTH
    let s = 0
    let nx = 0
    let ny = -1
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1)
      const b = Math.min(n - 1, i + 1)
      const tx = x[b]! - x[a]!
      const ty = y[b]! - y[a]!
      const l = Math.hypot(tx, ty)
      if (l > 1e-4) {
        nx = -ty / l
        ny = tx / l
      }
      if (i > 0) s += Math.hypot(x[i]! - x[i - 1]!, y[i]! - y[i - 1]!)
      d.set([x[i]! + nx * halfWidth, y[i]! + ny * halfWidth, s, 1, x[i]! - nx * halfWidth, y[i]! - ny * halfWidth, s, -1], i * 8)
    }
    gl.useProgram(this.p)
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo)
    gl.bufferData(gl.ARRAY_BUFFER, d.subarray(0, n * 8), gl.DYNAMIC_DRAW)
    gl.uniform2f(u['uCanvas']!, view.width, view.height)
    gl.uniform2f(u['uShift']!, ...((what === 'shadow' ? [thickness * 0.45, thickness * 0.75] : [0, 0]) as [number, number]))
    gl.uniform1f(u['uThickness']!, thickness)
    gl.uniform1f(u['uWidth']!, WIDTH)
    gl.uniform1i(u['uOnlyShadow']!, what === 'shadow' ? 1 : 0)
    gl.uniform3f(u['uColor']!, ...toLinear(color))
    gl.uniform3f(u['uShadow']!, 0.03, 0.05, 0.2)
    gl.uniform1f(u['uTip']!, s * Math.min(1, fraction))
    // Where the thread bends a lot the strip folds, and the shadow keeps the darkest value instead of adding to itself.
    if (what === 'shadow') gl.blendEquation(gl.MAX)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, n * 2)
    gl.blendEquation(gl.FUNC_ADD)
    gl.bindVertexArray(null)
  }
}
