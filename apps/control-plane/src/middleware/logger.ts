import type { IncomingMessage, ServerResponse } from 'node:http';

interface LoggerOptions {
  format?: 'simple' | 'detailed';
}

export function logger(options: LoggerOptions = {}) {
  const { format = 'simple' } = options;
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const start = Date.now();
    res.on('finish', () => {
      const duration = Date.now() - start;
      const status = res.statusCode;
      const line =
        format === 'detailed'
          ? `[${new Date().toISOString()}] ${req.method} ${req.url} ${status} - ${duration}ms`
          : `${req.method} ${req.url} - ${status} (${duration}ms)`;
      console.log(line);
    });
    next();
  };
}
