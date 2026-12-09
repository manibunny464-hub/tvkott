"use client";

import { useState } from "react";
import Header from "./Header";
import OffcanvasMenu from "./OffcanvasMenu";
import Footer from "./Footer";
import styles from "./legal-page.module.css";

export default function LegalPageShell({ children }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className={`tvk-landing ${styles.shell}`}>
      <Header sectionBase="/" onOpenMenu={() => setMenuOpen(true)} />
      <OffcanvasMenu sectionBase="/" isOpen={menuOpen} onClose={() => setMenuOpen(false)} />
      <main className={styles.main}>{children}</main>
      <Footer sectionBase="/" />
    </div>
  );
}
