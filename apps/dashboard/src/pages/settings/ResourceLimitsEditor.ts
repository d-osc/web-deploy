import { div, p, span, strong, button, input, label } from '@elitjs/el';
import { createState, reactive } from '@elitjs/state';
import type { VNode } from '@elitjs/core';
import type { ResourceLimits, User } from '@web-deploy/shared-types';
import { DEFAULT_RESOURCE_LIMITS } from '@web-deploy/shared-types';
import { api, ApiError } from '../../api/client.ts';

/**
 * Inline editor for a user's per-deploy + aggregate resource ceilings.
 * Renders as a small panel that opens below the user row when "Limits" is
 * clicked — same view↔edit swap pattern the PAT + CF account editors use.
 *
 * Pre-seeds with the user's effective limits (admin override if set, else
 * platform defaults). Empty input → null (= unlimited) on submit. Submitting
 * values that match the platform default clears the override entirely
 * (server-side behavior — see `resolveLimitsPatch`).
 *
 * Each field shows a hint with the platform default so the admin has a
 * reference point ("default: 512") without having to look it up.
 */
export function ResourceLimitsEditor(props: { user: User; onDone: () => void }): VNode {
  const base: ResourceLimits = props.user.resourceLimits ?? DEFAULT_RESOURCE_LIMITS;

  // One piece of state per field. Inputs are uncontrolled (value seeded once);
  // on submit we read the DOM values. Empty string → null (= unlimited),
  // a number → that value. Anything equal to the platform default clears the
  // override (server-side logic in resolveLimitsPatch).
  const fields = createState<Record<keyof ResourceLimits, string>>({
    perDeployMemoryMi: seedFromLimit(base.maxMemoryMi),
    perDeployCpuM: seedFromLimit(base.maxCpuM),
    maxMemoryMi: seedFromLimit(base.maxMemoryMi),
    maxCpuM: seedFromLimit(base.maxCpuM),
    maxDeployments: seedFromLimit(base.maxDeployments),
    maxDiskGi: seedFromLimit(base.maxDiskGi),
    maxNetworkBytesPerMonth: gibFromBytes(base.maxNetworkBytesPerMonth),
  });
  const saving = createState(false);
  const error = createState('');

  async function save(): Promise<void> {
    saving.value = true;
    error.value = '';
    try {
      const patch: Partial<ResourceLimits> = {};
      const v = fields.value;
      // Only send fields the admin actually changed — the server preserves
      // current values for absent fields (resolveLimitsPatch).
      // Note: per-deploy caps are not sent — they alias to max* on the server
      // (see control-plane/quotas/usage.ts normalizePerDeploy).
      if (v.maxMemoryMi !== seedFromLimit(base.maxMemoryMi)) {
        patch.maxMemoryMi = parseLimit(v.maxMemoryMi);
      }
      if (v.maxCpuM !== seedFromLimit(base.maxCpuM)) {
        patch.maxCpuM = parseLimit(v.maxCpuM);
      }
      if (v.maxDeployments !== seedFromLimit(base.maxDeployments)) {
        patch.maxDeployments = parseLimit(v.maxDeployments);
      }
      if (v.maxDiskGi !== seedFromLimit(base.maxDiskGi)) {
        patch.maxDiskGi = parseLimit(v.maxDiskGi);
      }
      // Network is displayed in GiB but stored as bytes — convert back.
      const baseNetGiB = gibFromBytes(base.maxNetworkBytesPerMonth);
      if (v.maxNetworkBytesPerMonth !== baseNetGiB) {
        const gib = parseLimit(v.maxNetworkBytesPerMonth);
        patch.maxNetworkBytesPerMonth = gib === null ? null : gib * 1024 ** 3;
      }
      if (Object.keys(patch).length === 0) {
        // Nothing to do — close the editor.
        props.onDone();
        return;
      }
      await api.setUserResourceLimits(props.user.id, patch);
      props.onDone();
    } catch (err) {
      error.value = err instanceof ApiError ? err.message : String(err);
    } finally {
      saving.value = false;
    }
  }

  function resetToDefaults(): void {
    fields.value = {
      perDeployMemoryMi: seedFromLimit(DEFAULT_RESOURCE_LIMITS.maxMemoryMi),
      perDeployCpuM: seedFromLimit(DEFAULT_RESOURCE_LIMITS.maxCpuM),
      maxMemoryMi: seedFromLimit(DEFAULT_RESOURCE_LIMITS.maxMemoryMi),
      maxCpuM: seedFromLimit(DEFAULT_RESOURCE_LIMITS.maxCpuM),
      maxDeployments: seedFromLimit(DEFAULT_RESOURCE_LIMITS.maxDeployments),
      maxDiskGi: seedFromLimit(DEFAULT_RESOURCE_LIMITS.maxDiskGi),
      maxNetworkBytesPerMonth: gibFromBytes(DEFAULT_RESOURCE_LIMITS.maxNetworkBytesPerMonth),
    };
  }

  return div(
    { className: 'resource-limits-editor' },
    div(
      { className: 'resource-limits-editor__grid' },
      Field({
        label: 'Aggregate memory (MiB)',
        defaultValue: DEFAULT_RESOURCE_LIMITS.maxMemoryMi,
        stateKey: 'maxMemoryMi',
        fields,
      }),
      Field({
        label: 'Aggregate CPU (m)',
        defaultValue: DEFAULT_RESOURCE_LIMITS.maxCpuM,
        stateKey: 'maxCpuM',
        fields,
      }),
      Field({
        label: 'Max deployments',
        defaultValue: DEFAULT_RESOURCE_LIMITS.maxDeployments,
        stateKey: 'maxDeployments',
        fields,
      }),
      Field({
        label: 'Max disk (GiB)',
        defaultValue: DEFAULT_RESOURCE_LIMITS.maxDiskGi,
        stateKey: 'maxDiskGi',
        fields,
      }),
      Field({
        label: 'Monthly network (GiB)',
        defaultValue: Number(gibFromBytes(DEFAULT_RESOURCE_LIMITS.maxNetworkBytesPerMonth)),
        stateKey: 'maxNetworkBytesPerMonth',
        fields,
      })
    ),
    reactive(error, (e) => (e ? [p({ className: 'form__error' }, e)] : [])),
    div(
      { className: 'resource-limits-editor__actions' },
      button(
        {
          className: 'btn',
          onclick: () => resetToDefaults(),
          disabled: saving.value,
        },
        'Reset to defaults'
      ),
      div(
        { className: 'resource-limits-editor__save-group' },
        button(
          {
            className: 'btn',
            onclick: () => props.onDone(),
            disabled: saving.value,
          },
          'Cancel'
        ),
        button(
          {
            className: 'btn btn--primary',
            onclick: () => {
              void save();
            },
            disabled: saving.value,
          },
          saving.value ? 'Saving…' : 'Save'
        )
      )
    ),
    div(
      { className: 'settings__hint' },
      'Sending a field set to the platform default (',
      span({ className: 'usage-inline-code' }, '512'),
      ' MiB per-deploy memory, etc.) clears the override for that field — the user falls back to defaults.'
    )
  );
}

