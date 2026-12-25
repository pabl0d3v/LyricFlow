import { hexToRgb } from './color'
import type { Theme } from './theme'

/**
 * Apple-Music-like flowing background: a WebGL2 fragment shader blends 5 palette colours with
 * moving, domain-warped control points, plus film grain against banding.
 * Rendered at reduced resolution (it is blurry by nature), so it costs very little GPU.
 */
const VERT = `#version 300 es
in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`

const FRAG = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform float u_time;
uniform float u_beat;
uniform vec3 u_c[5];
out vec4 outColor;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float aspect = u_res.x / u_res.y;
  vec2 p = vec2(uv.x * aspect, uv.y);
  float t = u_time;

  // Domain warp: the "liquid" feel.
  vec2 q = vec2(fbm(p * 1.1 + t * 0.045), fbm(p * 1.1 + vec2(5.2, 1.3) - t * 0.038));
  vec2 w = p + (q - 0.5) * (0.55 + u_beat * 0.25);

  // Four slowly orbiting control points + the darkest colour at the edges.
  vec2 P[4];
  P[0] = vec2(aspect * (0.22 + 0.14 * sin(t * 0.13)), 0.28 + 0.16 * cos(t * 0.11));
  P[1] = vec2(aspect * (0.78 + 0.12 * cos(t * 0.09)), 0.30 + 0.18 * sin(t * 0.15 + 1.0));
  P[2] = vec2(aspect * (0.62 + 0.16 * sin(t * 0.07 + 2.0)), 0.78 + 0.12 * cos(t * 0.12));
  P[3] = vec2(aspect * (0.30 + 0.15 * cos(t * 0.10 + 3.0)), 0.74 + 0.14 * sin(t * 0.08));

  vec3 col = vec3(0.0);
  float total = 0.0;
  float weights[4] = float[4](1.0, 1.0, 1.15, 0.55);
  for (int i = 0; i < 4; i++) {
    float d = distance(w, P[i]);
    float wt = weights[i] / pow(d * d + 0.02, 1.35);
    col += u_c[i] * wt;
    total += wt;
  }
  col /= total;

  // Vignette towards the darkest stop keeps text readable at the edges.
  float vig = smoothstep(0.35, 1.05, length((uv - 0.5) * vec2(1.0, 1.2)) * 1.25);
  col = mix(col, u_c[4], vig * 0.75);
  col *= 1.0 + u_beat * 0.12;

  // Film grain (animated) against 8-bit banding.
  col += (hash(gl_FragCoord.xy + fract(t * 7.0) * 113.0) - 0.5) * (3.0 / 255.0) * 2.2;
  outColor = vec4(col, 1.0);
}`

const FADE_MS = 1200
const RENDER_SCALE = 0.35

function themeColors(t: Theme): Float32Array {
  // order: bg2, bg3, bg1, accent, bg4 (darkest last, used for the vignette)
  const hexes = [t.bg[1], t.bg[2], t.bg[0], t.accent, t.bg[3]]
  const out = new Float32Array(15)
  hexes.forEach((h, i) => hexToRgb(h).forEach((v, j) => (out[i * 3 + j] = v / 255)))
  // Accent is strong: tame it so it tints rather than dominates.
  for (let j = 0; j < 3; j++) out[9 + j] = out[9 + j]! * 0.55 + out[3 + j]! * 0.45
  return out
}

export class MeshGradient {
  private gl: WebGL2RenderingContext
  private prog: WebGLProgram
  private uRes: WebGLUniformLocation | null
  private uTime: WebGLUniformLocation | null
  private uBeat: WebGLUniformLocation | null
  private uC: WebGLUniformLocation | null
  private from = new Float32Array(15)
  private to = new Float32Array(15)
  private cur = new Float32Array(15)
  private fadeStart = 0
  private time = Math.random() * 100
  speed = 1
  beat = 0

  /** Fixed-size canvas (export): resize() is a no-op and frames are drawn with renderAtTime(). */
  private fixedSize = false

  static create(canvas: HTMLCanvasElement, theme: Theme): MeshGradient | null {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' })
    if (!gl) return null
    try {
      return new MeshGradient(canvas, gl, theme)
    } catch {
      return null
    }
  }

  static createOffscreen(width: number, height: number, theme: Theme): MeshGradient | null {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width))
    canvas.height = Math.max(1, Math.round(height))
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true })
    if (!gl) return null
    try {
      const m = new MeshGradient(canvas, gl, theme, true)
      return m
    } catch {
      return null
    }
  }

  get canvasEl(): HTMLCanvasElement {
    return this.canvas
  }

  /** Deterministic frame at an absolute shader time (seconds); no colour fade. */
  renderAtTime(sec: number, beatValue = 0): void {
    this.cur.set(this.to)
    this.fadeStart = -1e9
    this.time = sec
    this.beat = beatValue
    this.render(0)
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    gl: WebGL2RenderingContext,
    theme: Theme,
    fixedSize = false
  ) {
    this.fixedSize = fixedSize
    this.gl = gl
    const compile = (type: number, src: string): WebGLShader => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
      return s
    }
    const prog = gl.createProgram()!
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT))
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link')
    this.prog = prog
    gl.useProgram(prog)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'a_pos')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    this.uRes = gl.getUniformLocation(prog, 'u_res')
    this.uTime = gl.getUniformLocation(prog, 'u_time')
    this.uBeat = gl.getUniformLocation(prog, 'u_beat')
    this.uC = gl.getUniformLocation(prog, 'u_c')
    const c = themeColors(theme)
    this.from.set(c)
    this.to.set(c)
    this.cur.set(c)
    this.resize()
  }

  setTheme(t: Theme): void {
    this.from.set(this.cur)
    this.to.set(themeColors(t))
    this.fadeStart = performance.now()
  }

  resize(): void {
    if (this.fixedSize) return
    const w = Math.max(1, Math.round(this.canvas.clientWidth * RENDER_SCALE))
    const h = Math.max(1, Math.round(this.canvas.clientHeight * RENDER_SCALE))
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
  }

  render(dtMs: number): void {
    const gl = this.gl
    this.time += (dtMs / 1000) * this.speed
    const k = Math.min(1, (performance.now() - this.fadeStart) / FADE_MS)
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2 // easeInOutQuad
    for (let i = 0; i < 15; i++) this.cur[i] = this.from[i]! + (this.to[i]! - this.from[i]!) * e
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.useProgram(this.prog)
    gl.uniform2f(this.uRes, this.canvas.width, this.canvas.height)
    gl.uniform1f(this.uTime, this.time)
    gl.uniform1f(this.uBeat, this.beat)
    gl.uniform3fv(this.uC, this.cur)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  destroy(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
