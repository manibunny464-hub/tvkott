import mongoose from 'mongoose';
import { AbortMultipartUploadCommand, DeleteObjectsCommand, ListObjectVersionsCommand } from '@aws-sdk/client-s3';
import s3 from '@/lib/s3';
import { episodeVideoKeys, managedMediaKey, recordMediaPaths } from './episode-video-keys';

const collection = () => mongoose.connection.collection('episode_video_cleanup');
const jobId = (bucket, key) => JSON.stringify([bucket, key]);

export class EpisodeVideoUnavailable extends Error {
  constructor() {
    super('A selected episode video was removed from storage. Upload the file again and save.');
  }
}

async function touchVideo(storage, key, session, unlink = false, uploadId, options = {}) {
  const jobs = collection();
  const _id = jobId(storage.bucket, key);
  const job = await jobs.findOne({ _id }, { session });
  if (job?.state === 'deleting' || job?.state === 'deleted') {
    if (unlink) return false;
    throw new EpisodeVideoUnavailable();
  }
  const filter = options.standalone
    ? { _id, state: job?.state ?? { $exists: false }, ...(job ? { nextAttempt: job.nextAttempt } : {}) }
    : { _id };
  await jobs.updateOne(filter, {
    $set: { bucket: storage.bucket, key, bases: storage.bases, state: unlink ? 'pending' : 'linked',
      nextAttempt: options.nextAttempt || new Date(), ...(options.standalone ? { standalone: true } : {}),
      ...(uploadId ? { uploadId } : {}) },
    $unset: { outcome: '', failureReason: '' },
    $setOnInsert: { attempts: 0 },
  }, { session, upsert: !options.standalone || !job }).catch((error) => {
    if (!options.standalone || error.code !== 11000) throw error;
  });
  return unlink;
}

export async function queueDeletedMedia(keys, storage, session, options) {
  const queued = [];
  if (!storage) return queued;
  for (const { key, uploadId } of keys) {
    if (managedMediaKey(key, storage) === key && await touchVideo(storage, key, session, true, uploadId, options)) {
      queued.push(jobId(storage.bucket, key));
    }
  }
  return queued;
}

async function claimStandalone(jobs, query) {
  const job = await jobs.findOneAndUpdate(query, {
    $set: { state: 'deleting', nextAttempt: new Date(Date.now() + 300_000) },
    $inc: { attempts: 1 },
  }, { returnDocument: 'before' });
  if (!job) return null;
  if (await isStillLinked(job)) {
    await jobs.updateOne({ _id: job._id, state: 'deleting' }, {
      $set: { state: 'pending', outcome: 'shared', nextAttempt: new Date(Date.now() + 86_400_000) },
    });
    console.info('kept in s3 — still referenced', { bucket: job.bucket, key: job.key });
    return null;
  }
  return job;
}

export async function linkEpisodeVideoKeys(episodes, storage, session) {
  const keys = [...new Set(episodes.flatMap((episode) => [...episodeVideoKeys(episode, storage)]))].sort();
  for (const key of keys) await touchVideo(storage, key, session);
}

export async function queueUnlinkedEpisodeVideos(before, after, storage, session) {
  const nextKeys = episodeVideoKeys(after, storage);
  const previousKeys = episodeVideoKeys(before, storage);
  const queued = [];
  for (const key of [...new Set([...previousKeys, ...nextKeys])].sort()) {
    if (await touchVideo(storage, key, session, !nextKeys.has(key))) queued.push(jobId(storage.bucket, key));
  }
  return queued;
}

function urlMatches(job) {
  const escaped = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const urls = [job.key, ...job.bases.map((base) => new RegExp(`^${escaped(base + '/' + job.key)}(?:[?#]|$)`))];
  if (job.key.startsWith('artists/')) {
    const name = escaped(job.key.slice('artists/'.length));
    urls.push(new RegExp(`^(?:https?://[^/]+)?/api/artists/photos/${name}(?:[?#]|$)`));
  }
  return urls;
}

async function isStillLinked(job, session) {
  const urls = urlMatches(job);
  const refs = recordMediaPaths.map((path) => ({ [path]: { $in: urls } }));
  for (const name of ['episodes', 'contents', 'seasons', 'seasontrailers', 'trailers', 'banners', 'artists', 'genres', 'comingsoons']) {
    if (await mongoose.connection.collection(name).findOne({
      mediaCleanupRequested: { $ne: true }, $or: refs,
    }, { session, projection: { _id: 1 } })) return true;
  }
  return Boolean(await mongoose.connection.collection('movie_media_slots').findOne({
    $or: [{ 'asset.bucket': job.bucket, 'asset.key': job.key }, { 'upload.bucket': job.bucket, 'upload.key': job.key }],
  }, { session, projection: { _id: 1 } }));
}

