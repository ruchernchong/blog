"use client";

import { Tabs } from "@heroui/react";
import { useQueryState, useQueryStates } from "nuqs";
import { type ReactNode, useState } from "react";
import { USAGE_TABS, type UsageTab, usageParsers } from "../searchParams";

interface UsageDetailsProps {
  /** Server-rendered section for each tab. Only the open one is mounted. */
  sections: Record<UsageTab, ReactNode>;
}

const TAB_LABELS: Record<UsageTab, ReactNode> = {
  stack: "Stack",
  cost: "Cost",
  // Four full labels do not fit across a phone.
  cache: (
    <span className="whitespace-nowrap">
      Cache<span className="hidden sm:inline"> &amp; effort</span>
    </span>
  ),
  explorer: "Explorer",
};

const { view, q, provider, free, open, sort, dir } = usageParsers;
const explorerParsers = { view, q, provider, free, open, sort, dir };

interface UsageDetailsViewProps extends UsageDetailsProps {
  tab: UsageTab;
  onTabChange?: (tab: UsageTab) => void;
}

function UsageDetailsView({
  sections,
  tab,
  onTabChange,
}: Readonly<UsageDetailsViewProps>) {
  return (
    <Tabs
      onSelectionChange={(key) => onTabChange?.(key as UsageTab)}
      selectedKey={tab}
      variant="secondary"
    >
      <Tabs.ListContainer>
        <Tabs.List aria-label="Usage details">
          {USAGE_TABS.map((id) => (
            <Tabs.Tab id={id} key={id}>
              {TAB_LABELS[id]}
              <Tabs.Indicator />
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.ListContainer>
      {USAGE_TABS.map((id) => (
        <Tabs.Panel className="px-0 pt-8" id={id} key={id}>
          {sections[id]}
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}

/**
 * The page's reference sections, one at a time, so reaching any of them does
 * not mean scrolling past the rest. The open tab lives in `?tab=`.
 */
export function UsageDetails({ sections }: Readonly<UsageDetailsProps>) {
  const [tab, setTab] = useQueryState(
    "tab",
    usageParsers.tab.withOptions({ history: "replace" }),
  );
  const [explorerState] = useQueryStates(explorerParsers);
  // A link shared before there were tabs can carry Explorer filters and no
  // `?tab=`. Decided once, so clearing the last filter does not switch tabs.
  const [initialTab] = useState<UsageTab>(() =>
    Object.entries(explorerParsers).some(
      ([key, parser]) =>
        explorerState[key as keyof typeof explorerParsers] !==
        parser.defaultValue,
    )
      ? "explorer"
      : USAGE_TABS[0],
  );

  return (
    <UsageDetailsView
      onTabChange={setTab}
      sections={sections}
      tab={tab ?? initialTab}
    />
  );
}

/** Suspense fallback: the first tab, prerendered before the URL is readable. */
export function UsageDetailsFallback({
  sections,
}: Readonly<UsageDetailsProps>) {
  return <UsageDetailsView sections={sections} tab={USAGE_TABS[0]} />;
}
