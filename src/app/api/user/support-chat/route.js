import dbConnect from '@/lib/db';
import { requireAuth } from '@/lib/authMiddleware';
import SupportChat from '@/models/SupportChat';
import CmsPage from '@/models/CmsPage';

export async function GET(request) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;
  if (!auth.user?.userId || auth.user.adminId) {
    return Response.json({ success: false, message: 'User session required' }, { status: 403 });
  }

  await dbConnect();
  const [chat, helpPage] = await Promise.all([
    SupportChat.findOneAndUpdate(
      { userId: auth.user.userId },
      { $set: { unreadByUser: 0 } },
      { new: true }
    ).lean(),
    CmsPage.findOne({ key: 'help' }).lean(),
  ]);

  return Response.json({
    success: true,
    status: chat?.status || 'Open',
    messages: (chat?.messages || []).map((m) => ({
      id: m._id?.toString() || '',
      sender: m.sender,
      text: m.text,
      createdAt: m.createdAt,
    })),
    helpInfo: {
      title: helpPage?.title || 'Help & Support',
      content: helpPage?.content || '',
      metadata: helpPage?.metadata || {},
    },
  });
}

export async function POST(request) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;
  if (!auth.user?.userId || auth.user.adminId) {
    return Response.json({ success: false, message: 'User session required' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const text = String(body.text || '').trim();
    if (!text) {
      return Response.json(
        { success: false, message: 'Message text is required' },
        { status: 400 }
      );
    }

    await dbConnect();
    const now = new Date();
    const chat = await SupportChat.findOneAndUpdate(
      { userId: auth.user.userId },
      {
        $push: {
          messages: { sender: 'user', text, createdAt: now },
        },
        $set: {
          status: 'Open',
          lastMessageAt: now,
        },
        $inc: { unreadByAdmin: 1 },
      },
      { upsert: true, new: true }
    ).lean();

    const last = chat.messages[chat.messages.length - 1];
    return Response.json({
      success: true,
      message: {
        id: last?._id?.toString() || '',
        sender: 'user',
        text,
        createdAt: last?.createdAt || now,
      },
    });
  } catch (error) {
    console.error('[user/support-chat] POST error:', error);
    return Response.json(
      { success: false, message: 'Failed to send message' },
      { status: 500 }
    );
  }
}
