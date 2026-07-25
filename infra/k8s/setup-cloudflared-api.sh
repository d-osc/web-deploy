#!/usr/bin/env bash
# Fully-automated Cloudflare Tunnel setup — creates the tunnel, the Public
# Hostname ingress rules, AND the DNS CNAMEs via the Cloudflare API, then
# hands off to setup-cloudflared.sh which installs the in-cluster cloudflared
# pod. No dashboard clicking required.
#
# ─── Prerequisites ──────────────────────────────────────────────────────
# 1. Cloudflare account with the target zone (domain) already added.
# 2. A CF API token (NOT a Global API Key — those are being deprecated and
#    are overprivileged). Create at:
#      https://dash.cloudflare.com/profile/api-tokens → Create Token →
#      Create Custom Token
#    with these exact permissions:
#      • Account  → Cloudflare Tunnel  → Edit
#      • Zone     → DNS                → Edit
#      • Zone     → Zone               → Read
#    under "Account Resources" pick your account; under "Zone Resources"
#    pick "Include → Specific zone → <your-domain>".
# 3. Your Account ID — visible in the dashboard on any zone overview page
#    (bottom-right "Account ID") or at one.cloudflare.com → any tunnel.
#
# ─── Inputs (env vars) ──────────────────────────────────────────────────
# Required (one of):
#   CF_API_TOKEN           — token from step 2 above
#   CLOUDFLARE_TUNNEL_TOKEN — alias; accepted because users often copy an API
#                            token into this env var by mistake (it sounds
#                            like "the tunnel token"). We treat both as the
#                            CF API token used to drive this script.
#
# Required (but auto-derived if missing — see "auto-derive" below):
#   CF_ACCOUNT_ID          — visible at one.cloudflare.com or any zone's
#                            overview page bottom-right. Auto-fetched from
#                            CF API if not set.
#   CF_ZONE_NAME           — apex domain (e.g. d-osc.com). Auto-derived from
#                            APPS_BASE_DOMAIN if set.
#
# Optional (sensible defaults / auto-derived):
#   TUNNEL_NAME            — default: web-deploy
#   DASHBOARD_SUBDOMAIN    — default: dashboard. Auto-derived from
#                            OAUTH_REDIRECT_BASE if set.
#   APPS_SUBDOMAIN         — default: apps. Auto-derived from
#                            APPS_BASE_DOMAIN if it has a subdomain
#                            (e.g. apps.d-osc.com → "apps"). If
#                            APPS_BASE_DOMAIN == CF_ZONE_NAME (e.g. both
#                            d-osc.com), this is empty and the wildcard
#                            is *.<zone>.
#   HARBOR_SUBDOMAIN       — default: harbor. Hostname that fronts the
#                            in-cluster Harbor registry via the tunnel
#                            (CF terminates TLS; origin is HTTP harbor-core
#                            Service). Used by host dev (HARBOR_API_URL)
#                            and curl-based setup scripts that hit Harbor's
#                            REST API from outside the cluster.
#
# ─── Auto-derive ────────────────────────────────────────────────────────
# If CF_ZONE_NAME / CF_ACCOUNT_ID / DASHBOARD_SUBDOMAIN / APPS_SUBDOMAIN
# are not explicitly set, this script reads APPS_BASE_DOMAIN and
# OAUTH_REDIRECT_BASE from .env (in the repo root) and derives them:
#
#   APPS_BASE_DOMAIN       → CF_ZONE_NAME + APPS_SUBDOMAIN
#   OAUTH_REDIRECT_BASE    → DASHBOARD_SUBDOMAIN
#   (CF API call)          → CF_ACCOUNT_ID
#
# This means if your .env is already configured for production, you can
# usually just run:
#   CF_API_TOKEN=<token> ./infra/k8s/setup-cloudflared-api.sh
#
# ─── Idempotent ─────────────────────────────────────────────────────────
# Re-running with the same TUNNEL_NAME reuses the existing tunnel, refreshes
# the tunnel token, re-applies ingress rules, and skips DNS records that
# already exist. Safe to re-run after editing the script's hostnames.
#
# ─── Usage ──────────────────────────────────────────────────────────────
#   CF_API_TOKEN=... CF_ACCOUNT_ID=... CF_ZONE_NAME=d-osc.com \
#     ./infra/k8s/setup-cloudflared-api.sh
set -euo pipefail

