import * as readline from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { apiFetch } from '../client.js';
import { isJsonMode, printJson } from '../json-mode.js';
import type { Project, GitProvider } from '@web-deploy/shared-types';

const FRAMEWORKS = ['static', 'next', 'vite', 'elit'] as const;
type Framework = (typeof FRAMEWORKS)[number];
const PROVIDERS: GitProvider[] = ['github', 'gitlab'];

interface ParsedArgs {
  name?: string;
  framework?: Framework;
  provider?: GitProvider;
  repo?: string;
  branch?: string;
}

function parseArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a) continue;
    if (a === '--framework') {
      const v = argv[++i];
      if (!v) throw new Error('--framework requires a value');
      if (!FRAMEWORKS.includes(v as Framework)) {
        throw new Error(`Invalid framework "${v}". Supported: ${FRAMEWORKS.join(', ')}`);
      }
      out.framework = v as Framework;
    } else if (a.startsWith('--framework=')) {
      const v = a.slice('--framework='.length);
      if (!FRAMEWORKS.includes(v as Framework)) {
        throw new Error(`Invalid framework "${v}". Supported: ${FRAMEWORKS.join(', ')}`);
      }
      out.framework = v as Framework;
    } else if (a === '--provider') {
      const v = argv[++i];
      if (!v) throw new Error('--provider requires a value');
      if (!PROVIDERS.includes(v as GitProvider)) {
        throw new Error(`Invalid provider "${v}". Supported: ${PROVIDERS.join(', ')}`);
      }
      out.provider = v as GitProvider;
    } else if (a.startsWith('--provider=')) {
      const v = a.slice('--provider='.length);
      if (!PROVIDERS.includes(v as GitProvider)) {
        throw new Error(`Invalid provider "${v}". Supported: ${PROVIDERS.join(', ')}`);
      }
      out.provider = v as GitProvider;
    } else if (a === '--repo') {
      const v = argv[++i];
      if (!v) throw new Error('--repo requires a value');
      out.repo = v;
    } else if (a.startsWith('--repo=')) {
      out.repo = a.slice('--repo='.length);
    } else if (a === '--branch') {
      const v = argv[++i];
      if (!v) throw new Error('--branch requires a value');
      out.branch = v;
    } else if (a.startsWith('--branch=')) {
      out.branch = a.slice('--branch='.length);
    } else if (a.startsWith('--')) {
      throw new Error(`Unknown flag: ${a}`);
    } else if (!out.name) {
      out.name = a;
    } else {
      throw new Error(`Unexpected argument: ${a}`);
    }
  }
  return out;
}

async function prompt(rl: readline.Interface, question: string, fallback?: string): Promise<string> {
  const answer = await rl.question(question);
  const trimmed = answer.trim();
  if (trimmed) return trimmed;
  if (fallback !== undefined) return fallback;
  throw new Error('Value required');
}

export async function createCommand(argv: string[]): Promise<void> {
  const args = parseArgs(argv);
  const interactive = !isJsonMode() && process.stdin.isTTY;

  let name = args.name;
  let framework = args.framework ?? 'static';
  let provider = args.provider ?? 'github';
  let repo = args.repo;
  let branch = args.branch ?? 'main';

  if (!name || !repo) {
    if (!interactive) {
      throw new Error(
        'name and repo are required in non-interactive mode. Usage: web-deploy create <name> --repo <owner/repo> [--framework <fw>] [--provider github|gitlab] [--branch <branch>]'
      );
    }
    const rl = readline.createInterface({ input: stdin, output: stdout });
    try {
      name = name ?? (await prompt(rl, 'Project name: '));
      const fwAnswer = await prompt(rl, `Framework [${FRAMEWORKS.join('|')}] (default: static): `, 'static');
      if (!FRAMEWORKS.includes(fwAnswer as Framework)) {
        throw new Error(`Invalid framework "${fwAnswer}". Supported: ${FRAMEWORKS.join(', ')}`);
      }
      framework = fwAnswer as Framework;
      const providerAnswer = await prompt(rl, `Provider [github|gitlab] (default: github): `, 'github');
      if (!PROVIDERS.includes(providerAnswer as GitProvider)) {
        throw new Error(`Invalid provider "${providerAnswer}". Supported: ${PROVIDERS.join(', ')}`);
      }
      provider = providerAnswer as GitProvider;
      repo = repo ?? (await prompt(rl, 'Git repo (owner/name): '));
      branch = (await prompt(rl, 'Branch (default: main): ', 'main'));
    } finally {
      rl.close();
    }
  }

  const project = await apiFetch<Project>('/api/projects', {
    method: 'POST',
    body: JSON.stringify({
      name,
      framework,
      gitSource: { provider, repo, branch },
    }),
  });

  if (isJsonMode()) {
    printJson(project);
    return;
  }
  console.log(`Created project ${project.id}`);
  console.log(`  Name:      ${project.name}`);
  console.log(`  Framework: ${project.framework}`);
  console.log(`  Source:    ${project.gitSource.provider}/${project.gitSource.repo}`);
  console.log(`  Branch:    ${project.gitSource.branch}`);
  console.log(`\nNext: web-deploy deploy ${project.id}`);
}
