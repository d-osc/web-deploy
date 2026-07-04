/**
 * Global JSON-output toggle. Set once during argv parsing in index.ts before
 * dispatching to a subcommand. Commands call `printJson(value)` for success
 * output and `printError(err)` for failures — both honor the mode so callers
 * don't need to branch on every log line.
 */
let jsonMode = false;

export function setJsonMode(enabled: boolean): void {
  jsonMode = enabled;
}

export function isJsonMode(): boolean {
  return jsonMode;
}

/**
 * Print a structured value when `--json` is active; do nothing otherwise so
 * plain-text commands can keep their own `console.log` calls unchanged.
 */
export function printJson(value: unknown): void {
  if (!jsonMode) return;
  process.stdout.write(JSON.stringify(value) + '\n');
}

/**
 * Print an error. In JSON mode emits `{"error": <message, exit status>}` so
 * scripts can parse failures; in plain mode writes the human-readable line.
 */
export function printError(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  if (jsonMode) {
    process.stdout.write(JSON.stringify({ error: message }) + '\n');
  } else {
    process.stderr.write(`[error] ${message}\n`);
  }
}
