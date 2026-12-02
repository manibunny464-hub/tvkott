"use client";

import { activeUploads, useUploadStore } from "./background-uploads";

export default function AdminUploadStatus() {
  const count = useUploadStore(activeUploads);
  if (!count) return null;

  return <div role="status" className="fixed bottom-4 right-4 z-40 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-lg">
    {count === 1 ? "1 upload in progress" : `${count} uploads in progress`}
  </div>;
}
