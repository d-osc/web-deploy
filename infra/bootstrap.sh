#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# One-command bootstrap for the web-deploy platform.
#
#   ./infra/bootstrap.sh
#
# Supports: Windows (Git Bash) · Ubuntu/Debian · RHEL/Fedora · macOS
#
# What it does (in order):
#   1. Detect OS (Windows / Ubuntu / RHEL / macOS) + check + auto-install
#      every required binary via the OS-appropriate channel:
#        Windows  → winget (dispatched through PowerShell if not on PATH)
#        Ubuntu   → apt for basics; NodeSource repo for Node 20+;
#                   official install scripts for k3d / helm / kubectl
#        RHEL     → dnf (with module enable for Node 20)
#        macOS    → Homebrew (Intel + Apple Silicon paths)
#   2. Install npm dependencies (npm ci).
#   3. Ensure .env exists; interactively prompt for required values that
#      aren't set (CF API token, dashboard + apps domains); auto-generate
#      JWT + AES secrets if they're still defaults.
#   4. Run infra/setup.sh           — k3d cluster + ingress-nginx + Harbor.
#   5. Run infra/k8s/setup-cloudflared-api.sh — CF Tunnel + DNS via API.
#   6. Run infra/k8s/setup-control-plane.sh   — namespace + secrets + Ingress.
#   7. Run infra/deploy.sh           — build + import control-plane image.
#   8. Health-check the public dashboard URL.
#
# Idempotent — safe to re-run. Each underlying script is itself idempotent.
#
# Required user inputs (will be prompted if not in .env):
#   • Cloudflare API token with perms:
#       Account → Cloudflare Tunnel → Edit
#       Zone    → DNS              → Edit
#       Zone    → Zone             → Read
#   • Dashboard URL (e.g. https://web-deploy.yourdomain.com)
#   • Apps base domain (e.g. yourdomain.com — apex, or apps.yourdomain.com)
#
# The zone (domain) must already be added to your Cloudflare account.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${ENV_FILE:-${REPO_ROOT}/.env}"
ENV_EXAMPLE="${REPO_ROOT}/.env.example"

# ─── Color helpers (only if stdout is a TTY) ────────────────────────────────
if [ -t 1 ]; then
  C_BOLD=$'\033[1m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'
  C_RED=$'\033[31m'; C_BLUE=$'\033[34m'; C_RESET=$'\033[0m'
else
  C_BOLD=''; C_GREEN=''; C_YELLOW=''; C_RED=''; C_BLUE=''; C_RESET=''
fi

log()  { echo "${C_BOLD}>>>${C_RESET} $*"; }
ok()   { echo "${C_GREEN}    ✓${C_RESET} $*"; }
warn() { echo "${C_YELLOW}    !${C_RESET} $*"; }
err()  { echo "${C_RED}ERROR:${C_RESET} $*" >&2; }
section() { echo; echo "${C_BLUE}${C_BOLD}═══ $* ═════════════════════════════════════════${C_RESET}"; }

# ─── OS detection ───────────────────────────────────────────────────────────
detect_os() {
  case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*) echo "windows" ;;
    Linux)
      if [ -f /etc/debian_version ] || command -v apt-get >/dev/null 2>&1; then
        echo "linux-debian"
      elif command -v dnf >/dev/null 2>&1; then
        echo "linux-rhel"
      elif command -v yum >/dev/null 2>&1; then
        echo "linux-rhel"  # legacy CentOS/RHEL 7
      else
        echo "linux-other"
      fi
      ;;
    Darwin) echo "macos" ;;
    *) echo "unknown" ;;
  esac
}

OS="$(detect_os)"
log "Detected OS: ${OS}"

if [ "$OS" = "unknown" ]; then
  err "Could not detect OS from uname: $(uname -s)"
  err "Supported: Windows (Git Bash), Ubuntu/Debian, RHEL/Fedora, macOS."
  exit 1
fi

if [ "$OS" = "linux-other" ]; then
  err "Linux distro without apt or dnf detected. Install dependencies manually:"
  err "  curl, git, openssl, nodejs (>=20), docker, kubectl, k3d, helm"
  err "Then re-run this script."
  exit 1
fi

