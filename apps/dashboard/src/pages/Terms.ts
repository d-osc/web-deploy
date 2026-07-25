import { div, h1, h2, p, strong } from '@elitjs/el';
import type { VNode, Child } from '@elitjs/core';

/**
 * Terms of Service — public legal page. Linked from the global footer.
 * Self-contained `.legal` layout (max-width readable column); the global
 * Footer (rendered in main.ts) appears below this page like every other page.
 * Content is generic for a build + deployment platform — edit to match your
 * actual terms.
 */

function Section(title: string, ...children: Child[]): VNode {
  return div(h2({ className: 'legal__h' }, title), ...children);
}

export function TermsPage(): VNode {
  return div(
    { className: 'legal' },
    div(
      { className: 'legal__head' },
      h1({ className: 'legal__title' }, 'Terms of Service'),
      p({ className: 'legal__updated' }, 'Last updated: July 25, 2026')
    ),
    p(
      { className: 'legal__intro' },
      'These terms govern your use of the web-deploy platform (the ',
      strong({}, 'Service'),
      '). By signing in or deploying a project, you agree to them.'
    ),
    Section(
      '1. Your account',
      p(
        {},
        'You sign in through a supported OAuth provider (e.g. GitHub, GitLab, Bitbucket). You are responsible for keeping your account secure and for activity that happens under it. Notify us immediately of any unauthorised use.'
      )
    ),
    Section(
      '2. Your projects & content',
      p(
        {},
        'You retain ownership of the source code and content you deploy. You grant the Service permission to fetch, build, store, and serve your projects as needed to operate the platform for you.'
      ),
      p(
        {},
        'You are responsible for ensuring you have the rights to deploy the code and that it complies with all applicable laws and third-party licenses.'
      )
    ),
    Section(
      '3. Acceptable use',
      p({}, 'You agree not to use the Service to:'),
      p({}, '• deploy malicious, harmful, or unauthorised code;'),
      p({}, '• infringe intellectual property or privacy rights;'),
      p({}, '• attempt to disrupt, overload, or gain unauthorised access to the Service or other users’ projects; or'),
      p({}, '• resell or sublicense access without permission.'),
      p({}, 'We may suspend or remove content or accounts that violate these rules.')
    ),
    Section(
      '4. Resource limits',
      p(
        {},
        'The Service enforces fair-use quotas (CPU, memory, deployments, storage, and network). We may throttle or pause workloads that exceed your allocated limits or threaten platform stability.'
      )
    ),
    Section(
      '5. No warranty',
      p(
        {},
        'The Service is provided "as is" without warranties of any kind. We do not guarantee uninterrupted, error-free, or secure operation. Deployments may be subject to maintenance, restarts, or data loss.'
      )
    ),
    Section(
      '6. Limitation of liability',
      p(
        {},
        'To the maximum extent permitted by law, the Service operators are not liable for any indirect, incidental, or consequential damages, or for loss of data, revenue, or profits arising from your use of the Service.'
      )
    ),
    Section(
      '7. Changes',
      p({}, 'We may update these terms from time to time. Continued use after changes constitutes acceptance of the revised terms.')
    )
  );
}
