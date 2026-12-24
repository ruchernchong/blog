import { providerLogoUrl } from "@workspace/usage/providers";
import Image from "next/image";

/** Decorative: name the provider in text wherever it matters. */
export function ProviderLogo({ provider }: Readonly<{ provider: string }>) {
  return (
    <Image
      alt=""
      aria-hidden
      className="size-6 shrink-0 opacity-80 dark:invert"
      height={24}
      src={providerLogoUrl(provider)}
      unoptimized
      width={24}
    />
  );
}
