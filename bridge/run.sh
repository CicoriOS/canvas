#!/bin/sh
# Runs the patched omp headless (--mode rpc-ui) in the coda-build container and serves the built web client (dist/) over the dev bridge.
# Usage: bun run build && bridge/run.sh [coda args...]      then open http://127.0.0.1:${PORT:-8787}
# Env: CICORI_BIN (default ../coda/packages/coding-agent/dist/coda), CICORI_BASE_URL, STATE=<docker volume keeping ~/.cicori, e.g. a logged-in one>,
#      CODA=<coda checkout> (default ../coda; provides the extension and seed-config), PORT, HOST.
# The container uses the host network; HOST defaults to loopback. Anyone who reaches the port controls the agent.
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
CICORI_BIN=${CICORI_BIN:-$ROOT/../coda/packages/coding-agent/dist/coda}
CODA=${CODA:-$(cd "$ROOT/../coda" && pwd)}
HOME_MOUNT=${STATE:+-v $STATE:/home/t}
[ -z "$HOME_MOUNT" ] && HOME_MOUNT="--tmpfs /home/t:exec,mode=1777"
# shellcheck disable=SC2086
exec docker run --rm --network host \
  -v "$CICORI_BIN":/usr/local/bin/coda:ro -v "$CODA":/coda:ro -v "$ROOT":/app:ro \
  $HOME_MOUNT -e HOME=/home/t \
  -e PI_CONFIG_DIR=.cicori -e PI_NATIVES_DIR=/home/t/.cicori/natives -e PI_RPC_TITLE=1 -e PI_RPC_EMIT_TITLE=1 \
  ${CICORI_BASE_URL:+-e CICORI_BASE_URL="$CICORI_BASE_URL"} ${PORT:+-e PORT="$PORT"} ${HOST:+-e HOST="$HOST"} ${DEVICE_NAME:+-e DEVICE_NAME="$DEVICE_NAME"} \
  -w /tmp --entrypoint sh coda-build -c '
    mkdir -p /home/t/.cicori/agent
    PI_CODING_AGENT_DIR=/home/t/.cicori/agent bun /coda/scripts/seed-config.ts /coda/plugin/omp-extension/index.ts
    AGENT_DIR=/home/t/.cicori/agent exec bun /app/bridge/server.ts -- coda --mode rpc-ui "$@"' sh "$@"
