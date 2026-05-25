/**
 * WebSocketManager.ts
 * Manages all WebSocket connections, authentication, and event routing.
 * EDUCATIONAL USE ONLY
 */

import * as http from 'http';
import * as WebSocket from 'ws';
import { v4 as uuidv4 } from 'uuid';
import jwt from 'jsonwebtoken';
import { logger } from '../services/logger';
import { ClientStore } from '../services/ClientStore';
import { AuditLogger } from '../services/AuditLogger';

// ─── TypeScript Interfaces ────────────────────────────────────────────────────

export interface ConnectedClient {
  id: string;
  ws: WebSocket.WebSocket;
  deviceName: string;
  os: string;
  ip: string;
  cpuUsage: number;
  ramUsage: number;
  ramTotal: number;
  uptime: number;
  hostname: string;
  connectedAt: Date;
  lastHeartbeat: Date;
  authenticated: boolean;
  group?: string;
}

export interface WebSocketMessage {
  type: string;
  payload?: Record<string, unknown>;
  token?: string;
  timestamp?: string;
}

export interface TelemetryPayload {
  cpuUsage: number;
  ramUsage: number;
  ramTotal: number;
  uptime: number;
  hostname: string;
  os: string;
  deviceName: string;
}

// ─── WebSocket Event Types ────────────────────────────────────────────────────
const WS_EVENTS = {
  AUTH: 'auth',
  AUTH_SUCCESS: 'auth_success',
  AUTH_FAILURE: 'auth_failure',
  HEARTBEAT: 'heartbeat',
  HEARTBEAT_ACK: 'heartbeat_ack',
  TELEMETRY: 'telemetry',
  SCREENSHOT_REQUEST: 'screenshot_request',
  SCREENSHOT_RESPONSE: 'screenshot_response',
  SYSTEM_INFO: 'system_info',
  SYSTEM_INFO_RESPONSE: 'system_info_response',
  NOTIFICATION: 'notification',
  NOTIFICATION_ACK: 'notification_ack',
  DISCONNECT: 'disconnect',
  ERROR: 'error',
} as const;

export class WebSocketManager {
  private wss: WebSocket.Server;
  private clientStore: ClientStore;
  private heartbeatInterval: NodeJS.Timer;
  private readonly HEARTBEAT_TIMEOUT_MS: number;

  constructor(server: http.Server) {
    this.clientStore = ClientStore.getInstance();
    this.HEARTBEAT_TIMEOUT_MS = parseInt(
      process.env.HEARTBEAT_TIMEOUT_MS || '90000', 10
    );

    // Create WebSocket server
    this.wss = new WebSocket.Server({ server, path: '/ws' });
    logger.info('WebSocket server initialized at /ws');

    this.wss.on('connection', this.handleConnection.bind(this));
    this.wss.on('error', (err) => logger.error(`WSS error: ${err.message}`));

    // Start heartbeat monitoring
    this.heartbeatInterval = setInterval(
      this.checkHeartbeats.bind(this),
      parseInt(process.env.HEARTBEAT_INTERVAL_MS || '30000', 10)
    );
  }

  // ─── Handle New Connection ──────────────────────────────────────────────────
  private handleConnection(ws: WebSocket.WebSocket, req: http.IncomingMessage): void {
    const clientIp = req.socket.remoteAddress || 'unknown';
    const tempId = uuidv4();
    logger.info(`New WebSocket connection from ${clientIp} [tempId: ${tempId}]`);

    // Set 10s timeout for authentication
    const authTimeout = setTimeout(() => {
      if (ws.readyState === WebSocket.OPEN) {
        this.sendMessage(ws, { type: WS_EVENTS.ERROR, payload: { message: 'Authentication timeout' } });
        ws.close(1008, 'Auth timeout');
        logger.warn(`Auth timeout for ${clientIp}`);
      }
    }, 10000);

    // ── Message Handler ───────────────────────────────────────────────────────
    ws.on('message', (data: WebSocket.RawData) => {
      try {
        const message: WebSocketMessage = JSON.parse(data.toString());
        const client = this.clientStore.getByWs(ws);

        if (!client) {
          // Only allow auth messages before authentication
          if (message.type === WS_EVENTS.AUTH) {
            clearTimeout(authTimeout);
            this.handleAuth(ws, message, clientIp);
          } else {
            this.sendMessage(ws, { type: WS_EVENTS.ERROR, payload: { message: 'Not authenticated' } });
          }
          return;
        }

        // Route authenticated messages
        this.routeMessage(client, message);
      } catch (err) {
        logger.error(`Message parse error from ${clientIp}: ${err}`);
        this.sendMessage(ws, { type: WS_EVENTS.ERROR, payload: { message: 'Invalid message format' } });
      }
    });

    // ── Disconnect Handler ────────────────────────────────────────────────────
    ws.on('close', (code, reason) => {
      clearTimeout(authTimeout);
      const client = this.clientStore.getByWs(ws);
      if (client) {
        logger.info(`Client disconnected: ${client.deviceName} [${client.id}] Code: ${code}`);
        AuditLogger.log('DISCONNECT', client.id, { deviceName: client.deviceName, code });
        this.clientStore.remove(client.id);
        this.broadcastToDashboard({
          type: 'client_disconnected',
          payload: { clientId: client.id },
        });
      }
    });

    ws.on('error', (err) => {
      logger.error(`WebSocket error: ${err.message}`);
    });
  }

