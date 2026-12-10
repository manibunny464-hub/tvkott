"use client";

import { isLocalizationReady } from "@/lib/localization-readiness";
import { videoContentType, videoFileAccept } from "@/lib/admin/video-format";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Clock, UploadCloud, Zap } from "lucide-react";
import VideoUploadProgress from "./video-upload-progress";
import { createUploadStore, findResumableUpload, setUploadActivity, trackBackgroundUpload, uploadScope, useUploadField, useUploadStore } from "./background-uploads";
import { movieUploadLink, uploadLanguageName } from "./upload-activity";
import { createPreviewCache } from "./movie-preview-cache";

const qualityOptions = ["360p", "480p", "720p", "1080p", "2160p"];
const uploadConcurrency = 6;
const signingBatchSize = uploadConcurrency * 2;
const movieUploads = new Map();
const emptyMovieUpload = { jobs: createUploadStore({}), entries: createUploadStore({}) };

async function logMovieCleanup(movieId, cleanupIds, context) {
  const pending = new Set(cleanupIds);
  try {
    for (let attempt = 0; attempt < 7 && pending.size; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1000 * Math.min(attempt + 1, 4)));
      const query = new URLSearchParams([...pending].map((id) => ["cleanupId", id]));
      const response = await fetch(`/api/admin/movies/${movieId}?${query}`,
        { cache: "no-store", signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error(`Status request returned HTTP ${response.status}`);
      const { cleanup } = await response.json();
      for (const { id, outcome, reason } of cleanup) {
        if (!pending.has(id) || !outcome) continue;
        pending.delete(id);
        if (outcome === "failed") console.error("s3 deletion failed — retry queued", { ...context, reason });
        else console.info(outcome === "removed" ? "deleted from s3"
          : outcome === "absent" ? "already absent from s3" : "kept in s3 — still referenced", context);
      }
    }
    if (pending.size) console.info("s3 cleanup still queued", context);
  } catch (error) {
    console.warn("could not check s3 cleanup status", { ...context, reason: error.message });
  }
}

function movieUploadStore(movieId) {
  if (typeof window === "undefined" || !movieId) return emptyMovieUpload;
  if (!movieUploads.has(movieId)) {
    movieUploads.set(movieId, { jobs: createUploadStore({}), entries: createUploadStore({}) });
  }
  return movieUploads.get(movieId);
}

export function useMovieUploadEntries(movieId, entries) {
  const changes = Object.values(useUploadStore(movieUploadStore(movieId).entries));
  return [...entries.filter((entry) => !changes.some(({ language, quality }) =>
    entry.language === language && entry.quality === quality)), ...changes];
}

async function fingerprint(file) {
  const block = 64 * 1024;
  const head = await file.slice(0, block).arrayBuffer();
  const tail = await file.slice(Math.max(0, file.size - block)).arrayBuffer();
  const bytes = await new Blob([JSON.stringify([file.name, file.size]), head, tail]).arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, "0")).join("");
}

function uploadPart(url, body, signal, onProgress) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    xhr.open("PUT", url);
    xhr.upload.onprogress = (event) => onProgress(event.loaded);
    xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("A video part failed to upload. Resume to retry."));
    xhr.onerror = () => reject(new Error("Upload connection interrupted. Resume to retry."));
    xhr.onabort = () => reject(signal.reason);
    xhr.onloadend = () => signal.removeEventListener("abort", abort);
    signal.addEventListener("abort", abort, { once: true });
    xhr.send(body);
  });
}

function MovieQualityUploads({ entries, highlightQuality, ...props }) {
  return <section aria-label="Video quality matrix" className="space-y-3">
    <h3 className="font-semibold">Video quality matrix</h3>
    <div className="overflow-hidden rounded-xl border border-[var(--admin-border)]">
      <div className="grid grid-cols-[4rem_minmax(0,1fr)] bg-[var(--admin-soft)] px-3 py-2 text-sm font-semibold">
        <span>Quality</span><span>Upload / File details</span>
      </div>
      <ul className="divide-y divide-[var(--admin-border)]">
        {[...qualityOptions].reverse().map((quality) => <MovieQualityRow key={quality} quality={quality} highlighted={highlightQuality === quality}
          current={entries.find((row) => row.quality === quality)} {...props} />)}
      </ul>
    </div>
  </section>;
}

