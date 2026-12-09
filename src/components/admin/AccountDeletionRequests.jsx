"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

export default function AccountDeletionRequests() {
  const [status, setStatus] = useState("pending");
  const [requests, setRequests] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/admin/account-deletion?status=${status}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not load requests.");
        setRequests(data.requests);
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setRequests([]);
          setError(error.message);
        }
      });
    return () => controller.abort();
  }, [status, revision]);

  function refresh() {
    setRequests(null);
    setError("");
    setRevision((current) => current + 1);
  }

  async function review(request) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/account-deletion", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: request._id, requestedAt: request.requestedAt }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not update request.");
      refresh();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <p className="text-sm text-[var(--admin-muted)]">Verify account ownership and handle the request before marking it reviewed.</p>
      <div className="flex flex-wrap gap-2">
        {["pending", "reviewed"].map((value) => (
          <Button key={value} type="button" variant={status === value ? "primary" : "outline"}
            aria-pressed={status === value} disabled={busy} onClick={() => {
              if (status === value) return;
              setStatus(value);
              refresh();
            }}>
            {value === "pending" ? "Pending" : "Reviewed"}
          </Button>
        ))}
        <Button type="button" variant="ghost" onClick={refresh} disabled={busy}>Refresh</Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!requests ? <p role="status">Loading requests…</p>
        : !requests.length && !error ? <p>No {status} requests.</p>
        : <ul className="divide-y divide-[var(--admin-border)]">
          {requests.map((request) => (
            <li key={request._id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 break-words">
                <p className="font-semibold">{request.contact}</p>
                {request.reason && <p className="mt-1 whitespace-pre-wrap text-sm">{request.reason}</p>}
                <time dateTime={request.requestedAt} className="text-sm text-[var(--admin-muted)]">
                  {new Date(request.requestedAt).toLocaleString()}
                </time>
              </div>
              {status === "pending" && <Button type="button" variant="outline" disabled={busy}
                onClick={() => review(request)}>Mark reviewed</Button>}
            </li>
          ))}
        </ul>}
    </section>
  );
}
