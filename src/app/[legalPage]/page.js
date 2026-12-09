import { notFound } from "next/navigation";
import sanitizeHtml from "sanitize-html";
import dbConnect from "@/lib/db";
import { legalPages } from "@/lib/legal-pages";
import CmsPage from "@/models/CmsPage";
import AccountDeletionForm from "@/components/AccountDeletionForm";

import LegalPageShell from "@/components/landing/LegalPageShell";
import "@/components/landing/landing.css";
import styles from "@/components/landing/legal-page.module.css";
import { poppins } from "../landing-font";

export const dynamic = "force-dynamic";

function getPage(slug) {
  return Object.entries(legalPages).find(([, page]) => page.path === `/${slug}`);
}

export async function generateMetadata({ params }) {
  return { title: getPage((await params).legalPage)?.[1].title };
}

export default async function LegalPage({ params }) {
  const entry = getPage((await params).legalPage);
  if (!entry) notFound();
  const [key, page] = entry;
  await dbConnect();
  const saved = await CmsPage.findOne({ key }).lean();
  const content = sanitizeHtml(saved?.content || "");
  const deleting = key === "delete-account";

  return (
    <div className={poppins.variable}>
      <LegalPageShell>
        <div className={styles.document}>
          <h1 className={styles.title}>{saved?.title || page.title}</h1>
          {content && <article className={styles.copy}
            dangerouslySetInnerHTML={{ __html: content }} />}
          {!content && !deleting && <p>This page is awaiting publication.</p>}
          {deleting && <AccountDeletionForm />}
        </div>
      </LegalPageShell>
    </div>
  );
}
