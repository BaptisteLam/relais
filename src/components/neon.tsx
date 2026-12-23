import { useEffect, useRef, useState } from "react";
import { Board, type BoardState } from "@/components/board.tsx";

/** One tube per message. */
const TUBES = 200;
type Kind = "empty" | "pending" | "in_flight" | "delivered" | "retry" | "attention";
const LIGHT: Record<Kind, [number, number, number, number]> = {
  empty: [0.5, 0.62, 0.66, 0.1],
  pending: [0.6, 0.72, 0.78, 0.4],
  in_flight: [0.95, 1, 1, 1],
  delivered: [0.1, 1, 0.52, 0.85],
  retry: [1, 0.5, 0.06, 0.95],
  attention: [1, 0.1, 0.09, 1],
};

const VERTEX = `#version 300 es
in vec2 corner; in vec3 tube; in vec4 light;
uniform vec2 size; uniform vec3 eye; uniform float yaw, focal, mirror, dpr; uniform vec2 centre;
out vec2 p; flat out vec4 seg; flat out vec4 col; flat out float reach; flat out float core;
vec3 project(vec3 v) {
  v -= eye; float c = cos(yaw), s = sin(yaw);
  v = vec3(c * v.x - s * v.z, v.y, s * v.x + c * v.z);
  float k = focal / max(v.z, 0.05);
  return vec3(centre + v.xy * k, k);
}
void main() {
  vec3 a = project(vec3(tube.x, 0.05 * mirror, tube.y));
  vec3 b = project(vec3(tube.x, tube.z * mirror, tube.y));
  reach = clamp(a.z * 0.5, 9.0 * dpr, 80.0 * dpr);
  core = max(0.55 * dpr, a.z * 0.016);
  vec2 lo = min(a.xy, b.xy) - reach, hi = max(a.xy, b.xy) + reach;
  p = mix(lo, hi, corner);
  seg = vec4(a.xy, b.xy);
  float fog = clamp(a.z / focal * 7.5, 0.16, 1.0);
  col = vec4(light.rgb, light.a * fog);
  gl_Position = a.z > focal * 10.0 ? vec4(2.0) : vec4(p / size * 2.0 - 1.0, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 p; flat in vec4 seg; flat in vec4 col; flat in float reach; flat in float core;
uniform float mirror, time; out vec4 colour;
void main() {
  vec2 q = p;
  // A wet floor: the reflection breaks up sideways as it gets further from the tube.
  float deep = 0.0;
  if (mirror < 0.0) {
    deep = clamp((seg.y - p.y) / max(1.0, seg.y - seg.w), 0.0, 1.0);
    q.x += (sin(p.y * 0.21 + time * 1.3) + sin(p.y * 0.087 - time * 0.9)) * core * (0.3 + deep * 2.6);
  }
  float lo = min(seg.y, seg.w), hi = max(seg.y, seg.w);
  float d = length(vec2(q.x - mix(seg.x, seg.z, clamp((q.y - seg.y) / (seg.w - seg.y), 0.0, 1.0)), max(0.0, max(lo - q.y, q.y - hi))));
  float wide = mirror < 0.0 ? core * (1.5 + deep * 4.0) : core;
  float body = 1.0 - smoothstep(wide * 0.6, wide + 1.2, d);
  float halo = pow(max(0.0, 1.0 - d / reach), 3.2);
  vec3 hot = mix(col.rgb, vec3(1.0), 0.5 * col.a);
  vec3 c = hot * body * (0.25 + col.a) + col.rgb * halo * 0.22 * col.a;
  if (mirror < 0.0) c = col.rgb * (body * 0.5 + halo * 0.3) * col.a * pow(1.0 - deep, 1.7) * 0.75;
  colour = vec4(c, 1.0);
}`;

const noise = (a: number, b: number) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };

/** The curtain runs from far on the left to close on the right. */
function place(i: number): [number, number, number] {
  const u = i / (TUBES - 1);
  const x = -4.6 + 9.8 * u;
  const z = 15 - 12.4 * u ** 0.8 + 1.6 * Math.sin(u * 8.2 + 0.4);
  return [x, z, 2.7 + 0.35 * Math.sin(u * 13)];
}

const LOOP_S = 18;
/** A drawing of what the buttons do, shown until the visitor sends something. The page labels it as a preview. */
function preview(i: number, time: number): Kind {
  const t = time % LOOP_S;
  const own = i / TUBES;
  if (t < 1 + own * 3.2) return "empty";
  if (t < 1.25 + own * 3.2) return "in_flight";
  const cut = 7 + own * 0.6, hit = noise(i, 4) < 0.62;
  if (hit && t > cut && t < 11.5 + noise(i, 9) * 1.8) return "retry";
  return t > LOOP_S - 1.2 + own ? "empty" : "delivered";
}

