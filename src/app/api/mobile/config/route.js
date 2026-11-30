import { getMasterSettings } from '@/lib/admin/data';
import defaults from '@/lib/mobile-ui-copy.json';
import presentationDefaults from '@/lib/mobile-presentation.json';

/**
 * GET /api/mobile/config
 * Public endpoint consumed by Mobile App on launch to configure features,
 * theme, platform name, and player controls (like Subtitles enabled/disabled).
 */
export async function GET(request) {
  try {
    const settings = await getMasterSettings();
    const publicOrigin = new URL(request.url);
    const host = (request.headers?.get('x-forwarded-host') || request.headers?.get('host') || '').split(',')[0].trim();
    const protocol = request.headers?.get('x-forwarded-proto');
    if (/^[a-zA-Z0-9.:[\]_-]+$/.test(host)) publicOrigin.host = host;
    if (protocol === 'https' || protocol === 'http') publicOrigin.protocol = protocol + ':';

    const config = {
      platformName: settings.platformName || 'TVK OTT',
      tagline: settings.tagline || '',
      logoUrl: settings.logoUrl || '',
      checkoutName: settings.mobileUi?.checkoutName || settings.platformName || '',
      shareBaseUrl: settings.mobileUi?.shareBaseUrl || process.env.NEXT_PUBLIC_APP_URL || publicOrigin.origin,
      splashUrl: settings.mobileUi?.splashUrl || '',
      translations: Object.fromEntries([...new Set([...Object.keys(defaults), ...Object.keys(settings.mobileUi?.translations || {})])].map(code => [code, { ...(defaults[code] || {}), ...(settings.mobileUi?.translations?.[code] || {}) }])),
      presentation: { ...presentationDefaults, ...settings.mobileUi?.presentation },
      player: {
        enableSubtitles: settings.player?.enableSubtitles !== false,
      },
      features: {
        subtitlesEnabled: settings.player?.enableSubtitles !== false,
      },
      theme: settings.theme || {},
    };

    return Response.json({
      success: true,
      config,
    });
  } catch (err) {
    console.error('[/api/mobile/config] Error:', err);
    return Response.json(
      { success: false, message: 'Failed to fetch app configuration' },
      { status: 500 }
    );
  }
}
