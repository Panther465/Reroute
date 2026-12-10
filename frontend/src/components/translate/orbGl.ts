// The orb's glass, drawn by the graphics card: one square of pixels, each working out on its own whether it is
// the sphere, its glow or its light on the ground. Inside the sphere, light flows like ink in water (noise folded
// over itself), turning slowly. Nothing here keeps time: the caller hands in how far the light has flowed and turned,
// so a change of pace never makes it jump.

export type Rgb = readonly [number, number, number]

export interface OrbLight {
  /** How far the light inside has flowed: grows smoothly, at a pace that follows the sound. */
  flow: number
  /** How far the sphere has turned (radians). */
  turn: number
  /** Its breath at rest, a small swelling (−1 … 1). */
  breath: number
  /** The sound, smoothed (0 … 1). */
  lift: number
  /** How lit it is (0 … 1). */
  energy: number
  /** 1 on a dark page, 0 on a light one: the glow is softer on a light page. */
  dark: number
  deep: Rgb
  body: Rgb
  glow: Rgb
  line: Rgb
}

const VERTEX = `
attribute vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }
`

const FRAGMENT = `
precision highp float;
uniform vec2 size;
uniform float flow;
uniform float turn;
uniform float breath;
uniform float lift;
uniform float energy;
uniform float dark;
uniform vec3 deep;
uniform vec3 body;
uniform vec3 glow;
uniform vec3 line;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}

// Three soft layers of noise: broad shapes, no fine grain.
float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = p * 1.9 + vec3(1.7, 9.2, 3.1);
    a *= 0.45;
  }
  return v;
}

void main() {
  float s = min(size.x, size.y);
  // -1 … 1 across the square, y up; the sphere sits a little high, over its light on the ground.
  vec2 uv = (gl_FragCoord.xy - 0.5 * size) / (0.5 * s);
  uv.y -= 0.08;
  float pixel = 2.0 / s;
  float R = 0.66 * (1.0 + 0.012 * breath + 0.022 * lift);
  float r = length(uv);

  // The glow round it, and its light on the ground: brighter with the sound, softer on a light page.
  float soft = mix(0.62, 1.0, dark);
  float outside = max(r - R, 0.0);
  float halo = (exp(-outside * 7.0) * (0.2 + 0.32 * lift) + exp(-outside * 34.0) * 0.32) * energy * soft;
  vec2 ground = vec2(uv.x / (R * 0.85), (uv.y + R * 1.2) / (R * 0.1));
  float pool = exp(-dot(ground, ground) * 1.4) * (0.32 + 0.3 * lift) * energy * soft;
  float a = clamp(halo + pool, 0.0, 1.0);
  vec3 colour = glow * a;

  float inside = 1.0 - smoothstep(R - 1.5 * pixel, R, r);
  if (inside > 0.0) {
    vec2 q = uv / R;
    float z = sqrt(max(0.0, 1.0 - dot(q, q)));
    vec3 n = vec3(q, z);
    // Turned about its upright axis.
    float c = cos(turn);
    float si = sin(turn);
    vec3 p = vec3(c * n.x + si * n.z, n.y, -si * n.x + c * n.z) * 0.95;

    // Light folded over itself: one slow flow of noise bends another. The sound never bends it further (that would
    // reshape it with every syllable): it only brightens it and quickens its drift.
    vec2 bend = vec2(fbm(p + vec3(0.0, 0.0, flow)), fbm(p + vec3(5.2, 1.3, -0.7 * flow)));
    float f = fbm(p * 1.15 + vec3(bend * 1.3, 0.5 * flow));

    vec3 inner = mix(deep, body, smoothstep(0.24, 0.62, f));
    // Soft bands where the flow gathers, and a faint bright seam along them.
    float band = smoothstep(0.42, 0.66, f);
    float thread = exp(-pow((f - 0.52) * 11.0, 2.0));
    inner += glow * band * (0.28 + 0.4 * lift) * energy;
    inner += line * thread * (0.1 + 0.28 * lift) * energy;

    // Light gathered low inside, as in a lit glass, and a soft light at its heart that rises with the sound.
    inner += glow * (1.0 - smoothstep(-1.0, 0.05, q.y)) * 0.28 * energy;
    inner += glow * (1.0 - smoothstep(0.0, 0.7, length(q))) * 0.14 * lift * energy;

    // Its edge: brighter towards the rim, a fine bright rim line, and a faint second rim inside.
    float edge = 1.0 - z;
    inner = mix(inner, glow, pow(edge, 2.4) * 0.6);
    inner += line * pow(edge, 7.0) * 0.55;
    inner += glow * exp(-pow((length(q) - 0.935) * 55.0, 2.0)) * 0.14 * energy;

    // Light caught on the glass: a broad sheen, a small bright spot, and a long gleam at the top left.
    vec3 h = normalize(normalize(vec3(-0.55, 0.62, 0.75)) + vec3(0.0, 0.0, 1.0));
    float facing = max(dot(n, h), 0.0);
    inner += vec3(1.0) * (pow(facing, 7.0) * 0.1 + pow(facing, 70.0) * 0.55);
    vec2 toward = normalize(q + vec2(0.0001));
    float gleam = exp(-pow((length(q) - 0.84) * 20.0, 2.0)) * smoothstep(0.35, 0.95, dot(toward, normalize(vec2(-0.62, 0.78))));
    inner += vec3(1.0) * gleam * 0.42;

    inner = clamp(inner, 0.0, 1.0);
    colour = mix(colour, inner, inside);
    a = mix(a, 1.0, inside);
  }
  gl_FragColor = vec4(colour, a);
}
`

