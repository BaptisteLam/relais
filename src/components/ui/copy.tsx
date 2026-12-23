import { Check, Copy as CopyIcon } from "lucide-react";
import { useState } from "react";

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" aria-label={done ? "Copied" : label} title={label}
      onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}
      className="grid size-9 shrink-0 place-items-center rounded-md text-soft transition-colors hover:bg-raised hover:text-ink">
      {done ? <Check className="size-4 text-ok" /> : <CopyIcon className="size-4" />}
    </button>
  );
}

export function Code({ text, label }: { text: string; label: string }) {
  return (
    <div className="flex min-w-0 items-start rounded-md border border-line bg-ground">
      <pre tabIndex={0} className="min-w-0 flex-1 overflow-x-auto p-3 font-mono text-[0.8125rem] leading-relaxed">{text}</pre>
      <div className="p-1"><CopyButton text={text} label={label} /></div>
    </div>
  );
}
