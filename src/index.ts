import express, { Request, Response, NextFunction } from 'express';
import session from 'express-session';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import dotenv from 'dotenv';
import { connectDB } from './config/db.js';
import { generalLimiter } from './middleware/rateLimit.js';
import authRouter from './routes/auth.js';
import scanRouter from './routes/scan.js';
import postsRouter, { getScore } from './routes/posts.js';
import { verifyToken } from './middleware/auth.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';
const SESSION_SECRET = process.env.SESSION_SECRET || 'fallback_session_secret_32chars';

// Connect to MongoDB
connectDB();

// Security and utility middleware
app.use(helmet());
app.use(
  cors({
    origin: FRONTEND_URL,
    credentials: true,
  })
);
app.use(morgan('dev'));
app.use(express.json({ limit: '10mb' }));

// Express Session configuration
app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: process.env.NODE_ENV === 'production',
      httpOnly: true,
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
    },
  })
);

// Apply general rate limiting to all routes
app.use(generalLimiter);

// Mount routers
app.use('/auth', authRouter);
app.use('/api/scan', scanRouter);
app.use('/api/posts', postsRouter);

// Mount the direct /api/score route (utilizes verifyToken internally)
app.get('/api/score', verifyToken, getScore);

// Health check endpoint
app.get('/health', (req: Request, res: Response) => {
  res.status(200).json({ status: 'ok', timestamp: Date.now() });
});

// 404 Route Handler
app.use((req: Request, res: Response) => {
  res.status(404).json({ message: 'Route not found' });
});

// Global Error Handler
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error('Global Server Error:', err);
  res.status(500).json({
    message: err.message || 'Internal server error occurred.',
  });
});

app.listen(PORT, () => {
  console.log(`CleanSlate AI backend server listening on port ${PORT}`);
});
