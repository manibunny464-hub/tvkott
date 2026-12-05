"use client";

import { useEffect, useState } from 'react';

export default function SponsorAdsTab({ apiFetch, notify }) {
  const [selectedContentId, setSelectedContentId] = useState('');
  const [contents, setContents] = useState([]);
  const [ad, setAd] = useState(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    // Preview URLs expire: fetch fresh instead of using the admin's shared cache.
    const qs = new URLSearchParams();
    if (selectedContentId) qs.set('contentId', selectedContentId);
    if (contents.length === 0) qs.set('withContents', '1');
    const query = qs.toString() ? `?${qs.toString()}` : '';
    fetch(`/api/admin/sponsor-ad${query}`, { cache: 'no-store' }).then(async response => {
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || 'Unable to load sponsor settings');
      if (active) {
        if (Array.isArray(result.contents)) setContents(result.contents);
        setAd(result.ad);
      }
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [selectedContentId]);

  async function upload(file, midIndex = null) {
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
      if (midIndex === null) {
        setAd(current => ({ ...current, videoKey: signed.key, previewUrl: '', enabled: false }));
      } else {
        setAd(current => ({
          ...current,
          midRolls: (current.midRolls || []).map((item, idx) => (idx === midIndex ? { ...item, videoKey: signed.key, previewUrl: '' } : item)),
        }));
      }
      notify('Video uploaded. Save settings to make it available.');
    } catch (err) { notify(err.message, 'error'); }
    finally { setBusy(false); setProgress(null); }
  }

  function addMidRoll() {
    setAd(current => ({
      ...current,
      midRolls: [
        ...(current.midRolls || []),
        { id: `mid-${Date.now()}`, enabled: true, title: '', videoKey: '', previewUrl: '', atSeconds: 300 },
      ],
    }));
  }

  function updateMidRoll(index, patch) {
    setAd(current => ({
      ...current,
      midRolls: (current.midRolls || []).map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    }));
  }

  function removeMidRoll(index) {
    setAd(current => ({
      ...current,
      midRolls: (current.midRolls || []).filter((_, idx) => idx !== index),
    }));
  }

  function formatTime(totalSeconds) {
    const secs = Math.max(0, Number(totalSeconds) || 0);
    const mins = Math.floor(secs / 60);
    const rem = Math.floor(secs % 60);
    return `${mins}:${String(rem).padStart(2, '0')}`;
  }

  async function save(event) {
    event.preventDefault(); setBusy(true);
    try {
      const result = await apiFetch('/api/admin/sponsor-ad', {
        method: 'PUT',
        body: JSON.stringify({
          contentId: selectedContentId || '',
          mode: selectedContentId ? (ad.mode || 'inherit') : 'custom',
          enabled: ad.enabled,
          title: ad.title,
          videoKey: ad.videoKey,
          midRolls: (ad.midRolls || []).map(({ id, enabled, title, videoKey, atSeconds }) => ({
            id,
            enabled: enabled !== false,
            title,
            videoKey: videoKey || '',
            atSeconds: Number(atSeconds) || 0,
          })),
        }),
      });
      setAd(result.ad); notify('Sponsor settings saved');
    } catch (err) { notify(err.message, 'error'); }
    finally { setBusy(false); }
  }

  if (error) return <p role="alert">{error}</p>;
  if (!ad) return <p role="status">Loading sponsor settings…</p>;
  const midRolls = ad.midRolls || [];
  const isGlobal = !selectedContentId;
  const showCustomFields = isGlobal || ad.mode === 'custom';
  const hasAnyVideo = Boolean(ad.videoKey) || midRolls.some(cue => cue.enabled !== false && Boolean(cue.videoKey));
  return (
    <form onSubmit={save} className="max-w-3xl space-y-5 rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-6">
      <div>
        <h2 className="text-xl font-semibold">Sponsor ads</h2>
        <p className="mt-2 text-sm text-[var(--admin-muted)]">Configure global default ads or override pre-roll and mid-roll ads per movie / series. Trailers and Premium subscribers stay ad-free.</p>
      </div>
      <fieldset disabled={busy} className="space-y-5 disabled:opacity-60">
        <label className="grid gap-2 text-sm font-medium">Target movie / series
          <select className="admin-input" value={selectedContentId} onChange={e => { setAd(null); setSelectedContentId(e.target.value); }}>
            <option value="">Global Default (All Free Movies &amp; Episodes)</option>
            {contents.map(item => (
              <option key={item.id} value={item.id}>
                {item.title} ({item.type === 'series' ? 'Series' : 'Movie'} · {item.pricing})
              </option>
            ))}
          </select>
        </label>

        {!isGlobal && (
          <label className="grid gap-2 text-sm font-medium">Ad behavior for this title
            <select className="admin-input" value={ad.mode || 'inherit'} onChange={e => setAd({ ...ad, mode: e.target.value })}>
              <option value="inherit">Use Global Default Ads</option>
              <option value="custom">Custom Ads for this Movie / Series</option>
              <option value="disabled">Disable Ads for this Movie / Series</option>
            </select>
          </label>
        )}

        {showCustomFields && (
          <>
            <label className="grid gap-2 text-sm font-medium">Sponsor name
              <input className="admin-input" maxLength={120} value={ad.title} onChange={e => setAd({ ...ad, title: e.target.value })} placeholder="Enter your sponsor’s name" />
            </label>
            <label className="grid gap-2 text-sm font-medium">Sponsor video (Pre-roll / Default, optional if using only mid-rolls)
              <input type="file" accept="video/mp4,video/webm,.mp4,.webm" onChange={e => upload(e.target.files?.[0])} />
              <span className="text-xs text-[var(--admin-muted)]">MP4 or WebM, up to 200 MB. A short 10–15 second video is recommended.</span>
            </label>
            {progress !== null && <div role="status"><progress max={100} value={progress} className="w-full" />Uploading {progress}%</div>}
            {ad.previewUrl ? <video controls playsInline preload="metadata" src={ad.previewUrl} className="max-h-80 w-full rounded-xl bg-black" /> : <p className="text-sm text-[var(--admin-muted)]">{ad.videoKey ? 'Video uploaded. Save to preview.' : 'No pre-roll video saved.'}</p>}
            <label className="flex items-center gap-3 rounded-xl bg-[var(--admin-soft)] p-4 text-sm font-semibold">
              <input type="checkbox" checked={ad.enabled} disabled={!hasAnyVideo || !ad.title.trim()} onChange={e => setAd({ ...ad, enabled: e.target.checked })} />
              {isGlobal ? 'Enable global sponsor ads on free content' : 'Enable custom sponsor ads for this title'}
            </label>

            <div className="space-y-4 rounded-xl border border-[var(--admin-border)] p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold">Mid-roll ads (during movie / episode)</h3>
                  <p className="text-xs text-[var(--admin-muted)]">Play an ad at specific timestamps (in seconds). Leave video empty to reuse the pre-roll video.</p>
                </div>
                <button type="button" onClick={addMidRoll} className="rounded-lg border border-[var(--admin-border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--admin-soft)]">+ Add mid-roll</button>
              </div>
              {midRolls.length === 0 && <p className="text-xs text-[var(--admin-muted)]">No mid-roll ads configured.</p>}
              {midRolls.map((cue, index) => (
                <div key={cue.id || index} className="space-y-3 rounded-xl bg-[var(--admin-soft)] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-sm font-semibold">
                      <input type="checkbox" checked={cue.enabled !== false} onChange={e => updateMidRoll(index, { enabled: e.target.checked })} />
                      Mid-roll #{index + 1} ({formatTime(cue.atSeconds)})
                    </label>
                    <button type="button" onClick={() => removeMidRoll(index)} className="text-xs font-semibold text-red-500 hover:underline">Remove</button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1 text-xs font-medium">Play at (seconds)
                      <input type="number" min={1} className="admin-input" value={cue.atSeconds} onChange={e => updateMidRoll(index, { atSeconds: e.target.value })} placeholder="e.g. 300 (5 mins)" />
                    </label>
                    <label className="grid gap-1 text-xs font-medium">Ad title (optional)
                      <input className="admin-input" maxLength={120} value={cue.title || ''} onChange={e => updateMidRoll(index, { title: e.target.value })} placeholder={ad.title || 'Uses main sponsor name'} />
                    </label>
                  </div>
                  <label className="grid gap-1 text-xs font-medium">Custom mid-roll video (optional)
                    <input type="file" accept="video/mp4,video/webm,.mp4,.webm" onChange={e => upload(e.target.files?.[0], index)} />
                    <span className="text-[11px] text-[var(--admin-muted)]">{cue.videoKey ? `Uploaded: ${cue.videoKey}` : 'Using main sponsor video'}</span>
                  </label>
                  {cue.previewUrl && <video controls playsInline preload="metadata" src={cue.previewUrl} className="max-h-48 w-full rounded-lg bg-black" />}
                </div>
              ))}
            </div>
          </>
        )}

        <button className="rounded-lg bg-[var(--admin-primary)] px-5 py-3 text-sm font-semibold text-white" type="submit">{busy ? 'Saving…' : 'Save sponsor settings'}</button>
      </fieldset>
    </form>
  );
}
