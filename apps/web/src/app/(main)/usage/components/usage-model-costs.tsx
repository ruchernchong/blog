import { formatCost, formatNumber, formatShare } from "@workspace/usage/format";
import { deriveModelCharacter } from "@workspace/usage/model-character";
import type { UsageBreakdownRow } from "@workspace/usage/types";
import { format, parseISO } from "date-fns";
import { Suspense } from "react";
import { UsageModelCostsRows } from "./usage-model-costs-rows.client";
import {
  UsageModelProfileButton,
  UsageModelProfileButtonFallback,
} from "./usage-model-profile-button.client";
import { UsageSection } from "./usage-section";

interface UsageModelCostsProps {
  byModel: UsageBreakdownRow[];
  modelDisplayNames: Record<string, string>;
  /** How many of the costliest models show before "Show all". */
  limit?: number;
}

const DASH = "–";

/**
 * "Where the money goes": models ranked by API-equivalent cost, each with its
 * share of the total. Phones keep the model, cost and profile button; the
 * other columns are in the profile.
 */
export function UsageModelCosts({
  byModel,
  modelDisplayNames,
  limit = 8,
}: Readonly<UsageModelCostsProps>) {
  const rows = byModel
    .filter((row) => row.tokens > 0)
    // Unpriced models have no place in the ranking, so they go last.
    .sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1));
  const totalCost = rows.reduce((sum, row) => sum + (row.cost ?? 0), 0);
  const highestCost = rows[0]?.cost ?? 0;

  return (
    <UsageSection
      description="Models ranked by API-equivalent cost. Open a profile for a model's full history."
      id="money"
      title="Where the money goes"
    >
      {rows.length === 0 ? (
        <p className="text-muted text-sm">No model usage yet.</p>
      ) : (
        <UsageModelCostsRows
          head={
            <thead className="text-muted text-xs uppercase tracking-wider">
              <tr className="border-border border-b">
                <th className="py-2 pr-4 font-medium" scope="col">
                  Model
                </th>
                <th
                  className="py-2 pr-4 text-right font-medium md:text-left"
                  scope="col"
                >
                  API equivalent
                </th>
                <th
                  className="hidden py-2 pr-4 text-right font-medium md:table-cell"
                  scope="col"
                >
                  $ / 1M tokens
                </th>
                <th
                  className="hidden py-2 pr-4 text-right font-medium xl:table-cell"
                  scope="col"
                >
                  Cache hit
                </th>
                <th
                  className="hidden py-2 pr-4 text-right font-medium xl:table-cell"
                  scope="col"
                >
                  Active days
                </th>
                <th
                  className="hidden py-2 pr-4 text-right font-medium md:table-cell"
                  scope="col"
                >
                  Last used
                </th>
                <th className="py-2 font-medium" scope="col">
                  <span className="sr-only">Profile</span>
                </th>
              </tr>
            </thead>
          }
          initialCount={limit}
          rows={rows.map((row) => {
            const label = modelDisplayNames[row.key] ?? row.key;
            const share =
              row.cost !== null && totalCost > 0 ? row.cost / totalCost : null;
            const { cacheHitRate } = deriveModelCharacter(row);

            return (
              <tr
                className="border-border border-b last:border-0"
                key={row.key}
              >
                <th
                  className="max-w-36 truncate py-2 pr-4 font-medium sm:max-w-56 md:max-w-44 lg:max-w-56"
                  scope="row"
                  title={row.key}
                >
                  {label}
                </th>
                <td className="py-2 pr-4 text-right tabular-nums md:text-left">
                  <div className="flex items-center justify-end gap-4 md:justify-start">
                    {/* Bar and figure say the same thing, so only one is read. */}
                    <div
                      aria-hidden="true"
                      className="hidden h-2 w-16 md:block lg:w-44 xl:w-56"
                    >
                      <div
                        className="h-full rounded-r-sm bg-[var(--chart-3)]"
                        // Against the costliest model, so the ranking uses the
                        // full width; the percentage is of the total.
                        style={{
                          width: `${highestCost > 0 ? ((row.cost ?? 0) / highestCost) * 100 : 0}%`,
                        }}
                      />
                    </div>
                    <span>{formatCost(row.cost)}</span>
                    {share !== null && (
                      <span className="hidden text-muted sm:inline">
                        {formatShare(share)}
                      </span>
                    )}
                  </div>
                </td>
                <td className="hidden py-2 pr-4 text-right tabular-nums md:table-cell">
                  {formatCost(row.costPerMillionTokens)}
                </td>
                <td className="hidden py-2 pr-4 text-right tabular-nums xl:table-cell">
                  {cacheHitRate === null ? DASH : formatShare(cacheHitRate)}
                </td>
                <td className="hidden py-2 pr-4 text-right tabular-nums xl:table-cell">
                  {formatNumber(row.activeDays)}
                </td>
                <td className="hidden py-2 pr-4 text-right tabular-nums md:table-cell">
                  {format(parseISO(row.lastUsed), "dd/MM/yyyy")}
                </td>
                <td className="py-2 text-right">
                  {/* nuqs reads the URL, so the button needs a Suspense
                      boundary to keep the section in the static shell. */}
                  <Suspense fallback={<UsageModelProfileButtonFallback />}>
                    <UsageModelProfileButton label={label} model={row.key} />
                  </Suspense>
                </td>
              </tr>
            );
          })}
        />
      )}
    </UsageSection>
  );
}
