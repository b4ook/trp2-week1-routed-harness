# Memo

To: VP of Engineering, Copperline
From: Brook
Date: 12 December 2026
Re: Routing coding-agent calls between a strong and a cheap model

**Recommendation: do not roll routing out yet.** Keep agents pinned to one model, and run this router in a pilot on paid endpoints until a held-out comparison against your current setup shows it saves money without losing tasks. My held-out runs cannot answer that: of 17 trials, none passed and 16 were stopped by free-tier limits before the agent did real work. They did show a gap that would hurt you in production: when a provider rate-limited us, the router retried the same model instead of moving to the other one, and the task failed every time.

**What I built.** A plugin for the Pi coding agent that picks the model for every call under a written policy. It starts each task on the cheap model unless the task looks hard, moves up when the session shows trouble (failed commands, failing tests, edits that go in circles), and only moves back down after clean turns. Before any switch it prices the cache it would lose; a cost-saving switch has to pay for itself within five calls. Work on payments, auth, ledger or migrations never runs on the cheap model, whatever the routing engine says. Every decision is logged with its reason, and one command turns routing off.

**What I know.** The plugin loads inside the benchmark harness on real tasks, routes, and its decisions reach the very next call (checked against a local stand-in for the provider). The rules hold in 27 unit tests. One task on the strong model alone took 48 calls and 2.8M input tokens (93% served from cache), which is what a real budget has to cover.

**What I don't know yet.** Whether it saves money at the same pass rate on real tasks. I ran A (strong only), B (cheap only) and Best (routed) on all five held-out tasks with free models. The free quota ran out during the first trial, and a second attempt on Gemini was overloaded. RESULTS.md has every number as it happened, with no pass in any configuration. A third engine using Laya, a small local decision model, works but picked the same middle tier for easy and hard tasks in a probe, so it is not the one I would ship.

**What an engineer sees and how to turn it off.** `/route` explains the last decisions in plain words, and every task ends with a receipt: model mix, cost, cache hit rate and an estimate, labelled as one, of staying on the strong model. `/route off` or `ROUTED_HARNESS=off` pins one model.

**What it would take to use at Copperline.** Your provider's real cache prices in the policy file, a check that cached tokens are reported the way the plugin reads them, and the floors set to your own sensitive paths. KNOWN_GAPS.md lists the rest.
