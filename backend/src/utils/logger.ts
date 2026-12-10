import { env } from '../config/env.js';

type LogLevel = 'info' | 'warn' | 'error' | 'debug';

function formatLog(level: LogLevel, message: string, meta?: Record<string, unknown>): string {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...(meta ? { meta } : {}),
  };
  return JSON.stringify(entry);
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    if (!env.isTest) {
      console.log(formatLog('info', message, meta));
    }
  },
  warn(message: string, meta?: Record<string, unknown>) {
    if (!env.isTest) {
      console.warn(formatLog('warn', message, meta));
    }
  },
  error(message: string, meta?: Record<string, unknown>) {
    if (!env.isTest) {
      console.error(formatLog('error', message, meta));
    }
  },
  debug(message: string, meta?: Record<string, unknown>) {
    if (env.NODE_ENV === 'development') {
      console.debug(formatLog('debug', message, meta));
    }
  },
};
