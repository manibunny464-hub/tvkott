"use client";

import { useState } from "react";
import styles from "./landing/legal-page.module.css";

export default function AccountDeletionForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const { mobile, reason, confirmed } = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/account-deletion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile, reason, confirmed: confirmed === "on" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not submit your request.");
      setSubmitted(true);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  if (submitted) return (
    <div role="status" className={styles.formStatus}>
      <strong>Request received</strong>
      <p>TVK OTT will review your request and verify account ownership before deletion.</p>
    </div>
  );

  return (
    <form onSubmit={submit} aria-busy={busy} className={styles.form}>
      <fieldset disabled={busy}>
        <div className={styles.field}>
          <label htmlFor="deletion-mobile">Registered mobile number</label>
          <input id="deletion-mobile" name="mobile" type="tel" inputMode="numeric" autoComplete="tel-national"
            required pattern="[0-9]{10}" minLength={10} maxLength={10} aria-describedby="deletion-mobile-hint" />
          <small id="deletion-mobile-hint">Enter 10 digits without the country code.</small>
        </div>
        <div className={styles.field}>
          <label htmlFor="deletion-reason">Why are you deleting your account?</label>
          <textarea id="deletion-reason" name="reason" rows={4} required maxLength={500}
            aria-describedby="deletion-reason-hint" />
          <small id="deletion-reason-hint">Up to 500 characters.</small>
        </div>
        <label className={styles.confirmation}>
          <input name="confirmed" type="checkbox" required />
          <span>I am requesting deletion of my TVK OTT account.</span>
        </label>
        {error && <p role="alert" className={styles.formError}>{error}</p>}
        <button type="submit" className={styles.submit}>
          {busy ? "Submitting…" : "Submit deletion request"}
        </button>
      </fieldset>
    </form>
  );
}
