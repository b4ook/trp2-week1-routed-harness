# Memo

To: VP of Engineering, Copperline
From: Brook
Date: 12 December 2026
Re: Routing coding-agent calls between a strong and a cheap model

**Draft: the recommendation waits on the held-out runs.**

**What I built.** A plugin for the Pi coding agent that picks the model for every call under a written policy. It starts each task on the cheap model unless the task looks hard, moves up when the session shows trouble (failed commands, failing tests, edits that go in circles), and only moves back down after clean turns. Before any switch it prices the cache it would lose; a cost-saving switch has to pay for itself within five calls. Work on payments, auth, ledger or migrations never runs on the cheap model, whatever the routing engine says. Every decision is logged with its reason, and one command turns routing off.

**What I know.** The plugin loads, routes, and its decisions reach the very next call (checked against a local stand-in for the provider). The rules hold in 25 unit tests.

**What I don't know yet.** Whether it saves money at the same pass rate on real tasks. That is what the A (strong only), B (cheap only) and Best (routed) runs on the held-out tasks will show. [Results and recommendation go here, from RESULTS.md.]

**What it would take to use at Copperline.** Your provider's real cache prices in the policy file, a check that cached tokens are reported the way the plugin reads them, and the floors set to your own sensitive paths. KNOWN_GAPS.md lists the rest.
