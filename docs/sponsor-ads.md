# Sponsor pre-roll and Premium plans

`GET /api/admin/sponsor-ad` requires the plans permission. It returns `{success, ad: {enabled, title, videoKey, previewUrl}}`; previews are signed for 15 minutes. Missing settings mean ads are off.

`PUT /api/admin/sponsor-ad` requires a super admin. Body: `{enabled: boolean, title: string, videoKey: string}`. Enabling requires a name and an uploaded sponsor video. Upload through `POST /api/admin/upload/presigned` with `folder: "sponsors"`, then PUT the file directly to S3. MP4/WebM only, maximum 200 MB on save. Saving verifies the object exists. Arbitrary movie keys and external URLs are rejected.

Content details return `sponsorAd: null` or `{title, url, targets: string[]}`. Targets are free movie IDs or free episode IDs. Active subscribers and viewers with a valid Premium entitlement receive no sponsor. Trailers never request ads. Signed playback URLs last one hour; responses containing them are private and not cached.

The mobile player shows one pre-roll per target during a playback screen session. Quality changes do not repeat the ad. Closing the ad cancels playback. Errors or ten seconds without playback progress continue the free title. Ads do not grant access to paid titles, enter watch history, download, or enter the mini player.

Plan writes validate pricing, duration and benefits. Partial updates preserve omitted fields. Benefit labels are derived from actual entitlements. A plan with subscription history cannot be deleted; hide it from new sales instead. `scripts/setup-premium-plans.mjs` previews the configured ₹149/30-day and ₹999/365-day plans; `--apply` saves them, hides the three known legacy sale entries, preserves legacy subscriber benefits, and keeps sponsor ads off. It saves a private backup in ignored `scratch/` before mutation. It does not charge customers or change existing recurring agreements.

Admin/backend code must be deployed and the mobile app rebuilt for sponsor playback and the new controls. Plan records are read from the database by the existing deployed plans endpoint.
