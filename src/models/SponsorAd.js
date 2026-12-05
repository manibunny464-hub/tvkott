import mongoose from 'mongoose';

const midRollSchema = new mongoose.Schema({
  id: { type: String, trim: true, default: '' },
  enabled: { type: Boolean, default: true },
  title: { type: String, trim: true, default: '' },
  videoKey: { type: String, default: '' },
  bucket: { type: String, default: '' },
  atSeconds: { type: Number, required: true, min: 1 },
}, { _id: false });

const schema = new mongoose.Schema({
  key: { type: String, default: 'preroll', unique: true },
  contentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Content', default: null },
  mode: { type: String, enum: ['inherit', 'custom', 'disabled'], default: 'custom' },
  enabled: { type: Boolean, default: false },
  title: { type: String, trim: true, default: '' },
  videoKey: { type: String, default: '' },
  bucket: { type: String, default: '' },
  midRolls: { type: [midRollSchema], default: [] },
}, { timestamps: true });

export default mongoose.models.SponsorAd || mongoose.model('SponsorAd', schema);
