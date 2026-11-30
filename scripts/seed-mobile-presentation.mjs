import mongoose from 'mongoose';
import { readFileSync } from 'node:fs';

const defaults = JSON.parse(readFileSync(new URL('../src/lib/mobile-presentation.json', import.meta.url), 'utf8'));
await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
try {
  const db = mongoose.connection.db;
  const settings = db.collection('adminsettings');
  await settings.updateOne({ key: 'master-app-settings' }, { $setOnInsert: { key: 'master-app-settings', createdAt: new Date() } }, { upsert: true });
  let settingsAdded = 0;
  for (const [key, value] of Object.entries(defaults)) {
    const field = `mobileUi.presentation.${key}`;
    const result = await settings.updateOne({ key: 'master-app-settings', [field]: { $exists: false } }, { $set: { [field]: value, updatedAt: new Date() } });
    settingsAdded += result.modifiedCount;
  }
  const descriptions = {
    drama: 'Emotional stories that stay with you', romance: 'Love stories that make you feel',
    thriller: 'Edge of your seat suspense', comedy: 'Laugh out loud entertainment',
    horror: 'Dark tales that give you chills', action: 'High on adrenaline, full on action',
    crime: 'Thrilling mysteries', family: 'Stories for everyone', mystery: 'Unravel the unknown',
    documentary: 'Real stories, real impact', kids: 'Fun and learning adventures',
  };
  let genresCreated = 0, fieldsAdded = 0;
  for (const [index, [slug, description]] of Object.entries(descriptions).entries()) {
    const genres = db.collection('genres');
    let genre = await genres.findOne({ $or: [{ slug }, { name: new RegExp(`^${slug}$`, 'i') }] });
    if (!genre) {
      const inserted = await genres.insertOne({ slug, name: slug[0].toUpperCase() + slug.slice(1), description,
        imageUrl: `/mobile/artwork/genre_${slug}.png`, borderColor: '#CBA634', color: '0xFFCBA634',
        displayOrder: index, isActive: true, isFeatured: index < 6, createdAt: new Date(), updatedAt: new Date() });
      genre = { _id: inserted.insertedId }; genresCreated++;
    }
    for (const [key, value] of Object.entries({ description, imageUrl: `/mobile/artwork/genre_${slug}.png` })) {
      const result = await genres.updateOne({ _id: genre._id, $or: [{ [key]: { $exists: false } }, { [key]: '' }, { [key]: null }] }, { $set: { [key]: value, updatedAt: new Date() } });
      fieldsAdded += result.modifiedCount;
    }
  }
  for (const genre of await db.collection('genres').find({isActive: true}).toArray()) {
    for (const [key, value] of Object.entries({description: `${genre.name} stories`, imageUrl: '/mobile/artwork/genre_default.png'})) {
      const result = await db.collection('genres').updateOne({_id: genre._id, $or: [{[key]: {$exists: false}}, {[key]: ''}, {[key]: null}]}, {$set: {[key]: value, updatedAt: new Date()}});
      fieldsAdded += result.modifiedCount;
    }
    if (/^[a-z0-9-]{1,80}$/.test(genre.slug)) {
      const field = `mobileUi.presentation.genreIcons.${genre.slug}`;
      await settings.updateOne({key: 'master-app-settings', [field]: {$exists: false}}, {$set: {[field]: 'movie'}});
    }
  }
  console.log(JSON.stringify({ settingsAdded, genresCreated, genreFieldsAdded: fieldsAdded, existingValuesPreserved: true }));
} finally {
  await mongoose.disconnect();
}
