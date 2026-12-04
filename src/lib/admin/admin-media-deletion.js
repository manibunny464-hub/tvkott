import { after } from 'next/server';
import mongoose from 'mongoose';
import { softDeletePatch } from '@/lib/admin/api';
import { getMasterSettings } from '@/lib/admin/data';
import { episodeVideoStorage, recordMediaKeys } from './episode-video-keys';
import { EpisodeVideoUnavailable, processEpisodeVideoCleanup, queueDeletedMedia } from './episode-video-cleanup';

export function transactionsUnavailable(error) {
  return error?.code === 20 && /transaction numbers are only allowed/i.test(error.message || '');
}

export async function stageStandaloneMovieCleanup(assets) {
  const settings = (await getMasterSettings())?.storage;
  const ids = [];
  for (const asset of assets) {
    const storage = episodeVideoStorage({ ...settings, bucket: asset.bucket });
    ids.push(...await queueDeletedMedia([asset], storage, undefined, {
      standalone: true, nextAttempt: new Date(Date.now() + 300_000),
    }));
  }
  return ids;
}

export async function startStandaloneMediaCleanup(ids) {
  if (!ids.length) return;
  await mongoose.connection.collection('episode_video_cleanup').updateMany(
    { _id: { $in: ids }, state: 'pending' }, { $set: { nextAttempt: new Date() } },
  );
  after(() => processEpisodeVideoCleanup(ids)
    .catch((error) => console.error('s3 cleanup worker failed — retry queued', { reason: error.message })));
}

export async function stageStandaloneRecordCleanup(before, retained = []) {
  const configured = episodeVideoStorage((await getMasterSettings())?.storage);
  const environment = episodeVideoStorage();
  const targets = [configured, environment].filter((target, index, list) =>
    target && (index === 0 || target.bucket !== list[0]?.bucket));
  const queued = [];
  for (const target of targets) {
    const previousKeys = recordMediaKeys(before, target, target === configured);
    const nextKeys = recordMediaKeys(retained, target, target === configured);
    const keys = [...previousKeys].filter((key) => !nextKeys.has(key));
    const added = [...nextKeys].filter((key) => !previousKeys.has(key));
    if (added.length && await mongoose.connection.collection('episode_video_cleanup').findOne({
      _id: { $in: added.map((key) => JSON.stringify([target.bucket, key])) },
      state: { $in: ['pending', 'deleting', 'deleted'] },
    }, { projection: { _id: 1 } })) throw new EpisodeVideoUnavailable();
    queued.push(...await queueDeletedMedia(keys.map((key) => ({ key })), target, undefined, {
      standalone: true, nextAttempt: new Date(Date.now() + 300_000),
    }));
  }
  return queued;
}

export async function deleteAdminMedia(work) {
  const settings = await getMasterSettings();
  const storage = episodeVideoStorage(settings?.storage);
  const environmentStorage = episodeVideoStorage();
  const { queued, value } = await mongoose.connection.transaction(async (session) => {
    const result = await work(session);
    const ids = [];
    const records = result.records || [];
    for (const target of [storage, environmentStorage].filter((target, index, list) =>
      target && (index === 0 || target.bucket !== list[0]?.bucket))) {
      // Relative keys belong to the configured upload bucket.
      const keys = recordMediaKeys(records, target, target === storage);
      ids.push(...await queueDeletedMedia([...keys].map((key) => ({ key })), target, session));
    }
    for (const slot of result.slots || []) {
      for (const media of [slot.asset, slot.upload].filter(Boolean)) {
        const target = media.bucket === storage?.bucket ? storage : episodeVideoStorage({ bucket: media.bucket });
        ids.push(...await queueDeletedMedia([{ key: media.key, uploadId: media.awsId }], target, session));
      }
    }
    return { queued: ids, value: result.value };
  });
  if (queued.length) after(() => processEpisodeVideoCleanup(queued)
    .catch((error) => console.error('s3 cleanup worker failed — retry queued', { reason: error.message })));
  else console.info('no s3 deletion queued', { reason: 'No new app-managed S3 objects were unlinked.' });
  return value;
}

export async function softDeleteMediaRecords(model, filter, session) {
  const query = { ...filter, mediaCleanupRequested: { $ne: true } };
  const selection = model.find(query).session(session);
  if (model.modelName === 'Content') selection.select('+localizations +publishedMovie');
  const records = await selection.lean();
  if (records.length) {
    await model.collection.updateMany({ _id: { $in: records.map(({ _id }) => _id) } },
      { $set: { ...softDeletePatch(), mediaCleanupRequested: true } }, { session });
  }
  return records;
}

export async function deleteMovieMediaSlots(movieId, session) {
  const database = mongoose.connection;
  const slots = await database.collection('movie_media_slots').find({ movieId }, { session }).toArray();
  await database.collection('movie_media_slots').deleteMany({ movieId }, { session });
  await database.collection('movie_subtitle_tracks').deleteMany({ movieId }, { session });
  return slots;
}