  // ─── Handle Authentication ──────────────────────────────────────────────────
  private handleAuth(
    ws: WebSocket.WebSocket,
    message: WebSocketMessage,
    clientIp: string
  ): void {
    const token = message.token || (message.payload?.token as string);
    const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret';

    try {
      // Verify JWT token
      const decoded = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload;

      // Create client record
      const client: ConnectedClient = {
        id: uuidv4(),
        ws,
        deviceName: (decoded.deviceName as string) || 'Unknown Device',
        os: (decoded.os as string) || 'Unknown OS',
        ip: clientIp,
        cpuUsage: 0,
        ramUsage: 0,
        ramTotal: 0,
        uptime: 0,
        hostname: (decoded.hostname as string) || 'unknown',
        connectedAt: new Date(),
        lastHeartbeat: new Date(),
        authenticated: true,
        group: (decoded.group as string) || 'default',
      };

      this.clientStore.add(client);
      AuditLogger.log('AUTH_SUCCESS', client.id, { deviceName: client.deviceName, ip: clientIp });

      this.sendMessage(ws, {
        type: WS_EVENTS.AUTH_SUCCESS,
        payload: { clientId: client.id, message: 'Authentication successful' },
      });

      logger.info(`Client authenticated: ${client.deviceName} [${client.id}]`);

      // Notify dashboard of new connection
      this.broadcastToDashboard({
        type: 'client_connected',
        payload: this.clientStore.getClientSummary(client.id),
      });

    } catch (err) {
      AuditLogger.log('AUTH_FAILURE', 'unknown', { ip: clientIp, error: String(err) });
      this.sendMessage(ws, {
        type: WS_EVENTS.AUTH_FAILURE,
        payload: { message: 'Invalid or expired token' },
      });
      ws.close(1008, 'Auth failed');
      logger.warn(`Auth failed from ${clientIp}: ${err}`);
    }
  }

  // ─── Route Authenticated Messages ──────────────────────────────────────────
  private routeMessage(client: ConnectedClient, message: WebSocketMessage): void {
    switch (message.type) {
      case WS_EVENTS.HEARTBEAT:
        this.handleHeartbeat(client);
        break;
      case WS_EVENTS.TELEMETRY:
        this.handleTelemetry(client, message.payload as unknown as TelemetryPayload);
        break;
      case WS_EVENTS.SCREENSHOT_RESPONSE:
        this.handleScreenshotResponse(client, message.payload);
        break;
      case WS_EVENTS.SYSTEM_INFO_RESPONSE:
        this.handleSystemInfoResponse(client, message.payload);
        break;
      case WS_EVENTS.NOTIFICATION_ACK:
        logger.info(`Notification acknowledged by ${client.deviceName}`);
        AuditLogger.log('NOTIFICATION_ACK', client.id, {});
        break;
      default:
        logger.warn(`Unknown message type from ${client.deviceName}: ${message.type}`);
    }
  }

  // ─── Handle Heartbeat ───────────────────────────────────────────────────────
  private handleHeartbeat(client: ConnectedClient): void {
    client.lastHeartbeat = new Date();
    this.clientStore.update(client.id, { lastHeartbeat: client.lastHeartbeat });
    this.sendMessage(client.ws, { type: WS_EVENTS.HEARTBEAT_ACK });
  }

