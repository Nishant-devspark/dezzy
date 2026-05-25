/**
 * clientRoutes.ts
 * REST API routes for the monitoring dashboard.
 * All routes require authentication (handled by middleware).
 */

import { Router, Request, Response } from 'express';
import { ClientStore } from '../services/ClientStore';
import { AuditLogger } from '../services/AuditLogger';
import { logger } from '../services/logger';
import { WebSocketManager } from '../websocket/WebSocketManager';

export const clientRoutes = Router();
const clientStore = ClientStore.getInstance();

// ─── Input Sanitization Helper ────────────────────────────────────────────────
function sanitizeString(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[<>"'&]/g, '').slice(0, 500);
}

// ─── GET /api/clients ─────────────────────────────────────────────────────────
// Returns list of all connected clients (safe summaries only)
clientRoutes.get('/clients', (req: Request, res: Response) => {
  const clients = clientStore.getAllSummaries();
  res.json({
    success: true,
    count: clients.length,
    clients,
  });
});

// ─── GET /api/client/:id ──────────────────────────────────────────────────────
// Returns details of a specific client
clientRoutes.get('/client/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const client = clientStore.getClientSummary(id);
  if (!client) {
    res.status(404).json({ success: false, error: 'Client not found' });
    return;
  }
  res.json({ success: true, client });
});

// ─── POST /api/request-screenshot ────────────────────────────────────────────
// Sends a screenshot request to a specific client.
// NOTE: Client MUST ask user permission before capturing.
clientRoutes.post('/request-screenshot', (req: Request, res: Response) => {
  const { clientId } = req.body;
  if (!clientId || typeof clientId !== 'string') {
    res.status(400).json({ success: false, error: 'clientId is required' });
    return;
  }

  const wsManager: WebSocketManager = req.app.locals.wsManager;
  const sent = wsManager.sendToClient(clientId, {
    type: 'screenshot_request',
    payload: {
      message: 'Dashboard has requested a screenshot. You will be prompted for permission.',
    },
  });

  if (!sent) {
    res.status(404).json({ success: false, error: 'Client not connected' });
    return;
  }

  AuditLogger.log('SCREENSHOT_REQUESTED', clientId, { requestedBy: req.ip });
  logger.info(`Screenshot requested for client ${clientId}`);
  res.json({ success: true, message: 'Screenshot request sent. Awaiting client permission.' });
});

// ─── POST /api/request-system-info ───────────────────────────────────────────
// Requests system info from a client
clientRoutes.post('/request-system-info', (req: Request, res: Response) => {
  const { clientId } = req.body;
  if (!clientId || typeof clientId !== 'string') {
    res.status(400).json({ success: false, error: 'clientId is required' });
    return;
  }

  const wsManager: WebSocketManager = req.app.locals.wsManager;
  const sent = wsManager.sendToClient(clientId, {
    type: 'system_info',
    payload: {},
  });

  if (!sent) {
    res.status(404).json({ success: false, error: 'Client not connected' });
    return;
  }

  AuditLogger.log('SYSTEM_INFO_REQUESTED', clientId, { requestedBy: req.ip });
  res.json({ success: true, message: 'System info request sent' });
});

// ─── POST /api/send-message ───────────────────────────────────────────────────
// Sends a notification message to a client (visible to user)
clientRoutes.post('/send-message', (req: Request, res: Response) => {
  const { clientId, message } = req.body;

  if (!clientId || typeof clientId !== 'string') {
    res.status(400).json({ success: false, error: 'clientId is required' });
    return;
  }

  const cleanMessage = sanitizeString(message);
  if (!cleanMessage) {
    res.status(400).json({ success: false, error: 'message is required and must be a string' });
    return;
  }

  const wsManager: WebSocketManager = req.app.locals.wsManager;
  const sent = wsManager.sendToClient(clientId, {
    type: 'notification',
    payload: { message: cleanMessage },
  });

  if (!sent) {
    res.status(404).json({ success: false, error: 'Client not connected' });
    return;
  }

  AuditLogger.log('MESSAGE_SENT', clientId, { message: cleanMessage, from: req.ip });
  res.json({ success: true, message: 'Notification sent to client' });
});

// ─── GET /api/audit-log ───────────────────────────────────────────────────────
// Returns recent audit log entries
clientRoutes.get('/audit-log', (req: Request, res: Response) => {
  const count = Math.min(parseInt(req.query.count as string || '50', 10), 200);
  const entries = AuditLogger.getRecent(count);
  res.json({ success: true, entries });
});

// ─── GET /api/stats ───────────────────────────────────────────────────────────
// Returns server statistics
clientRoutes.get('/stats', (req: Request, res: Response) => {
  res.json({
    success: true,
    stats: {
      connectedClients: clientStore.count(),
      serverUptime: process.uptime(),
      memoryUsage: process.memoryUsage(),
      timestamp: new Date().toISOString(),
    },
  });
});
