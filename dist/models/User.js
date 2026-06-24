import { Schema, model } from 'mongoose';
import { encrypt, decrypt } from '../utils/crypto.js';
const UserSchema = new Schema({
    redditId: { type: String, required: true, unique: true },
    redditUsername: { type: String, required: true, unique: true },
    redditAccessToken: {
        type: String,
        set: (val) => (val ? encrypt(val) : val),
        get: (val) => (val ? decrypt(val) : val),
    },
    redditRefreshToken: {
        type: String,
        set: (val) => (val ? encrypt(val) : val),
        get: (val) => (val ? decrypt(val) : val),
    },
    tokenExpiresAt: { type: Date },
    role: {
        type: String,
        enum: [
            'lawyer',
            'doctor',
            'teacher',
            'software_engineer',
            'executive',
            'student',
            'influencer',
            'finance',
            'government',
            'creative',
            'healthcare',
            'other',
            null,
        ],
        default: null,
    },
    industry: { type: String, default: null },
    scanPurpose: { type: [String], default: [] },
    strictness: {
        type: String,
        enum: ['conservative', 'balanced', 'lenient'],
        default: 'balanced',
    },
    isPublicFigure: { type: Boolean, default: false },
    reputationScore: { type: Number, default: null },
    professionalScore: { type: Number, default: null },
    recruiterScore: { type: Number, default: null },
    lastScannedAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
}, {
    toJSON: { getters: true },
    toObject: { getters: true },
});
export const User = model('User', UserSchema);
//# sourceMappingURL=User.js.map