"""Harbor agent: Harbor's stock Pi adapter (with host keys, see keyed_pi.py) plus the routed-harness plugin.

Use with `harbor run -a harbor_ext.routed_pi:RoutedPi --ak version=1.8.0 -m openrouter/routed-auto`.

Harbor 0.28.0's Pi adapter has no option for user extensions, so this subclass installs Pi the
normal way and then copies the plugin into both places Pi discovers extensions from:
~/.pi/agent/extensions (default config dir) and /tmp/harbor-pi-agent/extensions (the config dir
Harbor switches to when it writes a custom models.json or MCP config). Traces go to
/logs/agent/routed-harness, which Harbor collects into the trial's agent logs.
"""

from __future__ import annotations

import shlex
from pathlib import Path

from harbor_ext.keyed_pi import KeyedPi
from harbor.environments.base import BaseEnvironment

PLUGIN_ROOT = Path(__file__).resolve().parent.parent
REMOTE_PLUGIN = "/opt/routed-harness"
EXTENSION_DIRS = ("$HOME/.pi/agent/extensions/routed-harness", "/tmp/harbor-pi-agent/extensions/routed-harness")


class RoutedPi(KeyedPi):
    @staticmethod
    def name() -> str:
        return "routed-pi"

    async def install(self, environment: BaseEnvironment) -> None:
        await super().install(environment)
        # Only the plugin's runtime files: no traces, runs or keys.
        for part in ("src", "policy"):
            await environment.upload_dir(PLUGIN_ROOT / part, f"{REMOTE_PLUGIN}/{part}")
        await environment.upload_file(PLUGIN_ROOT / "package.json", f"{REMOTE_PLUGIN}/package.json")
        copies = " && ".join(
            f'mkdir -p "{d}" && cp -r {REMOTE_PLUGIN}/. "{d}"' for d in EXTENSION_DIRS
        )
        await self.exec_as_agent(
            environment,
            command=f"set -euo pipefail; {copies} && mkdir -p /logs/agent/routed-harness && ls {shlex.quote(REMOTE_PLUGIN)}/src",
        )