# macOS: Homebrew is required for installing any missing dep. Detect it
# early so we don't get cryptic "brew: command not found" mid-install.
if [ "$OS" = "macos" ] && ! have brew; then
  err "Homebrew is not installed. Install it first:"
  err "  /bin/bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\""
  err "Then re-run ./infra/bootstrap.sh"
  exit 1
fi

# ─── Helpers ────────────────────────────────────────────────────────────────
have() { command -v "$1" >/dev/null 2>&1; }

# Sudo prefix on Linux: empty when running as root, "sudo" otherwise.
SUDO=""
if [ "${OS#linux}" != "$OS" ]; then
  if [ "$(id -u)" = "0" ]; then
    SUDO=""
  elif have sudo; then
    SUDO="sudo"
  else
    err "sudo not found. Either run as root, or install sudo first."
    exit 1
  fi
fi

# Linux arch → k8s binary arch convention.
linux_arch() {
  case "$(uname -m)" in
    x86_64|amd64)  echo "amd64" ;;
    aarch64|arm64) echo "arm64" ;;
    *)             echo "unsupported" ;;
  esac
}

# ─── winget dispatch (Windows-only) ─────────────────────────────────────────
# Stored as a bash array so paths with spaces survive expansion intact.
WINGET_CMD=()
if [ "$OS" = "windows" ]; then
  if have winget; then
    WINGET_CMD=(winget)
  else
    for p in \
      "/c/Program Files/PowerShell/7/pwsh.exe" \
      "/c/Program Files/PowerShell/7/pwk.exe" \
      "/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe"; do
      if [ -x "$p" ]; then
        WINGET_CMD=("$p" -NoProfile -Command winget)
        break
      fi
    done
  fi
fi

winget_install() {
  local pkg_id="$1"
  if [ "${#WINGET_CMD[@]}" -eq 0 ]; then
    err "winget not available. Install ${pkg_id} manually from:"
    err "  https://github.com/microsoft/winget-pkgs"
    return 1
  fi
  log "Installing ${pkg_id} via winget (this may take a few minutes)…"
  "${WINGET_CMD[@]}" install --id "$pkg_id" -e --silent \
    --accept-package-agreements --accept-source-agreements || {
    err "winget install failed for ${pkg_id}."
    err "Try manually: winget install --id ${pkg_id}"
    return 1
  }
}

# ─── Per-tool install functions ─────────────────────────────────────────────
APT_UPDATED=0
apt_update_once() {
  if [ "$APT_UPDATED" = "0" ] && [ "$OS" = "linux-debian" ]; then
    $SUDO apt-get update -qq
    APT_UPDATED=1
  fi
}

install_curl() {
  case "$OS" in
    windows)   winget_install Git.Git ;;   # Git for Windows bundles curl
    linux-debian) apt_update_once; $SUDO apt-get install -y curl ca-certificates ;;
    linux-rhel)   $SUDO dnf install -y curl ;;
    macos)        : ;;  # always present
  esac
}
install_git() {
  case "$OS" in
    windows)      winget_install Git.Git ;;
    linux-debian) apt_update_once; $SUDO apt-get install -y git ;;
    linux-rhel)   $SUDO dnf install -y git ;;
    macos)
      # macOS ships git via Xcode Command Line Tools. If missing, trigger the
      # GUI install prompt. If user dismissed it, fall back to brew.
      if ! have git; then
        xcode-select --install 2>/dev/null || true
        warn "macOS should be installing Xcode Command Line Tools (GUI prompt)."
        warn "If dismissed, run 'xcode-select --install' manually OR 'brew install git'."
        # Wait for xcode-select to actually finish installing git. Check every 5s
        # for up to 5 minutes; if it doesn't appear, fall through to brew.
        for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45 46 47 48 49 50 51 52 53 54 55 56 57 58 59 60; do
          if have git; then return 0; fi
          sleep 5
        done
        if ! have git; then
          log "Falling back to 'brew install git'"
          brew install git
        fi
      fi
      ;;
  esac
}
install_openssl() {
  case "$OS" in
    windows)      winget_install Git.Git ;;   # Git for Windows bundles openssl
    linux-debian) apt_update_once; $SUDO apt-get install -y openssl ;;
    linux-rhel)   $SUDO dnf install -y openssl ;;
    macos)        brew install openssl ;;
  esac
}

