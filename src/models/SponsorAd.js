import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  key: { type: String, default: 'preroll', unique: true },
  enabled: { type: Boolean, default: false },
  title: { type: String, trim: true, default: '' },
  videoKey: { type: String, default: '' },
  bucket: { type: String, default: '' },
}, { timestamps: true });

export default mongoose.models.SponsorAd || mongoose.model('SponsorAd', schema);
