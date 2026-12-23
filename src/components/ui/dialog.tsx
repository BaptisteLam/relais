// Adapted from shadcn/ui (MIT).
import { X } from "lucide-react";
import { Dialog as Radix } from "radix-ui";
import type { ReactNode } from "react";

export function Dialog({ open, onOpenChange, title, description, children }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: ReactNode; children: ReactNode;
}) {
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className="overlay fixed inset-0 z-40 bg-black/70 backdrop-blur-sm" />
        <Radix.Content {...(description ? {} : { "aria-describedby": undefined })}
          className="dialog fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-1/2 overflow-y-auto rounded-xl border border-line-strong bg-panel p-6 outline-none">
          <Radix.Title className="pr-10 text-xl font-medium tracking-tight">{title}</Radix.Title>
          {description && <Radix.Description className="mt-2 text-sm text-soft">{description}</Radix.Description>}
          <div className="mt-5">{children}</div>
          <Radix.Close aria-label="Close" className="absolute top-3 right-3 grid size-10 place-items-center rounded-full text-soft hover:bg-raised hover:text-ink"><X className="size-4" /></Radix.Close>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
