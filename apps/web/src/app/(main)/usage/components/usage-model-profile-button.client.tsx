"use client";

import { Button } from "@heroui/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQueryState } from "nuqs";
import { usageParsers } from "../searchParams";

interface UsageModelProfileButtonProps {
  model: string;
  label: string;
}

/**
 * Explicit "View profile" affordance for a model. Sets `?model=`, which the
 * page-level `UsageModelDrawer` reads, so a profile is also linkable.
 */
export function UsageModelProfileButton({
  model,
  label,
}: Readonly<UsageModelProfileButtonProps>) {
  const [, setModel] = useQueryState(
    "model",
    usageParsers.model.withOptions({ history: "replace" }),
  );

  return (
    <Button
      aria-label={`View profile for ${label}`}
      className="min-w-0 gap-2 px-2"
      onPress={() => void setModel(model)}
      size="sm"
      variant="ghost"
    >
      <span className="hidden sm:inline">View profile</span>
      <HugeiconsIcon icon={ArrowRight01Icon} size={14} strokeWidth={2} />
    </Button>
  );
}

/** Same footprint as the button, for the Suspense fallback. */
export function UsageModelProfileButtonFallback() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-8 w-8 px-2 text-muted text-sm sm:w-auto"
    >
      <span className="hidden sm:inline">View profile</span>
    </span>
  );
}
