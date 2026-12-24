"use client";

import { Button, Chip } from "@heroui/react";
import {
  formatCost,
  formatNumber,
  formatTokens,
} from "@workspace/usage/format";
import type { UsageBreakdownRow } from "@workspace/usage/types";
import { useState } from "react";
import { ProviderLogo } from "./provider-logo";
import {
  type BreakdownNames,
  rowDisplayName,
  rowProviders,
} from "./usage-breakdown-rows";
import { UsageModelProfileButton } from "./usage-model-profile-button";

interface UsageBreakdownListProps {
  rows: UsageBreakdownRow[];
  viewId: string;
  names: BreakdownNames;
  /** Opens a model's profile drawer. */
  onOpenProfile: (model: string) => void;
  openWeightModelIds?: ReadonlySet<string>;
  /** Rows shown before "Show all". */
  limit?: number;
}

/**
 * Layout for the Explorer below `lg`: two lines a row instead of a wide
 * grid that would scroll sideways. Same filtered, sorted rows as the grid,
 * capped so the list does not become most of the page.
 */
export function UsageBreakdownList({
  rows,
  viewId,
  names,
  onOpenProfile,
  openWeightModelIds,
  limit = 10,
}: Readonly<UsageBreakdownListProps>) {
  const [isExpanded, setIsExpanded] = useState(false);

  if (rows.length === 0) {
    return (
      <p className="py-8 text-center text-muted text-sm">
        No results match your filters.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y divide-border">
        {(isExpanded ? rows : rows.slice(0, limit)).map((row) => {
          const name = rowDisplayName(row, viewId, names);
          const providers = rowProviders(row)
            .map((provider) => names.providerDisplayNames[provider] ?? provider)
            .join(", ");

          return (
            <li className="flex flex-col gap-2 py-2" key={row.key}>
              <div className="flex items-center gap-2">
                {viewId === "agent" ? null : (
                  <ProviderLogo
                    provider={
                      viewId === "provider" ? row.key : rowProviders(row)[0]
                    }
                  />
                )}
                <div className="flex min-w-0 grow flex-col">
                  <span className="flex items-center gap-2">
                    <span className="truncate font-medium text-sm">{name}</span>
                    {viewId === "model" && openWeightModelIds?.has(row.key) ? (
                      <Chip className="shrink-0" size="sm" variant="soft">
                        Open Weights
                      </Chip>
                    ) : null}
                  </span>
                  {viewId !== "provider" && providers ? (
                    <span
                      className={
                        // Models show their provider's logo instead.
                        viewId === "model"
                          ? "sr-only"
                          : "truncate text-muted text-xs"
                      }
                    >
                      {providers}
                    </span>
                  ) : null}
                  <span className="truncate text-muted text-xs tabular-nums">
                    {formatCost(row.costPerMillionTokens)} / 1M ·{" "}
                    {formatNumber(row.messages)} messages
                  </span>
                </div>
                <div className="flex shrink-0 flex-col text-right tabular-nums">
                  <span className="font-medium text-sm">
                    {formatTokens(row.tokens)}
                  </span>
                  <span className="text-muted text-xs">
                    {formatCost(row.cost)}
                  </span>
                </div>
                {viewId === "model" ? (
                  <UsageModelProfileButton
                    label={name}
                    onPress={() => onOpenProfile(row.key)}
                  />
                ) : null}
              </div>
              {row.providerRows ? (
                <ul className="flex flex-col gap-2 border-border border-s ps-4 text-xs">
                  {row.providerRows.map((providerRow) => (
                    <li
                      className="flex justify-between gap-2"
                      key={providerRow.provider}
                    >
                      <span className="text-muted">
                        {names.providerDisplayNames[
                          providerRow.provider ?? ""
                        ] ?? providerRow.provider}
                      </span>
                      <span className="tabular-nums">
                        {formatTokens(providerRow.tokens)} ·{" "}
                        {formatCost(providerRow.cost)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      {rows.length > limit && (
        <Button
          aria-expanded={isExpanded}
          className="self-start"
          onPress={() => setIsExpanded((value) => !value)}
          size="sm"
          variant="outline"
        >
          {isExpanded ? "Show fewer rows" : `Show all ${rows.length} rows`}
        </Button>
      )}
    </div>
  );
}