export interface OrbGl {
  /** Fits the drawing to the canvas's size in device pixels. */
  resize(width: number, height: number): void
  draw(light: OrbLight): void
  dispose(): void
}

function compile(gl: WebGLRenderingContext, kind: number, source: string) {
  const shader = gl.createShader(kind)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

/** The orb's drawing on this canvas, or null where the graphics card can't draw it (then the page shows a still one). */
export function createOrbGl(canvas: HTMLCanvasElement): OrbGl | null {
  let gl: WebGLRenderingContext | null = null
  try {
    gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' })
  } catch {
    gl = null
  }
  if (!gl) return null
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX)
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
  const program = gl.createProgram()
  if (!vertex || !fragment || !program) return null
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)

  // Two triangles covering the canvas.
  const corners = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, corners)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)
  const corner = gl.getAttribLocation(program, 'corner')
  gl.enableVertexAttribArray(corner)
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)

  const at = (name: string) => gl.getUniformLocation(program, name)
  const u = {
    size: at('size'),
    flow: at('flow'),
    turn: at('turn'),
    breath: at('breath'),
    lift: at('lift'),
    energy: at('energy'),
    dark: at('dark'),
    deep: at('deep'),
    body: at('body'),
    glow: at('glow'),
    line: at('line'),
  }
  let width = 1
  let height = 1
  const rgb = (c: Rgb) => [c[0] / 255, c[1] / 255, c[2] / 255] as const
  return {
    resize(w, h) {
      width = Math.max(1, w)
      height = Math.max(1, h)
      gl.viewport(0, 0, width, height)
    },
    draw(light) {
      gl.uniform2f(u.size, width, height)
      gl.uniform1f(u.flow, light.flow)
      gl.uniform1f(u.turn, light.turn)
      gl.uniform1f(u.breath, light.breath)
      gl.uniform1f(u.lift, light.lift)
      gl.uniform1f(u.energy, light.energy)
      gl.uniform1f(u.dark, light.dark)
      gl.uniform3f(u.deep, ...rgb(light.deep))
      gl.uniform3f(u.body, ...rgb(light.body))
      gl.uniform3f(u.glow, ...rgb(light.glow))
      gl.uniform3f(u.line, ...rgb(light.line))
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
    },
    dispose() {
      gl.deleteBuffer(corners)
      gl.deleteProgram(program)
      gl.deleteShader(vertex)
      gl.deleteShader(fragment)
    },
  }
}
