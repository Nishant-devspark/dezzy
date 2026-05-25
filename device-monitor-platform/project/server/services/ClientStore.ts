/**
 * ClientStore.ts
 * In-memory store for connected clients.
 * Singleton pattern for global access.
 */

import { ConnectedClient } from '../websocket/WebSocketManager';
import { logger } from './logger';

export class ClientStore {
  private static instance: ClientStore;
  private clients: Map<string, ConnectedClient> = new Map();
  // Reverse map: WebSocket → clientId for O(1) lookup
  private wsMap: WeakMap<object, string> = new WeakMap();

  static getInstance(): ClientStore {
    if (!ClientStore.instance) {
      ClientStore.instance = new ClientStore();
    }
    return ClientStore.instance;
  }

  add(client: ConnectedClient): void {
    this.clients.set(client.id, client);
    this.wsMap.set(client.ws, client.id);
    logger.info(`Client added to store: ${client.id} (${client.deviceName})`);
  }

  get(id: string): ConnectedClient | undefined {
    return this.clients.get(id);
  }

  getByWs(ws: object): ConnectedClient | undefined {
    const id = this.wsMap.get(ws);
    return id ? this.clients.get(id) : undefined;
  }

  getAll(): ConnectedClient[] {
    return Array.from(this.clients.values());
  }

  update(id: string, updates: Partial<ConnectedClient>): void {
    const client = this.clients.get(id);
    if (client) {
      Object.assign(client, updates);
    }
  }

  remove(id: string): void {
    const client = this.clients.get(id);
    if (client) {
      this.wsMap.delete(client.ws);
      this.clients.delete(id);
      logger.info(`Client removed from store: ${id}`);
    }
  }

  count(): number {
    return this.clients.size;
  }

  /**
   * Returns a safe summary of a client (no WebSocket object, no raw data)
   */
  getClientSummary(id: string): Record<string, unknown> | null {
    const client = this.clients.get(id);
    if (!client) return null;
    return {
      id: client.id,
      deviceName: client.deviceName,
      os: client.os,
      ip: client.ip,
      cpuUsage: client.cpuUsage,
      ramUsage: client.ramUsage,
      ramTotal: client.ramTotal,
      uptime: client.uptime,
      hostname: client.hostname,
      connectedAt: client.connectedAt,
      lastHeartbeat: client.lastHeartbeat,
      group: client.group,
    };
  }

  getAllSummaries(): Record<string, unknown>[] {
    return this.getAll().map((c) => this.getClientSummary(c.id)!);
  }
}
