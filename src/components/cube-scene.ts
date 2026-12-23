/** A black cube whose slices turn. One face carries the Relais logo in lit cells. Plain WebGL 2, no 3D library. */
export type Mood = {
  /** The destination can't be reached: the slice being turned gets stuck. */
  jammed: boolean;
  /** Messages are on their way: the cube turns faster. */
  busy: boolean;
  accent: "ok" | "wait" | "bad";
};
type V3 = [number, number, number];
/** Three columns. */
type M3 = [V3, V3, V3];

const ACCENT = { ok: [0.1, 1, 0.52], wait: [1, 0.48, 0.05], bad: [1, 0.12, 0.1] } satisfies Record<Mood["accent"], V3>;
/** The logo, from the top left. 1 is white, 2 the coloured centre, 0.1 a cell that is barely lit. */
const LOGO = [1, 1, 0.1, 1, 2, 0, 1, 0, 1];
const HALF = 0.5, BEVEL = 0.06, SPACING = 1.012, DISTANCE = 10;
const LIT = LOGO.filter(Boolean).length;

const CUBE_VERTEX = `#version 300 es
in vec3 spot, facing; in vec3 m0, m1, m2, place; in vec4 glow; in float id;
uniform mat3 turn; uniform vec2 size, centre; uniform float focal;
out vec3 at, local, face; flat out mat3 spin; flat out vec4 lit; flat out float which;
void main() {
  spin = turn * mat3(m0, m1, m2);
  at = spin * spot + turn * place;
  local = spot; face = facing; lit = glow; which = id;
  float depth = ${DISTANCE}.0 - at.z;
  gl_Position = vec4(at.xy * focal * 2.0 / size + (centre * 2.0 / size - 1.0) * depth, 1.6667 * depth - 10.667, depth);
}`;
const CUBE_FRAGMENT = `#version 300 es
precision highp float;
in vec3 at, local, face; flat in mat3 spin; flat in vec4 lit; flat in float which;
uniform vec3 lamp, cells[${LIT}], fronts[${LIT}]; uniform vec4 lights[${LIT}]; uniform float slide; out vec4 colour;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float grain(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// One rectangular studio light, seen in the direction r. Rough surfaces blur its edges.
float panel(vec3 r, vec3 d, vec2 half_, float rough) {
  d = normalize(d);
  vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), d)), w = cross(d, u);
  float k = dot(r, d);
  vec2 q = abs(vec2(dot(r, u), dot(r, w)) / max(k, 0.01)) - half_;
  float soft = 0.02 + rough * 1.1;
  return smoothstep(soft, -soft, q.x) * smoothstep(soft, -soft, q.y) * step(0.0, k) / (1.0 + rough * 1.6);
}
float studio(vec3 r, float rough) {
  float s = sin(slide), c = cos(slide);
  r = vec3(c * r.x + s * r.z, r.y, c * r.z - s * r.x);
  return 1.5 * panel(r, vec3(0.75, 0.95, 0.35), vec2(0.26, 0.8), rough)
    + 0.9 * panel(r, vec3(-0.95, 0.25, 0.3), vec2(0.12, 0.9), rough)
    + 0.55 * panel(r, vec3(-0.2, 0.9, -0.55), vec2(0.9, 0.16), rough)
    + 0.35 * panel(r, vec3(0.9, -0.5, 0.25), vec2(0.1, 0.7), rough)
    + 0.5 * panel(r, vec3(-0.75, -0.35, 0.75), vec2(0.3, 0.55), rough)
    + 0.6 * panel(r, vec3(0.95, 0.3, 0.75), vec2(0.16, 0.9), rough)
    + 0.05 * (1.0 + r.y);
}
void main() {
  vec3 n = normalize(face), a = abs(n);
  int axis = a.x > a.y && a.x > a.z ? 0 : a.y > a.z ? 1 : 2;
  vec2 uv = axis == 0 ? local.zy : axis == 1 ? local.xz : local.xy;
  vec3 tu = axis == 0 ? vec3(0, 0, 1) : vec3(1, 0, 0), tv = axis == 1 ? vec3(0, 0, 1) : vec3(0, 1, 0);
  float sideId = float(axis) * 2.0 + step(0.0, n[axis]);
  // Every cell is black, but not the same black.
  float pick = hash(vec2(which * 1.37 + 0.3, sideId * 2.11 + 0.7));
  float fine = 1.0 - smoothstep(0.008, 0.03, max(fwidth(local.x), max(fwidth(local.y), fwidth(local.z))));
  float rough = 0.3; vec2 bump = vec2(0.0);
  bool screen = axis == 2 && n.z > 0.0 && lit.a > 0.0;
  if (screen) rough = 0.06;
  else if (pick < 0.26) rough = 0.03;
  else if (pick < 0.48) { rough = 0.2; vec2 p = uv * 58.0; bump = (vec2(grain(p + vec2(0.4, 0)), grain(p + vec2(0, 0.4))) - grain(p)) * 0.32 * fine; }
  else if (pick < 0.64) { rough = 0.12; bump.x = cos(uv.x * 110.0) * 0.38 * fine; }
  else if (pick < 0.8) { rough = 0.24; bump.y = (grain(vec2(uv.x * 5.0, uv.y * 120.0)) - 0.5) * 0.3 * fine; }
  float flatness = smoothstep(0.9, 1.0, a[axis]);
  n = normalize(spin * normalize(n + (tu * bump.x + tv * bump.y) * flatness));
  vec3 v = normalize(vec3(0.0, 0.0, ${DISTANCE}.0) - at);
  float facing_ = clamp(dot(n, v), 0.0, 1.0);
  float mirror = 0.13 + 0.87 * pow(1.0 - facing_, 5.0);
  vec3 r = reflect(-v, n);
  vec3 c = vec3(0.93, 0.97, 1.0) * studio(r, rough) * mirror * 2.6;
  c += vec3(0.006) * (0.4 + max(n.y, 0.0));

  // The pointer holds a small lamp.
  vec3 l = lamp - at; float reach = dot(l, l); l = normalize(l);
  float shine = max(dot(n, normalize(l + v)), 0.0), power = mix(900.0, 26.0, sqrt(rough) * 1.6);
  c += vec3(1.0, 0.98, 0.95) * (pow(shine, power) * mix(1.6, 0.28, rough * 3.0) + max(dot(n, l), 0.0) * 0.012) * 3.0 / (1.0 + reach * 0.35);

  // Lit cells spill onto the edges and walls around them.
  for (int i = 0; i < ${LIT}; i++) {
    vec3 d = cells[i] - at; float far = dot(d, d); d /= sqrt(far + 0.0001);
    float out_ = clamp(dot(-d, fronts[i]) * 1.5 + 0.35, 0.0, 1.0);
    float took = max(dot(n, d), 0.0) * 0.05 + pow(max(dot(r, d), 0.0), mix(50.0, 8.0, rough * 3.0)) * (0.05 + mirror * 0.5);
    c += lights[i].rgb * lights[i].a * out_ * took / (0.25 + far * 2.2);
  }

  if (screen) {
    vec2 q = abs(uv) - 0.335;
    float frame = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.06;
    float w = min(length(fwidth(local)), 0.03);
    float inside = smoothstep(w, -w, frame);
    float milk = 0.62 + 0.38 * smoothstep(0.0, -0.3, frame) + (grain(uv * 90.0) - 0.5) * 0.05 * fine;
    c = mix(c, c * 0.8 + lit.rgb * lit.a * milk * 1.45, inside);
    c += lit.rgb * lit.a * 0.3 * exp(-max(frame, 0.0) * 55.0) * (1.0 - inside);
  }
  // Little light gets into the gaps between the cells.
  float rim = max(abs(uv.x), abs(uv.y));
  c *= 1.0 - 0.55 * smoothstep(0.475, 0.5, rim);
  colour = vec4(c, 1.0);
}`;

