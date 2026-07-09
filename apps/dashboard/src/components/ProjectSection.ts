import { div, h2, p } from '@elitjs/el';
import type { VNode } from '@elitjs/core';

/**
 * Shared layout primitives for project detail sub-pages. Establishes the
 * post-Overview design language: every tab gets a PageHeader (icon tile +
 * title + subtitle + optional action slot), then a stack of Section cards.
 *
 * Overview.ts keeps its own local `section()` helper — same shape, slightly
 * narrower API. The 8 redesigned sub-pages use this shared module so future
 * tweaks to the Section/PageHeader vocabulary have one home.
 */

/**
 * Section — the universal content card. Same `.project-section` class the
 * Overview page uses, extended here with optional `subtitle` (rendered as a
 * muted line under the title) and `action` (a right-aligned node in the head,
 * usually a button or "View all" link). Pass `danger: true` for the
 * red-bordered destructive variant.
 *
 * Children are passed as rest args after the props object:
 *   Section({ title, subtitle }, child1, child2, ...)
 *
 * The card itself is just a padded elevated surface with a title bar; callers
 * control body layout.
 */
export function Section(
  props: {
    title: string;
    subtitle?: string;
    action?: VNode;
    danger?: boolean;
  },
  ...kids: VNode[]
): VNode {
  return div(
    {
      className: `project-section${props.danger ? ' project-section--danger' : ''}`,
    },
    div(
      { className: 'project-section__head' },
      div(
        { className: 'project-section__heading' },
        h2({ className: 'project-section__title' }, props.title),
        props.subtitle
          ? p({ className: 'project-section__sub' }, props.subtitle)
          : null,
      ),
      props.action ?? null,
    ),
    ...kids,
  );
}

/**
 * PageHeader — the per-page masthead. Icon tile on the left (32px square
 * `.project-page-header__icon`), title + subtitle in the middle, action
 * buttons on the right. Wraps gracefully on narrow viewports via the
 * accompanying media query.
 *
 * The icon is a 16px currentColor SVG supplied by the caller — each page
 * keeps its own inline icons (same convention as Overview).
 */
export function PageHeader(props: {
  icon: VNode;
  title: string;
  subtitle?: string;
  actions?: VNode[];
}): VNode {
  return div(
    { className: 'project-page-header' },
    div({ className: 'project-page-header__icon' }, props.icon),
    div(
      { className: 'project-page-header__text' },
      h2({ className: 'project-page-header__title' }, props.title),
      props.subtitle
        ? p({ className: 'project-page-header__sub' }, props.subtitle)
        : null,
    ),
    props.actions && props.actions.length > 0
      ? div({ className: 'project-page-header__actions' }, ...props.actions)
      : null,
  );
}

/**
 * SectionEmpty — placeholder for the inside of a Section when the data list
 * is empty. Just a muted line of text, centered or left-aligned depending on
 * context. Keep it text-only — for page-level empty states with
 * illustrations, see EmptyProjectsIcon on the /projects grid.
 */
export function SectionEmpty(props: { text: string }): VNode {
  return p({ className: 'project-section__empty' }, props.text);
}
