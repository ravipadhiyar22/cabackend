import { rateLimit } from 'express-rate-limit';
export const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 100, // Limit each IP to 100 requests per window
    message: {
        message: 'Too many requests from this IP, please try again after 15 minutes.',
    },
    standardHeaders: 'draft-7',
    legacyHeaders: false,
});
export const scanLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    limit: 5, // Limit each IP to 5 scan starts per hour
    message: {
        message: 'Scan limit exceeded. You can only start 5 scans per hour.',
    },
    standardHeaders: 'draft-7',
    legacyHeaders: false,
});
//# sourceMappingURL=rateLimit.js.map