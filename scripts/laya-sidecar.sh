#!/usr/bin/env bash
# Start the Laya decision engine (pip laya[serve]==0.6.0) as a capped, local sidecar for the
# `laya` engine. It binds to the Docker bridge address only, so Harbor trial containers reach it
# and the internet does not. Stop it with: systemctl stop laya-sidecar
#   LAYA_VENV  virtualenv with laya[serve]==0.6.0 (default /opt/trp2-harness/laya-venv)
#   LAYA_HOST  bind address (default 172.17.0.1), LAYA_PORT (default 8765)
set -euo pipefail
VENV="${LAYA_VENV:-/opt/trp2-harness/laya-venv}"
systemd-run --unit laya-sidecar --collect \
	-p MemoryMax=2500M -p CPUQuota=100% -p Nice=10 \
	--setenv=LAYA_HOST="${LAYA_HOST:-172.17.0.1}" --setenv=LAYA_PORT="${LAYA_PORT:-8765}" \
	--setenv=LAYA_THREADS=1 --setenv=LAYA_MAX_CONCURRENT=1 --setenv=LAYA_DEVICE=cpu --setenv=LAYA_PRELOAD=1 --setenv=LAYA_MODELS=english \
	--setenv=HF_HOME="${HF_HOME:-/opt/trp2-harness/hf-cache}" \
	"$VENV/bin/laya-serve"
echo "Started. Health: curl -s http://${LAYA_HOST:-172.17.0.1}:${LAYA_PORT:-8765}/health"
