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
export function UsageShareList({ shares }: Readonly<{ shares: UsageShare[] }>) {
  return (
    <ul className="flex flex-col gap-4">
      {shares.map(({ key, label, value, share }) => (
        <li className="flex flex-col gap-2 text-sm" key={key}>
          <div className="flex items-baseline justify-between gap-4">
            <span>{label}</span>
            <span className="text-muted tabular-nums">
              {value} ({formatShare(share)})
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-default">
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
