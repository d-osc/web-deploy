import type { VNode } from '@elitjs/core';
import { ProjectMembers } from '../../components/ProjectMembers.ts';

/**
 * Members tab — thin wrapper around the existing `ProjectMembers` component
 * so the sidebar can route to it. The component manages its own state and
 * keeps its own inner "Members" heading; that's fine — the heading makes
 * sense within the tab too.
 */
export function MembersPage(props: { projectId: string }): VNode {
  return ProjectMembers({ projectId: props.projectId });
}
