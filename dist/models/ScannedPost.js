import { Schema, model } from 'mongoose';
const ScannedPostSchema = new Schema({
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
export const ScannedPost = model('ScannedPost', ScannedPostSchema);
//# sourceMappingURL=ScannedPost.js.map