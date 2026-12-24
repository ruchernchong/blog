"use client";

import { Button } from "@heroui/react";
import { type ReactNode, useState } from "react";

interface UsageModelCostsRowsProps {
  /** Server-rendered `<thead>`. */
  head: ReactNode;
  /** Server-rendered `<tr>` rows, costliest model first. */
  rows: ReactNode[];
  /** Rows shown before "Show all". */
  initialCount: number;
}

/**
 * Keeps the cost table compact while still reaching every model: it shows the
 * costliest few, and "Show all" reveals the rest along with their profile
 * buttons, the page's only entry point to those models' profiles.
 */
export function UsageModelCostsRows({
  head,
  rows,
  initialCount,
}: Readonly<UsageModelCostsRowsProps>) {
  const [expanded, setExpanded] = useState(false);
  const hidden = rows.length - initialCount;

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm [&_th]:whitespace-nowrap">
          {head}
          <tbody>{expanded ? rows : rows.slice(0, initialCount)}</tbody>
        </table>
      </div>
      {hidden > 0 ? (
        <Button
          aria-expanded={expanded}
          className="self-start"
          onPress={() => setExpanded((value) => !value)}
          size="sm"
          variant="outline"
        >
          {expanded ? "Show fewer models" : `Show all ${rows.length} models`}
        </Button>
      ) : null}
    </div>
  );
}