install_node() {
  case "$OS" in
    windows)      winget_install OpenJS.NodeJS.LTS ;;
    linux-debian)
      # Ubuntu's `nodejs` package is often v12/v18 — too old for our >=20 requirement.
      # Use NodeSource's setup_20.x script which adds an apt source + key.
      apt_update_once
      $SUDO apt-get install -y ca-certificates gnupg
      curl -fsSL https://deb.nodesource.com/setup_20.x | $SUDO -E bash -
      $SUDO apt-get install -y nodejs
      ;;
    linux-rhel)
      # RHEL 8/9 ship a nodejs module stream. Enable 20 if available.
      $SUDO dnf module enable -y nodejs:20 2>/dev/null || true
      $SUDO dnf install -y nodejs npm
      ;;
    macos)        brew install node ;;
  esac
}

install_docker() {
  case "$OS" in
    windows)
      winget_install Docker.DockerDesktop
      warn "Docker Desktop installed. START it (GUI app → wait for the"
      warn "Linux VM to boot, ~30s), then re-run ./infra/bootstrap.sh"
      exit 2  # special: need shell restart / Docker launch
      ;;
    linux-debian)
      apt_update_once
      $SUDO apt-get install -y docker.io
      $SUDO systemctl enable --now docker
      # Add current user to docker group so sudo isn't needed for `docker`.
      if [ "$SUDO" = "sudo" ]; then
        $SUDO usermod -aG docker "$(whoami)" || true
        warn "Added $(whoami) to docker group. Log out + back in (or run"
        warn "'newgrp docker') for it to take effect — or just keep using sudo."
      fi
      ;;
    linux-rhel)
      $SUDO dnf install -y docker
      $SUDO systemctl enable --now docker
      if [ "$SUDO" = "sudo" ]; then
        $SUDO usermod -aG docker "$(whoami)" || true
      fi
      ;;
    macos)
      brew install --cask docker
      warn "Docker Desktop installed. START it from Applications, then re-run."
      exit 2
      ;;
  esac
}

install_kubectl() {
  case "$OS" in
    windows)      winget_install Kubernetes.kubectl ;;
    linux-*)
      local arch version
      arch="$(linux_arch)"
      if [ "$arch" = "unsupported" ]; then
        err "Unsupported arch for kubectl: $(uname -m)"
        exit 1
      fi
      version="$(curl -L -s https://dl.k8s.io/release/stable.txt)"
      log "Installing kubectl ${version} for linux/${arch}"
      $SUDO curl -L -o /usr/local/bin/kubectl \
        "https://dl.k8s.io/release/${version}/bin/linux/${arch}/kubectl"
      $SUDO chmod +x /usr/local/bin/kubectl
      ;;
    macos)        brew install kubernetes-cli ;;
  esac
}

install_k3d() {
  case "$OS" in
    windows)      winget_install k3d.k3d ;;
    linux-*)
      # Official install script — detects distro + arch, installs to /usr/local/bin.
      log "Installing k3d via official install script"
      curl -s https://raw.githubusercontent.com/k3d-io/k3d/main/install.sh | $SUDO bash
      ;;
    macos)        brew install k3d ;;
  esac
}

install_helm() {
  case "$OS" in
    windows)      winget_install Helm.Helm ;;
    linux-*)
      log "Installing helm via official install script"
      curl https://raw.githubusercontent.com/helm/helm/main/scripts/get-helm-3 | $SUDO bash
      ;;
    macos)        brew install helm ;;
  esac
}

# ─── ensure_tool: check present + version; install if missing ───────────────
# Args: name, version_cmd, version_pattern, install_fn
ensure_tool() {
  local name="$1" ver_cmd="$2" ver_pattern="$3" install_fn="$4"

  if have "$name"; then
    local ver
    ver="$(eval "$ver_cmd" 2>/dev/null | head -n1 || echo '?')"
    if echo "$ver" | grep -qE "$ver_pattern"; then
      ok "${name} ${ver} — OK"
      return 0
    fi
    warn "${name} present but version '${ver}' doesn't match expected '${ver_pattern}'."
    warn "         Will try to use it anyway; upgrade manually if setup fails."
    return 0
  fi

  "$install_fn"

  # On Windows winget adds PATH entries the current shell can't see. Detect
  # this and ask the user to restart their shell.
  if ! have "$name"; then
    case "$OS" in
      windows)
        warn "${name} installed but not on PATH in this shell."
        warn "Open a NEW Git Bash window and re-run ./infra/bootstrap.sh."
        warn "(winget adds entries to user PATH but the current shell can't see them.)"
        exit 2
        ;;
      *)
        err "${name} install reported success but binary still not on PATH."
        err "Restart your shell / check /usr/local/bin permissions, then re-run."
        return 1
        ;;
    esac
  fi
  ok "${name} installed"
}

