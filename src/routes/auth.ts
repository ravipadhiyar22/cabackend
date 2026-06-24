import { Router, Request, Response } from 'express';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { User } from '../models/User.js';
import { verifyToken, AuthenticatedRequest } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

const REDDIT_CLIENT_ID = process.env.REDDIT_CLIENT_ID;
const REDDIT_CLIENT_SECRET = process.env.REDDIT_CLIENT_SECRET;
const REDDIT_REDIRECT_URI = process.env.REDDIT_REDIRECT_URI;
const JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret_32chars_long_for_dev_only';
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
const REDDIT_USER_AGENT =
  process.env.REDDIT_USER_AGENT || 'CleanSlateAI/1.0 by CleanSlateAI_Dev';

// Extend session type for typescript state storage
declare module 'express-session' {
  interface SessionData {
    state?: string;
  }
}

/**
 * GET /auth/reddit
 * Redirects the user to Reddit's OAuth page.
 */
router.get('/reddit', (req: Request, res: Response) => {
  const state = crypto.randomBytes(16).toString('hex');
  req.session.state = state;

  const scopes = ['identity', 'history', 'mysubreddits', 'read'].join(' ');
  const redditAuthUrl = `https://www.reddit.com/api/v1/authorize?client_id=${REDDIT_CLIENT_ID}&response_type=code&state=${state}&redirect_uri=${encodeURIComponent(
    REDDIT_REDIRECT_URI || ''
  )}&duration=permanent&scope=${encodeURIComponent(scopes)}`;

  res.redirect(redditAuthUrl);
});

/**
 * GET /auth/reddit/callback
 * Handles Reddit OAuth redirect, exchanges code for tokens, upserts user, and returns JWT.
 */
router.get(
  '/reddit/callback',
  asyncHandler(async (req: Request, res: Response) => {
    const { code, state, error } = req.query;

    if (error) {
      console.error('Reddit OAuth callback error:', error);
      res.redirect(
        `${FRONTEND_URL}/login?error=${encodeURIComponent(String(error))}`
      );
      return;
    }

    const sessionState = req.session.state;
    if (!state || state !== sessionState) {
      res
        .status(400)
        .json({ message: 'CSRF token mismatch. Potential security threat.' });
      return;
    }

    req.session.state = undefined;

    if (!code) {
      res.status(400).json({ message: 'Code parameter is missing.' });
      return;
    }

    const authHeader = Buffer.from(
      `${REDDIT_CLIENT_ID}:${REDDIT_CLIENT_SECRET}`
    ).toString('base64');

    const tokenResponse = await axios.post(
      'https://www.reddit.com/api/v1/access_token',
      new URLSearchParams({
        grant_type: 'authorization_code',
        code: String(code),
        redirect_uri: REDDIT_REDIRECT_URI || '',
      }).toString(),
      {
        headers: {
          Authorization: `Basic ${authHeader}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': REDDIT_USER_AGENT,
        },
      }
    );

    const { access_token, refresh_token, expires_in } = tokenResponse.data;
    if (!access_token) {
      throw new Error('Failed to obtain access token from Reddit');
    }

    const meResponse = await axios.get('https://oauth.reddit.com/api/v1/me', {
      headers: {
        Authorization: `Bearer ${access_token}`,
        'User-Agent': REDDIT_USER_AGENT,
      },
    });

    const rawRedditId = meResponse.data.id;
    const redditUsername = meResponse.data.name;
    const redditId = `t2_${rawRedditId}`;

    const tokenExpiresAt = new Date(Date.now() + expires_in * 1000);

    let user = await User.findOne({ redditId });

    if (user) {
      user.redditUsername = redditUsername;
      user.redditAccessToken = access_token;
      if (refresh_token) {
        user.redditRefreshToken = refresh_token;
      }
      user.tokenExpiresAt = tokenExpiresAt;
      await user.save();
    } else {
      user = new User({
        redditId,
        redditUsername,
        redditAccessToken: access_token,
        redditRefreshToken: refresh_token || '',
        tokenExpiresAt,
      });
      await user.save();
    }

    const token = jwt.sign(
      { userId: user._id, username: user.redditUsername },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    const redirectPath = user.role === null ? 'onboarding' : 'dashboard';
    res.redirect(`${FRONTEND_URL}/${redirectPath}?token=${token}`);
  })
);

/**
 * GET /auth/me
 * Retrieves current logged-in user.
 */
router.get(
  '/me',
  verifyToken,
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user?.userId) {
      res.status(401).json({ message: 'Unauthorized' });
      return;
    }

    const user = await User.findById(req.user.userId).select(
      '-redditAccessToken -redditRefreshToken'
    );
    if (!user) {
      res.status(404).json({ message: 'User not found' });
      return;
    }

    res.json(user);
  })
);

/**
 * POST /auth/logout
 * Logs out the current user and clears session.
 */
router.post(
  '/logout',
  verifyToken,
  asyncHandler(async (req: Request, res: Response) => {
    req.session.destroy((err) => {
      if (err) {
        console.error('Session destruction error during logout:', err);
        res.status(500).json({ message: 'Logout failed' });
        return;
      }
      res.clearCookie('connect.sid');
      res.json({ message: 'Logged out successfully' });
    });
  })
);

export default router;