const SCREEN = `#version 300 es
out vec2 uv;
void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }`;
const DOWN = `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D image; uniform vec2 texel; uniform float cut; out vec4 colour;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) c += min(texture(image, uv + texel * vec2(i % 2 == 0 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0)).rgb, vec3(6.0));
  colour = vec4(max(c * 0.25 - cut, 0.0), 1.0);
}`;
const UP = `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D image; uniform vec2 texel; out vec4 colour;
void main() {
  vec3 c = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++)
    c += texture(image, uv + texel * vec2(x, y)).rgb * float((2 - abs(x)) * (2 - abs(y)));
  colour = vec4(c / 16.0, 1.0);
}`;
const FINISH = `#version 300 es
precision highp float;
in vec2 uv; uniform sampler2D image, glow; out vec4 colour;
void main() {
  vec2 off = (uv - 0.5) * 0.0016;
  vec3 c = vec3(texture(image, uv - off).r, texture(image, uv).g, texture(image, uv + off).b);
  c = 1.0 - exp(-(c * 1.15 + texture(glow, uv).rgb * 0.13));
  // A little noise hides the bands that dark gradients show on screens.
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 160.0;
  colour = vec4(c, 1.0);
}`;

const noise = (a: number, b: number) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };
const apply = (m: M3, v: V3): V3 => [0, 1, 2].map((k) => m[0][k]! * v[0] + m[1][k]! * v[1] + m[2][k]! * v[2]) as V3;
const times = (a: M3, b: M3): M3 => b.map((column) => apply(a, column)) as M3;
function about(axis: number, angle: number): M3 {
  const c = Math.cos(angle), s = Math.sin(angle);
  if (axis === 0) return [[1, 0, 0], [0, c, s], [0, -s, c]];
  if (axis === 1) return [[c, 0, -s], [0, 1, 0], [s, 0, c]];
  return [[c, s, 0], [-s, c, 0], [0, 0, 1]];
}

