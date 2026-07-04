/**
 * Translate low-level build/deploy pipeline errors into friendly, actionable
 * messages the dashboard can display verbatim. Currently the only translation
 * is "k8s API unreachable" → "is Docker / k3d running?" because that's the
 * failure mode users hit most in local dev.
 *
 * We match on:
 *   - the `code` property (Node system-error style: 'ECONNREFUSED', etc.),
 *     present on node-fetch's FetchError and on raw socket errors
 *   - a substring of the message: node-fetch formats conn-refused as
 *     `request to <url> failed, reason: <empty>` (the "reason:" tail is
 *     blank because ECONNREFUSED has no human-readable suffix)
 *
 * Anything we don't recognize passes through unchanged so genuine build
 * failures (kaniko exit code, manifest validation, etc.) keep their
 * original diagnostic text.
 */
export function friendlyBuildError(err: unknown): Error {
  const code =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    /\bECONNREFUSED\b/.test(msg) ||
    /request to .* failed, reason:\s*$/.test(msg) ||
    /connectex: No connection could be made/.test(msg)
  ) {
    return new Error(
      'Build cluster unreachable — the control plane cannot reach the Kubernetes API. ' +
        'On local dev: start Docker Desktop, then run `k3d cluster start web-deploy` ' +
        'and `bash infra/k8s/setup-k3d-node.sh`, then retry this deployment.'
    );
  }
  return err instanceof Error ? err : new Error(String(err));
}
