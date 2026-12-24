import { cn } from "@heroui/react";
import type { ReactNode } from "react";

interface UsageSectionProps {
  /** Anchor id; also labels the section for assistive tech. */
  id: string;
  title: string;
  description?: string;
  className?: string;
  children: ReactNode;
}

/**
 * Unboxed page section for `/usage`: a compact heading and an optional
 * one-line description over its content. Sections are
 * separated by whitespace rather than card borders.
 */
export function UsageSection({
  id,
  title,
  description,
  className,
  children,
}: Readonly<UsageSectionProps>) {
  const headingId = `${id}-heading`;

  return (
    <section
      aria-labelledby={headingId}
      className={cn("flex min-w-0 scroll-mt-24 flex-col gap-4", className)}
      id={id}
    >
      <div className="flex flex-col">
        <h2 className="font-semibold text-xl tracking-tight" id={headingId}>
          {title}
        </h2>
        {description && <p className="text-muted text-sm">{description}</p>}
      </div>
      {children}
    </section>
  );
}
