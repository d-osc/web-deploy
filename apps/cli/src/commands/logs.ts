import { openLogsStream } from '../client.js';

const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g;

function stripAnsi(line: string): string {
  return line.replace(ANSI_RE, '');
}

export async function logsCommand(argv: string[]): Promise<void> {
  const deploymentId = argv[0];
  if (!deploymentId) {
    throw new Error('Usage: web-deploy logs <deployment-id>');
  }
  const ws = await openLogsStream(deploymentId);

  const shutdown = (code = 0): never => {
    try {
      ws.close();
    } catch {
      // ignore
    }
    process.exit(code);
  };

  ws.onmessage = (ev: MessageEvent): void => {
    let msg: { type: string; line?: string; message?: string };
    try {
      msg = JSON.parse(ev.data as string);
    } catch {
      return;
    }
    if (msg.type === 'line' && typeof msg.line === 'string') {
      process.stdout.write(`${stripAnsi(msg.line)}\n`);
    } else if (msg.type === 'error') {
      process.stderr.write(`[error] ${msg.message ?? 'unknown'}\n`);
    } else if (msg.type === 'end') {
      shutdown(0);
    }
  };

  ws.onerror = (): void => {
    process.stderr.write('[error] socket error\n');
  };

  ws.onclose = (): void => {
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
}
