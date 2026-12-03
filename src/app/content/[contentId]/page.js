import { viewerCatalogQuery } from '@/lib/seriesFilter';
import { notFound } from 'next/navigation';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import Content from '@/models/Content';
import { getMasterSettings } from '@/lib/admin/data';

async function publishedContent(id) {
  if (!mongoose.isObjectIdOrHexString(id)) notFound();
  await dbConnect();
  const content = await Content.findOne(await viewerCatalogQuery({ _id: id, isActive: true, isDeleted: { $ne: true } })).select('title description posterUrl thumbnailUrl releaseYear ageRating').lean();
  if (!content) notFound();
  return content;
}
export async function generateMetadata({ params }) {
  const item = await publishedContent((await params).contentId);
  return { title: item.title, description: item.description || '', openGraph: { title: item.title, description: item.description || '', images: [item.posterUrl || item.thumbnailUrl].filter(Boolean) } };
}
export default async function SharedContent({ params }) {
  const [item, settings] = await Promise.all([publishedContent((await params).contentId), getMasterSettings()]);
  return <main style={{ minHeight: '100vh', background: '#080808', color: '#f5df9c', display: 'grid', placeItems: 'center', padding: 24 }}><article style={{ maxWidth: 460 }}>
    {(item.posterUrl || item.thumbnailUrl) && <img src={item.posterUrl || item.thumbnailUrl} alt={item.title} style={{ width: '100%', maxHeight: 480, objectFit: 'contain' }} />}
    <h1>{item.title}</h1><p>{item.releaseYear || ''} {item.ageRating || ''}</p><p style={{ color: '#eee' }}>{item.description}</p>
    {settings.playStoreUrl ? <a href={settings.playStoreUrl} style={{ color: '#f5df9c' }}>Open {settings.platformName}</a> : <p>Watch in {settings.platformName}.</p>}
  </article></main>;
}