# ─── Locate repo root so we can read .env for auto-derive ─────────────────
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
ENV_FILE="${ENV_FILE:-${REPO_ROOT}/.env}"

# Helper: read a key from .env (returns empty if file or key missing).
env_value() {
  local key="$1"
  [ -f "${ENV_FILE}" ] || return 0
  grep -E "^${key}=" "${ENV_FILE}" 2>/dev/null | head -n1 | cut -d= -f2-
}

# ─── Required: API token (accept either alias) ───────────────────────────
CF_API_TOKEN="${CF_API_TOKEN:-${CLOUDFLARE_TUNNEL_TOKEN:-}}"
if [ -z "${CF_API_TOKEN}" ]; then
  echo "ERROR: CF_API_TOKEN (or CLOUDFLARE_TUNNEL_TOKEN) env var is required."
  echo "       Create one at:"
  echo "         https://dash.cloudflare.com/profile/api-tokens"
  echo "       with permissions:"
  echo "         Account → Cloudflare Tunnel → Edit"
  echo "         Zone    → DNS              → Edit"
  echo "         Zone    → Zone             → Read"
  exit 1
fi

# ─── Auto-derive CF_ZONE_NAME from APPS_BASE_DOMAIN if not set ───────────
if [ -z "${CF_ZONE_NAME:-}" ]; then
  APPS_BASE_DOMAIN_ENV="${APPS_BASE_DOMAIN:-$(env_value APPS_BASE_DOMAIN)}"
  if [ -n "${APPS_BASE_DOMAIN_ENV}" ]; then
    # Zone name = the last 2 segments of APPS_BASE_DOMAIN (e.g.
    # apps.d-osc.com → d-osc.com; d-osc.com → d-osc.com).
    CF_ZONE_NAME="$(echo "${APPS_BASE_DOMAIN_ENV}" | awk -F. '{n=NF-1; print $(n)"."$NF}')"
    echo "    Derived CF_ZONE_NAME=${CF_ZONE_NAME} from APPS_BASE_DOMAIN"
  fi
fi
if [ -z "${CF_ZONE_NAME:-}" ]; then
  echo "ERROR: CF_ZONE_NAME not set and couldn't be derived from APPS_BASE_DOMAIN."
  echo "       Either set CF_ZONE_NAME explicitly, or set APPS_BASE_DOMAIN in ${ENV_FILE}."
  exit 1
fi

# ─── Auto-derive APPS_SUBDOMAIN from APPS_BASE_DOMAIN if not set ─────────
# APPS_BASE_DOMAIN=apps.d-osc.com → APPS_SUBDOMAIN=apps
# APPS_BASE_DOMAIN=d-osc.com      → APPS_SUBDOMAIN="" (apex, wildcard = *.d-osc.com)
APPS_BASE_DOMAIN_ENV="${APPS_BASE_DOMAIN:-$(env_value APPS_BASE_DOMAIN)}"
if [ -z "${APPS_SUBDOMAIN+x}" ]; then
  if [ -n "${APPS_BASE_DOMAIN_ENV}" ] && [ "${APPS_BASE_DOMAIN_ENV}" != "${CF_ZONE_NAME}" ]; then
    APPS_SUBDOMAIN="${APPS_BASE_DOMAIN_ENV%.${CF_ZONE_NAME}}"
  else
    APPS_SUBDOMAIN=""
  fi
fi

