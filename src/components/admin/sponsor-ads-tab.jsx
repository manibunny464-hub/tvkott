"use client";

import { useEffect, useState } from 'react';

export default function SponsorAdsTab({ apiFetch, notify }) {
  const [ad, setAd] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    // Preview URLs expire: fetch fresh instead of using the admin's shared cache.
    fetch('/api/admin/sponsor-ad', { cache: 'no-store' }).then(async response => {
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || 'Unable to load sponsor settings');
      if (active) setAd(result.ad);
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, []);

  async function upload(file) {
    if (!file) return;
    const contentType = /\.mp4$/i.test(file.name) ? 'video/mp4' : /\.webm$/i.test(file.name) ? 'video/webm' : '';
    if (!contentType || file.size > 200 * 1024 * 1024 || !file.size) {
      notify('Choose an MP4 or WebM video up to 200 MB', 'error');
      return;
    }
    setBusy(true); setProgress(0);
    try {
      const signed = await apiFetch('/api/admin/upload/presigned', { method: 'POST', body: JSON.stringify({ filename: file.name, contentType, folder: 'sponsors' }) });
      await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', signed.uploadUrl);
        xhr.setRequestHeader('Content-Type', contentType);
        xhr.timeout = 600000;
        xhr.upload.onprogress = event => { if (event.lengthComputable) setProgress(Math.round(event.loaded / event.total * 100)); };
        xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('Upload failed; please retry'));
        xhr.onerror = xhr.ontimeout = () => reject(new Error('Upload interrupted; please retry'));
        xhr.send(file);
      });
      setAd(current => ({ ...current, videoKey: signed.key, previewUrl: '', enabled: false }));
      notify('Video uploaded. Save settings to make it available.');
    } catch (err) { notify(err.message, 'error'); }
    finally { setBusy(false); setProgress(null); }
  }

  async function save(event) {
    event.preventDefault(); setBusy(true);
    try {
      const result = await apiFetch('/api/admin/sponsor-ad', { method: 'PUT', body: JSON.stringify({ enabled: ad.enabled, title: ad.title, videoKey: ad.videoKey }) });
      setAd(result.ad); notify('Sponsor settings saved');
    } catch (err) { notify(err.message, 'error'); }
    finally { setBusy(false); }
  }

  if (error) return <p role="alert">{error}</p>;
  if (!ad) return <p role="status">Loading sponsor settings…</p>;
  return (
    <form onSubmit={save} className="max-w-3xl space-y-5 rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-6">
      <div>
        <h2 className="text-xl font-semibold">Sponsor ads</h2>
        <p className="mt-2 text-sm text-[var(--admin-muted)]">One video before free movies and free episodes. Trailers and Premium subscribers stay ad-free. No ads during the movie.</p>
      </div>
      <fieldset disabled={busy} className="space-y-5 disabled:opacity-60">
        <label className="grid gap-2 text-sm font-medium">Sponsor name
          <input className="admin-input" maxLength={120} value={ad.title} onChange={e => setAd({ ...ad, title: e.target.value })} placeholder="Enter your sponsor’s name" />
        </label>
        <label className="grid gap-2 text-sm font-medium">Sponsor video
          <input type="file" accept="video/mp4,video/webm,.mp4,.webm" onChange={e => upload(e.target.files?.[0])} />
          <span className="text-xs text-[var(--admin-muted)]">MP4 or WebM, up to 200 MB. A short 10–15 second video is recommended.</span>
        </label>
        {progress !== null && <div role="status"><progress max={100} value={progress} className="w-full" />Uploading {progress}%</div>}
        {ad.previewUrl ? <video controls playsInline preload="metadata" src={ad.previewUrl} className="max-h-80 w-full rounded-xl bg-black" /> : <p className="text-sm text-[var(--admin-muted)]">{ad.videoKey ? 'Video uploaded. Save to preview.' : 'No sponsor video saved. Free content plays directly.'}</p>}
        <label className="flex items-center gap-3 rounded-xl bg-[var(--admin-soft)] p-4 text-sm font-semibold">
          <input type="checkbox" checked={ad.enabled} disabled={!ad.videoKey || !ad.title.trim()} onChange={e => setAd({ ...ad, enabled: e.target.checked })} />
          Enable sponsor ads on free content
        </label>
        <button className="rounded-lg bg-[var(--admin-primary)] px-5 py-3 text-sm font-semibold text-white" type="submit">{busy ? 'Saving…' : 'Save sponsor settings'}</button>
      </fieldset>
    </form>
  );
}
