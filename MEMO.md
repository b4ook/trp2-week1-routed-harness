# Memo

To: VP of Engineering, Copperline
From: Brook
Date: 12 December 2026
Re: Routing coding-agent calls between a strong and a cheap model

**Recommendation: do not roll routing out yet.** Keep agents pinned to one model, and run this router in a pilot on paid endpoints until a held-out comparison against your current setup shows it saves money without losing tasks. Today I have no held-out results, so I cannot claim savings, and the one real trial exposed a gap: when the cheap model's provider rate-limited us, the router retried instead of moving to the other model, and the task failed.

**What I built.** A plugin for the Pi coding agent that picks the model for every call under a written policy. It starts each task on the cheap model unless the task looks hard, moves up when the session shows trouble (failed commands, failing tests, edits that go in circles), and only moves back down after clean turns. Before any switch it prices the cache it would lose; a cost-saving switch has to pay for itself within five calls. Work on payments, auth, ledger or migrations never runs on the cheap model, whatever the routing engine says. Every decision is logged with its reason, and one command turns routing off.

**What I know.** The plugin loads, routes, and its decisions reach the very next call (checked against a local stand-in for the provider). The rules hold in 25 unit tests.

**What I don't know yet.** Whether it saves money at the same pass rate on real tasks. The A (strong only), B (cheap only) and Best (routed) runs on the held-out tasks were not run, because the held-out list was not in hand; RESULTS.md says so and holds no numbers. A third engine using Laya, a small local decision model, works but picked the same middle tier for easy and hard tasks in a probe, so it is not the one I would ship.

**What an engineer sees and how to turn it off.** `/route` explains the last decisions in plain words, and every task ends with a receipt: model mix, cost, cache hit rate and an estimate, labelled as one, of staying on the strong model. `/route off` or `ROUTED_HARNESS=off` pins one model.

**What it would take to use at Copperline.** Your provider's real cache prices in the policy file, a check that cached tokens are reported the way the plugin reads them, and the floors set to your own sensitive paths. KNOWN_GAPS.md lists the rest.