# ─── Auto-derive DASHBOARD_SUBDOMAIN from OAUTH_REDIRECT_BASE if not set ─
if [ -z "${DASHBOARD_SUBDOMAIN+x}" ]; then
  OAUTH_BASE_ENV="${OAUTH_REDIRECT_BASE:-$(env_value OAUTH_REDIRECT_BASE)}"
  if [ -n "${OAUTH_BASE_ENV}" ]; then
    # Parse URL via node — portable across GNU/BSD sed and avoids Windows
    # Git Bash quirks with `sed -E`. Extracts the first DNS label of host.
    DASHBOARD_SUBDOMAIN="$(node -e '
      try {
        const u = new URL(process.argv[1]);
        const host = u.hostname;
        const label = host.split(".")[0];
        if (label) process.stdout.write(label);
      } catch {}
    ' "$OAUTH_BASE_ENV")"
    if [ -z "$DASHBOARD_SUBDOMAIN" ]; then
      DASHBOARD_SUBDOMAIN="dashboard"
    fi
  else
    DASHBOARD_SUBDOMAIN="dashboard"
  fi
fi

# ─── Optional inputs ─────────────────────────────────────────────────────
TUNNEL_NAME="${TUNNEL_NAME:-web-deploy}"
HARBOR_SUBDOMAIN="${HARBOR_SUBDOMAIN:-harbor}"

# Compose the public hostnames — handle the apex case (no apps subdomain).
DASHBOARD_HOST="${DASHBOARD_SUBDOMAIN}.${CF_ZONE_NAME}"
HARBOR_HOST="${HARBOR_SUBDOMAIN}.${CF_ZONE_NAME}"
if [ -n "${APPS_SUBDOMAIN}" ]; then
  APPS_WILDCARD="*.${APPS_SUBDOMAIN}.${CF_ZONE_NAME}"
else
  APPS_WILDCARD="*.${CF_ZONE_NAME}"
fi

# In-cluster HTTP target for ingress-nginx — every Public Hostname rule
# (except Harbor) points here. ingress-nginx then routes by Host header to
# the right user-app.
INGRESS_TARGET="http://ingress-nginx-controller.ingress-nginx.svc.cluster.local:80"
# Harbor is NOT behind ingress-nginx — point cloudflared directly at the
# harbor-core Service in the harbor namespace. HTTP only (no TLS origin);
# CF terminates TLS at the edge.
HARBOR_TARGET="http://harbor-core.harbor.svc.cluster.local:80"

API_BASE="https://api.cloudflare.com/client/v4"

# ─── Helpers ─────────────────────────────────────────────────────────────

# JSON extraction without jq — uses node since this is a Node project.
# Picks the first match of `result.<key>` from a CF API response.
json_get() {
  local body="$1" key="$2"
  node -e '
    const body = process.argv[1];
    const key = process.argv[2];
    try {
      const j = JSON.parse(body);
      const v = j.result?.[key] ?? j[key];
      if (v !== undefined && v !== null) process.stdout.write(String(v));
    } catch {}
  ' "$body" "$key"
}

# Find first result item from a CF API response. CF returns `result` as
# either an array (list endpoints, e.g. /cfd_tunnel?name=...) or a single
# object (create endpoints, e.g. POST /cfd_tunnel). Handle both shapes.
json_first_id() {
  local body="$1"
  node -e '
    const body = process.argv[1];
    try {
      const j = JSON.parse(body);
      if (Array.isArray(j.result)) {
        if (j.result.length > 0 && j.result[0].id) process.stdout.write(j.result[0].id);
      } else if (j.result && j.result.id) {
        process.stdout.write(j.result.id);
      }
    } catch {}
  ' "$body"
}

# Make an authenticated CF API call. Usage: cf_api METHOD PATH [JSON_BODY]
cf_api() {
  local method="$1" path="$2" body="${3:-}"
  if [ -n "$body" ]; then
    curl -sf -X "$method" \
      -H "Authorization: Bearer ${CF_API_TOKEN}" \
      -H "Content-Type: application/json" \
      "${API_BASE}${path}" -d "$body"
  else
    curl -sf -X "$method" \
      -H "Authorization: Bearer ${CF_API_TOKEN}" \
      "${API_BASE}${path}"
  fi
}

