import { PLANS, type PlanId } from "@/core/plans.ts";

const CELL = 10_000;
const CELLS = PLANS.team.events / CELL;

/** A plan's monthly events, to scale: one cell is 10,000 events. */
export function PlanCells({ plan }: { plan: PlanId }) {
  const lit = PLANS[plan].events / CELL;
  return (
    <div aria-hidden="true" className="grid grid-cols-20 gap-[3px]">
      {Array.from({ length: CELLS }, (_, i) => (
        <span key={i} className={`aspect-square ${i < lit ? "cell-lit bg-ok" : "bg-raised"}`} style={i < lit ? { animationDelay: `${i * 9}ms` } : undefined} />
      ))}
    </div>
  );
}
