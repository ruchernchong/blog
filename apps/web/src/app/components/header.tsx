"use client";

import { cn } from "@heroui/react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoMark } from "@/components/logo-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { navLinks } from "@/config";

const links: { title: string; href: Route }[] = [
  { title: "Home", href: "/" },
  ...navLinks,
];

/** Scrolls the nav pill so the current page's link clears its faded edges. */
function centreInNav(link: HTMLAnchorElement | null) {
  const nav = link?.parentElement;
  if (!nav) return;
  const linkBox = link.getBoundingClientRect();
  const navBox = nav.getBoundingClientRect();
  nav.scrollLeft +=
    linkBox.left + linkBox.width / 2 - (navBox.left + navBox.width / 2);
}

export function Header() {
  const pathname = usePathname();

  return (
    <header className="flex justify-center px-4 pt-10">
      <div className="flex max-w-full items-center gap-0.5 rounded-full border border-border bg-surface p-1.5">
        <Link href="/" aria-label="Home" className="mr-1 flex shrink-0">
          <LogoMark size={30} />
        </Link>
        <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto [mask-image:linear-gradient(to_right,transparent,black_12px,black_calc(100%-12px),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {links.map(({ title, href }) => {
            const isActive =
              pathname === href || (pathname.startsWith(href) && href !== "/");

            return (
              <Link
                key={title}
                href={href}
                // Runs when a link becomes the active one, on load and on
                // navigation. Phones cannot fit every link.
                ref={isActive ? centreInNav : undefined}
                className={cn(
                  "shrink-0 rounded-full px-3 py-1.5 text-sm transition-colors",
                  isActive
                    ? "bg-default font-semibold text-foreground"
                    : "font-medium text-muted hover:text-foreground",
                )}
              >
                {title}
              </Link>
            );
          })}
        </div>
        <div className="shrink-0">
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
