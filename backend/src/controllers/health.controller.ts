import type { Request, Response } from 'express';
import { checkDatabaseHealth } from '../config/database.js';
import { env } from '../config/env.js';

export type HealthCheckFn = () => Promise<{
  connected: boolean;
  pgvectorEnabled: boolean;
}>;

export function createHealthController(checkDb: HealthCheckFn = checkDatabaseHealth) {
  return async function getHealth(_req: Request, res: Response): Promise<void> {
    const db = await checkDb();
    const geminiConfigured = Boolean(
      env.GEMINI_API_KEY && env.GEMINI_API_KEY !== 'your_gemini_api_key'
    );

    const healthy = db.connected && db.pgvectorEnabled;

    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      services: {
        database: db.connected ? 'connected' : 'disconnected',
        pgvector: db.pgvectorEnabled ? 'enabled' : 'missing',
        geminiConfigured,
      },
    });
  };
}
