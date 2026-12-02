import mongoose from 'mongoose';
import { DeleteObjectsCommand, ListObjectVersionsCommand } from '@aws-sdk/client-s3';
import s3 from '@/lib/s3';
import { episodeVideoKeys, managedEpisodeKey } from './episode-video-keys';

const collection = () => mongoose.connection.collection('episode_video_cleanup');
const jobId = (bucket, key) => JSON.stringify([bucket, key]);

export class EpisodeVideoUnavailable extends Error {
  constructor() {
    super('A selected episode video was removed from storage. Upload the file again and save.');
  }
}

async function touchVideo(storage, key, session, unlink = false) {
  const jobs = collection();
  const _id = jobId(storage.bucket, key);
  const job = await jobs.findOne({ _id }, { session });
  if (job?.state === 'deleting' || job?.state === 'deleted') {
    if (unlink) return false;
    throw new EpisodeVideoUnavailable();
  }
  await jobs.updateOne({ _id }, {
    $set: { bucket: storage.bucket, key, bases: storage.bases, state: unlink ? 'pending' : 'linked', nextAttempt: new Date() },
    $setOnInsert: { attempts: 0 },
  }, { session, upsert: true });
  return unlink;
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
  return [job.key, ...job.bases.map((base) => new RegExp(`^${escaped(base + '/' + job.key)}(?:[?#]|$)`))];
}

async function isStillLinked(job, session) {
  const urls = urlMatches(job);
  const refs = [
    { 'languages.videoFiles.videoKey': job.key }, { 'languages.videoFiles.videoUrl': { $in: urls } },
    { rawVideoKey: job.key }, { videoKey_HD: job.key }, { videoKey_SD: job.key }, { videoUrl: { $in: urls } },
  ];
  // Keep links from soft-deleted episodes too so a restored episode can still play.
  if (await mongoose.connection.collection('episodes').findOne({ $or: refs }, { session, projection: { _id: 1 } })) return true;
  if (await mongoose.connection.collection('contents').findOne({ $or: refs }, { session, projection: { _id: 1 } })) return true;
  return Boolean(await mongoose.connection.collection('movie_media_slots').findOne({
    $or: [{ 'asset.bucket': job.bucket, 'asset.key': job.key }, { 'upload.bucket': job.bucket, 'upload.key': job.key }],
  }, { session, projection: { _id: 1 } }));
}

async function deleteStoredVideo(job) {
  const versions = [];
  const markers = [];
  const signal = AbortSignal.timeout(12_000);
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
      if (result.Errors?.length) throw new Error('S3 did not remove every version.');
    }
  }
}

export async function processEpisodeVideoCleanup(ids) {
  const jobs = collection();
  const query = { state: { $in: ['pending', 'deleting'] }, nextAttempt: { $lte: new Date() } };
  if (ids) query._id = { $in: ids };
  const due = await jobs.find(query).sort({ nextAttempt: 1 }).limit(25).toArray();
  for (const candidate of due) {
    const job = await mongoose.connection.transaction(async (session) => {
      const current = await jobs.findOne({
        ...query, _id: candidate._id,
      }, { session });
      if (!current) return null;
      if (current.state === 'pending' && await isStillLinked(current, session)) {
        await jobs.updateOne({ _id: current._id }, { $set: { state: 'linked' } }, { session });
        return null;
      }
      await jobs.updateOne({ _id: current._id }, {
        $set: { state: 'deleting', nextAttempt: new Date(Date.now() + 300_000) },
        $inc: { attempts: 1 },
      }, { session });
      return current;
    });
    if (!job) continue;
    if (!managedEpisodeKey(job.key, job)) continue;
    try {
      await deleteStoredVideo(job);
      await jobs.updateOne({ _id: job._id, state: 'deleting' }, { $set: { state: 'deleted', deletedAt: new Date() } });
    } catch (error) {
      console.error('[episode-video-cleanup]', error.name);
      await jobs.updateOne({ _id: job._id, state: 'deleting' }, {
        $set: { nextAttempt: new Date(Date.now() + Math.min(86_400_000, 60_000 * 2 ** Math.min(job.attempts, 11))) },
      });
    }
  }
}
