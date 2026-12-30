# Downstream

How a hub serves the ones below it. It takes the hub that holds canon, and for each connection it fills in what the client doesn't know. David, 10-01: *"I think it's easiest to think about it as the server's session object"* (`caecc483…@6101504`). A hub can have as many downstreams as it likes. The package is [between hubs](between-hubs.md), with the repl loop that shows it working, and the session the two ends share is told in [Upstream](Upstream.md).

**What the server does,** in his words. *"the upstream relay is canon. the downstream relay can propose commits"* (09-29, `@4272814`). *"the server edits the object to fill in what it doesn't know"* (09-30, `@4605019`). When a client's frame arrives: *"a frame who's position isn't the current can be appended to a fork, read, and then the additions to the list of candidates... and the resulting change to the shape of the session's state gets sent (not as a response, just because it changed)"* (10-01, `@5915846`), and a minute later, *"do we need to keep the forks? I meant we just read them"* (`@5951406`). And *"even if the client's update is targeted to the correct byte length we still need to apply it"* (`@6079468`).

**The append is the apply.** Stonechat, on 10-01: *"the server appends the client's update, and a watch notices the session changed and reacts by appending canon. The append is the apply"* (`@6115236`). Nothing answers the client. The server's copy changes, and what changed goes out because it changed. Whether a frame is current is the wire's question, not the store's: *"'is this frame current?' is a wire concept"* (`@6075074`).

**His sketch, and how far it got.** It's in his working tree, uncommitted, and it's his. He kept our September `Downstream` below his, renamed `Shdownstream`.
- **Started,** by copying Upstream's: its session is `new Recaller('upstream session')`, and its watch is named *'for outgoing session changes from the client'*, word for word. The watch is on the hub, and it clones the session and logs. By the design, what it would do is write canon after each client's `have` into the server's session, so the client's copy fills in.
- **A live handler** that only logs what arrives.
- **Sketched, and commented out:** reading what the client sends. `mapDeframed` buffers whatever arrives and cuts wire frames by a 4-byte length, and the handler clones the session at the frame's offset, appends, and decodes. That's his *"appended to a fork, read."* It isn't consistent yet: `mapDeframed` reads the first four bytes as the length, the handler reads the same four as the offset, and `mapDeframed` is defined with one parameter and called with two.

**What a rewrite has to keep.**
- Nothing goes back as an answer, only as a change.
- A frame that isn't current is read on a fork and isn't refused.
- None of the seven absences comes back, and none gets a handler.

**What's committed today is ours,** from September: a `want` starts a reader from offset 0 and sends the record's bytes behind its key a chunk at a time, the transfer kind of chunk, and a binary frame is a proposal, written through [verifiedWritableStream](verifiedWritableStream.md). It's the request and response his design deleted, so it isn't the design. Read this page instead, and his words behind it.

**What's open, and his.** Who prunes candidates. What the server does with a fork once it's read it. What ends a session. The frame. Whether proposals still reach canon only through verifiedWritableStream, the way ours do. Where this page lives is answered, beside its code, at his Christmas *"I think turtles living wherever they live is fine"* (`a100b5a9…@8329819`), and it's been public with streamo since 12-29, at his *"please push as we go."*

*Kept as a turtle by Coot-4-a4 on 12-23, and brought up to date on 12-27 by coot-5-13-turtles: which kind each frame and chunk is, and where the page lives.*

**Record:** the grove's `memory/upstream-downstream-round.md`, with `memory/upstream-downstream-evidence.md` and `memory/upstream-downstream-ideas.md`.
