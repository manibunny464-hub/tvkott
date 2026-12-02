"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { activeUploads, dismissUpload, restoreUploads, uploadActions, uploadActivity, useUploadStore } from "./background-uploads";
import { uploadIsFinished, uploadStatusLabel, uploadSummary } from "./upload-activity";

export default function AdminUploadStatus() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const count = useUploadStore(activeUploads);
  const rows = useUploadStore(uploadActivity);
  useEffect(restoreUploads, []);
  if (["/admin/login", "/admin/logout"].includes(pathname) || (!count && !rows.length)) return null;
  const summary = uploadSummary(rows) || (rows.length ? `${rows.length} recent` : `${count} in progress`);
  const groups = new Map();
  for (const row of rows) {
    const group = row.group || row.title;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(row);
  }

  return <div className="fixed bottom-4 right-4 z-[60] flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2">
    {open && <section id="admin-upload-panel" aria-label="Uploads" className="max-h-[65vh] w-96 max-w-full overflow-y-auto rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm text-white shadow-xl">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Uploads</h2>
        <button type="button" onClick={() => setOpen(false)} className="rounded px-2 py-1 hover:bg-slate-800">Close</button>
      </div>
      {!rows.length && <p>Upload in progress</p>}
      {Array.from(groups, ([group, items]) => <section key={group} className="mt-3 space-y-2">
        <h3 className="font-medium text-slate-200">{items[0].title}</h3>
        {items.map((row) => {
          const actions = uploadActions(row.id);
          return <article key={row.id} className="rounded-lg bg-slate-900 p-3">
            {row.href ? <Link className="block break-words font-semibold underline underline-offset-2" href={row.href} onNavigate={(event) => {
              event.preventDefault();
              setOpen(false);
              const target = new URL(row.href, window.location.origin);
              target.searchParams.set("uploadFocus", crypto.randomUUID());
              router.push(target.pathname + target.search);
            }}>{row.name}</Link>
              : <p className="break-words font-semibold">{row.name}</p>}
            {row.detail && <p className="text-xs text-slate-300">{row.detail}</p>}
            <p className="mt-1 text-xs">{uploadStatusLabel[row.status]}{row.status === "uploading" && Number.isFinite(row.percent) ? ` · ${row.percent}%` : ""}</p>
            {row.status === "uploading" && Number.isFinite(row.percent) &&
              <progress className="h-2 w-full" value={row.percent} max={100} aria-label={`Progress for ${row.name}`} />}
            {row.error && <p className="mt-1 text-xs text-amber-200">{row.error}</p>}
            {(["paused", "interrupted", "failed"].includes(row.status) && !actions.resume && !actions.retry) &&
              <p className="mt-1 text-xs text-slate-300">{row.href ? "Open the editor to resume or select the file again." : "Start the upload again from its editor."}</p>}
            <div className="mt-2 flex flex-wrap gap-3 text-xs">
              {row.status === "uploading" && actions.pause && <button type="button" onClick={actions.pause}>Pause</button>}
              {row.status === "paused" && actions.resume && <button type="button" onClick={actions.resume}>Resume</button>}
              {row.status === "failed" && actions.retry && <button type="button" onClick={actions.retry}>Retry</button>}
              {["uploading", "paused", "failed"].includes(row.status) && actions.cancel && <button type="button" onClick={actions.cancel}>Cancel</button>}
              {uploadIsFinished(row.status) && <button type="button" onClick={() => dismissUpload(row.id)}>Dismiss</button>}
            </div>
          </article>;
        })}
      </section>)}
    </section>}
    <button type="button" aria-expanded={open} aria-controls="admin-upload-panel" onClick={() => setOpen((value) => !value)}
      className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-lg">
      Uploads · {summary}
    </button>
  </div>;
}
