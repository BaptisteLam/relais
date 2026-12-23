import { useEffect, useRef, useState } from "react";
import type { BoardState } from "@/components/board.tsx";
import { start, type Mood } from "@/components/cube-scene.ts";

function moodOf(state: BoardState | null, down: boolean): Mood {
  const c = state?.counts;
  const waiting = (c?.pending ?? 0) + (c?.in_flight ?? 0);
  return { jammed: down, busy: !down && waiting > 0, accent: c?.attention ? "bad" : down ? "wait" : "ok" };
}

/** The black cube. It turns while messages pass, and jams when the wire is cut. */
export function Cube({ state, down, stage }: { state: BoardState | null; down: boolean; stage: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null), stageRef = useRef<HTMLDivElement>(null);
  const mood = useRef(moodOf(state, down));
  const [failed, setFailed] = useState(false);
  useEffect(() => { mood.current = moodOf(state, down); }, [state, down]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !stageRef.current) return;
    const stop = start(canvas, stageRef.current, () => mood.current, matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (!stop) { setFailed(true); return; }
    const lost = () => setFailed(true);
    canvas.addEventListener("webglcontextlost", lost);
    return () => { canvas.removeEventListener("webglcontextlost", lost); stop(); };
  }, []);
  return (
    <>
      {!failed && <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 h-full w-full" />}
      <div ref={stageRef} role="img" aria-label="A black cube whose slices turn. Its lit cells draw the Relais logo." className={`touch-pan-y select-none ${failed ? "grid place-items-center" : "cursor-grab active:cursor-grabbing"} ${stage}`}>
        {failed && <img src="/icon.svg" alt="" className="size-40" />}
      </div>
    </>
  );
}
