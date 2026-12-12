#!/usr/bin/env bash
# Run one configuration on the held-out task ids in runs/heldout-ids.txt (one SWE-rebench id per line).
#   A    = stock Pi pinned to the strong model (Gemini 4 Hydrogen, Google AI Studio)
#   B    = stock Pi pinned to the cheap model (Mistral Small, Mistral API)
#   Best = Pi with the routed-harness plugin, routing between the two
# Usage: GEMINI_API_KEY=... MISTRAL_API_KEY=... scripts/run-config.sh A|B|Best
# Run it on your own machine or VPS. harbor_ext/keyed_pi.py passes the keys from your shell into
# each exec; they never enter this repo or Harbor's config.json.
# PAIR=openrouter reruns the earlier OpenRouter :free pair (OPENROUTER_API_KEY).
# Harbor writes each job under runs/<config>/<job>/; then run: node scripts/join-outcomes.mjs
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONFIG="${1:?usage: run-config.sh A|B|Best}"
DATASET="${DATASET:-swe-rebench/swe-rebench-leaderboard}"
PI_VERSION="1.8.0"
IDS="${IDS:-$ROOT/runs/heldout-ids.txt}"
if [ "${PAIR:-gemini-mistral}" = openrouter ]; then
	STRONG="openrouter/nvidia/nemotron-3-ultra-550b-a55b:free"
	CHEAP="openrouter/google/gemma-4-26b-a4b-it:free"
	: "${OPENROUTER_API_KEY:?set OPENROUTER_API_KEY in your shell first}"
else
	STRONG="google/gemini-4-hydrogen"
	CHEAP="mistral/mistral-small-latest"
	: "${GEMINI_API_KEY:?set GEMINI_API_KEY in your shell first}"
	: "${MISTRAL_API_KEY:?set MISTRAL_API_KEY in your shell first}"
fi
export PYTHONPATH="$ROOT${PYTHONPATH:+:$PYTHONPATH}"
INCLUDE=()
while read -r id; do [ -n "$id" ] && [ "${id#\#}" = "$id" ] && INCLUDE+=(-i "*$id"); done < "$IDS"
# Never fall through to the whole dataset.
[ "${#INCLUDE[@]}" -gt 0 ] || { echo "Put the held-out task ids in runs/heldout-ids.txt first."; exit 1; }
JOB="${CONFIG}-$(date -u +%Y%m%dT%H%M%SZ)"
case "$CONFIG" in
	A) AGENT=(-a harbor_ext.keyed_pi:KeyedPi --ak "version=$PI_VERSION" -m "$STRONG") ;;
	B) AGENT=(-a harbor_ext.keyed_pi:KeyedPi --ak "version=$PI_VERSION" -m "$CHEAP") ;;
	Best)
		# ROUTED_TAKEOVER selects openrouter/routed-auto inside Pi, so Harbor only sees a catalog model.
		AGENT=(-a harbor_ext.routed_pi:RoutedPi --ak "version=$PI_VERSION" -m "$STRONG" --ae ROUTED_TAKEOVER=1 --ae "ROUTED_ENGINE=${ROUTED_ENGINE:-rules}")
		if [ "${ROUTED_ENGINE:-rules}" = laya ]; then
			# The Laya sidecar runs on the host (scripts/laya-sidecar.sh), bound to the Docker bridge address.
			LAYA_URL="${LAYA_URL:-http://172.17.0.1:8765}"
			LAYA_HOST_ADDR="$(echo "$LAYA_URL" | sed -E 's#^https?://([^:/]+).*#\1#')"
			AGENT+=(--ae "LAYA_URL=$LAYA_URL" --allow-agent-host "$LAYA_HOST_ADDR")
		fi
		;;
	*) echo "unknown config $CONFIG"; exit 1 ;;
esac
mkdir -p "$ROOT/runs/$CONFIG"
# One trial at a time: the free tier allows about 20 requests a minute.
# On a shared host, cap each trial's container: HARBOR_LIMITS="--override-cpus 1 --override-memory-mb 4096 --cpus limit --memory limit"
read -r -a LIMITS <<< "${HARBOR_LIMITS:-}"
harbor run -y -d "$DATASET" "${INCLUDE[@]}" "${AGENT[@]}" "${LIMITS[@]}" -n "${N_CONCURRENT:-1}" -o "$ROOT/runs/$CONFIG" --job-name "$JOB"
echo "Done: runs/$CONFIG/$JOB. Next: node scripts/join-outcomes.mjs"
