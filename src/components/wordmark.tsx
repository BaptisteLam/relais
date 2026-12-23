import { useEffect, useRef, useState, type CSSProperties } from "react";

/** One letter per entry, on the same seven rows. */
const LETTERS = [
  ["1111.", "1...1", "1...1", "1111.", "1.1..", "1..1.", "1...1"],
  [".....", ".....", ".111.", "1...1", "11111", "1....", ".1111"],
  ["1", "1", "1", "1", "1", "1", "1"],
  [".....", ".....", ".111.", "....1", ".1111", "1...1", ".1111"],
  ["2", ".", "1", "1", "1", "1", "1"],
  [".....", ".....", ".1111", "1....", ".111.", "....1", "1111."],
];
const ROWS = 7;
const COLUMNS = LETTERS.reduce((n, letter) => n + letter[0]!.length + 1, -1);

interface Cell { x: number; y: number; lamp: boolean }
interface Piece { cells: Cell[]; order: number; tone: number }

/** Cuts every letter into pieces of up to four touching cells, from the floor up: the order they land in. */
function cut(): Piece[] {
  const pieces: Piece[] = [];
  let left = 0;
  LETTERS.forEach((letter, l) => {
    const free = new Map<string, Cell>();
    letter.forEach((row, y) => [...row].forEach((c, x) => {
      if (c !== ".") free.set(`${x},${y}`, { x: left + x, y, lamp: c === "2" });
    }));
    const from = left;
    let nth = 0;
    for (let y = ROWS - 1; y >= 0; y--) for (let x = 0; x < letter[0]!.length; x++) {
      const start = free.get(`${x},${y}`);
      if (!start) continue;
      free.delete(`${x},${y}`);
      const cells = [start];
      for (let i = 0; i < cells.length && cells.length < 4; i++) {
        for (const [dx, dy] of [[1, 0], [0, -1], [-1, 0], [0, 1]] as const) {
          const key = `${cells[i]!.x - from + dx},${cells[i]!.y + dy}`;
          const next = free.get(key);
          if (!next || cells.length === 4) continue;
          free.delete(key);
          cells.push(next);
        }
      }
      pieces.push({ cells, order: nth * 3 + l, tone: (nth++ + l) % 3 });
    }
    left += letter[0]!.length + 1;
  });
  return pieces;
}
const PIECES = cut();

/** The name in lit cubes. The pieces fall into place when it comes into view, and each cube turns under the pointer. */
export function Wordmark({ className = "" }: { className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry!.isIntersecting) return;
      setLanded(true);
      seen.disconnect();
    }, { threshold: 0.35 });
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, []);
  const turn = (event: React.PointerEvent) => {
    (event.target as Element).closest(".cubelet")?.setAttribute("data-turn", "");
  };
  const rest = (event: React.AnimationEvent) => {
    if (event.animationName === "turn") (event.target as Element).parentElement?.removeAttribute("data-turn");
  };
  return (
    <div className={`cubes ${className}`} style={{ "--columns": COLUMNS } as CSSProperties} aria-hidden="true">
      <div ref={box} className="cubes-floor" data-landed={landed || undefined} onPointerOver={turn} onAnimationEnd={rest}>
        {PIECES.map(({ cells, order, tone }) => (
          <div key={`${cells[0]!.x},${cells[0]!.y}`} className="piece" style={{ "--order": order } as CSSProperties}>
            {cells.map(({ x, y, lamp }) => (
              <div key={`${x},${y}`} className="cubelet" data-tone={lamp ? "lamp" : tone} style={{ "--x": x, "--y": y } as CSSProperties}>
                <div className="cubelet-body"><i /><i /></div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
