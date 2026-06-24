import { Router, Response } from 'express';
import { ScannedPost } from '../models/ScannedPost.js';
import { User } from '../models/User.js';
import { verifyToken, AuthenticatedRequest } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

/**
 * GET /api/posts
 * Retrieves paginated scanned posts, filtered by risk level and sorted.
 */
router.get(
  '/',
  verifyToken,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const riskLevelQuery = req.query.riskLevel || 'all';
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.max(1, parseInt(req.query.limit as string) || 20);
    const sortQuery = req.query.sort || 'riskScore_desc';

    const query: any = {
      userId,
      status: { $ne: 'deleted' }, // Filter out deleted posts
    };

    if (riskLevelQuery !== 'all') {
      query.riskLevel = riskLevelQuery;
    }

    let sortOptions: any = {};
    if (sortQuery === 'riskScore_desc') {
      sortOptions = { riskScore: -1, postedAt: -1 };
    } else if (sortQuery === 'date_desc') {
      sortOptions = { postedAt: -1 };
    } else if (sortQuery === 'date_asc') {
      sortOptions = { postedAt: 1 };
    } else {
      sortOptions = { riskScore: -1 };
    }

    const skip = (page - 1) * limit;

    const [posts, total] = await Promise.all([
      ScannedPost.find(query).sort(sortOptions).skip(skip).limit(limit),
      ScannedPost.countDocuments(query),
    ]);

    const totalPages = Math.ceil(total / limit);

    res.json({
      posts,
      total,
      page,
      totalPages,
    });
  })
);

/**
 * GET /api/posts/:id
 * Retrieves a single scanned post, verifying user ownership.
 */
router.get(
  '/:id',
  verifyToken,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user?.userId;
    const postId = req.params.id;

    if (!userId) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const post = await ScannedPost.findById(postId);
    if (!post) {
      res.status(404).json({ message: 'Post not found' });
      return;
    }

    if (post.userId.toString() !== userId) {
      res.status(403).json({ message: 'Forbidden. You do not own this post.' });
      return;
    }

    res.json(post);
  })
);

/**
 * PATCH /api/posts/:id/action
 * Updates post status (e.g. deleted, hidden, kept).
 */
router.patch(
  '/:id/action',
  verifyToken,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user?.userId;
    const postId = req.params.id;
    const { action } = req.body;

    if (!userId) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    if (!action || !['deleted', 'hidden', 'kept'].includes(action)) {
      res.status(400).json({
        message: 'Invalid action. Must be deleted, hidden, or kept.',
      });
      return;
    }

    const post = await ScannedPost.findById(postId);
    if (!post) {
      res.status(404).json({ message: 'Post not found' });
      return;
    }

    if (post.userId.toString() !== userId) {
      res.status(403).json({ message: 'Forbidden. You do not own this post.' });
      return;
    }

    post.status = action as any;
    await post.save();

    res.json(post);
  })
);

/**
 * GET /api/score (shared controller function)
 * Fetches user scores and count breakdown.
 */
export const getScore = asyncHandler(
  async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({ message: 'User not found' });
      return;
    }

    const [redCount, yellowCount, greenCount, totalCount] = await Promise.all([
      ScannedPost.countDocuments({
        userId,
        riskLevel: 'red',
        status: { $ne: 'deleted' },
      }),
      ScannedPost.countDocuments({
        userId,
        riskLevel: 'yellow',
        status: { $ne: 'deleted' },
      }),
      ScannedPost.countDocuments({
        userId,
        riskLevel: 'green',
        status: { $ne: 'deleted' },
      }),
      ScannedPost.countDocuments({ userId, status: { $ne: 'deleted' } }),
    ]);

    res.json({
      reputationScore: user.reputationScore,
      professionalScore: user.professionalScore,
      recruiterScore: user.recruiterScore,
      role: user.role,
      lastScannedAt: user.lastScannedAt,
      counts: {
        redCount,
        yellowCount,
        greenCount,
        totalCount,
      },
    });
  }
);

// Bind score endpoint to this router as well
router.get('/score', verifyToken, getScore);

export default router;