/** A cube with rounded edges: positions and normals of its triangles. */
function rounded(): { spots: number[]; normals: number[] } {
  const inner = HALF - BEVEL, steps = 6;
  const curve = Array.from({ length: steps + 1 }, (_, i) => inner + BEVEL * Math.tan((i / steps) * (Math.PI / 4)));
  const line = [...curve.map((x) => -x).reverse(), ...curve];
  const spots: number[] = [], normals: number[] = [];
  for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
    const corner = (i: number, j: number) => {
      const p: V3 = [0, 0, 0];
      p[axis] = sign * HALF; p[(axis + 1) % 3] = line[i]!; p[(axis + 2) % 3] = line[j]!;
      const core = p.map((x) => Math.max(-inner, Math.min(inner, x)));
      const d = p.map((x, k) => x - core[k]!), length = Math.hypot(...d);
      normals.push(...d.map((x) => x / length));
      spots.push(...d.map((x, k) => core[k]! + (x / length) * BEVEL));
    };
    for (let i = 0; i < line.length - 1; i++) for (let j = 0; j < line.length - 1; j++) {
      const around = sign > 0 ? [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] : [[0, 0], [1, 1], [1, 0], [0, 0], [0, 1], [1, 1]];
      for (const [a, b] of around) corner(i + a!, j + b!);
    }
  }
  return { spots, normals };
}

type Cubie = { place: V3; turn: M3; cell: number };
type Move = { axis: number; layer: number; way: 1 | -1 };

/** The puzzle: it scrambles itself a little, undoes it, and rests on the logo. */
function puzzle() {
  const cubies: Cubie[] = [];
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++)
    cubies.push({ place: [x, y, z], turn: about(0, 0), cell: z === 1 ? (1 - y) * 3 + x + 1 : -1 });
  const undo: Move[] = [];
  let ahead = 0, now: Move | null = null, done = 0, rest = 2.2, undoing = false, axis = -1;
  const next = (): Move => {
    if (ahead > 0) {
      ahead--;
      axis = (axis + 1 + Math.floor(Math.random() * 2)) % 3;
      const move: Move = { axis, layer: Math.random() < 0.5 ? -1 : 1, way: Math.random() < 0.5 ? 1 : -1 };
      undo.push({ ...move, way: -move.way as 1 | -1 });
      undoing = false;
      return move;
    }
    undoing = true;
    return undo.pop()!;
  };
  return {
    cubies,
    step(dt: number, time: number, mood: Mood) {
      if (!now) {
        rest -= dt * (mood.busy ? 3 : 1);
        if (rest > 0 && !mood.jammed) return null;
        if (ahead === 0 && undo.length === 0) ahead = mood.jammed ? 1 : 3;
        now = next();
        done = 0;
      }
      if (mood.jammed && done < 0.9) done += (0.3 + 0.012 * Math.sin(time * 31) * Math.max(0, Math.sin(time * 2.3)) - done) * (1 - Math.exp(-dt * 7));
      else done = Math.min(1, done + dt / (mood.busy ? 0.45 : 0.95));
      const eased = done * done * done * (done * (done * 6 - 15) + 10);
      const move = now;
      if (done >= 1) {
        const quarter = about(move.axis, (move.way * Math.PI) / 2);
        for (const c of cubies) if (c.place[move.axis] === move.layer) {
          c.place = apply(quarter, c.place).map(Math.round) as V3;
          c.turn = times(quarter, c.turn).map((column) => column.map(Math.round)) as M3;
        }
        now = null;
        rest = ahead === 0 && undo.length === 0 ? 4.5 : undoing ? 0.08 : 0.16;
        return null;
      }
      return { ...move, angle: (move.way * eased * Math.PI) / 2 };
    },
  };
}

