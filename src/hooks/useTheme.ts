import { useEffect } from "react";

/**
 * Light or dark, decided by the device and nothing else.
 *
 * There used to be a button in the header that cycled light / dark / system.
 * It is gone: the phone already knows whether it is day or night, and asking
 * the same question twice is one control to understand for no decision worth
 * making. The stored preference is ignored — the app simply follows along,
 * including when the system flips while the page is open.
 */
function apply(dark: boolean): void {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function useTheme() {
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    apply(mq.matches);
    const onChange = (e: MediaQueryListEvent) => apply(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
}