# ─── Step 1: Dependency check + auto-install ────────────────────────────────
section "[1/8] Checking dependencies"

ensure_tool curl    "curl --version"                  '^curl [7-9]\.'                  install_curl
ensure_tool git     "git --version"                   '^git version 2'                 install_git
ensure_tool openssl "openssl version"                 '^OpenSSL [1-3]\.'               install_openssl
ensure_tool node    "node --version"                  '^v(2[0-9]|[3-9][0-9])\.'        install_node
ensure_tool npm     "npm --version"                   '^[6-9]\.|^[1-9][0-9]\.'         install_node
ensure_tool kubectl "kubectl version --client=true"   '^Client Version: v?1\.(2[0-9]|[3-9][0-9])' install_kubectl
ensure_tool k3d     "k3d version"                     '^k3d version v5'                install_k3d
ensure_tool helm    "helm version"                    '^v3\.'                          install_helm

# Docker — daemon must be running, so handle specially (not via ensure_tool).
if ! have docker; then
  log "docker not found — installing"
  install_docker
fi
if ! docker info >/dev/null 2>&1; then
  err "Docker is installed but the daemon isn't responding."
  case "$OS" in
    windows|macos)
      err "Start Docker Desktop (GUI app), wait ~30s, then re-run."
      ;;
    linux-*)
      err "Run: sudo systemctl start docker"
      ;;
  esac
  exit 1
fi
ok "docker $(docker --version | head -n1) — OK"

# Override hardcoded winget paths in infra/setup.sh + infra/k3d/setup.sh —
# those scripts default to C:\Users\ondev\... paths that only work for one
# specific user. If we found helm/k3d on PATH, export the resolved path so
# downstream scripts use the right binary.
if have helm; then
  HELM_BIN="$(command -v helm)"; export HELM_BIN
  ok "Exported HELM_BIN=${HELM_BIN}"
fi
if have k3d; then
  K3D_BIN="$(command -v k3d)"; export K3D_BIN
  ok "Exported K3D_BIN=${K3D_BIN}"
fi

# ─── Step 2: npm dependencies ───────────────────────────────────────────────
section "[2/8] Installing npm dependencies"
if [ ! -d "${REPO_ROOT}/node_modules" ]; then
  log "Running 'npm ci' (this can take a minute on first run)"
  (cd "$REPO_ROOT" && npm ci)
else
  ok "node_modules present (skipping npm ci)"
fi

# ─── Step 3: .env setup ─────────────────────────────────────────────────────
section "[3/8] Setting up .env"

if [ ! -f "$ENV_FILE" ]; then
  if [ ! -f "$ENV_EXAMPLE" ]; then
    err "Neither ${ENV_FILE} nor ${ENV_EXAMPLE} found."
    err "Repo is in a weird state — clone fresh or restore .env.example."
    exit 1
  fi
  log "Copying .env.example → .env"
  cp "$ENV_EXAMPLE" "$ENV_FILE"
fi

env_get() {
  local key="$1"
  [ -f "$ENV_FILE" ] || return 0
  grep -E "^${key}=" "$ENV_FILE" 2>/dev/null | head -n1 | cut -d= -f2-
}

prompt_env() {
  local varname="$1" prompt_text="$2" default="${3:-}" placeholder="${4:-}"
  local current
  current="$(env_get "$varname")"
  if [ -n "$current" ]; then
    ok "${varname} already set in .env (skipping)"
    return 0
  fi

  echo
  echo "${C_BOLD}${prompt_text}${C_RESET}"
  if [ -n "$placeholder" ]; then
    echo "  ${C_YELLOW}Hint:${C_RESET} ${placeholder}"
  fi
  local input
  if [ -n "$default" ]; then
    printf "  [%s]: " "$default"
    read -r input
    input="${input:-$default}"
  else
    printf "  > "
    read -r input
  fi
  if [ -z "$input" ]; then
    err "No value provided for ${varname}. Re-run and provide one."
    exit 1
  fi
  printf '\n%s=%s\n' "$varname" "$input" >> "$ENV_FILE"
  ok "${varname} written to .env"
}