# ─── 1. Verify API token ─────────────────────────────────────────────────
echo "==> Verifying CF API token"
VERIFY=$(cf_api GET /user/tokens/verify || echo "")
VERIFY_STATUS=$(json_get "$VERIFY" status || echo "")
if [ "$VERIFY_STATUS" != "active" ]; then
  echo "ERROR: token verify failed (status=${VERIFY_STATUS:-empty})"
  echo "       Raw response: ${VERIFY:-<no body>}"
  echo
  echo "       Likely causes:"
  echo "         • Token doesn't have Cloudflare Tunnel: Edit on the account"
  echo "         • Token's zone resource doesn't include ${CF_ZONE_NAME}"
  echo "         • Token was revoked or hasn't been activated"
  exit 1
fi
echo "    Token OK"

# ─── 2. Resolve zone ID from zone name ───────────────────────────────────
echo "==> Resolving zone ${CF_ZONE_NAME}"
ZONE_RESP=$(cf_api GET "/zones?name=${CF_ZONE_NAME}")
ZONE_ID=$(json_first_id "$ZONE_RESP")
if [ -z "$ZONE_ID" ]; then
  echo "ERROR: zone ${CF_ZONE_NAME} not found on this account"
  echo "       Add the zone in CF dashboard first (Add a Site → free plan OK),"
  echo "       then re-run this script."
  exit 1
fi
echo "    Zone ID: ${ZONE_ID}"

