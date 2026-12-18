import { Icon } from "@/components/ui";
import { AccountMenu } from "./AccountMenu";
import styles from "./layout.module.css";

export function Header({ onToggleMenu }: { onToggleMenu: () => void }) {
  return (
    <header className={styles.header}>
      <button
        className={`${styles.menuBtn} ${styles.iconBtn ?? ""}`}
        onClick={onToggleMenu}
        aria-label="Open menu"
        style={{ background: "transparent", border: "none", cursor: "pointer", color: "inherit" }}
      >
        <Icon name="menu" size={22} />
      </button>
      <div style={{ flex: 1 }} />
      <div className={styles.headerActions}>
        <AccountMenu />
      </div>
    </header>
  );
}
