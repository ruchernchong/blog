import { Button } from "@heroui/react";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

interface UsageModelProfileButtonProps {
  label: string;
  onPress: () => void;
}

/** Explicit way into a model's profile; only the arrow shows below `lg`. */
export function UsageModelProfileButton({
  label,
  onPress,
}: Readonly<UsageModelProfileButtonProps>) {
  return (
    <Button
      aria-label={`View profile for ${label}`}
      className="min-w-0 gap-2 px-2"
      onPress={onPress}
      size="sm"
      variant="ghost"
    >
      <span className="hidden lg:inline">Profile</span>
      <HugeiconsIcon icon={ArrowRight01Icon} size={14} strokeWidth={2} />
    </Button>
  );
}
