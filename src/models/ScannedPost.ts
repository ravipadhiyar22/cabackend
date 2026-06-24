import { Schema, model, Document, Types } from 'mongoose';

export interface IScannedPost {
  userId: Types.ObjectId;
  platform: string;
  type: 'post' | 'comment';
  content: string;
  title?: string;
  subreddit?: string;
  url?: string;
  redditPostId: string;
  postedAt?: Date;
  riskScore: number | null;
  riskLevel: 'red' | 'yellow' | 'green' | 'pending';
  riskCategories: string[];
  whyRiskyForThisRole: string | null;
  wouldRecruiterFind: boolean | null;
  contextualNote: string | null;
  suggestedAction: 'delete' | 'hide' | 'rewrite' | 'keep' | null;
  rewriteSuggestion: string | null;
  status: 'unreviewed' | 'deleted' | 'hidden' | 'kept';
  analyzedAt: Date | null;
  createdAt: Date;
}

export interface IScannedPostDocument extends IScannedPost, Document {}

const ScannedPostSchema = new Schema<IScannedPostDocument>({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  platform: { type: String, default: 'reddit' },
  type: { type: String, enum: ['post', 'comment'], required: true },
  content: { type: String, required: true },
  title: { type: String },
  subreddit: { type: String },
  url: { type: String },
  redditPostId: { type: String, required: true },
  postedAt: { type: Date },
  riskScore: { type: Number, default: null },
  riskLevel: {
    type: String,
    enum: ['red', 'yellow', 'green', 'pending'],
    default: 'pending',
  },
  riskCategories: { type: [String], default: [] },
  whyRiskyForThisRole: { type: String, default: null },
  wouldRecruiterFind: { type: Boolean, default: null },
  contextualNote: { type: String, default: null },
  suggestedAction: {
    type: String,
    enum: ['delete', 'hide', 'rewrite', 'keep', null],
    default: null,
  },
  rewriteSuggestion: { type: String, default: null },
  status: {
    type: String,
    enum: ['unreviewed', 'deleted', 'hidden', 'kept'],
    default: 'unreviewed',
  },
  analyzedAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
});

// Compound unique index on userId + redditPostId for deduplication
ScannedPostSchema.index({ userId: 1, redditPostId: 1 }, { unique: true });

export const ScannedPost = model<IScannedPostDocument>(
  'ScannedPost',
  ScannedPostSchema
);
