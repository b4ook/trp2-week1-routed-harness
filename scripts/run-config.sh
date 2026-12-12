#!/usr/bin/env bash
# Run one configuration on the held-out task ids in runs/heldout-ids.txt (one SWE-rebench id per line).
#   A    = stock Pi pinned to the strong model
#   B    = stock Pi pinned to the cheap model
#   Best = Pi with the routed-harness plugin, routing between the two
# Usage: OPENROUTER_API_KEY=... scripts/run-config.sh A|B|Best
# Run it on your own machine or VPS. Harbor reads OPENROUTER_API_KEY from your shell; it never enters this repo.
# Harbor writes each job under runs/<config>/<job>/; then run: node scripts/join-outcomes.mjs
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONFIG="${1:?usage: run-config.sh A|B|Best}"
DATASET="${DATASET:-swe-rebench/swe-rebench-leaderboard}"
PI_VERSION="1.8.0"
STRONG="openrouter/nvidia/nemotron-3-ultra-550b-a55b:free"
CHEAP="openrouter/google/gemma-4-26b-a4b-it:free"
IDS="$ROOT/runs/heldout-ids.txt"
: "${OPENROUTER_API_KEY:?set OPENROUTER_API_KEY in your shell first}"
INCLUDE=()
while read -r id; do [ -n "$id" ] && [ "${id#\#}" = "$id" ] && INCLUDE+=(-i "$id"); done < "$IDS"
# Never fall through to the whole dataset.
[ "${#INCLUDE[@]}" -gt 0 ] || { echo "Put the held-out task ids in runs/heldout-ids.txt first."; exit 1; }
JOB="${CONFIG}-$(date -u +%Y%m%dT%H%M%SZ)"
case "$CONFIG" in
	A) AGENT=(-a pi --ak "version=$PI_VERSION" -m "$STRONG") ;;
	B) AGENT=(-a pi --ak "version=$PI_VERSION" -m "$CHEAP") ;;
	Best)
		export PYTHONPATH="$ROOT${PYTHONPATH:+:$PYTHONPATH}"
		# ROUTED_TAKEOVER selects openrouter/routed-auto inside Pi, so Harbor only sees a catalog model.
		AGENT=(-a harbor_ext.routed_pi:RoutedPi --ak "version=$PI_VERSION" -m "$STRONG" --ae ROUTED_TAKEOVER=1 --ae "ROUTED_ENGINE=${ROUTED_ENGINE:-rules}")
		;;
	*) echo "unknown config $CONFIG"; exit 1 ;;
esac
mkdir -p "$ROOT/runs/$CONFIG"
# One trial at a time: the free tier allows about 20 requests a minute.
harbor run -d "$DATASET" "${INCLUDE[@]}" "${AGENT[@]}" -n "${N_CONCURRENT:-1}" -o "$ROOT/runs/$CONFIG" --job-name "$JOB"
echo "Done: runs/$CONFIG/$JOB. Next: node scripts/join-outcomes.mjs"
