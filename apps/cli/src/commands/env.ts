import { apiFetch } from '../client.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type {
  EnvVarListResponse,
  EnvVarListItem,
  EnvVarScope,
} from '@web-deploy/shared-types';

const KEY_VALUE_RE = /^([A-Z_][A-Z0-9_]*)=(.*)$/;
const KEY_RE = /^[A-Z_][A-Z0-9_]*$/;

interface StoredVar {
  value: string;
  scope: EnvVarScope;
}

async function fetchCurrent(projectId: string): Promise<Record<string, StoredVar>> {
  const r = await apiFetch<EnvVarListResponse>(
    `/api/projects/${projectId}/env-vars`
  );
  const out: Record<string, StoredVar> = {};
  for (const v of r.vars) out[v.key] = { value: v.value, scope: v.scope };
  return out;
}

async function putVars(
  projectId: string,
  vars: Record<string, { value: string; scope: EnvVarScope }>
): Promise<EnvVarListItem[]> {
  const r = await apiFetch<EnvVarListResponse>(
    `/api/projects/${projectId}/env-vars`,
    { method: 'PUT', body: JSON.stringify({ vars }) }
  );
  return r.vars;
}

async function envGet(argv: string[]): Promise<void> {
  const projectId = argv[0];
  if (!projectId) {
    throw new Error('Usage: web-deploy env get <project-id>');
  }
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a) throw new Error(`Unexpected argument: ${a}`);
  }
  const vars = await fetchCurrent(projectId);
  if (isJsonMode()) {
    printJson(vars);
    return;
  }
  const keys = Object.keys(vars).sort();
  if (keys.length === 0) {
    console.log('(no env vars)');
    return;
  }
  for (const k of keys) {
    const v = vars[k];
    if (!v) continue;
    const tag = v.scope === 'build' ? ' [build]' : '';
    console.log(`${k}=${v.value}${tag}`);
  }
}

async function envSet(argv: string[]): Promise<void> {
  const projectId = argv[0];
  if (!projectId) {
    throw new Error(
      'Usage: web-deploy env set <project-id> KEY=value [KEY2=value2 ...] [--build]'
    );
  }
  let scope: EnvVarScope = 'runtime';
  const additions: Record<string, string> = {};
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (!a) continue;
    if (a === '--build') {
      scope = 'build';
      continue;
    }
    if (a === '--runtime') {
      scope = 'runtime';
      continue;
    }
    const m = KEY_VALUE_RE.exec(a);
    if (!m || m[1] === undefined || m[2] === undefined) {
      throw new Error(`Invalid KEY=value argument: ${a}`);
    }
    additions[m[1]] = m[2];
  }
  if (Object.keys(additions).length === 0) {
    throw new Error('No KEY=value pairs provided');
  }
  const current = await fetchCurrent(projectId);
  // Preserve existing scope for keys we're not touching. New keys inherit
  // the --build / --runtime flag (default runtime).
  const merged: Record<string, { value: string; scope: EnvVarScope }> = {};
  for (const [k, v] of Object.entries(current)) {
    if (k in additions) {
      merged[k] = { value: additions[k]!, scope };
    } else {
      merged[k] = { value: v.value, scope: v.scope };
    }
  }
  for (const k of Object.keys(additions)) {
    if (!(k in merged)) {
      merged[k] = { value: additions[k]!, scope };
    }
  }
  await putVars(projectId, merged);
  const added = Object.keys(additions);
  console.log(
    `Set ${added.length} var(s) [scope=${scope}]: ${added.join(', ')}`
  );
}

async function envUnset(argv: string[]): Promise<void> {
  const projectId = argv[0];
  if (!projectId) {
    throw new Error('Usage: web-deploy env unset <project-id> KEY [KEY2 ...]');
  }
  const removes = argv.slice(1);
  if (removes.length === 0) {
    throw new Error('No keys provided');
  }
  for (const k of removes) {
    if (!KEY_RE.test(k)) {
      throw new Error(`Invalid key: ${k}`);
    }
  }
  const current = await fetchCurrent(projectId);
  const next: Record<string, { value: string; scope: EnvVarScope }> = {};
  for (const [k, v] of Object.entries(current)) {
    if (!removes.includes(k)) next[k] = { value: v.value, scope: v.scope };
  }
  await putVars(projectId, next);
  console.log(`Unset ${removes.length} key(s): ${removes.join(', ')}`);
}

export async function envCommand(argv: string[]): Promise<void> {
  const sub = argv[0];
  const rest = argv.slice(1);
  if (sub === 'get') return envGet(rest);
  if (sub === 'set') return envSet(rest);
  if (sub === 'unset') return envUnset(rest);
  throw new Error(
    'Usage: web-deploy env <get|set|unset> <project-id> [args...]'
  );
}
