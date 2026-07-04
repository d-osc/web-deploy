#!/usr/bin/env node
import { loginCommand } from './commands/login.js';
import { whoamiCommand } from './commands/whoami.js';
import { claimAdminCommand } from './commands/claim-admin.js';
import { tokensCommand } from './commands/tokens.js';
import { usersCommand } from './commands/users.js';
import { membersCommand } from './commands/members.js';
import { projectsCommand } from './commands/projects.js';
import { deploymentsCommand } from './commands/deployments.js';
import { deployCommand } from './commands/deploy.js';
import { rollbackCommand } from './commands/rollback.js';
import { cancelCommand } from './commands/cancel.js';
import { retryCommand } from './commands/retry.js';
import { logsCommand } from './commands/logs.js';
import { envCommand } from './commands/env.js';
import { domainsCommand } from './commands/domains.js';
import { webhooksCommand } from './commands/webhooks.js';
import { vcsTokenCommand } from './commands/vcs-token.js';
import { notificationsCommand } from './commands/notifications.js';
import { auditLogCommand } from './commands/audit-log.js';
import { createCommand } from './commands/create.js';
import { updateCommand } from './commands/update.js';
import { setJsonMode, printError } from './json-mode.js';

interface CommandSpec {
  name: string;
  usage: string;
  help: string;
  run: (argv: string[]) => Promise<void>;
}

const COMMANDS: CommandSpec[] = [
  {
    name: 'login',
    usage: 'login <server-url> --token <pat>',
    help: 'Authenticate against a web-deploy server using a PAT',
    run: loginCommand,
  },
  {
    name: 'whoami',
    usage: 'whoami',
    help: 'Show the current server and identity (calls /api/me)',
    run: whoamiCommand,
  },
  {
    name: 'claim-admin',
    usage: 'claim-admin <claim-token>',
    help: 'Promote the current user to instance admin (first-admin bootstrap)',
    run: claimAdminCommand,
  },
  {
    name: 'tokens',
    usage: 'tokens <list | revoke <id>>',
    help: 'Manage your Personal Access Tokens (creation is dashboard-only)',
    run: tokensCommand,
  },
  {
    name: 'users',
    usage: 'users <list | set-admin <id> [--off] | activate <id> | deactivate <id>>',
    help: 'Instance-wide user administration (admin-only)',
    run: usersCommand,
  },
  {
    name: 'members',
    usage: 'members <list | invite | set-role | remove> <projectId> ...',
    help: 'Manage project collaborators',
    run: membersCommand,
  },
  {
    name: 'create',
    usage: 'create <name> [--framework <fw>] [--provider <p>] [--repo <owner/repo>] [--branch <b>]',
    help: 'Create a new project (interactive when flags are omitted)',
    run: createCommand,
  },
  {
    name: 'update',
    usage: 'update <project-id> [--name <n>] [--branch <b>] [--framework <fw>] [--repo <owner/repo>]',
    help: 'Update a project (rename, change branch, framework, or repo)',
    run: updateCommand,
  },
  {
    name: 'projects',
    usage: 'projects [delete <project-id>]',
    help: 'List projects, or delete one with cascading cleanup',
    run: projectsCommand,
  },
  {
    name: 'deployments',
    usage: 'deployments <project-id>',
    help: 'List recent deployments for a project',
    run: deploymentsCommand,
  },
  {
    name: 'deploy',
    usage: 'deploy <project-id>',
    help: 'Create a deployment and wait for it to reach ready',
    run: deployCommand,
  },
  {
    name: 'rollback',
    usage: 'rollback <project-id> <source-deployment-id>',
    help: 'Re-deploy using an existing deployment image (skips build)',
    run: rollbackCommand,
  },
  {
    name: 'cancel',
    usage: 'cancel <deployment-id>',
    help: 'Cancel an inflight deployment (queued/building/deploying)',
    run: cancelCommand,
  },
  {
    name: 'retry',
    usage: 'retry <project-id> <source-deployment-id>',
    help: 'Re-run a failed deployment from the same source',
    run: retryCommand,
  },
  {
    name: 'logs',
    usage: 'logs <deployment-id>',
    help: 'Stream live logs for a deployment (Ctrl-C to stop)',
    run: logsCommand,
  },
  {
    name: 'env',
    usage: 'env <get|set|unset> <project-id> [...]',
    help: 'Manage project environment variables',
    run: envCommand,
  },
  {
    name: 'domains',
    usage: 'domains <list|add|remove|verify> <project-id> [host]',
    help: 'Manage custom domains for a project',
    run: domainsCommand,
  },
  {
    name: 'webhooks',
    usage: 'webhooks <show|rotate> <project-id>',
    help: 'Show webhook URL+secret or rotate the secret',
    run: webhooksCommand,
  },
  {
    name: 'vcs-token',
    usage: 'vcs-token <show|set|unset> <project-id> [token]',
    help: 'Manage the per-project PAT used for preview commit-status reports',
    run: vcsTokenCommand,
  },
  {
    name: 'notifications',
    usage: 'notifications <show|set|clear> <project-id> [slack-url] [discord-url]',
    help: 'Manage Slack/Discord webhooks for deploy events',
    run: notificationsCommand,
  },
  {
    name: 'audit-log',
    usage: 'audit-log [--project <id>] [--action <substring>] [--actor <userId>] [--limit N] [--cursor ISO]',
    help: 'List audit events (admin sees all; others see own + visible projects)',
    run: auditLogCommand,
  },
];

function printHelp(): void {
  console.log('Usage: web-deploy <command> [args] [--json]');
  console.log('');
  console.log('Commands:');
  for (const c of COMMANDS) {
    console.log(`  ${c.usage.padEnd(36)} ${c.help}`);
  }
  console.log('');
  console.log('Global flags:');
  console.log('  --json                              Emit structured JSON for scripting (read commands + create + deploy)');
  console.log('');
  console.log('Install as `web-deploy` on PATH:');
  console.log('  cd apps/cli && npm link             # then `web-deploy <command>` from anywhere');
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);

  // Strip the global --json flag anywhere in argv. Set early so commands can
  // branch on it during their own argv parsing (e.g. create uses it to skip
  // interactive prompts).
  const filtered = argv.filter((a) => {
    if (a === '--json') {
      setJsonMode(true);
      return false;
    }
    return true;
  });

  const name = filtered[0];
  const rest = filtered.slice(1);

  if (!name || name === '-h' || name === '--help' || name === 'help') {
    printHelp();
    return;
  }

  const spec = COMMANDS.find((c) => c.name === name);
  if (!spec) {
    printError(new Error(`Unknown command: ${name}`));
    if (!process.exitCode) process.exitCode = 1;
    return;
  }

  try {
    await spec.run(rest);
  } catch (err) {
    printError(err);
    process.exit(1);
  }
}

main().catch((err) => {
  printError(err);
  process.exit(1);
});
