import dbConnect from '@/lib/db';
import CmsPage from '@/models/CmsPage';
import sanitizeHtml from 'sanitize-html';

export async function GET() {
  try {
    await dbConnect();
    const page = await CmsPage.findOne({ key: 'privacy' }).lean();

    return Response.json({
      success: true,
      title: page?.title || 'Privacy Policy',
      content: sanitizeHtml(page?.content || ''),
      updatedAt: page?.updatedAt || null
    });
  } catch (error) {
    console.error('[privacy-api] Error:', error);
    return Response.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}
