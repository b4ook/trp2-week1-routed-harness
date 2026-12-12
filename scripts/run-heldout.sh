#!/usr/bin/env bash
# Run A, B and Best on every held-out id, one trial at a time, task by task, so each task gets
# all three configurations before the next task starts. Each trial is capped at TRIAL_TIMEOUT.
# Usage (on the VPS): . /opt/trp2-harness/env.sh && scripts/run-heldout.sh
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TRIAL_TIMEOUT="${TRIAL_TIMEOUT:-25m}"
grep -v '^#' "$ROOT/runs/heldout-ids.txt" | sed '/^\s*$/d' | while read -r id; do
	for config in A B Best; do
		tmp="$(mktemp)"; echo "$id" > "$tmp"
		echo "=== $(date -u +%FT%TZ) $config $id"
		IDS="$tmp" timeout "$TRIAL_TIMEOUT" "$ROOT/scripts/run-config.sh" "$config" || echo "=== $config $id exited $?"
		rm -f "$tmp"
	done
done
echo "=== $(date -u +%FT%TZ) all done"