function kinds(state: BoardState | null, time: number): Kind[] {
  const messages = state?.messages ?? [];
  if (messages.length === 0) return Array.from({ length: TUBES }, (_, i) => preview(i, time));
  return Array.from({ length: TUBES }, (_, i) => {
    const m = messages[i];
    return !m ? "empty" : m.state === "pending" && m.attempts > 0 ? "retry" : m.state;
  });
}

function start(canvas: HTMLCanvasElement, read: () => BoardState | null, still: boolean): (() => void) | null {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const at = { size: uniform("size"), eye: uniform("eye"), yaw: uniform("yaw"), focal: uniform("focal"), mirror: uniform("mirror"), dpr: uniform("dpr"), centre: uniform("centre"), time: uniform("time") };
  const attribute = (name: string, data: Float32Array<ArrayBuffer>, width: number, each: number) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    const location = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, width, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(location, each);
    return buffer;
  };
  attribute("corner", new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2, 0);
  attribute("tube", new Float32Array(Array.from({ length: TUBES }, (_, i) => place(i)).flat()), 3, 1);
  const light = new Float32Array(TUBES * 4);
  const lights = attribute("light", light, 4, 1);
  gl.enable(gl.BLEND);
  // "Screen" blending: overlapping light adds up without ever burning out to flat white.
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);

  const last: Kind[] = Array(TUBES).fill("empty");
  const since = new Float32Array(TUBES).fill(-9);
  const pointer = { x: 0, y: 0, atX: 0, atY: 0 };
  let frame = 0, visible = true, dead = false;

  const draw = (ms: number) => {
    const time = ms / 1000;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    // Someone who asked for less motion gets the end of the preview's first act, and no flicker.
    kinds(read(), still ? 6 : time).forEach((kind, i) => {
      if (kind !== last[i]) { last[i] = kind; since[i] = time; }
      const [r, g, b, power] = LIGHT[kind];
      const age = time - since[i]!;
      let level = power;
      if (!still) {
        // A tube stutters when it strikes, and keeps stuttering while its message is being retried.
        if (kind !== "empty" && age < 0.5) level *= noise(i, Math.floor(time * 26)) > 0.45 - age * 0.5 ? 1 : 0.18;
        else if (kind === "retry" && noise(i, Math.floor(time * 11)) > 0.9) level *= 0.22;
        else if (kind === "empty") level += 0.05 * Math.max(0, Math.sin(time * 0.9 - i * 0.05));
        else level *= 0.94 + 0.06 * Math.sin(time * 2.1 + i * 0.7);
      }
      light.set([r, g, b, level], i * 4);
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, lights);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, light);
    pointer.atX += (pointer.x - pointer.atX) * 0.05;
    pointer.atY += (pointer.y - pointer.atY) * 0.05;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const drift = still ? 0 : Math.sin(time * 0.13) * 0.25;
    gl.uniform2f(at.size, w, h);
    gl.uniform3f(at.eye, drift + pointer.atX * 0.45, 1.15 + pointer.atY * 0.18, 0);
    gl.uniform1f(at.yaw, -0.06 + pointer.atX * 0.02);
    gl.uniform1f(at.focal, w > h ? Math.max(h * 0.86, w * 0.5) : h * 0.5);
    gl.uniform2f(at.centre, w * (w > h ? 0.58 : 0.42), h * (w > h ? 0.42 : 0.31));
    gl.uniform1f(at.dpr, dpr);
    gl.uniform1f(at.time, still ? 0 : time);
    for (const side of [-1, 1]) {
      gl.uniform1f(at.mirror, side);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, TUBES);
    }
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
  const move = (e: PointerEvent) => { pointer.x = (e.clientX / window.innerWidth) * 2 - 1; pointer.y = 1 - (e.clientY / window.innerHeight) * 2; };
  if (!still) window.addEventListener("pointermove", move, { passive: true });
  const refresh = still ? setInterval(wake, 700) : undefined;
  return () => {
    dead = true;
    cancelAnimationFrame(frame);
    clearInterval(refresh);
    seen.disconnect();
    resized.disconnect();
    window.removeEventListener("pointermove", move);
  };
}

/** Two hundred neon tubes, each lit by the state of one real message. */
export function Neon({ state, className }: { state: BoardState | null; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(state);
  const [failed, setFailed] = useState(false);
  useEffect(() => { latest.current = state; }, [state]);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const stop = start(canvas, () => latest.current, matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (!stop) { setFailed(true); return; }
    const lost = () => setFailed(true);
    canvas.addEventListener("webglcontextlost", lost);
    return () => { canvas.removeEventListener("webglcontextlost", lost); stop(); };
  }, []);
  if (failed) return <div className={`${className} grid content-end`}><div className="shell pb-8"><Board state={state} /></div></div>;
  const c = state?.counts;
  const label = c?.accepted
    ? `${c.accepted} messages: ${c.delivered} delivered, ${c.pending + c.in_flight} waiting, ${c.attention} set aside for a person.`
    : "Animated preview: a curtain of neon tubes, one per message. They turn green when delivered and amber while retrying.";
  return <canvas ref={ref} role="img" aria-label={label} className={className} />;
}
