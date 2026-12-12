"""Harbor agent: Harbor's stock Pi adapter, with the provider keys passed straight from the host.

Use with `harbor run -a harbor_ext.keyed_pi:KeyedPi --ak version=1.8.0 -m google/gemini-4-hydrogen`.

Harbor 0.28.0 maps the `google/...` prefix to LiteLLM's `gemini` provider and the `mistral/...`
prefix to a custom OpenAI-compatible endpoint, so neither reaches Pi's own `google` or `mistral`
provider with its key. This subclass changes only that: Pi gets `--model <provider>/<id>`, uses its
built-in provider, and reads GEMINI_API_KEY / MISTRAL_API_KEY / OPENROUTER_API_KEY from the host
environment on each exec. The keys are never written into config.json (unlike `--ae`), and
Harbor redacts *_API_KEY values in its debug log. Pi itself is unchanged.
"""

from __future__ import annotations

import os
from typing import Any

from harbor.agents.installed.pi import Pi
from harbor.environments.base import BaseEnvironment

PROVIDER_KEYS = ("GEMINI_API_KEY", "MISTRAL_API_KEY", "OPENROUTER_API_KEY")


class KeyedPi(Pi):
    @staticmethod
    def name() -> str:
        return "keyed-pi"

    def _parse_model_name(self, model_name: str) -> tuple[str | None, str]:
        # Pass "provider/id" through to Pi untouched; Pi resolves the provider itself.
        return None, model_name

    def _build_custom_models_json(self, access: Any, model_id: str) -> dict[str, Any] | None:
        return None

    async def exec_as_agent(
        self,
        environment: BaseEnvironment,
        command: str,
        env: dict[str, str] | None = None,
        cwd: str | None = None,
        timeout_sec: int | None = None,
    ) -> Any:
        merged = {k: os.environ[k] for k in PROVIDER_KEYS if os.environ.get(k)}
        merged.update(env or {})
        return await super().exec_as_agent(environment, command, env=merged, cwd=cwd, timeout_sec=timeout_sec)