function MovieQualityRow({ movieId, title, language, quality, current, readDuration, disabled, onPreview, highlighted, uploadFocus, confirmDelete, onAssetDeleted }) {
  const { jobs: store, entries } = movieUploadStore(movieId);
  const slot = JSON.stringify([language, quality]);
  const { file, busy, status, error, progress, controller } = useUploadStore(store)[slot] || {};
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);
  const rowRef = useRef(null);
  const checking = status === "Verifying uploaded video…";
  const displayQuality = quality === "2160p" ? "4K" : quality;
  const href = movieUploadLink(movieId, language, quality);
  const selected = file || current?.pending;
  const previousStatus = useRef(status);
  const pendingName = current?.pending?.name;
  useEffect(() => {
    if (!pendingName || store.getSnapshot()[slot]?.activityId || findResumableUpload(href, pendingName)) return;
    setUploadActivity(crypto.randomUUID(), {
      group: `movie:${movieId}`, title, name: pendingName, detail: `${language} · ${displayQuality}`,
      href, status: "interrupted",
    });
  }, [pendingName, href, store, slot, movieId, title, language, displayQuality]);
  useEffect(() => {
    if (highlighted) rowRef.current?.scrollIntoView({ block: "center" });
  }, [highlighted, uploadFocus]);

  useEffect(() => {
      if (previousStatus.current === "Verifying uploaded video…" && status === "Uploaded") {
      onPreview({ language, quality });
    }
    previousStatus.current = status;
  }, [status, onPreview, language, quality]);

  function update(fields) {
    store.set((all) => ({ ...all, [slot]: { ...all[slot], ...fields } }));
  }

  function updateEntry(asset, pending) {
    entries.set((all) => ({ ...all, [slot]: { language, quality, asset, pending } }));
  }
  const latestEntry = () => entries.getSnapshot()[slot] || current;

  async function deleteAsset() {
    const asset = current?.asset;
    if (!asset?.revision || disabled || store.getSnapshot()[slot]?.busy) return;
    const confirmed = await confirmDelete(
      `Permanently delete the ${displayQuality} video?`,
      "This removes this quality from the editor and the published movie. S3 deletes files that are no longer referenced. If this is the last published quality for a language, that language stops playing.",
      "Delete video",
    );
    if (!confirmed || store.getSnapshot()[slot]?.busy) return;
    update({ busy: true, error: "" });
    try {
      const { pending, cleanupIds } = await request("asset-delete", quality, { revision: asset.revision });
      updateEntry(null, pending);
      const context = { movieId, language: uploadLanguageName(language), quality: displayQuality, file: asset.name };
      console.info("video unlinked — s3 cleanup queued", context);
      if (cleanupIds?.length) void logMovieCleanup(movieId, cleanupIds, context);
      onAssetDeleted?.();
    } catch (error) {
      update({ error: error.message });
      console.error("video deletion request failed", { movieId, quality: displayQuality, reason: error.message });
    } finally {
      update({ busy: false });
    }
  }

  function request(action, quality, body = {}, signal) {
    return mediaRequest(movieId, action, { ...body, language, quality }, signal);
  }

  async function upload(file) {
    if (!file || disabled || store.getSnapshot()[slot]?.busy) return;
    const previous = store.getSnapshot()[slot];
    const activityId = previous?.file === file && previous.activityId ? previous.activityId
      : findResumableUpload(href, file.name) || crypto.randomUUID();
    const controller = new AbortController();
    const signal = controller.signal;
    update({ file, activityId, controller, cancelRequested: false, busy: true, error: "", progress: null, status: "Checking video…" });
    setUploadActivity(activityId, {
      group: `movie:${movieId}`, title, name: file.name, detail: `${language} · ${displayQuality}`,
      href, status: "uploading", percent: 0, error: "",
    }, { pause: () => requestPause(), resume: () => upload(file), retry: () => upload(file), cancel: () => requestCancel() });
    await trackBackgroundUpload(async () => {
      let startedUpload = Boolean(current?.pending);
      try {
        const contentType = videoContentType(file.name, file.type);
        if (!contentType || !file.size) throw new Error("Choose a valid video file.");
        const [detectedDuration, identity] = await Promise.all([readDuration(file).catch(() => 0), fingerprint(file)]);
        const duration = Number.isSafeInteger(detectedDuration) && detectedDuration > 0 ? detectedDuration : 0;
        signal.throwIfAborted();
        const { partSize, completedParts } = await request("start", quality, {
          name: file.name, size: file.size, contentType, duration, fingerprint: identity,
        });
        startedUpload = true;
        updateEntry(latestEntry()?.asset ?? null, { name: file.name, size: file.size });
        signal.throwIfAborted();
        const parts = Array.from({ length: Math.ceil(file.size / partSize) }, (_, index) => index + 1);
        const sizeOf = (part) => Math.min(partSize, file.size - (part - 1) * partSize);
        const completed = new Set(completedParts);
        const remaining = parts.filter((part) => !completed.has(part));
        const initialBytes = [...completed].reduce((total, part) => total + sizeOf(part), 0);
        let uploaded = initialBytes;
        let cursor = 0;
        const started = performance.now();
        const inFlight = new Map();
        const signedBatches = new Map();
        let lastReport = -Infinity;
        function report() {
          const now = performance.now();
          if (now - lastReport < 200) return;
          lastReport = now;
          const bytes = uploaded + [...inFlight.values()].reduce((total, value) => total + value, 0);
          const speed = Math.max(0, (bytes - initialBytes) / Math.max((now - started) / 1000, 0.1));
          update({ progress: {
            percent: Math.min(99, Math.floor(bytes * 100 / file.size)),
            speed, eta: speed > 0 ? Math.ceil((file.size - bytes) / speed) : null,
          } });
          setUploadActivity(activityId, { percent: Math.min(99, Math.floor(bytes * 100 / file.size)) });
        }
        report();
        update({ status: "Uploading…" });
        function signBatch(start) {
          if (!signedBatches.has(start)) {
            const partNumbers = remaining.slice(start, start + signingBatchSize);
            const signing = partNumbers.length === 1
              ? request("sign", quality, { partNumber: partNumbers[0] }, signal)
                .then(({ url }) => new Map([[partNumbers[0], url]]))
              : request("sign", quality, { partNumbers }, signal)
                .then(({ parts: signed }) => new Map(signed.map(({ partNumber, url }) => [partNumber, url])));
            signedBatches.set(start, signing);
          }
          return signedBatches.get(start);
        }
        async function sendParts() {
          while (cursor < remaining.length) {
            const index = cursor++;
            const partNumber = remaining[index];
            signal.throwIfAborted();
            const batchStart = index - index % signingBatchSize;
            const signing = signBatch(batchStart);
            const nextBatch = batchStart + signingBatchSize;
            if (index === nextBatch - uploadConcurrency && nextBatch < remaining.length) {
              // Start fetching the next group while the current PUTs are still running.
              void signBatch(nextBatch).catch(() => {});
            }
            if (index === Math.min(nextBatch, remaining.length) - 1) signedBatches.delete(batchStart);
            const offset = (partNumber - 1) * partSize;
            const url = (await signing).get(partNumber);
            if (!url) throw new Error("A video part could not be signed. Resume to retry.");
            await uploadPart(url, file.slice(offset, offset + sizeOf(partNumber)), signal, (bytes) => {
              inFlight.set(partNumber, bytes);
              report();
            });
            inFlight.delete(partNumber);
            uploaded += sizeOf(partNumber);
            report();
          }
        }
        await Promise.all(Array.from({ length: Math.min(uploadConcurrency, remaining.length) }, sendParts));
        update({ progress: { percent: 99, speed: 0, eta: null }, status: "Verifying uploaded video…" });
        setUploadActivity(activityId, { status: "verifying" });
        const { asset } = await request("complete", quality);
        updateEntry(asset, null);
        update({ file: null, progress: null, status: "Uploaded" });
        setUploadActivity(activityId, { status: "completed", percent: 100 });
      } catch (error) {
        if (signal.aborted) {
          update({ status: "Upload paused." });
          if (!store.getSnapshot()[slot]?.cancelRequested) setUploadActivity(activityId, { status: "paused" });
        }
        else {
          controller.abort();
          update({ error: error.message, status: "" });
          setUploadActivity(activityId, { status: "failed", error: error.message });
        }
      } finally {
        update({ controller: null });
        if (store.getSnapshot()[slot]?.cancelRequested) {
          update({ cancelRequested: false });
          await cancel(startedUpload);
        }
        update({ busy: false });
      }
    });
  }

  async function cancel(hasPending) {
    const activityId = store.getSnapshot()[slot]?.activityId ||
      (hasPending && findResumableUpload(href, entries.getSnapshot()[slot]?.pending?.name || pendingName));
    update({ busy: true, error: "" });
    if (activityId) setUploadActivity(activityId, { status: "cancelling", error: "" });
    try {
      if (hasPending) await request("cancel", quality);
      updateEntry(latestEntry()?.asset ?? null, null);
      update({ file: null, progress: null, status: "" });
      if (activityId) setUploadActivity(activityId, { status: "cancelled" });
    } catch (err) {
      update({ error: err.message });
      if (activityId) setUploadActivity(activityId, { status: "failed", error: err.message });
    } finally {
      update({ busy: false });
    }
  }

  function requestPause() {
    const state = store.getSnapshot()[slot];
    if (state?.status !== "Verifying uploaded video…") state?.controller?.abort();
  }

  function requestCancel() {
    const state = store.getSnapshot()[slot];
    if (state?.status === "Verifying uploaded video…") return;
    if (state?.controller) {
      update({ cancelRequested: true });
      state.controller.abort();
    } else if (!state?.busy) {
      cancel(Boolean(entries.getSnapshot()[slot]?.pending ?? current?.pending));
    }
  }

  function selectFiles(files) {
    if (disabled || busy || !files?.length) return;
    if (files.length > 1) { update({ error: "Choose one video for this quality." }); return; }
    upload(files[0]);
  }

  return <li ref={rowRef} className={`grid grid-cols-[4rem_minmax(0,1fr)] border-t border-[var(--admin-border)] px-3 py-2 ${highlighted ? "bg-[var(--admin-soft)]" : ""}`}>
    <strong className="pt-2 text-sm">{displayQuality}</strong>
    <div className="min-w-0 space-y-2">
      <input ref={inputRef} hidden type="file" accept={videoFileAccept} aria-label={`Select ${displayQuality} video`}
        onChange={(event) => { selectFiles(event.target.files); event.target.value = ""; }} />
      {current?.asset && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--admin-border)] px-3 py-2 text-sm">
        <div className="min-w-0">
          <span role="status" className="font-semibold text-emerald-700 dark:text-emerald-400">Uploaded</span>
          <p className="break-words" title={current.asset.name}>{current.asset.name} · {(current.asset.size / 1048576).toFixed(1)} MB</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => onPreview({ language, quality })}>Preview</Button>
          {!disabled && current.asset.revision && <Button type="button" size="sm" variant="outline" disabled={busy}
            className="tvk-validation" onClick={deleteAsset}>Permanently delete</Button>}
        </div>
      </div>}
      {selected && <div className="space-y-2 rounded-lg border border-[var(--admin-border)] px-3 py-2 text-sm">
        {current?.asset && <p className="text-xs font-semibold text-[var(--admin-muted)]">Replacement upload</p>}
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate font-medium" title={selected.name}>{selected.name}</span>
          <span className="shrink-0 text-xs text-[var(--admin-muted)]">{(selected.size / 1048576).toFixed(1)} MB</span>
        </div>
        {progress && progress.percent < 100 && !error ? <>
          <VideoUploadProgress percent={progress.percent} paused={!busy}
            label={busy ? (checking ? "Verifying video" : "Uploading") : "Paused"} />
          {busy && !checking && <div className="flex items-center gap-3 text-[10px] text-[var(--admin-muted)]">
            <span className="flex items-center gap-1"><Zap size={10} className="text-yellow-500" />{(progress.speed / 1048576).toFixed(1)} MiB/s</span>
            <span className="flex items-center gap-1"><Clock size={10} /> ETA: {progress.eta === null ? "—" : `${progress.eta}s`}</span>
          </div>}
        </> : !error && <p role="status" className="text-xs text-[var(--admin-primary)]">
          {status || "Incomplete upload"}
        </p>}
        <div className="flex flex-wrap gap-2">
          {busy && !checking && controller && <Button type="button" size="sm" variant="outline" onClick={requestPause}>Pause</Button>}
          {!busy && file && <Button type="button" size="sm" disabled={disabled} onClick={() => upload(file)}>Resume</Button>}
          {(file || current?.pending) && !checking && <Button type="button" size="sm" variant="outline" disabled={disabled || (busy && !controller)} onClick={requestCancel}>Cancel</Button>}
        </div>
      </div>}
      {!busy && !file && <button type="button" disabled={disabled} onClick={() => inputRef.current?.click()}
        onDragOver={(event) => { event.preventDefault(); if (!disabled) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); selectFiles(event.dataTransfer.files); }}
        className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm transition disabled:opacity-50 ${dragging ? "border-[var(--admin-primary)] bg-[var(--admin-soft)]" : "border-[var(--admin-border)] hover:border-[var(--admin-primary)]"}`}>
        <UploadCloud size={16} aria-hidden="true" />
        {current?.pending ? "Choose the same file to resume" : current?.asset ? "Drop a replacement or choose file" : `Drop ${displayQuality} video or choose file`}
      </button>}
      {error && <p role="alert" className="tvk-validation text-sm">{error}</p>}
    </div>
  </li>;
}

async function mediaRequest(movieId, mediaAction, body, signal) {
  const response = await fetch("/api/admin/movies/" + movieId, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, mediaAction }),
    signal,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(data.message || "Movie media request failed.");
  return data;
}

export function MoviePreview({ movieId, entries, tracks, nameForLanguage, requested, preferredLanguage }) {
  const [language, setLanguage] = useState("");
  const [quality, setQuality] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [source, setSource] = useState("");
  const [trackUrl, setTrackUrl] = useState("");
  const [error, setError] = useState("");
  const [subtitleError, setSubtitleError] = useState("");
  const [loading, setLoading] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [cachedPreview] = useState(createPreviewCache);
  const video = useRef(null);
  const resume = useRef(null);
  const activeSource = useRef(null);
  const available = entries.filter((row) => row.asset);
  const languages = [...new Set(available.map((row) => row.language))];
  const chosenLanguage = languages.includes(language) ? language : languages.includes(preferredLanguage) ? preferredLanguage : languages[0];
  const videoOptions = available.filter((row) => row.language === chosenLanguage);
  const chosenQuality = videoOptions.some((row) => row.quality === quality) ? quality : videoOptions[0]?.quality;
  const selectedAsset = videoOptions.find((row) => row.quality === chosenQuality)?.asset;
  const assetRevision = selectedAsset?.revision;
  const selection = JSON.stringify([movieId, chosenLanguage, chosenQuality, assetRevision || selectedAsset?.name]);
  const sourceSet = JSON.stringify(available.map(({ language, quality, asset }) =>
    JSON.stringify([language, quality, asset.revision || asset.name])).sort());
  const subtitleOptions = tracks.filter((track) => track.language === chosenLanguage);
  const chosenSubtitle = subtitleOptions.some((track) => track.subtitleLanguage === subtitle) ? subtitle : "";

  useEffect(() => { if (preferredLanguage) setLanguage(preferredLanguage); }, [preferredLanguage]);
  useEffect(() => {
    if (requested) {
      setLanguage(requested.language);
      setQuality(requested.quality);
    }
  }, [requested]);

  useEffect(() => {
    if (!chosenLanguage || !chosenQuality) {
      activeSource.current = null;
      resume.current = null;
      setSource("");
      setLoading(false);
      setBuffering(false);
      return;
    }
    let active = true;
    const switching = activeSource.current?.selection !== selection;
    setLoading(switching);
    if (switching) setError("");
    cachedPreview(JSON.stringify([movieId, sourceSet]), () => mediaRequest(movieId, "preview-sources", {}), 12 * 60_000).then(({ sources }) => {
      if (!active) return;
      const selected = sources.find((row) => row.language === chosenLanguage && row.quality === chosenQuality &&
        (!assetRevision || row.revision === assetRevision));
      if (!selected) throw new Error("This preview changed. Reload Video Assets and try again.");
      // Uploading another quality refreshes the list without interrupting the current video.
      if (activeSource.current?.selection === selection) return;
      const current = video.current;
      if (current && current.readyState > 0 && current.currentSrc === activeSource.current?.url) {
        resume.current = { seconds: current.currentTime, playing: !current.paused };
      }
      activeSource.current = { selection, url: selected.url };
      setBuffering(true);
      setSource(selected.url);
    }).catch((error) => {
      if (active && switching) setError(error.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [movieId, chosenLanguage, chosenQuality, assetRevision, selection, sourceSet, cachedPreview]);

  const subtitleTrack = subtitleOptions.find((track) => track.subtitleLanguage === chosenSubtitle);
  const subtitleRevision = subtitleTrack?.revision || subtitleTrack?.name;
  useEffect(() => {
    setTrackUrl("");
    setSubtitleError("");
    if (!chosenSubtitle) return;
    let active = true;
    let url;
    cachedPreview(JSON.stringify([movieId, chosenLanguage, chosenSubtitle, subtitleRevision]), () =>
      mediaRequest(movieId, "subtitle-read", { language: chosenLanguage, subtitleLanguage: chosenSubtitle }), 12 * 60_000)
      .then((result) => {
        if (!active) return;
        url = URL.createObjectURL(new Blob([result.text], { type: "text/vtt" }));
        setTrackUrl(url);
      }).catch((error) => {
        if (active) setSubtitleError(error.message);
      });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [movieId, chosenLanguage, chosenSubtitle, subtitleRevision, cachedPreview]);

  function restorePlayback(event) {
    const current = event.currentTarget;
    if (current.currentSrc !== activeSource.current?.url) return;
    const previous = resume.current;
    resume.current = null;
    if (!previous?.playing) setBuffering(false);
    if (!previous) return;
    const end = Number.isFinite(current.duration) ? Math.max(0, current.duration - 0.1) : previous.seconds;
    current.currentTime = Math.min(previous.seconds, end);
    if (previous.playing) current.play().catch(() => {});
  }

  return (
    <section className="space-y-3 rounded-xl border border-[var(--admin-border)] p-4">
      <h3 className="font-semibold">Playback preview</h3>
      {languages.length ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm">Video language
              <select className="mt-1 block w-full rounded border border-[var(--admin-border)] bg-[var(--admin-surface)] p-2"
                value={chosenLanguage} onChange={(event) => setLanguage(event.target.value)}>
                {languages.map((code) => <option key={code} value={code}>{nameForLanguage(code)}</option>)}
              </select>
            </label>
            <label className="text-sm">Quality
              <select className="mt-1 block w-full rounded border border-[var(--admin-border)] bg-[var(--admin-surface)] p-2"
                value={chosenQuality} onChange={(event) => setQuality(event.target.value)}>
                {videoOptions.map((row) => <option key={row.quality}>{row.quality}</option>)}
              </select>
            </label>
            <label className="text-sm">Subtitles
              <select className="mt-1 block w-full rounded border border-[var(--admin-border)] bg-[var(--admin-surface)] p-2"
                value={chosenSubtitle} onChange={(event) => setSubtitle(event.target.value)}>
                <option value="">Off</option>
                {subtitleOptions.map((track) => <option key={track.subtitleLanguage} value={track.subtitleLanguage}>{nameForLanguage(track.subtitleLanguage)}</option>)}
              </select>
            </label>
          </div>
          {(loading || buffering) && <p role="status" className="text-sm">{loading ? "Loading preview…" : "Buffering video…"}</p>}
          {source && (
            <video ref={video} src={source} controls playsInline preload="metadata"
              onLoadedMetadata={restorePlayback} onCanPlay={() => setBuffering(false)} onWaiting={() => setBuffering(true)}
              className="tvk-wide-preview block rounded-lg" onError={() => {
                setBuffering(false);
                setError("The video was uploaded, but this browser could not play it.");
              }}>
              {trackUrl && <track key={trackUrl} kind="subtitles" src={trackUrl} srcLang={chosenSubtitle}
                label={nameForLanguage(chosenSubtitle)} default onLoad={(event) => { event.currentTarget.track.mode = "showing"; }} />}
            </video>
          )}
        </>
      ) : <p className="text-sm text-[var(--admin-muted)]">Upload a video quality to preview it here.</p>}
      {error && <p role="alert" className="tvk-validation text-sm">{error}</p>}
      {subtitleError && <p role="alert" className="tvk-validation text-sm">{subtitleError}</p>}
    </section>
  );
}

function MovieSubtitleLibrary({ movieId, title, language, languages, tracks, onChange, disabled }) {
  const scope = JSON.stringify(["movie-subtitle", movieId, language]);
  const [subtitleLanguage, setSubtitleLanguage] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useUploadField(scope, "busy", false);
  const [error, setError] = useUploadField(scope, "error", "");
  const [status, setStatus] = useUploadField(scope, "status", "");
  const input = useRef(null);
  const nameFor = (code) => languages.find((option) => option.code === code)?.englishName || code;

  function chooseFile(event) {
    const next = event.target.files[0];
    setStatus("");
    setError("");
    if (next && (!/\.(vtt|srt)$/i.test(next.name) || !next.size || next.size > 524288)) {
      setFile(null);
      event.target.value = "";
      setError("Choose a non-empty SRT or VTT file up to 512 KB.");
      return;
    }
    setFile(next ?? null);
  }

  async function change(action, track) {
    if (uploadScope(scope).getSnapshot().busy) return;
    if (action === "subtitle-save" && (!file || !subtitleLanguage)) return;
    setBusy(true);
    setError("");
    setStatus("");
    const activityId = action === "subtitle-save" ? crypto.randomUUID() : null;
    if (activityId) setUploadActivity(activityId, {
      group: `movie:${movieId}`, title, name: file.name, detail: `${language} · Subtitle · ${subtitleLanguage}`,
      href: movieUploadLink(movieId, language, "subtitle"), status: "uploading",
    });
    await trackBackgroundUpload(async () => {
      try {
        const data = action === "subtitle-save" ? {
          language, subtitleLanguage, name: file.name, text: await file.text(),
        } : { language, subtitleLanguage: track.subtitleLanguage };
        const result = await mediaRequest(movieId, action, data);
        if (activityId) setUploadActivity(activityId, { status: "completed", percent: 100 });
        onChange(data.subtitleLanguage, result.subtitle);
        if (action === "subtitle-save") {
          setStatus("Subtitle track saved.");
          setFile(null);
          if (input.current) input.current.value = "";
        } else setStatus("Subtitle track removed.");
      } catch (error) {
        setError(error.message);
        if (activityId) setUploadActivity(activityId, { status: "failed", error: error.message });
      } finally {
        setBusy(false);
      }
    });
  }

  return (
    <section className="space-y-4 rounded-xl border border-[var(--admin-border)] p-4">
      <h3 className="font-semibold">Subtitle tracks</h3>
      <p className="text-sm text-[var(--admin-muted)]">Tracks for this video language are shared by its saved qualities.</p>
      <ul className="divide-y divide-[var(--admin-border)]">
        {tracks.map((track) => (
          <li key={track.subtitleLanguage} className="flex flex-wrap items-center gap-3 py-2 text-sm">
            <span className="flex-1">{nameFor(track.subtitleLanguage)} · {track.name}</span>
            <Button type="button" variant="outline" size="sm" disabled={disabled || busy}
              onClick={() => { if (window.confirm("Remove this subtitle track?")) change("subtitle-remove", track); }}>Remove</Button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">Subtitle language
          <select className="mt-1 block rounded-md border border-[var(--admin-border)] bg-[var(--admin-surface)] p-2"
            value={subtitleLanguage} onChange={(event) => setSubtitleLanguage(event.target.value)} disabled={disabled || busy}>
            <option value="">Select language</option>
            {languages.map((option) => <option key={option.code} value={option.code}>{option.englishName}</option>)}
          </select>
        </label>
        <label className="min-w-44 flex-1 text-sm">Subtitle file (.vtt or .srt)
          <Input ref={input} type="file" accept=".vtt,.srt" disabled={disabled || busy}
            onChange={chooseFile} />
        </label>
        <Button type="button" disabled={!file || !subtitleLanguage || disabled || busy}
          onClick={() => change("subtitle-save")}>{busy ? "Saving…" : tracks.some((track) => track.subtitleLanguage === subtitleLanguage) ? "Replace track" : "Save track"}</Button>
      </div>
      {status && <p role="status" className="text-sm">{status}</p>}
      {error && <p role="alert" className="tvk-validation text-sm">{error}</p>}
    </section>
  );
}

export default function MovieAssetWorkspace({ movie, section, entries, tracks, languages, onTrackChange, readDuration, disabled, subtitlesEnabled: enabled, onSubtitleToggle, onPublish, onSaveDraft, onLanguageAvailability, publishing, confirmDelete, onAssetDeleted }) {
  const uploadQuery = useSearchParams();
  const uploadLanguage = uploadQuery.get("uploadLanguage");
  const uploadQuality = uploadQuery.get("uploadQuality");
  const uploadFocus = uploadQuery.get("uploadFocus");
  const [toggleError, setToggleError] = useState("");
  const [savingToggle, setSavingToggle] = useState(false);
  const saved = movie.localizations || [];
  const variants = (movie.selectedLanguageCodes || saved.map((row) => row.language))
    .map((language) => saved.find((row) => row.language === language) || { language });
  const [selection, setSelection] = useState(uploadLanguage || "");
  useEffect(() => { if (uploadLanguage) setSelection(uploadLanguage); }, [uploadLanguage, uploadQuality, uploadFocus]);
  const [previewRequest, setPreviewRequest] = useState(null);
  const previewAnchor = useRef(null);

  useEffect(() => {
    if (previewRequest) previewAnchor.current?.scrollIntoView({ block: "nearest" });
  }, [previewRequest]);
  const current = variants.find((row) => row.language === selection) || variants.find((row) => row.language === movie.primaryLanguage) || variants[0];
  const nameForLanguage = (code) => uploadLanguageName(code, languages);

  const ready = isLocalizationReady(current);
  const inactive = movie.inactiveMovieLanguages || [];
  const currentIsActive = !inactive.includes(current?.language);
  const primary = variants.find((row) => row.language === movie.primaryLanguage);
  const artwork = primary ? primary.bannerUrl || primary.posterUrl : movie.bannerUrl || movie.posterUrl;

  if (!current) return <p className="text-sm text-[var(--admin-muted)]">Save at least one language in Details to manage its video and subtitle files.</p>;

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="space-y-3 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-4">
        {artwork && <img src={artwork}
          alt="" className="aspect-video w-full rounded-lg object-cover" />}
        <h2 className="font-semibold">Movie info</h2>
        <dl className="space-y-2 text-sm text-[var(--admin-muted)]">
          <div className="flex justify-between gap-2"><dt>Saved video files</dt><dd>{entries.filter((row) => row.asset).length}</dd></div>
          <div className="flex justify-between gap-2"><dt>Subtitle tracks</dt><dd>{tracks.length}</dd></div>
          <div className="flex justify-between gap-2"><dt>Languages</dt><dd>{variants.length}</dd></div>
        </dl>
      </aside>
      <div className="min-w-0 space-y-4 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-4 sm:p-5">
        <h2 className="font-semibold">{section === "video-assets" ? "Video Assets" : "Subtitles"}</h2>
        <div role="group" aria-label="Movie asset language" className="flex flex-wrap gap-2">
          {variants.map(({ language }) => <Button key={language} type="button" size="sm"
            variant={current.language === language ? "primary" : "outline"} aria-pressed={current.language === language}
            onClick={() => setSelection(language)}>{nameForLanguage(language)}{language === movie.primaryLanguage && " · Primary"}{inactive.includes(language) && " · Inactive"}</Button>)}
        </div>
        {section === "video-assets" && saved.some((row) => row.language === current.language) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--admin-border)] p-3">
            <div>
              <p className="text-sm font-semibold">{nameForLanguage(current.language)} · {currentIsActive ? "Active" : "Inactive"}</p>
              <p className="text-sm text-[var(--admin-muted)]">Inactive languages are hidden in the app. Their files stay in the studio.</p>
            </div>
            {onLanguageAvailability && <Button type="button" variant="outline" disabled={publishing}
              onClick={() => onLanguageAvailability(current.language, !currentIsActive)}>
              {currentIsActive ? "Make inactive" : "Make active"}
            </Button>}
          </div>
        )}
        {section === "subtitles" && <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={enabled} disabled={disabled || savingToggle} onChange={async (event) => {
            const next = event.target.checked;
            setSavingToggle(true);
            setToggleError("");
            try {
              await mediaRequest(movie._id, "subtitle-toggle", { enabled: next });
              onSubtitleToggle(next);
            } catch (error) { setToggleError(error.message); }
            finally { setSavingToggle(false); }
          }} /> Enable subtitles
        </label>}
        {toggleError && <p role="alert" className="tvk-validation">{toggleError}</p>}
        {!ready ? <p role="alert" className="tvk-validation text-sm">
          Save {nameForLanguage(current.language)} title, description, poster, and banner in Details before uploading.
        </p> : section === "video-assets" ? <MovieQualityUploads key={current.language} movieId={movie._id} title={movie.title} language={current.language}
          highlightQuality={current.language === uploadLanguage ? uploadQuality : null}
          uploadFocus={uploadFocus}
          entries={entries.filter((row) => row.language === current.language)}
          onPreview={(row) => setPreviewRequest({ language: row.language, quality: row.quality })}
          readDuration={readDuration} disabled={disabled} confirmDelete={confirmDelete} onAssetDeleted={onAssetDeleted} /> : enabled ? (
          <MovieSubtitleLibrary key={current.language} movieId={movie._id} title={movie.title} language={current.language} languages={languages}
            tracks={tracks.filter((track) => track.language === current.language)}
            onChange={(code, track) => onTrackChange(current.language, code, track)} disabled={disabled} />
        ) : <p className="text-sm">Subtitles are optional. Enable them to attach tracks.</p>}
        {onPublish && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--admin-border)] pt-3">
          <p className="text-sm">{nameForLanguage(current.language)} · {!currentIsActive ? "Inactive" : movie.isActive && movie.publishedLanguages?.includes(current.language) ? "Published" : "Draft"}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={publishing} onClick={onSaveDraft}>Save Draft</Button>
            <Button type="button" disabled={publishing || !currentIsActive || !ready || !entries.some((row) => row.language === current.language && row.asset)}
              onClick={() => onPublish(current.language)}>
              {publishing ? "Saving…" : `Publish ${nameForLanguage(current.language)}`}
            </Button>
          </div>
        </div>}
        <div ref={previewAnchor} className="scroll-mt-24">
          <MoviePreview movieId={movie._id} entries={entries} tracks={enabled ? tracks : []} nameForLanguage={nameForLanguage} requested={previewRequest} />
        </div>
      </div>
    </div>
  );
}