type Target = { frame: WebGLFramebuffer; image: WebGLTexture; w: number; h: number };

/** Draws the cube in the middle of `stage`, until the returned function is called. Null if this browser can't. */
export function start(canvas: HTMLCanvasElement, stage: Element, read: () => Mood, still: boolean): (() => void) | null {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!gl) return null;
  // Brighter than white where the browser allows it, so the glow has something to work with.
  const format = gl.getExtension("EXT_color_buffer_float") ? gl.R11F_G11F_B10F : gl.RGBA8;
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);

  const build = (vertex: string, fragment: string) => {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    const found = new Map<string, WebGLUniformLocation | null>();
    return { program, at: (name: string) => { if (!found.has(name)) found.set(name, gl.getUniformLocation(program, name)); return found.get(name)!; } };
  };
  const solid = build(CUBE_VERTEX, CUBE_FRAGMENT), down = build(SCREEN, DOWN), up = build(SCREEN, UP), finish = build(SCREEN, FINISH);
  if (!solid || !down || !up || !finish) return null;

  const body = gl.createVertexArray(), screen = gl.createVertexArray();
  gl.bindVertexArray(body);
  const shape = rounded(), count = shape.spots.length / 3;
  for (const [name, data] of [["spot", shape.spots], ["facing", shape.normals]] as const) {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    const location = gl.getAttribLocation(solid.program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
  }
  // Per small cube: its rotation (9), its place (3), its light (4) and its number.
  const WIDTH = 17, each = new Float32Array(27 * WIDTH), eachBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, eachBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, each, gl.DYNAMIC_DRAW);
  for (const [name, width, offset] of [["m0", 3, 0], ["m1", 3, 3], ["m2", 3, 6], ["place", 3, 9], ["glow", 4, 12], ["id", 1, 16]] as const) {
    const location = gl.getAttribLocation(solid.program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, width, gl.FLOAT, false, WIDTH * 4, offset * 4);
    gl.vertexAttribDivisor(location, 1);
  }

  let thick: { frame: WebGLFramebuffer; colour: WebGLRenderbuffer; depth: WebGLRenderbuffer } | null = null;
  let chain: Target[] = [];
  const free = () => {
    if (thick) { gl.deleteFramebuffer(thick.frame); gl.deleteRenderbuffer(thick.colour); gl.deleteRenderbuffer(thick.depth); }
    for (const t of chain) { gl.deleteFramebuffer(t.frame); gl.deleteTexture(t.image); }
    thick = null; chain = [];
  };
  const allocate = (w: number, h: number) => {
    free();
    const frame = gl.createFramebuffer(), colour = gl.createRenderbuffer(), depth = gl.createRenderbuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    for (const [buffer, kind, slot] of [[colour, format, gl.COLOR_ATTACHMENT0], [depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]] as const) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, kind, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, buffer);
    }
    thick = { frame, colour, depth };
    // Full size first, then ever smaller copies for the glow.
    for (let i = 0; i < 7; i++) {
      const target = { frame: gl.createFramebuffer(), image: gl.createTexture(), w: Math.max(2, w >> i), h: Math.max(2, h >> i) };
      gl.bindTexture(gl.TEXTURE_2D, target.image);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, target.w, target.h);
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, name, value);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.image, 0);
      chain.push(target);
    }
  };

  const cube = puzzle();
  const pointer = { x: 0, y: 0, seen: -99 };
  const look = { x: 0, y: 0 }, lamp: V3 = [2, 2, 4];
  const drag = { on: false, x: 0, y: 0, yaw: 0, pitch: 0, vYaw: 0, vPitch: 0 };
  const tint: V3 = [...ACCENT.ok];
  const at = { x: 0, y: 0, side: 1 };
  let frame = 0, before = 0, visible = true, dead = false, quality = 1, slow = 0, counted = 0, power = still ? 1 : 0;

  const draw = (ms: number) => {
    const time = ms / 1000, gap = ms - before, dt = Math.min(gap / 1000, 0.05);
    before = ms;
    // A slow graphics chip gets fewer pixels, not fewer frames.
    if (!still && gap < 200) {
      slow += gap;
      if (++counted === 50) { if (slow / counted > 24 && quality > 0.5) quality *= 0.8; slow = counted = 0; }
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * quality;
    const w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h || !chain.length) { canvas.width = w; canvas.height = h; allocate(w, h); }
    const outer = canvas.getBoundingClientRect(), box = stage.getBoundingClientRect();
    at.x = (box.left + box.width / 2 - outer.left) * dpr;
    at.y = (outer.bottom - box.top - box.height / 2) * dpr;
    at.side = Math.min(box.width, box.height) * dpr;
    const focal = at.side * 1.78;

    const mood = read();
    const led = !still && time - pointer.seen < 6;
    const ease = 1 - Math.exp(-dt * 4);
    const px = led ? (pointer.x * dpr - at.x) / at.side : 0, py = led ? (pointer.y * dpr - at.y) / at.side : 0;
    look.x += (Math.max(-1.2, Math.min(1.2, px)) - look.x) * ease;
    look.y += (Math.max(-1, Math.min(1, py)) - look.y) * ease;
    if (!drag.on) {
      drag.yaw += drag.vYaw * dt; drag.pitch += drag.vPitch * dt;
      const calm = Math.exp(-dt * 2.4);
      drag.vYaw *= calm; drag.vPitch *= calm;
      // Let go, and it finds its way back to the logo.
      if (Math.hypot(drag.vYaw, drag.vPitch) < 0.6) {
        const back = 1 - Math.exp(-dt * 1.6), whole = Math.PI * 2;
        drag.yaw += (Math.round(drag.yaw / whole) * whole - drag.yaw) * back;
        drag.pitch += (Math.round(drag.pitch / whole) * whole - drag.pitch) * back;
      }
    }
    const sway = still ? 0 : Math.sin(time * 0.37), nod = still ? 0 : Math.sin(time * 0.53 + 1);
    const yaw = -0.56 + sway * 0.24 + look.x * 0.42 + drag.yaw;
    const pitch = 0.46 + nod * 0.09 - look.y * 0.32 + drag.pitch;
    const turn = times(about(2, -0.1 + sway * 0.03), times(about(0, pitch), about(1, yaw)));

    const goal = ACCENT[mood.accent];
    const fade = still ? 1 : 1 - Math.exp(-dt * 5);
    for (let k = 0; k < 3; k++) tint[k]! += (goal[k]! - tint[k]!) * fade;
    power += (1 - power) * (1 - Math.exp(-dt * 1.4));

    const slice = still ? null : cube.step(dt, time, mood);
    const partial = slice && about(slice.axis, slice.angle);
    const cells: number[] = [], fronts: number[] = [], lights: number[] = [];
    cube.cubies.forEach((c, i) => {
      const moves = partial && c.place[slice.axis] === slice.layer;
      const own = moves ? times(partial, c.turn) : c.turn;
      const spread = c.place.map((x) => x * SPACING) as V3;
      const place = moves ? apply(partial, spread) : spread;
      const kind = c.cell < 0 ? 0 : LOGO[c.cell]!;
      let level = kind === 2 ? 1 : kind;
      if (!still && level) {
        const n = noise(c.cell, Math.floor(time * 22));
        // Cells strike one after the other at first, and the centre falters while the wire is cut.
        level *= power > 0.25 + c.cell * 0.07 ? 1 : power > 0.12 + c.cell * 0.07 && n > 0.5 ? 0.7 : 0.02;
        if (kind === 2) level *= mood.jammed ? (n > 0.88 ? 0.25 : 1) : 0.92 + 0.08 * Math.sin(time * (mood.busy ? 9 : 2));
        else if (mood.jammed) level *= 0.55;
      }
      const shade: V3 = kind === 2 ? tint : [0.9, 0.96, 1];
      each.set([...own.flat(), ...place, ...shade, level, i], i * WIDTH);
      if (kind) {
        const front = apply(turn, own[2]), middle = apply(turn, place);
        cells.push(...middle.map((x, k) => x + front[k]! * HALF));
        fronts.push(...front);
        lights.push(...shade, level);
      }
    });

    const reachable = (DISTANCE - 2.9) / focal;
    const target: V3 = led
      ? [(pointer.x * dpr - at.x) * reachable, (pointer.y * dpr - at.y) * reachable, 2.9]
      : [2.2 * Math.sin(time * 0.4), 1.6 + Math.sin(time * 0.31), 3];
    for (let k = 0; k < 3; k++) lamp[k]! += (target[k]! - lamp[k]!) * (still ? 1 : 1 - Math.exp(-dt * (led ? 12 : 2)));

    gl.bindBuffer(gl.ARRAY_BUFFER, eachBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, each);
    gl.bindFramebuffer(gl.FRAMEBUFFER, thick!.frame);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(solid.program);
    gl.bindVertexArray(body);
    gl.uniformMatrix3fv(solid.at("turn"), false, turn.flat());
    gl.uniform2f(solid.at("size"), w, h);
    gl.uniform2f(solid.at("centre"), at.x, at.y);
    gl.uniform1f(solid.at("focal"), focal);
    gl.uniform1f(solid.at("slide"), look.x * 0.5 + (still ? 0 : Math.sin(time * 0.23) * 0.3));
    gl.uniform3f(solid.at("lamp"), ...lamp);
    gl.uniform3fv(solid.at("cells"), cells);
    gl.uniform3fv(solid.at("fronts"), fronts);
    gl.uniform4fv(solid.at("lights"), lights);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, count, 27);
    gl.disable(gl.CULL_FACE);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, thick!.frame);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, chain[0]!.frame);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);

    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(screen);
    const pass = (program: NonNullable<typeof down>, from: Target, to: Target) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.frame);
      gl.viewport(0, 0, to.w, to.h);
      gl.bindTexture(gl.TEXTURE_2D, from.image);
      gl.uniform2f(program.at("texel"), 1 / from.w, 1 / from.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(down.program);
    for (let i = 1; i < chain.length; i++) { gl.uniform1f(down.at("cut"), i === 1 ? 0.3 : 0); pass(down, chain[i - 1]!, chain[i]!); }
    gl.useProgram(up.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = chain.length - 1; i > 1; i--) pass(up, chain[i]!, chain[i - 1]!);
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(finish.program);
    gl.uniform1i(finish.at("image"), 0);
    gl.uniform1i(finish.at("glow"), 1);
    gl.bindTexture(gl.TEXTURE_2D, chain[0]!.image);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, chain[1]!.image);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  };

  const loop = (ms: number) => {
    frame = 0;
    if (dead) return;
    draw(ms);
    if (visible && !still) frame = requestAnimationFrame(loop);
  };
  const wake = () => { if (!frame && visible && !dead) frame = requestAnimationFrame(loop); };
  const seen = new IntersectionObserver(([entry]) => { visible = entry!.isIntersecting; wake(); });
  seen.observe(canvas);
  const resized = new ResizeObserver(wake);
  resized.observe(canvas);
  const move = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect(), now = performance.now() / 1000;
    pointer.x = e.clientX - box.left; pointer.y = box.bottom - e.clientY;
    if (drag.on) {
      const yaw = (e.clientX - drag.x) * 0.009, pitch = (e.clientY - drag.y) * 0.009, gap = Math.max(0.008, now - pointer.seen);
      drag.yaw += yaw; drag.pitch += pitch;
      drag.vYaw += (yaw / gap - drag.vYaw) * 0.4; drag.vPitch += (pitch / gap - drag.vPitch) * 0.4;
      drag.x = e.clientX; drag.y = e.clientY;
    }
    pointer.seen = now;
  };
  const grab = (e: Event) => {
    const { clientX, clientY } = e as PointerEvent;
    Object.assign(drag, { on: true, x: clientX, y: clientY, vYaw: 0, vPitch: 0 });
  };
  const drop = () => { drag.on = false; };
  if (!still) {
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", drop);
    stage.addEventListener("pointerdown", grab);
  }
  const refresh = still ? setInterval(wake, 700) : undefined;
  return () => {
    dead = true;
    cancelAnimationFrame(frame);
    clearInterval(refresh);
    seen.disconnect();
    resized.disconnect();
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", drop);
    window.removeEventListener("pointercancel", drop);
    stage.removeEventListener("pointerdown", grab);
    if (!gl.isContextLost()) free();
  };
}
