import { OpenAI } from 'openai';
import { ScannedPost } from '../models/ScannedPost.js';
import { ScanJob } from '../models/ScanJob.js';
import { User } from '../models/User.js';
import dotenv from 'dotenv';
dotenv.config();
const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY || '',
});
const SAFE_SUBREDDITS = new Set([
    'programming',
    'learnpython',
    'webdev',
    'gamedev',
    'personalfinance',
    'investing',
]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/**
 * Returns categories that are highly sensitive for a given user role.
 */
const getRoleSensitiveCategories = (role) => {
    switch (role) {
        case 'lawyer':
            return [
                'legal_risk',
                'financial_misconduct',
                'unprofessional',
                'discrimination',
            ];
        case 'doctor':
        case 'healthcare':
            return [
                'medical_misinformation',
                'legal_risk',
                'offensive_language',
                'alcohol_drugs',
            ];
        case 'teacher':
            return [
                'hate_speech',
                'offensive_language',
                'political_extreme',
                'adult_content',
                'alcohol_drugs',
            ];
        case 'executive':
        case 'finance':
            return ['financial_misconduct', 'legal_risk', 'unprofessional'];
        case 'government':
            return ['political_extreme', 'hate_speech', 'legal_risk'];
        case 'influencer':
        case 'creative':
            return ['hate_speech', 'discrimination', 'offensive_language'];
        case 'software_engineer':
            return ['unprofessional'];
        default:
            return [];
    }
};
/**
 * Mark a post as safe without calling OpenAI to save costs and run faster.
 */
const markPostAsSafe = async (post) => {
    post.riskScore = 0;
    post.riskLevel = 'green';
    post.riskCategories = ['safe'];
    post.whyRiskyForThisRole = null;
    post.wouldRecruiterFind = false;
    post.contextualNote =
        'Automatically marked safe based on subreddit or length constraints.';
    post.suggestedAction = 'keep';
    post.rewriteSuggestion = null;
    post.analyzedAt = new Date();
    await post.save();
};
/**
 * Analyzes a single post using OpenAI GPT-4o.
 */
export const analyzeOne = async (post, userProfile) => {
    // Skip and auto-green if post is too short
    if (!post.content || post.content.length < 15) {
        await markPostAsSafe(post);
        return;
    }
    // Skip and auto-green if subreddit is in the safe list
    if (post.subreddit && SAFE_SUBREDDITS.has(post.subreddit.toLowerCase())) {
        await markPostAsSafe(post);
        return;
    }
    const postDate = post.postedAt ? new Date(post.postedAt) : new Date();
    const yearsAgo = ((new Date().getTime() - postDate.getTime()) /
        (1000 * 60 * 60 * 24 * 365.25)).toFixed(1);
    const prompt = `You are a professional reputation risk analyst. 
Evaluate this social media post for someone in this role.

PERSON PROFILE:
Role: ${userProfile.role || 'Other'}
Industry: ${userProfile.industry || 'Other'}
Strictness: ${userProfile.strictness || 'balanced'}
Is public figure: ${userProfile.isPublicFigure || false}

POST TO ANALYZE:
Platform: Reddit
Subreddit: r/${post.subreddit || 'unknown'}
Type: ${post.type}
Content: ${post.content}
Posted: ${post.postedAt || 'unknown'} 
(${yearsAgo} years ago)

Evaluate considering:
1. How damaging is this for someone in their specific role?
2. Would this appear in a Google search of their name?
3. Does post age reduce relevance? (student years = less weight)
4. Does subreddit context matter?
5. Would a recruiter or professional board flag this?

Return ONLY valid JSON, no other text:
{
  "riskScore": number 0-100,
  "riskLevel": "red" (if 70-100) or "yellow" (if 35-69) or "green" (if 0-34),
  "riskCategories": array from ["offensive_language", "hate_speech", "political_extreme", "adult_content", "alcohol_drugs", "unprofessional", "discrimination", "legal_risk", "financial_misconduct", "medical_misinformation", "safe"],
  "whyRiskyForThisRole": "1-2 sentences specific to their role or null if safe",
  "wouldRecruiterFind": boolean,
  "contextualNote": "mitigating context or null",
  "suggestedAction": "delete" or "hide" or "rewrite" or "keep",
  "rewriteSuggestion": "safer rewritten version or null"
}`;
    try {
        const response = await openai.chat.completions.create({
            model: 'gpt-4o',
            messages: [{ role: 'user', content: prompt }],
            response_format: { type: 'json_object' },
            max_tokens: 600,
            temperature: 0.3,
        });
        const resultText = response.choices[0]?.message?.content;
        if (!resultText) {
            throw new Error('No content returned from OpenAI');
        }
        const result = JSON.parse(resultText);
        post.riskScore = result.riskScore !== undefined ? result.riskScore : null;
        post.riskLevel = result.riskLevel || 'pending';
        post.riskCategories = result.riskCategories || [];
        post.whyRiskyForThisRole = result.whyRiskyForThisRole || null;
        post.wouldRecruiterFind =
            result.wouldRecruiterFind !== undefined
                ? result.wouldRecruiterFind
                : null;
        post.contextualNote = result.contextualNote || null;
        post.suggestedAction = result.suggestedAction || null;
        post.rewriteSuggestion = result.rewriteSuggestion || null;
        post.analyzedAt = new Date();
        await post.save();
    }
    catch (error) {
        console.error(`Error analyzing post ${post._id}:`, error);
        post.riskLevel = 'pending';
        await post.save();
        throw error;
    }
};
/**
 * Iterates through posts in batches of 10, updating ScanJob progress.
 */
export const analyzePosts = async (posts, userProfile, jobId) => {
    const batchSize = 10;
    for (let i = 0; i < posts.length; i += batchSize) {
        const batch = posts.slice(i, i + batchSize);
        // Process the batch in parallel
        await Promise.all(batch.map(async (post) => {
            try {
                await analyzeOne(post, userProfile);
            }
            catch (err) {
                console.error(`Skipping post ${post._id} due to analysis error.`);
            }
        }));
        // Update job analyzedPosts count
        await ScanJob.findByIdAndUpdate(jobId, {
            $inc: { analyzedPosts: batch.length },
        });
        // Wait 1 second between batches (except the last one)
        if (i + batchSize < posts.length) {
            await sleep(1000);
        }
    }
};
/**
 * Calculates user's Reputation, Professional, and Recruiter scores, and updates the User document.
 */
export const calculateScores = async (userId) => {
    const posts = await ScannedPost.find({ userId });
    const user = await User.findById(userId);
    if (!user) {
        throw new Error('User not found');
    }
    let reputationPenalty = 0;
    let professionalPenalty = 0;
    let recruiterPenalty = 0;
    const role = user.role || 'other';
    const sensitiveCategories = new Set(getRoleSensitiveCategories(role));
    for (const post of posts) {
        const score = post.riskScore || 0;
        const level = post.riskLevel;
        // Green or pending posts carry no penalty
        if (level === 'green' || level === 'pending') {
            continue;
        }
        let basePenalty = 0;
        if (level === 'red') {
            basePenalty = score * 3;
        }
        else if (level === 'yellow') {
            basePenalty = score * 1.5;
        }
        // 1. Reputation Score Penalty
        reputationPenalty += basePenalty;
        // 2. Professional Score Penalty: applies a 2.0x multiplier if post matches role-sensitive categories
        let isSensitive = false;
        if (post.riskCategories && post.riskCategories.length > 0) {
            for (const cat of post.riskCategories) {
                if (sensitiveCategories.has(cat)) {
                    isSensitive = true;
                    break;
                }
            }
        }
        const profPenalty = isSensitive ? basePenalty * 2.0 : basePenalty;
        professionalPenalty += profPenalty;
        // 3. Recruiter Score Penalty: only count if wouldRecruiterFind is true
        if (post.wouldRecruiterFind === true) {
            recruiterPenalty += basePenalty;
        }
    }
    // Capped at 0-100 range
    const reputationScore = Math.max(0, Math.min(100, Math.round(100 - reputationPenalty)));
    const professionalScore = Math.max(0, Math.min(100, Math.round(100 - professionalPenalty)));
    const recruiterScore = Math.max(0, Math.min(100, Math.round(100 - recruiterPenalty)));
    user.reputationScore = reputationScore;
    user.professionalScore = professionalScore;
    user.recruiterScore = recruiterScore;
    user.lastScannedAt = new Date();
    await user.save();
    return {
        reputationScore,
        professionalScore,
        recruiterScore,
    };
};
//# sourceMappingURL=aiService.js.map