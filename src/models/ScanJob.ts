import { Schema, model, Document, Types } from 'mongoose';

export interface IScanJob {
  userId: Types.ObjectId;
  status: 'queued' | 'fetching' | 'analyzing' | 'complete' | 'failed';
  totalPosts: number;
  fetchedPosts: number;
  analyzedPosts: number;
  errorMessage: string | null;
  startedAt: Date;
  completedAt: Date | null;
}

export interface IScanJobDocument extends IScanJob, Document {}

const ScanJobSchema = new Schema<IScanJobDocument>({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  },
  status: {
    type: String,
    enum: ['queued', 'fetching', 'analyzing', 'complete', 'failed'],
    default: 'queued',
  },
  totalPosts: { type: Number, default: 0 },
  fetchedPosts: { type: Number, default: 0 },
  analyzedPosts: { type: Number, default: 0 },
  errorMessage: { type: String, default: null },
  startedAt: { type: Date, default: Date.now },
  completedAt: { type: Date, default: null },
});

export const ScanJob = model<IScanJobDocument>('ScanJob', ScanJobSchema);
