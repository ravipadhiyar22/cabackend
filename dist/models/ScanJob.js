import { Schema, model } from 'mongoose';
const ScanJobSchema = new Schema({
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
export const ScanJob = model('ScanJob', ScanJobSchema);
//# sourceMappingURL=ScanJob.js.map