# Auto-derive CF_ACCOUNT_ID from the zone response if not explicitly set.
# The zone payload contains account.id — saves the operator a dashboard trip.
if [ -z "${CF_ACCOUNT_ID:-}" ]; then
  CF_ACCOUNT_ID=$(node -e '
    const body = process.argv[1];
    try {
      const j = JSON.parse(body);
      const acct = (j.result && j.result[0] && j.result[0].account && j.result[0].account.id) || "";
      if (acct) process.stdout.write(acct);
    } catch {}
  ' "$ZONE_RESP")
  if [ -z "${CF_ACCOUNT_ID}" ]; then
    echo "ERROR: CF_ACCOUNT_ID not set and couldn't be derived from zone response."
    echo "       Set CF_ACCOUNT_ID explicitly (visible in CF dashboard bottom-right"
    echo "       of any zone overview page)."
    exit 1
  fi
  echo "    Derived CF_ACCOUNT_ID=${CF_ACCOUNT_ID} from zone payload"
fi

# ─── 3. Look up existing tunnel by name (reuse on re-runs) ────────────────
echo "==> Looking up tunnel '${TUNNEL_NAME}'"
TUNNEL_RESP=$(cf_api GET "/accounts/${CF_ACCOUNT_ID}/cfd_tunnel?name=${TUNNEL_NAME}&is_deleted=false" || echo "")
TUNNEL_ID=$(json_first_id "$TUNNEL_RESP")

# Connector tokens are derived from (account_id, tunnel_id, tunnel_secret)
# via base64(JSON({"a":account,"t":tunnel,"s":secret})) — CF's API mints
# the same on create, and there's no API endpoint to mint one for an
# existing tunnel. So we persist the secret in .env and re-derive the token
# on every run. The very first run has no secret in .env yet — for a new
# tunnel we generate one; for an existing tunnel created outside this
# script (or before this script started persisting secrets) we fail loud
# with a dashboard workaround.
persisted_secret() {
  grep -E "^CLOUDFLARE_TUNNEL_SECRET=" "$ENV_FILE" 2>/dev/null | head -1 | cut -d= -f2-
}
encode_tunnel_token() {
  local acct="$1" tunnel_id="$2" secret="$3"
  node -e '
    const s = JSON.stringify({a: process.argv[1], t: process.argv[2], s: process.argv[3]});
    process.stdout.write(Buffer.from(s).toString("base64"));
  ' "$acct" "$tunnel_id" "$secret"
}

if [ -n "$TUNNEL_ID" ]; then
  echo "    Reusing existing tunnel (ID: ${TUNNEL_ID})"
  TUNNEL_SECRET="$(persisted_secret)"
  if [ -z "$TUNNEL_SECRET" ]; then
    echo "ERROR: tunnel ${TUNNEL_NAME} exists (ID ${TUNNEL_ID}) but no"
    echo "       CLOUDFLARE_TUNNEL_SECRET in ${ENV_FILE}. This happens if the"
    echo "       tunnel was created outside this script or before the script"
    echo "       started persisting secrets."
    echo
    echo "       To recover: delete the tunnel in CF dashboard (or via API)"
    echo "       and re-run this script — it will create a fresh one with a"
    echo "       secret it can re-derive tokens from. Or copy the connector"
    echo "       token from the dashboard and run:"
    echo "         CLOUDFLARE_TUNNEL_TOKEN=<eyJ...> $(dirname "$0")/setup-cloudflared.sh"
    exit 1
  fi
  TUNNEL_TOKEN="$(encode_tunnel_token "$CF_ACCOUNT_ID" "$TUNNEL_ID" "$TUNNEL_SECRET")"
else
  echo "==> Creating new tunnel '${TUNNEL_NAME}'"
  # tunnel_secret is a 32-byte random hex. CF stores a *hash* of it; we keep
  # the plaintext in .env so we can re-derive the connector token on every
  # run without depending on an API endpoint that doesn't exist.
  TUNNEL_SECRET="$(openssl rand -hex 32)"
  CREATE_RESP=$(cf_api POST "/accounts/${CF_ACCOUNT_ID}/cfd_tunnel" \
    "$(printf '{"name":"%s","tunnel_secret":"%s","is_remote_modified":false}' \
      "$TUNNEL_NAME" "$TUNNEL_SECRET")")
  TUNNEL_ID=$(json_first_id "$CREATE_RESP")
  if [ -z "$TUNNEL_ID" ]; then
    echo "ERROR: tunnel creation failed — couldn't parse tunnel ID from response"
    echo "       Raw response: ${CREATE_RESP}"
    exit 1
  fi
  echo "    Tunnel ID: ${TUNNEL_ID}"
  # Sanity-check: token we derive locally must match the one CF returned.
  # They MUST be equal — if they're not, our encoding is wrong and cloudflared
  # would refuse the token we hand it. Bail out instead of writing a bad secret.
  CF_TOKEN="$(json_get "$CREATE_RESP" token)"
  TUNNEL_TOKEN="$(encode_tunnel_token "$CF_ACCOUNT_ID" "$TUNNEL_ID" "$TUNNEL_SECRET")"
  if [ -n "$CF_TOKEN" ] && [ "$CF_TOKEN" != "$TUNNEL_TOKEN" ]; then
    echo "ERROR: derived token does not match CF's create response."
    echo "       Derived: ${TUNNEL_TOKEN}"
    echo "       CF sent: ${CF_TOKEN}"
    echo "       This means our encoding formula is wrong. Bailing before"
    echo "       persisting a bad secret — delete the half-created tunnel and"
    echo "       report this as a bug."
    exit 1
  fi
fi
echo "    Tunnel token derived (length: ${#TUNNEL_TOKEN})"

# ─── 4. Configure Public Hostname ingress rules ──────────────────────────
echo "==> Configuring Public Hostname rules"
# Rule order matters: cloudflared matches top-to-bottom. Specific hosts
# (dashboard, harbor) first, then the apps wildcard, then a catch-all 404.
# Without the catch-all, unmatched requests would route to the first rule.
# Harbor points at its own Service (not ingress-nginx) because Harbor is in
# a separate namespace and isn't wired through the nginx ingress.
INGRESS_BODY=$(cat <<EOF
{
  "config": {
    "ingress": [
      {"hostname": "${DASHBOARD_HOST}",   "service": "${INGRESS_TARGET}"},
      {"hostname": "${HARBOR_HOST}",      "service": "${HARBOR_TARGET}"},
      {"hostname": "${APPS_WILDCARD}",    "service": "${INGRESS_TARGET}"},
      {"service": "http_status:404"}
    ],
    "warp-routing": {"enabled": false}
  }
}
EOF
)
INGRESS_RESP=$(cf_api PUT "/accounts/${CF_ACCOUNT_ID}/cfd_tunnel/${TUNNEL_ID}/configurations" "$INGRESS_BODY" || echo "")
if ! echo "$INGRESS_RESP" | grep -q '"success":true'; then
  echo "ERROR: ingress configuration failed"
  echo "       Raw response: ${INGRESS_RESP:-<no body>}"
  exit 1
fi
echo "    1. ${DASHBOARD_HOST}  → ${INGRESS_TARGET}"
echo "    2. ${HARBOR_HOST}     → ${HARBOR_TARGET}"
echo "    3. ${APPS_WILDCARD}   → ${INGRESS_TARGET}"

# ─── 5. Ensure DNS CNAMEs (dashboard + wildcard) ─────────────────────────
# CF auto-creates DNS records when you set up Public Hostname rules via the
# dashboard, but the API doesn't — we have to create them explicitly. Each
# record points at <tunnel-id>.cfargotunnel.com and is proxied (orange-cloud)
# so CF terminates TLS at the edge.
#
# Drift handling: if a record exists but points at a different tunnel
# (e.g. operator deleted + recreated the tunnel), PATCH it in place to point
# at the current tunnel. Skip cleanly if a record exists for an *unrelated*
# service (e.g. stripe email bounce CNAME) — operator must resolve manually.
echo "==> Ensuring DNS CNAMEs"
TUNNEL_CNAME="${TUNNEL_ID}.cfargotunnel.com"

for HOST in "${DASHBOARD_HOST}" "${HARBOR_HOST}" "${APPS_WILDCARD}"; do
  # The wildcard `*` in the query string is fine — CF matches it literally
  # as the record's name field.
  EXISTING=$(cf_api GET "/zones/${ZONE_ID}/dns_records?name=${HOST}" || echo "")
  EXISTING_RECORD_ID="$(node -e '
    const body = process.argv[1];
    try {
      const j = JSON.parse(body);
      const r = (j.result && j.result[0]) || null;
      if (r) process.stdout.write(JSON.stringify({id: r.id, content: r.content, type: r.type, proxied: r.proxied}));
    } catch {}
  ' "$EXISTING")"
  if [ -n "$EXISTING_RECORD_ID" ]; then
    EXISTING_ID="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).id||"")' "$EXISTING_RECORD_ID")"
    EXISTING_CONTENT="$(node -e 'process.stdout.write(JSON.parse(process.argv[1]).content||"")' "$EXISTING_RECORD_ID")"
    if [ "$EXISTING_CONTENT" = "$TUNNEL_CNAME" ]; then
      echo "    ${HOST} → already points at this tunnel (skipping)"
      continue
    fi
    # Drift detected. If the existing record is also a cfargotunnel.com
    # CNAME, it's a stale entry from a previous tunnel of ours — PATCH
    # safe. If it's something else (stripe, github pages, etc.), bail and
    # let the operator decide.
    case "$EXISTING_CONTENT" in
      *.cfargotunnel.com)
        PATCH_BODY="$(printf '{"type":"CNAME","name":"%s","content":"%s","proxied":true}' "$HOST" "$TUNNEL_CNAME")"
        PATCH_RESP=$(cf_api PATCH "/zones/${ZONE_ID}/dns_records/${EXISTING_ID}" "$PATCH_BODY" || echo "")
        if ! echo "$PATCH_RESP" | grep -q '"success":true'; then
          echo "ERROR: DNS record update failed for ${HOST}"
          echo "       Raw response: ${PATCH_RESP:-<no body>}"
          exit 1
        fi
        echo "    ${HOST} → updated (drift: was ${EXISTING_CONTENT})"
        continue
        ;;
      *)
        echo "ERROR: ${HOST} already has a DNS record for a different service:"
        echo "         existing: ${EXISTING_CONTENT}"
        echo "         wanted:   ${TUNNEL_CNAME}"
        echo "       Delete the conflicting record in CF dashboard → DNS, then re-run."
        exit 1
        ;;
    esac
  fi
  DNS_BODY=$(printf '{"type":"CNAME","name":"%s","content":"%s","proxied":true}' \
    "$HOST" "$TUNNEL_CNAME")
  DNS_RESP=$(cf_api POST "/zones/${ZONE_ID}/dns_records" "$DNS_BODY" || echo "")
  if ! echo "$DNS_RESP" | grep -q '"success":true'; then
    echo "ERROR: DNS record creation failed for ${HOST}"
    echo "       Raw response: ${DNS_RESP:-<no body>}"
    echo "       Common cause: a record with that name already exists for"
    echo "       another service. Delete it in CF dashboard → DNS first."
    exit 1
  fi
  echo "    ${HOST} → CNAME → ${TUNNEL_CNAME} (created)"
