import { createRequire } from 'node:module';
import pino, { type Logger } from 'pino';

const require = createRequire(import.meta.url);

function resolvePrettyTransport(): string | undefined {
  if (process.env.NODE_ENV === 'production') {
    return undefined;
  }
  try {
    return require.resolve('pino-pretty');
  } catch {
    return undefined;
  }
}

export function createLogger(service: string): Logger {
  const prettyTarget = resolvePrettyTransport();
  return pino({
    name: service,
    level: process.env.LOG_LEVEL ?? 'info',
    ...(prettyTarget
      ? {
          transport: {
            target: prettyTarget,
            options: { colorize: true, translateTime: 'SYS:standard' },
          },
        }
      : {}),
  });
}

export type { Logger };
