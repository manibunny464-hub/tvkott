import mongoose from 'mongoose';

const PlaybackIssueSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    contentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Content',
      default: null,
      index: true,
    },
    episodeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Episode',
      default: null,
    },
    contentTitle: {
      type: String,
      default: '',
      trim: true,
    },
    issueType: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    language: {
      type: String,
      default: '',
      trim: true,
    },
    quality: {
      type: String,
      default: '',
      trim: true,
    },
    positionSeconds: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['Open', 'In Progress', 'Resolved', 'Closed'],
      default: 'Open',
      index: true,
    },
    adminNotes: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

export default mongoose.models.PlaybackIssue ||
  mongoose.model('PlaybackIssue', PlaybackIssueSchema);