async function deleteStoredVideo(job) {
  const versions = [];
  const markers = [];
  const signal = AbortSignal.timeout(12_000);
  if (job.uploadId) {
    await s3.send(new AbortMultipartUploadCommand({
      Bucket: job.bucket, Key: job.key, UploadId: job.uploadId,
    }), { abortSignal: signal }).catch((error) => { if (error.name !== 'NoSuchUpload') throw error; });
  }
  let page;
  do {
    page = await s3.send(new ListObjectVersionsCommand({
      Bucket: job.bucket, Prefix: job.key,
      KeyMarker: page?.NextKeyMarker, VersionIdMarker: page?.NextVersionIdMarker,
    }), { abortSignal: signal });
    versions.push(...(page.Versions || []).filter(({ Key }) => Key === job.key));
    markers.push(...(page.DeleteMarkers || []).filter(({ Key }) => Key === job.key));
  } while (page.IsTruncated && page.NextKeyMarker === job.key);

  // Remove the stored bytes before removing markers that hide older versions.
  for (const objects of [versions, markers]) {
    for (let offset = 0; offset < objects.length; offset += 1000) {
      const result = await s3.send(new DeleteObjectsCommand({
        Bucket: job.bucket,
        Delete: {
          Objects: objects.slice(offset, offset + 1000).map(({ Key, VersionId }) => ({ Key, VersionId: VersionId || 'null' })),
          Quiet: true,
        },
      }), { abortSignal: signal });
      if (result.Errors?.length) {
        const error = new Error(result.Errors.map(({ Code, Message }) => [Code, Message].filter(Boolean).join(' ')).join(' | '));
        error.Code = result.Errors[0].Code;
        error.$metadata = result.$metadata;
        throw error;
      }
    }
  }
  return versions.length + markers.length;
}

export async function processEpisodeVideoCleanup(ids) {
  const jobs = collection();
  const query = { state: { $in: ['pending', 'deleting'] }, nextAttempt: { $lte: new Date() } };
  if (ids) query._id = { $in: ids };
  const due = await jobs.find(query).sort({ nextAttempt: 1 }).limit(25).toArray();
  const deadline = Date.now() + 40_000;
  for (const candidate of due) {
    if (Date.now() >= deadline) break;
    const job = candidate.standalone
      ? await claimStandalone(jobs, { ...query, _id: candidate._id })
      : await mongoose.connection.transaction(async (session) => {
      const current = await jobs.findOne({
        ...query, _id: candidate._id,
      }, { session });
      if (!current) return null;
      if (await isStillLinked(current, session)) {
        await jobs.updateOne({ _id: current._id }, { $set: { state: 'linked', outcome: 'shared' } }, { session });
        console.info('kept in s3 — still referenced', { bucket: current.bucket, key: current.key });
        return null;
      }
      await jobs.updateOne({ _id: current._id }, {
        $set: { state: 'deleting', nextAttempt: new Date(Date.now() + 300_000) },
        $inc: { attempts: 1 },
      }, { session });
      return current;
    });
    if (!job) continue;
    if (!managedMediaKey(job.key, job)) continue;
    let removed;
    try {
      removed = await deleteStoredVideo(job);
    } catch (error) {
      console.error('s3 deletion failed — retry queued', {
        bucket: job.bucket, key: job.key, code: error.Code || error.name,
        reason: error.message, requestId: error.$metadata?.requestId,
      });
      await jobs.updateOne({ _id: job._id, state: 'deleting' }, {
        $set: { outcome: 'failed', failureReason: String(error.message || error.name).slice(0, 1000),
          nextAttempt: new Date(Date.now() + Math.min(86_400_000, 60_000 * 2 ** Math.min(job.attempts, 11))) },
      });
      continue;
    }
    console.info(removed ? 'deleted from s3' : 'already absent from s3', { bucket: job.bucket, key: job.key, versions: removed });
    await jobs.updateOne({ _id: job._id, state: 'deleting' }, {
      $set: { state: 'deleted', deletedAt: new Date(), outcome: removed ? 'removed' : 'absent' },
      $unset: { failureReason: '' },
    });
  }
}
