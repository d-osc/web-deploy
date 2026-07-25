import { div, h1, h2, p, strong, ul, li } from '@elitjs/el';
import type { VNode, Child } from '@elitjs/core';

/**
 * Privacy Policy — public legal page. Linked from the global footer.
 * Self-contained `.legal` layout. Content is generic for a build + deployment
 * platform — edit to match your actual data practices.
 */

function Section(title: string, ...children: Child[]): VNode {
  return div(h2({ className: 'legal__h' }, title), ...children);
}

export function PrivacyPage(): VNode {
  return div(
    { className: 'legal' },
    div(
      { className: 'legal__head' },
      h1({ className: 'legal__title' }, 'Privacy Policy'),
      p({ className: 'legal__updated' }, 'Last updated: July 25, 2026')
    ),
    p(
      { className: 'legal__intro' },
      'This policy explains what the web-deploy platform (the ',
      strong({}, 'Service'),
      ') collects, why, and the choices you have.'
    ),
    Section(
      '1. Information we collect',
      p({}, 'To operate the Service we process:'),
      ul(
        {},
        li({}, 'Identity from your OAuth provider (e.g. GitHub, GitLab, Bitbucket) — name, username, email, and avatar.'),
        li({}, 'Project metadata you create — names, repository URLs, environment variables, deployment history, and build/deployment logs.'),
        li({}, 'Usage telemetry — resource consumption (CPU, memory, storage, network) for quota enforcement and analytics.'),
        li({}, 'Technical data — IP address, browser type, and request logs for security and abuse prevention.')
      )
    ),
    Section(
      '2. How we use it',
      p({}, 'We use the information to:'),
      ul(
        {},
        li({}, 'authenticate you and manage your account and sessions;'),
        li({}, 'build, deploy, and serve your projects;'),
        li({}, 'enforce resource quotas and detect abuse or security issues; and'),
        li({}, 'operate, maintain, and improve the Service.')
      )
    ),
    Section(
      '3. Where it lives',
      p(
        {},
        'Your account and project data is stored in the Service’s database and object storage, which run inside the deployment cluster. OAuth access tokens are encrypted at rest. Source code is fetched from your provider at build time and stored only as built container images in the registry.'
      )
    ),
    Section(
      '4. Cookies & tokens',
      p(
        {},
        'After you sign in, the Service stores a session token in your browser (local storage) to authenticate API requests. No third-party advertising or tracking cookies are used.'
      )
    ),
    Section(
      '5. Sharing',
      p(
        {},
        'We do not sell your data. Your projects are private to you and the members you invite. We may disclose information when required by law or to protect the Service from abuse.'
      )
    ),
    Section(
      '6. Your choices',
      p(
        {},
        'You can revoke the Service’s access from your OAuth provider at any time. Deleting a project removes its builds, deployments, and metadata. Contact us to request export or deletion of your account data.'
      )
    ),
    Section(
      '7. Security & retention',
      p(
        {},
        'We apply reasonable technical and organisational measures to protect your data. Logs and deployment artifacts are retained only as long as needed to operate the Service, then deleted.'
      )
    ),
    Section(
      '8. Changes',
      p({}, 'We may update this policy from time to time. We will reflect material changes in the "Last updated" date above.')
    )
  );
}
