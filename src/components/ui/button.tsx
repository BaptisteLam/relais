// Adapted from shadcn/ui (MIT).
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-ink text-black hover:bg-white",
        outline: "border border-line-strong bg-ground text-ink hover:bg-raised",
        ghost: "text-soft hover:bg-raised hover:text-ink",
        danger: "border border-bad/50 bg-ground text-bad hover:bg-bad/10",
      },
      size: { sm: "h-9 px-4 text-sm", default: "h-10 px-5 text-sm", lg: "h-12 px-7 text-base" },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export function Button({
  className, variant, size, asChild = false, ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
