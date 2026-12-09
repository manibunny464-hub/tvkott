import dbConnect from '@/lib/db';
import CmsPage from '@/models/CmsPage';
import { NextResponse } from 'next/server';
import { legalPages } from '@/lib/legal-pages';
import sanitizeHtml from 'sanitize-html';

export async function GET() {
  try {
    await dbConnect();
    
    const keys = [...Object.keys(legalPages), 'help', 'about'];
    const pages = await CmsPage.find({ key: { $in: keys } }).lean();
    const byKey = new Map(pages.map((page) => [page.key, Object.hasOwn(legalPages, page.key)
      ? { ...page, content: sanitizeHtml(page.content || '') }
      : page]));

    // Return the data directly to frontend
    return NextResponse.json({
      success: true,
      data: Object.fromEntries(keys.map((key) => [key, byKey.get(key) || null]))
    });
  } catch (err) {
    console.error('[api/cms] GET Error:', err);
    return NextResponse.json(
      { success: false, message: 'Failed to fetch CMS pages' },
      { status: 500 }
    );
  }
}
