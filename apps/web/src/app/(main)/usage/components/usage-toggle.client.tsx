"use client";

import { Segment } from "@heroui-pro/react/segment";

interface UsageToggleOption<T extends string | number> {
  value: T;
  label: string;
}

interface UsageToggleProps<T extends string | number> {
  /** Names the group for assistive tech, e.g. "Period". */
  label: string;
  options: UsageToggleOption<T>[];
  value: T;
  onChange: (value: T) => void;
}

/**
 * Small segmented switch for every view choice on the page.
 * Neutral on purpose: on this page coral belongs to the data.
 */
export function UsageToggle<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: Readonly<UsageToggleProps<T>>) {
  return (
    <Segment
      aria-label={label}
      className="w-fit"
      onSelectionChange={(key) => {
        const next = options.find((option) => option.value === key);
        if (next) onChange(next.value);
      }}
      selectedKey={value}
      size="sm"
    >
      {options.map((option) => (
        <Segment.Item id={option.value} key={option.value}>
          <Segment.Separator />
          {option.label}
        </Segment.Item>
      ))}
    </Segment>
  );
}
