import { Router } from 'express';
import { ScanJob } from '../models/ScanJob.js';
import { User } from '../models/User.js';
import { ScannedPost } from '../models/ScannedPost.js';
import { verifyToken } from '../middleware/auth.js';
import { scanLimiter } from '../middleware/rateLimit.js';
import { fetchAllUserContent, refreshAccessToken, } from '../services/redditService.js';
import { analyzePosts, calculateScores } from '../services/aiService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
const router = Router();
/**
 * Runs the background scanning, analysis, and scoring process.
 * Does not block the HTTP request.
 */
const runBackgroundScan = async (userId, jobId) => {
    try {
        const user = await User.findById(userId);
        if (!user) {
            throw new Error('User not found');
        }
        // --- STEP 1: Fetching posts ---
        await ScanJob.findByIdAndUpdate(jobId, { status: 'fetching' });
        let accessToken = user.redditAccessToken;
        const tokenExpiresAt = user.tokenExpiresAt;
        // Refresh token if expired
        if (!accessToken ||
            !tokenExpiresAt ||
            new Date() >= new Date(tokenExpiresAt)) {
            if (!user.redditRefreshToken) {
                throw new Error('Reddit refresh token is missing.');
            }
            try {
                console.log('Reddit access token expired. Refreshing...');
                const refreshed = await refreshAccessToken(user.redditRefreshToken);
                accessToken = refreshed.accessToken;
                user.redditAccessToken = refreshed.accessToken;
                user.tokenExpiresAt = new Date(Date.now() + refreshed.expiresIn * 1000);
                await user.save();
            }
            catch (refreshErr) {
                console.error('Token refresh failed in background scan:', refreshErr);
                await ScanJob.findByIdAndUpdate(jobId, {
                    status: 'failed',
                    errorMessage: 'Please reconnect your Reddit account',
                });
                return;
            }
        }
        let fetchedPosts = [];
        try {
            if (!accessToken)
                throw new Error('No access token available.');
            fetchedPosts = await fetchAllUserContent(accessToken);
        }
        catch (fetchErr) {
            // If 401 unauthorized, attempt to refresh token once and retry
            if (fetchErr.response?.status === 401 && user.redditRefreshToken) {
                try {
                    console.warn('Received 401. Attempting token refresh and retry...');
                    const refreshed = await refreshAccessToken(user.redditRefreshToken);
                    accessToken = refreshed.accessToken;
                    user.redditAccessToken = refreshed.accessToken;
                    user.tokenExpiresAt = new Date(Date.now() + refreshed.expiresIn * 1000);
                    await user.save();
                    fetchedPosts = await fetchAllUserContent(accessToken);
                }
                catch (retryErr) {
                    console.error('Token refresh & retry failed:', retryErr);
                    await ScanJob.findByIdAndUpdate(jobId, {
                        status: 'failed',
                        errorMessage: 'Please reconnect your Reddit account',
                    });
                    return;
                }
            }
            else {
                console.error('Error fetching Reddit content:', fetchErr);
                await ScanJob.findByIdAndUpdate(jobId, {
                    status: 'failed',
                    errorMessage: fetchErr.message || 'Failed to fetch content from Reddit',
                });
                return;
            }
        }
        // Batch upsert into MongoDB in groups of 50 using bulkWrite
        const batchSize = 50;
        for (let i = 0; i < fetchedPosts.length; i += batchSize) {
            const batch = fetchedPosts.slice(i, i + batchSize);
            const bulkOps = batch.map((post) => ({
                updateOne: {
                    filter: { userId: user._id, redditPostId: post.redditPostId },
                    update: { $setOnInsert: post },
                    upsert: true,
                },
            }));
            await ScannedPost.bulkWrite(bulkOps, { ordered: false });
        }
        // Get the count of pending posts that need AI analysis
        const pendingPosts = await ScannedPost.find({
            userId: user._id,
            riskLevel: 'pending',
        });
        await ScanJob.findByIdAndUpdate(jobId, {
            status: 'analyzing',
            fetchedPosts: fetchedPosts.length,
            totalPosts: pendingPosts.length,
        });
        // --- STEP 2: AI Analysis ---
        if (pendingPosts.length > 0) {
            await analyzePosts(pendingPosts, user, jobId);
        }
        // --- STEP 3: Scoring ---
        await calculateScores(user._id.toString());
        // Mark job complete
        await ScanJob.findByIdAndUpdate(jobId, {
            status: 'complete',
            completedAt: new Date(),
        });
        console.log(`Scan job ${jobId} completed successfully.`);
    }
    catch (error) {
        console.error(`Background scan job ${jobId} failed:`, error);
        await ScanJob.findByIdAndUpdate(jobId, {
            status: 'failed',
            errorMessage: error.message || 'An unexpected error occurred during the scan.',
        });
    }
};
/**
 * POST /api/scan/start
 * Starts a background scanning job for the user.
 */
router.post('/start', verifyToken, scanLimiter, asyncHandler(async (req, res) => {
    const userId = req.user?.userId;
    if (!userId) {
        res.status(401).json({ message: 'Unauthorized' });
        return;
    }
    // Check if an active job already exists
    let job = await ScanJob.findOne({ userId });
    if (job && (job.status === 'queued' || job.status === 'fetching' || job.status === 'analyzing')) {
        res.status(200).json(job);
        return;
    }
    // Create or update scan job to queued
    if (job) {
        job.status = 'queued';
        job.totalPosts = 0;
        job.fetchedPosts = 0;
        job.analyzedPosts = 0;
        job.errorMessage = null;
        job.startedAt = new Date();
        job.completedAt = null;
        await job.save();
    }
    else {
        job = new ScanJob({
            userId,
            status: 'queued',
        });
        await job.save();
    }
    // Trigger asynchronous scanning process
    runBackgroundScan(userId, job._id.toString());
    res.status(202).json(job);
}));
/**
 * GET /api/scan/status
 * Returns progress status of the current scanning job.
 */
router.get('/status', verifyToken, asyncHandler(async (req, res) => {
    const userId = req.user?.userId;
    if (!userId) {
        res.status(401).json({ message: 'Unauthorized' });
        return;
    }
    const job = await ScanJob.findOne({ userId });
    if (!job) {
        res.status(404).json({ message: 'No scan job found for this user.' });
        return;
    }
    // Calculate percentage progress
    let percentage = 0;
    if (job.status === 'complete') {
        percentage = 100;
    }
    else if (job.totalPosts > 0) {
        percentage = Math.round((job.analyzedPosts / job.totalPosts) * 100);
        if (percentage > 99)
            percentage = 99; // Cap at 99% until fully marked complete
    }
    // Estimate remaining time: roughly 1 second per 5 posts
    const remainingPosts = Math.max(0, job.totalPosts - job.analyzedPosts);
    const estimatedRemainingSeconds = Math.ceil(remainingPosts / 5);
    res.json({
        jobId: job._id,
        status: job.status,
        totalPosts: job.totalPosts,
        fetchedPosts: job.fetchedPosts,
        analyzedPosts: job.analyzedPosts,
        errorMessage: job.errorMessage,
        startedAt: job.startedAt,
        completedAt: job.completedAt,
        percentage,
        estimatedRemainingSeconds,
    });
}));
export default router;
//# sourceMappingURL=scan.js.map