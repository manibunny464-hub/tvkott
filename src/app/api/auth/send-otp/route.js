import crypto from 'crypto';
import { getMasterSettings } from '@/lib/admin/data';
import presentationDefaults from '@/lib/mobile-presentation.json';
import dbConnect from '@/lib/db';
import Otp from '@/models/Otp';
import { authErrorResponse } from '@/lib/authErrors';

export async function POST(request) {
  try {
    const body = await request.json();
    const phone = String(body?.phone ?? '').trim();

    if (!phone || !/^\d{10}$/.test(phone)) {
      return Response.json(
        { success: false, message: 'A valid 10-digit phone number is required' },
        { status: 400 }
      );
    }

    await dbConnect({ skipMaintenance: true });

    const settings = await getMasterSettings();
    const resendSeconds = settings.mobileUi?.presentation?.otpResendSeconds ?? presentationDefaults.otpResendSeconds;
    // The same admin setting is exposed to the mobile countdown.
    const recentOtp = await Otp.findOne({
      phone,
      createdAt: { $gt: new Date(Date.now() - resendSeconds * 1000) },
    }).select('_id').lean();

    if (recentOtp) {
      return Response.json(
        { success: false, message: `Please wait ${resendSeconds} seconds before requesting another OTP.`, resendSeconds },
        { status: 429 }
      );
    }

    const otp = process.env.NODE_ENV === "production" && process.env.DEFAULT_OTP !== "1234"
      ? (process.env.DEFAULT_OTP?.trim() || String(crypto.randomInt(1000, 10000)))
      : (process.env.DEFAULT_OTP?.trim() || '1234');
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await Otp.create({ phone, otp, expiresAt });

    // TODO: replace with real SMS provider

    return Response.json({ success: true, message: 'OTP sent', resendSeconds, ...(process.env.NODE_ENV === 'development' ? { otp } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return authErrorResponse(error, 'send-otp');
  }
}
