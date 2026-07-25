#!/usr/bin/env bash
set -euo pipefail

K3D_BIN="${K3D_BIN:-/c/Users/ondev/AppData/Local/Microsoft/WinGet/Packages/k3d.k3d_Microsoft.Winget.Source_8wekyb3d8bbwe/k3d.exe}"
HELM_BIN="${HELM_BIN:-/c/Users/ondev/AppData/Local/Microsoft/WinGet/Packages/Helm.Helm_Microsoft.Winget.Source_8wekyb3d8bbwe/windows-amd64/helm.exe}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "==> Deleting existing cluster (if any)"
"$K3D_BIN" cluster delete web-deploy || true

echo "==> Creating k3d cluster from cluster.yaml"
"$K3D_BIN" cluster create --config "$SCRIPT_DIR/cluster.yaml" --wait

echo "==> Updating kubeconfig"
"$K3D_BIN" kubeconfig merge web-deploy --kubeconfig-switch-context

# host.docker.internal resolves to LAN IP which Windows Firewall typically blocks.
# Patch kubeconfig to use localhost instead so kubectl works out of the box.
echo "==> Patching kubeconfig server URL to localhost"
kubectl config set-cluster k3d-web-deploy --server=https://localhost:$(kubectl config view -o jsonpath='{.clusters[0].cluster.server}' | grep -oE '[0-9]+$')

echo "==> Cluster ready. Verify with: kubectl get nodes"
