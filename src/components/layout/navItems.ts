import type { IconName } from "@/components/ui";

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  /** Optional group heading shown above this item in the sidebar. */
  group?: string;
  /** Show in the compact mobile bottom bar. */
  mobile?: boolean;
}

/**
 * Single source of truth for navigation. The app has two SURFACES on the same
 * content sections: the Dashboard (progress + study & verify) and Explore
 * (consult the content). Under them sit the TOOLS — practice that runs across
 * sections rather than inside one. They were reachable only from a Dashboard
 * tile, which nobody found, so they get their own group here.
 */
export const navItems: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: "monitor", mobile: true },
  { to: "/explore", label: "Explore", icon: "book", mobile: true },
  { to: "/daily", label: "Parole del giorno", icon: "sun", group: "Allenamento", mobile: true },
  { to: "/review", label: "Ripasso", icon: "repeat", mobile: true },
  { to: "/shadow", label: "Ascolta e ripeti", icon: "mic", mobile: true },
];
