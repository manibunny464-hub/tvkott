// Preview: node --env-file=.env.local scripts/setup-premium-plans.mjs
// Apply the approved Monthly/Yearly setup: append --apply. Never deletes plans.
import mongoose from 'mongoose';
import { mkdir, writeFile } from 'node:fs/promises';
import { planInput } from '../src/lib/subscription/plan-input.js';

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
try {
  const db = mongoose.connection.db;
  const plans = db.collection('subscriptionplans');
  const legacyIds = ['6b0cf979fd98427f26a30851', '6b0cf979fd98427f26a30852', '6b0d5513abc736b9d1523f96'].map(id => new mongoose.Types.ObjectId(id));
  const old = await plans.find({ _id: { $in: legacyIds } }).toArray();
  if (old.length !== 3 || old.find(p => p._id.equals(legacyIds[0]))?.price !== 149 || old.find(p => p._id.equals(legacyIds[1]))?.price !== 999) throw new Error('Existing prices changed. Inspect before applying.');
  const desired = [
    planInput({ name: 'TVK Premium Monthly', price: 149, duration: 30, displayOrder: 1, label: 'Monthly', tagline: '30 days of ad-free Premium', autoRenew: false }),
    planInput({ name: 'TVK Premium Yearly', price: 999, originalPrice: 1788, duration: 365, displayOrder: 2, label: 'Best Value', tagline: '365 days of ad-free Premium', autoRenew: false }),
  ];
  console.log(JSON.stringify({ plans: desired, hideLegacyPlans: old.map(p => p.name), ads: 'OFF until a real sponsor video is uploaded' }, null, 2));
  if (process.argv.includes('--apply')) {
    // Keep a private rollback record before changing sale visibility.
    await mkdir('scratch', { recursive: true });
    const previous = {
      plans: await plans.find({}).toArray(),
      banner: await db.collection('subscriptionpages').find({}).toArray(),
      sponsor: await db.collection('sponsorads').find({}).toArray(),
    };
    const backup = `scratch/plans-backup-${Date.now()}.json`;
    await writeFile(backup, JSON.stringify(previous, null, 2));
    // Freeze legacy benefits for any older subscriptions lacking a snapshot.
    for (const plan of old) {
      await db.collection('subscriptions').updateMany({ planId: plan._id, featuresSnapshot: null }, { $set: { featuresSnapshot: plan.features, planVersion: plan.version || 1 } });
    }
    const now = new Date();
    for (const plan of desired) {
      await plans.updateOne({ name: plan.name }, { $setOnInsert: { ...plan, benefits: [], isTrial: false, trialPrice: 0, razorpayPlanId: '', version: 1, createdAt: now, updatedAt: now } }, { upsert: true });
    }
    await plans.updateMany({ _id: { $in: legacyIds } }, { $set: { isActive: false, updatedAt: now } });
    await db.collection('subscriptionpages').updateOne({}, { $set: { bannerTitle: 'TVK Premium', bannerSubtitle: 'Ad-free movies and series. Up to Full HD where available.', updatedAt: now } }, { upsert: true });
    await db.collection('sponsorads').updateOne({ key: 'preroll' }, { $setOnInsert: { key: 'preroll', enabled: false, title: '', videoKey: '', bucket: '', createdAt: now, updatedAt: now } }, { upsert: true });
    console.log('Saved. Private rollback file:', backup);
    console.log('Active plans:', JSON.stringify(await plans.find({ isActive: true }, { projection: { name: 1, price: 1, duration: 1, autoRenew: 1, features: 1 } }).toArray()));
  }
} finally { await mongoose.disconnect(); }
