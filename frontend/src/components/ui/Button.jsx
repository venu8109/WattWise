import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

const buttonStyles = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-accent text-white shadow-lg shadow-accent/20 hover:-translate-y-0.5 hover:shadow-xl",
        secondary: "border border-line bg-surface text-ink hover:border-accent/40 hover:bg-accent-soft",
        ghost: "text-muted hover:bg-accent-soft hover:text-ink",
      },
      size: {
        default: "h-12 px-5",
        sm: "h-9 px-3 text-xs",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  },
);

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export function Button({ asChild = false, className, size, variant, ...props }) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      className={cn(buttonStyles({ size, variant }), className)}
      {...props}
    />
  );
}