function Field(props: {
  label: string;
  defaultValue: number | null;
  stateKey: keyof ResourceLimits;
  fields: ReturnType<typeof createState<Record<keyof ResourceLimits, string>>>;
}): VNode {
  return div(
    { className: 'form__field' },
    label({ className: 'form__label' }, props.label),
    reactive(props.fields, (f) =>
      input({
        type: 'number',
        className: 'settings__input',
        min: '0',
        placeholder: 'Unlimited',
        value: f[props.stateKey],
        oninput: (e: Event) => {
          const next = { ...props.fields.value };
          next[props.stateKey] = (e.target as HTMLInputElement).value;
          props.fields.value = next;
        },
      })
    ),
    span(
      { className: 'form__hint' },
      'default: ',
      strong(props.defaultValue === null ? 'Unlimited' : String(props.defaultValue)),
      ' · empty = unlimited'
    )
  );
}

/**
 * Seed an input value from a nullable limit field. `null` (= unlimited) → ''
 * so the input shows the "Unlimited" placeholder. Number → that number's
 * string form.
 */
function seedFromLimit(v: number | null): string {
  return v === null ? '' : String(v);
}

/**
 * Parse an input value into a limit. Empty → null (= unlimited). Valid
 * positive number → that number. Other → throws (server also rejects, but
 * failing early gives a friendlier error).
 */
function parseLimit(s: string): number | null {
  const trimmed = s.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`"${trimmed}" is not a valid limit — must be a positive number or empty (unlimited)`);
  }
  return n;
}

function gibFromBytes(bytes: number | null): string {
  // null (= unlimited) → '' so the input shows the placeholder. Otherwise
  // round to nearest integer for display — fractional GiB doesn't help the
  // admin type a clean number. Server stores the precise byte value.
  return bytes === null ? '' : String(Math.round(bytes / 1024 / 1024 / 1024));
}
