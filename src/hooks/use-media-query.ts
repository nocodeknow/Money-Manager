import { useEffect, useState } from "react";

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);

  return matches;
}

/** Mobile/tablet shell breakpoint (< 1024px): replaces the desktop sidebar with top bar + bottom nav. */
export function useIsMobileShell(): boolean {
  return useMediaQuery("(max-width: 1023px)");
}

/** Compact viewport breakpoint (< 768px): switches wide tables to stacked mobile cards/rows. */
export function useIsCompactViewport(): boolean {
  return useMediaQuery("(max-width: 767px)");
}
