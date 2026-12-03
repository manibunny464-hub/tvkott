import ArtistType from '@/models/ArtistType';

// Carry over the three values accepted by the old Artist schema.
const legacyNames = new Map([['actor', 'Actor'], ['director', 'Director'], ['writer', 'Writer']]);

export async function initializeArtistTypes() {
  if (await ArtistType.countDocuments({ key: { $in: [...legacyNames.keys()] } }) === legacyNames.size) return;
  await ArtistType.init();
  for (const [key, name] of legacyNames) {
    try {
      await ArtistType.updateOne({ key }, { $setOnInsert: { key, name, nameKey: key, isActive: true } }, { upsert: true });
    } catch (error) {
      if (error.code !== 11000 || !(await ArtistType.exists({ key }))) throw error;
    }
  }
}

export function artistTypeFields(body) {
  const name = typeof body?.name === 'string' ? body.name.normalize('NFKC').trim() : '';
  if (!name || name.length > 80 || typeof body?.isActive !== 'boolean') return null;
  return { name, nameKey: name.toLowerCase(), isActive: body.isActive };
}

export function serializeArtistType(type) {
  const name = typeof type.name === 'string' ? type.name.trim() : '';
  const nameKey = typeof type.nameKey === 'string' ? type.nameKey.trim() : '';
  return { key: type.key, name: name || legacyNames.get(type.key) || nameKey || type.key, isActive: type.isActive };
}

export async function canAssignArtistType(key, previousKey) {
  if (typeof key !== 'string' || !key) return false;
  if (key === previousKey) return true;
  await initializeArtistTypes();
  return Boolean(await ArtistType.exists({ key, isActive: true }));
}
