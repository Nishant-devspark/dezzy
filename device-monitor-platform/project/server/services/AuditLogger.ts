/**
 * AuditLogger.ts
 * Immutable audit trail for all sensitive actions.
 * Every remote support action is logged with timestamp and actor.
 */

import * as fs from 'fs';
import * as path from 'path';
import { logger } from './logger';

interface AuditEntry {
  timestamp: string;
  event: string;
  clientId: string;
  details: Record<string, unknown>;
}

export class AuditLogger {
  private static logPath = path.join('logs', 'audit.log');

  static log(event: string, clientId: string, details: Record<string, unknown>): void {
    const entry: AuditEntry = {
      timestamp: new Date().toISOString(),
      event,
      clientId,
      details,
    };

    const line = JSON.stringify(entry) + '\n';

    // Write to audit file
    try {
      fs.appendFileSync(AuditLogger.logPath, line, 'utf8');
    } catch (err) {
      // If logs dir doesn't exist, create it
      try {
        fs.mkdirSync(path.dirname(AuditLogger.logPath), { recursive: true });
        fs.appendFileSync(AuditLogger.logPath, line, 'utf8');
      } catch (e) {
        logger.error(`Could not write audit log: ${e}`);
      }
    }

    logger.info(`[AUDIT] ${event} | client: ${clientId} | ${JSON.stringify(details)}`);
  }

  static getRecent(count = 50): AuditEntry[] {
    try {
      if (!fs.existsSync(AuditLogger.logPath)) return [];
      const lines = fs.readFileSync(AuditLogger.logPath, 'utf8')
        .split('\n')
        .filter(Boolean)
        .slice(-count);
      return lines.map(l => JSON.parse(l));
    } catch {
      return [];
    }
  }
}
