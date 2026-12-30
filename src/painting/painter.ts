import { createAtlas } from './atlas.ts'
import { PorcelainPainter } from './porcelain.ts'
import { type GL } from './gl.ts'
import { GrainPainter } from './grains.ts'
import { ThreadPainter } from './thread.ts'

/**
 * A single WebGL context for the whole page, off screen. Each scene is painted here and copied to its own
 * canvas, which lives in the flow of the document. When scrolling, the browser moves it together with the
 * text and there is no jitter between the two.
 */
export class Painter {
  readonly gl: GL
  grains!: GrainPainter
  thread!: ThreadPainter
  private porcelainPainter: PorcelainPainter | null = null
  private readonly canvas: HTMLCanvasElement
  private width = 0
  private height = 0

  static create(): Painter | null {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    })
    if (!gl) return null
    try {
      return new Painter(canvas, gl)
    } catch (error) {
      console.warn('This browser cannot draw the grain.', error)
      return null
    }
  }

  private constructor(canvas: HTMLCanvasElement, gl: GL) {
    this.canvas = canvas
    this.gl = gl
    // Without this, the browser never restores the lost context.
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault())
    this.setUp()
  }

  /** Everything that lives in the graphics card. If it is lost, it has to be made again. */
  private setUp(): void {
    const { gl } = this
    this.grains = new GrainPainter(gl, createAtlas(gl))
    this.thread = new ThreadPainter(gl)
    this.porcelainPainter = null
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.clearColor(0, 0, 0, 0)
  }

  /** Only one section uses it, so it is set up when needed. */
  get porcelain(): PorcelainPainter {
    return (this.porcelainPainter ??= new PorcelainPainter(this.gl))
  }

  get lost(): boolean {
    return this.gl.isContextLost()
  }

  /** Tells when the card is lost. From then on nothing can be painted. */
  onLost(notice: () => void): void {
    this.canvas.addEventListener('webglcontextlost', notice)
  }

  /** Tells when the card comes back, for example when the computer wakes up. */
  onRestored(notice: () => void): void {
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.setUp()
      notice()
    })
  }

  /** Prepares a frame of `width` × `height` real pixels. */
  begin(width: number, height: number): void {
    const { gl, canvas } = this
    if (canvas.width < width || canvas.height < height) {
      canvas.width = Math.max(canvas.width, width)
      canvas.height = Math.max(canvas.height, height)
    }
    this.width = width
    this.height = height
    gl.viewport(0, 0, width, height)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(0, 0, width, height)
    gl.clear(gl.COLOR_BUFFER_BIT)
  }

  /** From that height down, in real pixels, nothing is painted. */
  clip(to = this.height): void {
    const height = Math.min(this.height, Math.max(0, Math.round(to)))
    this.gl.scissor(0, this.height - height, this.width, height)
  }

  deliver(ctx: CanvasRenderingContext2D): void {
    const { canvas, width, height } = this
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(canvas, 0, canvas.height - height, width, height, 0, 0, width, height)
    ctx.globalCompositeOperation = 'source-over'
  }
}
