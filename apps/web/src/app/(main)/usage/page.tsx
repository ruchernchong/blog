import type { UsageProfile } from "@workspace/usage/types";
import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { Suspense } from "react";
import globalMetadata from "@/app/metadata";
import {
  getModelDisplayNames,
  getOpenWeightModelIds,
  getProviderDisplayNames,
} from "@/lib/queries/models";
import { getUsageProfile } from "@/lib/queries/usage";
import {
  type BreakdownView,
  UsageBreakdown,
  UsageBreakdownFallback,
} from "./components/usage-breakdown";
import { UsageCache } from "./components/usage-cache";
import { UsageEffortLevels } from "./components/usage-effort-levels";
import { UsageHeatmap } from "./components/usage-heatmap";
import { UsageHero } from "./components/usage-hero";
import { UsageHighDays } from "./components/usage-high-days";
import { UsageLastUpdated } from "./components/usage-last-updated";
import { UsageModelDrawer } from "./components/usage-model-drawer";
import { UsagePeriod } from "./components/usage-period";
import { UsageStackShift } from "./components/usage-stack-shift";

const title = "Usage";
const description =
  "The API equivalent of my AI coding agents at provider list prices. Tokens, cost, and reasoning effort. Not what I paid. Aggregates only.";
const canonical = "/usage";

export const metadata: Metadata = {
  title,
  description,
  openGraph: {
    ...globalMetadata.openGraph,
    title,
    description,
    url: canonical,
  },
  twitter: {
    ...globalMetadata.twitter,
    title,
    description,
  },
  alternates: {
    canonical,
  },
};

export const ensureStatic = "navigation";

export default async function UsagePage() {
  "use cache";
  // Refreshed on demand: ingest revalidates the `usage` tag only when it wrote rows.
  cacheLife("max");

  const profile = await getUsageProfile();
  const [providerDisplayNames, modelDisplayNames, openWeightModelIds] =
    await Promise.all([
      getProviderDisplayNames(getUsageProviderIds(profile)),
      getModelDisplayNames(getUsageModelIds(profile)),
      getOpenWeightModelIds(getUsageModelIds(profile)),
    ]);

  const breakdownProps = {
    providerDisplayNames,
    modelDisplayNames,
    openWeightModelIds,
    title: "Explorer",
    views: getBreakdownViews(profile),
  };
  return (
    // Each view that reads the URL (nuqs, so useSearchParams) sits inside a
    // Suspense boundary, as Cache Components needs. Its fallback is the view's
    // default state, so everything is in the prerendered HTML.
    <div className="flex w-full flex-col gap-8">
      <UsageHero
        lastUpdated={
          profile.lastUpdated ? (
            <UsageLastUpdated date={profile.lastUpdated} />
          ) : null
        }
        summary={profile.summary}
      />

      {/* The Explorer leads; the rest is arranged so more fits on a screen. */}
      <div className="grid gap-8 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <Suspense fallback={<UsageBreakdownFallback {...breakdownProps} />}>
            <UsageBreakdown {...breakdownProps} />
          </Suspense>
        </div>
        <div className="grid min-w-0 content-start gap-8 md:grid-cols-2 xl:grid-cols-1">
          <UsagePeriod
            comparisons={profile.periods}
            modelDisplayNames={modelDisplayNames}
          />
          <UsageHighDays days={profile.summary.highUsageDays} />
          <UsageCache
            cacheSavings={profile.cacheSavings}
            className="md:col-span-2 xl:col-span-1"
            tokenMix={profile.tokenMix}
          />
        </div>
      </div>

      <UsageHeatmap
        bestDay={profile.summary.bestDay}
        contributions={profile.contributions}
        modelDisplayNames={modelDisplayNames}
      />

      <div className="grid gap-8 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <UsageStackShift
            modelDisplayNames={modelDisplayNames}
            weeklyShare={profile.weeklyShare}
          />
        </div>
        {profile.effort ? <UsageEffortLevels effort={profile.effort} /> : null}
      </div>

      <Suspense>
        <UsageModelDrawer
          byModel={profile.byModel}
          modelDisplayNames={modelDisplayNames}
          providerDisplayNames={providerDisplayNames}
        />
      </Suspense>
    </div>
  );
}

function getBreakdownViews(profile: UsageProfile): BreakdownView[] {
  return [
    {
      id: "model",
      label: "Model",
      description: "Tokens and API-equivalent cost grouped by model",
      rows: profile.byModel,
    },
    {
      id: "provider",
      label: "Provider",
      description: "Tokens and API-equivalent cost grouped by provider",
      rows: profile.byProvider,
    },
    {
      id: "agent",
      label: "Agent",
      description: "Tokens and API-equivalent cost grouped by agent",
      rows: profile.byAgent,
    },
  ];
}

function getUsageProviderIds(profile: UsageProfile) {
  return [
    ...new Set([
      ...profile.summary.providers,
      ...profile.byProvider.map((row) => row.key),
      ...profile.byModel.flatMap((row) => [
        ...(row.provider ? [row.provider] : []),
        ...row.providers,
      ]),
    ]),
  ].sort((a, b) => a.localeCompare(b));
}

function getUsageModelIds(profile: UsageProfile) {
  return [
    ...new Set([
      ...profile.summary.models,
      ...profile.byModel.map((row) => row.key),
    ]),
  ].sort((a, b) => a.localeCompare(b));
}
