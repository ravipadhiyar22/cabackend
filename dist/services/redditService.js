import axios from 'axios';
import dotenv from 'dotenv';
dotenv.config();
const REDDIT_USER_AGENT = process.env.REDDIT_USER_AGENT || 'CleanSlateAI/1.0 by CleanSlateAI_Dev';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/**
 * Custom request wrapper that handles Reddit rate limits.
 * Inspects 'x-ratelimit-remaining' and sleeps if remaining tokens are low.
 * Handles 429 status by retrying with exponential backoff.
 */
async function redditRequestWithRetry(url, config, retries = 3, delay = 1000) {
    try {
        const response = await axios(url, config);
        // Read rate limit headers
        const remaining = response.headers['x-ratelimit-remaining'];
        const reset = response.headers['x-ratelimit-reset'];
        if (remaining !== undefined && parseFloat(remaining) < 5) {
            const waitSeconds = reset ? parseFloat(reset) : 5;
            console.log(`Reddit rate limit low (${remaining} remaining). Sleeping for ${waitSeconds}s...`);
            await sleep(waitSeconds * 1000);
        }
        return response;
    }
    catch (error) {
        const status = error.response?.status;
        const headers = error.response?.headers;
        // Handle 429 Rate Limit
        if (status === 429 && retries > 0) {
            const retryAfter = headers
                ? headers['retry-after'] || headers['x-ratelimit-reset']
                : null;
            const waitTime = retryAfter ? parseFloat(retryAfter) * 1000 : delay;
            console.warn(`Reddit API 429 Rate Limited. Retrying in ${waitTime}ms... (${retries} retries left)`);
            await sleep(waitTime);
            return redditRequestWithRetry(url, config, retries - 1, delay * 2);
        }
        throw error;
    }
}
/**
 * Fetches user submitted posts with pagination, up to maxCount.
 */
async function fetchSubmitted(accessToken, maxCount = 500) {
    const posts = [];
    let after = null;
    let hasMore = true;
    while (hasMore && posts.length < maxCount) {
        const limit = Math.min(100, maxCount - posts.length);
        const url = `https://oauth.reddit.com/user/me/submitted?limit=${limit}${after ? `&after=${after}` : ''}`;
        try {
            const response = await redditRequestWithRetry(url, {
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'User-Agent': REDDIT_USER_AGENT,
                },
            });
            const children = response.data?.data?.children || [];
            if (children.length === 0) {
                hasMore = false;
                break;
            }
            for (const item of children) {
                const data = item.data;
                const id = data.name; // Fullname (e.g., t3_xxxx) for deduplication
                const title = data.title;
                const selftext = data.selftext;
                const subreddit = data.subreddit;
                const permalink = data.permalink;
                const created_utc = data.created_utc;
                const rawContent = selftext || title || '';
                const trimmedContent = rawContent.trim();
                // Filters: skip deleted/removed, empty, or content < 10 characters
                if (trimmedContent === '[deleted]' ||
                    trimmedContent === '[removed]' ||
                    trimmedContent === '' ||
                    trimmedContent.length < 10) {
                    continue;
                }
                posts.push({
                    redditPostId: id,
                    type: 'post',
                    content: trimmedContent,
                    title: title,
                    subreddit: subreddit,
                    url: `https://www.reddit.com${permalink}`,
                    postedAt: new Date(created_utc * 1000),
                });
            }
            after = response.data?.data?.after || null;
            if (!after) {
                hasMore = false;
            }
        }
        catch (err) {
            console.error('Error fetching submitted posts from Reddit:', err);
            throw err;
        }
    }
    return posts.slice(0, maxCount);
}
/**
 * Fetches user comments with pagination, up to maxCount.
 */
async function fetchComments(accessToken, maxCount = 500) {
    const comments = [];
    let after = null;
    let hasMore = true;
    while (hasMore && comments.length < maxCount) {
        const limit = Math.min(100, maxCount - comments.length);
        const url = `https://oauth.reddit.com/user/me/comments?limit=${limit}${after ? `&after=${after}` : ''}`;
        try {
            const response = await redditRequestWithRetry(url, {
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'User-Agent': REDDIT_USER_AGENT,
                },
            });
            const children = response.data?.data?.children || [];
            if (children.length === 0) {
                hasMore = false;
                break;
            }
            for (const item of children) {
                const data = item.data;
                const id = data.name; // Fullname (e.g., t1_xxxx)
                const body = data.body;
                const subreddit = data.subreddit;
                const permalink = data.permalink;
                const created_utc = data.created_utc;
                const trimmedContent = (body || '').trim();
                // Filters: skip deleted/removed, empty, or content < 10 characters
                if (trimmedContent === '[deleted]' ||
                    trimmedContent === '[removed]' ||
                    trimmedContent === '' ||
                    trimmedContent.length < 10) {
                    continue;
                }
                comments.push({
                    redditPostId: id,
                    type: 'comment',
                    content: trimmedContent,
                    subreddit: subreddit,
                    url: `https://www.reddit.com${permalink}`,
                    postedAt: new Date(created_utc * 1000),
                });
            }
            after = response.data?.data?.after || null;
            if (!after) {
                hasMore = false;
            }
        }
        catch (err) {
            console.error('Error fetching comments from Reddit:', err);
            throw err;
        }
    }
    return comments.slice(0, maxCount);
}
/**
 * Fetches both posts and comments in parallel up to 500 each.
 * Combines them into a single sorted list.
 */
export const fetchAllUserContent = async (accessToken) => {
    const [posts, comments] = await Promise.all([
        fetchSubmitted(accessToken, 500),
        fetchComments(accessToken, 500),
    ]);
    return [...posts, ...comments];
};
/**
 * Refreshes an expired Reddit access token.
 */
export const refreshAccessToken = async (refreshToken) => {
    const clientID = process.env.REDDIT_CLIENT_ID;
    const clientSecret = process.env.REDDIT_CLIENT_SECRET;
    if (!clientID || !clientSecret) {
        throw new Error('REDDIT_CLIENT_ID or REDDIT_CLIENT_SECRET is missing from env.');
    }
    const authHeader = Buffer.from(`${clientID}:${clientSecret}`).toString('base64');
    try {
        const response = await axios.post('https://www.reddit.com/api/v1/access_token', new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
        }).toString(), {
            headers: {
                Authorization: `Basic ${authHeader}`,
                'Content-Type': 'application/x-www-form-urlencoded',
                'User-Agent': REDDIT_USER_AGENT,
            },
        });
        if (response.data?.error) {
            throw new Error(`Reddit OAuth error: ${response.data.error}`);
        }
        const accessToken = response.data.access_token;
        const expiresIn = response.data.expires_in;
        if (!accessToken) {
            throw new Error('No access token returned in refresh response.');
        }
        return {
            accessToken,
            expiresIn,
        };
    }
    catch (error) {
        console.error('Failed to refresh Reddit access token:', error.response?.data || error.message);
        throw error;
    }
};
//# sourceMappingURL=redditService.js.map