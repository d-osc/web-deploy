import { div, svgSvg, svgPath, svgCircle } from '@elitjs/el';
import type { VNode } from '@elitjs/core';
import { ProjectMembers } from '../../components/ProjectMembers.ts';
import { PageHeader } from '../../components/ProjectSection.ts';

/**
 * Members tab — wrapper that adds the shared PageHeader (icon + title +
 * subtitle) on top of the `ProjectMembers` component. The component manages
 * its own state and renders the member grid + invite form inside Sections.
 */
export function MembersPage(props: { projectId: string }): VNode {
  return div(
    PageHeader({
      icon: UsersIcon(18),
      title: 'Members',
      subtitle: 'Owners can invite collaborators and change roles.',
    }),
    ProjectMembers({ projectId: props.projectId }),
  );
}

function UsersIcon(size: number): VNode {
  return svgSvg(
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svgPath({ d: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2' }),
    svgCircle({ cx: 9, cy: 7, r: 4 }),
    svgPath({ d: 'M23 21v-2a4 4 0 0 0-3-3.87' }),
    svgPath({ d: 'M16 3.13a4 4 0 0 1 0 7.75' }),
  );
}
