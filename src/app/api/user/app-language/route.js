import dbConnect from '@/lib/db';
import { requireAuth } from '@/lib/authMiddleware';
import User from '@/models/User';

import Language from '@/models/Language';

export async function POST(request) {
  const { user, error } = await requireAuth(request);
  if (error) return error;

  const { language } = await request.json();

  await dbConnect();
  const code = typeof language === 'string' ? language.trim().toLowerCase() : '';
  if (!code || code.length > 40 || !await Language.exists({ code, isActive: true })) {
    return Response.json(
      { success: false, message: 'Select an active language from the language list.' },
      { status: 400 }
    );
  }

  await dbConnect();
  await User.findByIdAndUpdate(user.userId, { appLanguage: code });

  return Response.json({ success: true });
}
