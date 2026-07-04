#!/usr/bin/env bash
# k3d-specific node-level setup. The k3d server node runs containerd, which needs
# to be able to resolve and pull from the in-cluster Harbor HTTP registry.
#
# Workarounds applied:
#  1. /etc/hosts entry mapping harbor-core's ClusterIP to its DNS name (the node
#     doesn't use CoreDNS for resolution; /etc/hosts bypasses that).
#  2. containerd hosts.toml telling it the registry is HTTP + Basic auth.
#  3. Harbor's EXT_ENDPOINT patched to http:// — otherwise Harbor returns a
#     Bearer realm with https:// scheme in WWW-Authenticate, which containerd
#     tries to fetch over HTTPS and fails (Harbor only serves HTTP on port 80).
#
# Re-run this after `k3d cluster stop/start` — /etc/hosts gets reset on restart.
set -euo pipefail

NODE="${K3D_NODE:-k3d-web-deploy-server-0}"
HARBOR_NS="${HARBOR_NS:-harbor}"
HARBOR_USER="${HARBOR_USER:-admin}"
HARBOR_PASS="${HARBOR_PASS:-Harbor12345}"

echo "==> Locating Harbor ClusterIP"
HARBOR_IP=$(kubectl -n "$HARBOR_NS" get svc harbor-core -o jsonpath='{.spec.clusterIP}')
echo "    harbor-core ClusterIP: $HARBOR_IP"

echo "==> Patching /etc/hosts inside ${NODE}"
# Idempotent: wipe any prior harbor-core lines first.
docker exec "$NODE" sh -c "grep -v 'harbor-core' //etc/hosts > /tmp/hosts.new || true"
docker exec "$NODE" sh -c "echo '$HARBOR_IP harbor-core.harbor.svc.cluster.local harbor-core.harbor.svc harbor-core' >> /tmp/hosts.new && cat /tmp/hosts.new > //etc/hosts"

echo "==> Writing containerd hosts.toml"
CERTS_DIR="/var/lib/rancher/k3s/agent/etc/containerd/certs.d"
BASIC_B64=$(printf '%s:%s' "$HARBOR_USER" "$HARBOR_PASS" | base64)
docker exec "$NODE" sh -c "mkdir -p '${CERTS_DIR}/harbor-core.harbor.svc.cluster.local' '${CERTS_DIR}/harbor-core.harbor.svc.cluster.local:80'"
for name in 'harbor-core.harbor.svc.cluster.local' 'harbor-core.harbor.svc.cluster.local:80'; do
  docker exec "$NODE" sh -c "cat > '${CERTS_DIR}/${name}/hosts.toml' <<EOF
server = \"http://harbor-core.harbor.svc.cluster.local:80/v2\"

[host.\"http://harbor-core.harbor.svc.cluster.local:80/v2\"]
  capabilities = [\"pull\", \"resolve\", \"push\"]
  authorizations = [\"Basic ${BASIC_B64}\"]
EOF"
done

# Prevent k3s from regenerating and clobbering our hosts.toml via registries.yaml.
# (If we leave registries.yaml in place, k3s rewrites hosts.toml on every start.)
docker exec "$NODE" sh -c '[ -f //etc/rancher/k3s/registries.yaml ] && mv //etc/rancher/k3s/registries.yaml //etc/rancher/k3s/registries.yaml.disabled || true'

echo "==> Patching Harbor EXT_ENDPOINT to http:// (idempotent)"
kubectl -n "$HARBOR_NS" patch configmap harbor-core --type merge \
  -p '{"data":{"EXT_ENDPOINT":"http://harbor-core.harbor.svc.cluster.local:80"}}' || true
kubectl -n "$HARBOR_NS" rollout status deploy harbor-core --timeout=60s || true

echo
echo "Done. k3d node can now pull from Harbor over HTTP."
echo "NOTE: re-run this script after every 'k3d cluster stop/start'."