  // ─── Handle Telemetry ───────────────────────────────────────────────────────
  private handleTelemetry(client: ConnectedClient, payload: TelemetryPayload): void {
    if (!payload) return;

    const update = {
      cpuUsage: Math.min(100, Math.max(0, payload.cpuUsage || 0)),
      ramUsage: Math.min(100, Math.max(0, payload.ramUsage || 0)),
      ramTotal: payload.ramTotal || 0,
      uptime: payload.uptime || 0,
      lastHeartbeat: new Date(),
    };
    this.clientStore.update(client.id, update);

    // Forward telemetry to dashboard
    this.broadcastToDashboard({
      type: 'telemetry_update',
      payload: { clientId: client.id, ...update },
    });
  }

  // ─── Handle Screenshot Response ─────────────────────────────────────────────
  private handleScreenshotResponse(
    client: ConnectedClient,
    payload?: Record<string, unknown>
  ): void {
    logger.info(`Screenshot received from ${client.deviceName}`);
    AuditLogger.log('SCREENSHOT_RECEIVED', client.id, { approved: payload?.approved });

    this.broadcastToDashboard({
      type: WS_EVENTS.SCREENSHOT_RESPONSE,
      payload: { clientId: client.id, ...payload },
    });
  }

  // ─── Handle System Info Response ────────────────────────────────────────────
  private handleSystemInfoResponse(
    client: ConnectedClient,
    payload?: Record<string, unknown>
  ): void {
    AuditLogger.log('SYSTEM_INFO_RECEIVED', client.id, {});
    this.broadcastToDashboard({
      type: WS_EVENTS.SYSTEM_INFO_RESPONSE,
      payload: { clientId: client.id, ...payload },
    });
  }

  // ─── Check Heartbeat Timeouts ───────────────────────────────────────────────
  private checkHeartbeats(): void {
    const now = Date.now();
    const clients = this.clientStore.getAll();

    clients.forEach((client) => {
      const timeSinceHeartbeat = now - client.lastHeartbeat.getTime();
      if (timeSinceHeartbeat > this.HEARTBEAT_TIMEOUT_MS) {
        logger.warn(`Heartbeat timeout for client: ${client.deviceName} [${client.id}]`);
        AuditLogger.log('HEARTBEAT_TIMEOUT', client.id, { deviceName: client.deviceName });
        client.ws.terminate();
        this.clientStore.remove(client.id);
        this.broadcastToDashboard({
          type: 'client_timeout',
          payload: { clientId: client.id },
        });
      }
    });
  }

  // ─── Send Message to Client ─────────────────────────────────────────────────
  public sendToClient(clientId: string, message: WebSocketMessage): boolean {
    const client = this.clientStore.get(clientId);
    if (!client || client.ws.readyState !== WebSocket.OPEN) {
      logger.warn(`Cannot send to client ${clientId}: not connected`);
      return false;
    }
    this.sendMessage(client.ws, message);
    return true;
  }

  // ─── Broadcast to Dashboard ─────────────────────────────────────────────────
  // Dashboard clients connect with a special token identifying them as dashboard
  private broadcastToDashboard(message: WebSocketMessage): void {
    this.wss.clients.forEach((ws) => {
      const dashClient = this.clientStore.getByWs(ws);
      // Clients not in clientStore are unauthenticated; skip them
      if (!dashClient && ws.readyState === WebSocket.OPEN) return;
      // For now, broadcast to all clients marked as dashboard group
      if (dashClient?.group === 'dashboard' && ws.readyState === WebSocket.OPEN) {
        this.sendMessage(ws, message);
      }
    });
  }

  // Broadcast to ALL authenticated clients (for dashboard updates)
  public broadcastAll(message: WebSocketMessage): void {
    this.clientStore.getAll().forEach((client) => {
      if (client.ws.readyState === WebSocket.OPEN) {
        this.sendMessage(client.ws, message);
      }
    });
  }

  // ─── Helper: Send JSON Message ──────────────────────────────────────────────
  private sendMessage(ws: WebSocket.WebSocket, message: WebSocketMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ ...message, timestamp: new Date().toISOString() }));
    }
  }

  // ─── Cleanup ─────────────────────────────────────────────────────────────────
  public shutdown(): void {
    clearInterval(this.heartbeatInterval as unknown as NodeJS.Timeout);
    this.wss.close();
    logger.info('WebSocket server shut down');
  }
}
