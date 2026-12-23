// Adapted from shadcn/ui (MIT).
import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input data-slot="input" className={cn(
    "h-10 w-full min-w-0 rounded-md border border-line-strong bg-ground px-3 text-base text-ink placeholder:text-faint aria-invalid:border-bad sm:text-sm", className)} {...props} />;
}

export function Field({ label, hint, error, ...props }: { label: string; hint?: ReactNode; error?: string | null } & ComponentProps<"input">) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <Input id={id} aria-invalid={!!error} aria-describedby={`${id}-note`} {...props} />
      <p id={`${id}-note`} role={error ? "alert" : undefined} className={cn("text-sm empty:hidden", error ? "text-bad" : "text-faint")}>{error ?? hint}</p>
    </div>
  );
}