# Auto-generate JWT + AES secrets via openssl if missing or default.
JWT_NOW="$(env_get WEB_DEPLOY_JWT_SECRET)"
if [ -z "$JWT_NOW" ] || [ "$JWT_NOW" = "dev-secret-not-secure-change-me" ]; then
  log "Generating WEB_DEPLOY_JWT_SECRET (openssl rand -hex 32)"
  NEW_JWT="$(openssl rand -hex 32)"
  if grep -qE "^WEB_DEPLOY_JWT_SECRET=" "$ENV_FILE"; then
    tmp="$(mktemp)"
    sed -E "s|^WEB_DEPLOY_JWT_SECRET=.*|WEB_DEPLOY_JWT_SECRET=${NEW_JWT}|" "$ENV_FILE" > "$tmp" && mv "$tmp" "$ENV_FILE"
  else
    printf '\nWEB_DEPLOY_JWT_SECRET=%s\n' "$NEW_JWT" >> "$ENV_FILE"
  fi
  ok "WEB_DEPLOY_JWT_SECRET generated"
fi

ENV_NOW="$(env_get WEB_DEPLOY_ENV_SECRET)"
if [ -z "$ENV_NOW" ]; then
  log "Generating WEB_DEPLOY_ENV_SECRET (openssl rand -hex 32)"
  NEW_ENV="$(openssl rand -hex 32)"
  if grep -qE "^WEB_DEPLOY_ENV_SECRET=" "$ENV_FILE"; then
    tmp="$(mktemp)"
    sed -E "s|^WEB_DEPLOY_ENV_SECRET=.*|WEB_DEPLOY_ENV_SECRET=${NEW_ENV}|" "$ENV_FILE" > "$tmp" && mv "$tmp" "$ENV_FILE"
  else
    printf '\nWEB_DEPLOY_ENV_SECRET=%s\n' "$NEW_ENV" >> "$ENV_FILE"
  fi
  ok "WEB_DEPLOY_ENV_SECRET generated"
fi

# CF API token — required.
CF_TOKEN="${CF_API_TOKEN:-${CLOUDFLARE_TUNNEL_TOKEN:-$(env_get CLOUDFLARE_TUNNEL_TOKEN)}}"
if [ -z "$CF_TOKEN" ]; then
  echo
  echo "${C_BOLD}Cloudflare API token required.${C_RESET}"
  echo "  Create one at:"
  echo "    ${C_BLUE}https://dash.cloudflare.com/profile/api-tokens${C_RESET} → Create Token → Custom token"
  echo "  With permissions:"
  echo "    Account → Cloudflare Tunnel → Edit"
  echo "    Zone    → DNS              → Edit"
  echo "    Zone    → Zone             → Read"
  echo "  And Zone Resources → Include → Specific zone → <your-domain>."
  echo
  printf "  Paste token here (input hidden, ends with Enter): "
  read -rs CF_TOKEN
  echo
  if [ -z "$CF_TOKEN" ]; then
    err "No CF API token provided. Set CLOUDFLARE_TUNNEL_TOKEN env var or re-run."
    exit 1
  fi
  if grep -qE "^CLOUDFLARE_TUNNEL_TOKEN=" "$ENV_FILE"; then
    tmp="$(mktemp)"
    sed -E "s|^CLOUDFLARE_TUNNEL_TOKEN=.*|CLOUDFLARE_TUNNEL_TOKEN=${CF_TOKEN}|" "$ENV_FILE" > "$tmp" && mv "$tmp" "$ENV_FILE"
  else
    printf '\nCLOUDFLARE_TUNNEL_TOKEN=%s\n' "$CF_TOKEN" >> "$ENV_FILE"
  fi
  ok "CF token saved to .env"
fi
export CLOUDFLARE_TUNNEL_TOKEN="$CF_TOKEN"
export CF_API_TOKEN="$CF_TOKEN"

