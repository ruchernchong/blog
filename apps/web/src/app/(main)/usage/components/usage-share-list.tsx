import { formatShare } from "@workspace/usage/format";

export interface UsageShare {
  key: string;
  label: string;
  /** Formatted amount, shown before its percentage. */
  value: string;
  /** 0 to 1, of the whole the list adds up to. */
  share: number;
}

/**
 * Labelled bars for parts of a whole. One hue throughout: the label names the
 * part and the length gives its size, so colour has nothing left to say.
 */
export function UsageShareList({
  label,
  shares,
}: Readonly<{
  /** Names the list for assistive tech. */
  label: string;
  shares: UsageShare[];
}>) {
  return (
    <ul aria-label={label} className="flex flex-col gap-2">
      {shares.map(({ key, label, value, share }) => (
        <li className="flex flex-col text-sm" key={key}>
          <div className="flex items-baseline justify-between gap-4">
            <span>{label}</span>
            <span className="text-muted tabular-nums">
              {value} ({formatShare(share)})
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-default">
            <div
              className="h-full bg-[var(--chart-3)]"
              style={{ width: `${share * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
