/**
 * authMiddleware.ts
 * Validates API key or JWT token for REST API routes.
 */

import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { logger } from '../services/logger';

export function authMiddleware(req: Request, res: Response, next: NextFunction): void {
  // Check for API key (for dashboard)
  const apiKey = req.headers['x-api-key'];
  if (apiKey && apiKey === process.env.API_KEY) {
    next();
    return;
  }

  // Check for JWT Bearer token
  const authHeader = req.headers['authorization'];
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7);
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'fallback-secret');
      (req as Request & { user: unknown }).user = decoded;
      next();
      return;
    } catch (err) {
      logger.warn(`Invalid JWT token: ${err}`);
    }
  }

  logger.warn(`Unauthorized API access from ${req.ip} to ${req.path}`);
  res.status(401).json({ error: 'Unauthorized: valid API key or Bearer token required' });
}
