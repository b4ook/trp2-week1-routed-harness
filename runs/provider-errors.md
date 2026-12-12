# Provider errors per held-out trial

Counted on the VPS from each trial's Pi log (`agent/pi.txt`, not committed: it holds the full transcript) with grep, 12 Dec 2026.
Counts are text matches in the log, so one failed request can appear more than once (Pi logs the error on the message and on the retry). They show which error stopped a run, not an exact request count.

| Trial | Pi `message_end` events | `stopReason: error` | HTTP 429 matches | HTTP 503 matches |
|---|---|---|---|---|
| heldout-openrouter/A/A-20261212T174459Z/nesquena__hermes-webui-330_inter__RT6TJ6G | 97 | 0 | 0 | 0 |
| heldout-openrouter/A/A-20261212T175652Z/pyinfra-dev__pyinfra-1679_interf__5KaUQdW | 6 | 16 | 20 | 0 |
| heldout-openrouter/A/A-20261212T180011Z/copier-org__copier-2646__gFKXFJQ | 6 | 16 | 20 | 0 |
| heldout-openrouter/A/A-20261212T180347Z/olofk__fusesoc-776_interface__phgkTb9 | 6 | 16 | 20 | 0 |
| heldout-openrouter/A/A-20261212T180712Z/sigma67__ytmusicapi-909_interfac__HSewu67 | 6 | 16 | 20 | 0 |
| heldout-openrouter/B/B-20261212T175424Z/nesquena__hermes-webui-330_inter__zPJCq97 | 15 | 28 | 35 | 0 |
| heldout-openrouter/B/B-20261212T175809Z/pyinfra-dev__pyinfra-1679_interf__8vB5eQg | 6 | 16 | 20 | 0 |
| heldout-openrouter/B/B-20261212T180133Z/copier-org__copier-2646__yBhLYBY | 6 | 16 | 20 | 0 |
| heldout-openrouter/B/B-20261212T180504Z/olofk__fusesoc-776_interface__RbPj2dF | 6 | 16 | 20 | 0 |
| heldout-openrouter/B/B-20261212T180826Z/sigma67__ytmusicapi-909_interfac__GfVD5SD | 6 | 16 | 20 | 0 |
| heldout-openrouter/Best/Best-20261212T175547Z/nesquena__hermes-webui-330_inter__vvyFeSR | 6 | 16 | 20 | 0 |
| heldout-openrouter/Best/Best-20261212T175910Z/pyinfra-dev__pyinfra-1679_interf__Eu294gu | 6 | 16 | 20 | 0 |
| heldout-openrouter/Best/Best-20261212T180240Z/copier-org__copier-2646__4fN4tC4 | 6 | 16 | 20 | 0 |
| heldout-openrouter/Best/Best-20261212T180609Z/olofk__fusesoc-776_interface__aWUvAch | 6 | 16 | 20 | 0 |
| heldout-openrouter/Best/Best-20261212T180927Z/sigma67__ytmusicapi-909_interfac__EyFToMT | 6 | 16 | 20 | 0 |
| A/A-20261212T182105Z/nesquena__hermes-webui-330_inter__5CAXGkX | 21 | 4 | 4 | 0 |
| A/A-20261212T182214Z/pyinfra-dev__pyinfra-1679_interf__Qivhhy4 | 7 | 8 | 4 | 5 |