# Dashboard URL + apps domain — prompt if missing.
OAUTH_BASE="$(env_get OAUTH_REDIRECT_BASE)"
APPS_DOMAIN="$(env_get APPS_BASE_DOMAIN)"
if [ -z "$OAUTH_BASE" ] || [ -z "$APPS_DOMAIN" ]; then
  echo
  echo "${C_BOLD}Domain setup.${C_RESET}"
  echo "  Your zone (apex domain) must already be added to Cloudflare."
  echo "  Examples:"
  echo "    dashboard: https://web-deploy.example.com"
  echo "    apps base: example.com         (→ projects get <id>.example.com)"
  echo "           OR  apps.example.com    (→ <id>.apps.example.com)"
  echo
fi

prompt_env OAUTH_REDIRECT_BASE \
  "Dashboard public URL (where you'll log in; CF Tunnel terminates TLS)" \
  "" \
  "Format: https://<sub>.<your-domain>  (e.g. https://web-deploy.example.com)"

prompt_env APPS_BASE_DOMAIN \
  "Apps base domain (wildcard host for deployed user apps)" \
  "" \
  "Apex like example.com → <id>.example.com  OR  subdomain like apps.example.com → <id>.apps.example.com"

ok ".env ready"

# ─── Step 4: k3d cluster + ingress-nginx + Harbor ───────────────────────────
section "[4/8] Creating k3d cluster + ingress-nginx + Harbor"
"$SCRIPT_DIR/setup.sh"

# ─── Step 5: Cloudflare Tunnel + Public Hostname rules + DNS ────────────────
section "[5/8] Provisioning Cloudflare Tunnel + DNS (via CF API)"
"$SCRIPT_DIR/k8s/setup-cloudflared-api.sh"

# ─── Step 6: control-plane secrets + manifest ───────────────────────────────
section "[6/8] Applying control-plane namespace + secrets + manifest"
"$SCRIPT_DIR/k8s/setup-control-plane.sh"

# ─── Step 7: build + deploy control-plane ───────────────────────────────────
section "[7/8] Building + deploying control-plane image"
"$SCRIPT_DIR/deploy.sh"

# ─── Step 8: health check ───────────────────────────────────────────────────
section "[8/8] Verifying deployment"

DASHBOARD_URL="$(env_get OAUTH_REDIRECT_BASE)"

log "Waiting for control-plane pod to be Ready"
kubectl -n web-deploy-platform wait --for=condition=Ready pod \
  -l app.kubernetes.io/name=control-plane \
  --timeout=120s

# CF edge may need ~10s to serve a newly-created DNS record. Retry a few times.
log "Probing ${DASHBOARD_URL}/api/health (CF edge may need a few seconds)"
HEALTH_OK=""
for attempt in 1 2 3 4 5 6; do
  if curl -sf --max-time 10 "${DASHBOARD_URL}/api/health" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  warn "  attempt ${attempt}/6 — not ready yet, waiting 10s…"
  sleep 10
done

if [ -n "$HEALTH_OK" ]; then
  echo
  ok "${C_GREEN}${C_BOLD}Health check passed!${C_RESET}"
  echo
  BODY="$(curl -sf --max-time 10 "${DASHBOARD_URL}/api/health" 2>/dev/null || echo '{}')"
  echo "  ${DASHBOARD_URL}/api/health → ${BODY}"
else
  warn "Health check did not pass within 60s."
  warn "This is often normal — CF edge propagation can lag. Try in a minute:"
  echo "    curl ${DASHBOARD_URL}/api/health"
  warn "If it keeps failing, check:"
  echo "    kubectl -n cloudflared logs deploy/cloudflared --tail=50"
  echo "    kubectl -n web-deploy-platform logs deploy/control-plane --tail=50"
fi

# ─── Done ───────────────────────────────────────────────────────────────────
section "Bootstrap complete"
echo
echo "Dashboard:  ${C_BLUE}${DASHBOARD_URL}${C_RESET}"
echo "Login:      sign in with GitHub/Google/GitLab (whichever you configured)"
echo
echo "Update OAuth callback URLs in each provider's console to match:"
echo "  ${DASHBOARD_URL}/api/auth/oauth/<provider>/callback"
echo
echo "Apps URLs:  https://<projectId>.${APPS_DOMAIN:-<apps-domain>}/  (per-project)"
echo
echo "Re-run any time — this script is idempotent."
echo
