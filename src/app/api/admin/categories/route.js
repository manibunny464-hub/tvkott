import { readBody, toBoolean } from '@/lib/admin/api';
import { requireAdmin } from '@/lib/admin/auth';
import { serialize } from '@/lib/admin/data';
import { uploadFormFile } from '@/lib/admin/media';
import { deleteAdminMedia } from '@/lib/admin/admin-media-deletion';
import dbConnect from '@/lib/db';
import Content from '@/models/Content';
import Genre from '@/models/Genre';

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

async function listCategories() {
  await dbConnect();
  const [genres, counts] = await Promise.all([
    Genre.find({}).sort({ displayOrder: 1, name: 1 }).lean(),
    Content.aggregate([
      { $unwind: '$genres' },
      { $group: { _id: '$genres', count: { $sum: 1 } } },
    ]),
  ]);
  const countMap = new Map(counts.map((row) => [row._id, row.count]));

  return serialize(genres).map((genre) => ({
    ...genre,
    id: genre._id,
    borderColor: genre.borderColor || '#06b6d4',
    videoCount: countMap.get(genre.name) || countMap.get(genre.slug) || 0,
  }));
}

export async function GET(request) {
  const { error } = await requireAdmin(request);
  if (error) return error;

  const categories = await listCategories();
  return Response.json({ success: true, categories });
}

export async function POST(request) {
  const { error } = await requireAdmin(request, ['super_admin', 'editor']);
  if (error) return error;

  const { data, formData } = await readBody(request);
  const uploaded = await uploadFormFile(formData?.get('imageFile'), 'posters');
  await dbConnect();
  const genre = await Genre.create({
    name: data.name,
    slug: data.slug || slugify(data.name),
    description: data.description || '',
    imageUrl: uploaded.url || data.imageUrl || '',
    borderColor: data.borderColor || '#06b6d4',
    isFeatured: toBoolean(data.isFeatured, false),
    displayOrder: Number(data.displayOrder || 0),
    isActive: toBoolean(data.isActive, true),
  });

  return Response.json({ success: true, category: genre });
}

export async function PUT(request) {
  const { error } = await requireAdmin(request, ['super_admin', 'editor']);
  if (error) return error;

  const { data, formData } = await readBody(request);
  await dbConnect();

  if (data.action === 'reorder') {
    await Promise.all(
      (data.items || []).map((item, index) =>
        Genre.findByIdAndUpdate(item.id, { $set: { displayOrder: index + 1 } })
      )
    );
    return Response.json({ success: true, categories: await listCategories() });
  }

  const uploaded = await uploadFormFile(formData?.get('imageFile'), 'posters');
  const genre = await Genre.findByIdAndUpdate(
    data.id,
    {
      $set: {
        name: data.name,
        slug: data.slug || slugify(data.name),
        description: data.description || '',
        imageUrl: uploaded.url || data.imageUrl || '',
        borderColor: data.borderColor || '#06b6d4',
        isFeatured: toBoolean(data.isFeatured, false),
        displayOrder: Number(data.displayOrder || 0),
        isActive: toBoolean(data.isActive, true),
      },
    },
    { returnDocument: 'after', runValidators: true }
  );

  return Response.json({ success: true, category: genre });
}

export async function DELETE(request) {
  const { error } = await requireAdmin(request, ['super_admin']);
  if (error) return error;

  const { id } = await request.json();
  await dbConnect();
  await deleteAdminMedia(async (session) => ({
    records: [await Genre.findByIdAndDelete(id, { session }).lean()].filter(Boolean),
  }));
  return Response.json({ success: true });
}