done

# ─── 6. Persist tunnel ID + zone to .env for control-plane ───────────────
# control-plane needs CLOUDFLARE_TUNNEL_ID + CLOUDFLARE_ZONE_NAME to manage
# per-project DNS records (explicit CNAME per project slug → NXDOMAIN after
# delete). Idempotent — updates the line if the key exists, appends otherwise.
echo "==> Persisting CF tunnel config to ${ENV_FILE}"
persist_env() {
  local key="$1" value="$2"
  if grep -qE "^${key}=" "$ENV_FILE" 2>/dev/null; then
    # Temp-file approach avoids `sed -i` portability issues (GNU vs BSD).
    local tmp
    tmp="$(mktemp)"
    sed -E "s|^${key}=.*|${key}=${value}|" "$ENV_FILE" > "$tmp" && mv "$tmp" "$ENV_FILE"
  else
    printf "\n# Added by setup-cloudflared-api.sh — used by control-plane to manage per-project DNS.\n%s=%s\n" "$key" "$value" >> "$ENV_FILE"
  fi
}
persist_env "CLOUDFLARE_TUNNEL_ID" "$TUNNEL_ID"
persist_env "CLOUDFLARE_TUNNEL_SECRET" "$TUNNEL_SECRET"
persist_env "CLOUDFLARE_ZONE_NAME" "$CF_ZONE_NAME"
echo "    CLOUDFLARE_TUNNEL_ID=${TUNNEL_ID}"
echo "    CLOUDFLARE_TUNNEL_SECRET=<redacted, ${#TUNNEL_SECRET} chars>"
echo "    CLOUDFLARE_ZONE_NAME=${CF_ZONE_NAME}"

# ─── 7. Hand off to setup-cloudflared.sh with the token ──────────────────
echo "==> Installing cloudflared into the cluster"
export CLOUDFLARE_TUNNEL_TOKEN="$TUNNEL_TOKEN"
# Flag tells setup-cloudflared.sh to skip its "next steps in CF dashboard"
# section — we've already done those steps via API. Harmless if unused.
export CLOUDFLARE_TUNNEL_CONFIGURED_VIA_API=1
SETUP_SCRIPT="$(dirname "$0")/setup-cloudflared.sh"
if [ ! -x "$SETUP_SCRIPT" ]; then
  echo "ERROR: setup-cloudflared.sh not found or not executable at ${SETUP_SCRIPT}"
  exit 1
fi
"$SETUP_SCRIPT"

echo
echo "═══ Cloudflare Tunnel fully configured ═══════════════════════════════"
echo
echo "Tunnel:    ${TUNNEL_NAME} (ID ${TUNNEL_ID})"
echo "Dashboard: https://${DASHBOARD_HOST}"
echo "Harbor:    https://${HARBOR_HOST}  (registry UI + REST API)"
echo "Stable URLs: https://<slug>.${CF_ZONE_NAME}/  (one DNS record per project)"
echo "Deploy URLs: https://<sha>-<slug>-<user>.${CF_ZONE_NAME}/  (wildcard rule)"
echo
echo "Re-run to pick up the new env vars:"
echo "  ./infra/k8s/setup-control-plane.sh"
echo "  kubectl -n web-deploy-platform rollout restart deploy/control-plane"
