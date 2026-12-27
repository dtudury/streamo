# Upstream

A hub's one way up. It gives you a hub that mirrors canon, and it carries that hub's drafts up a connection to whoever holds canon. David's design for what crosses, from 09-30: *"the client writes an object describing what it knows about a Record and the server edits the object to fill in what it doesn't know"* (`caecc483…@4605019`). The object is a session, a Record of its own over one connection, and each end keeps a copy. The package it lives in is [between hubs](between-hubs.md), with what the design leaves out and why, and the repl loop that shows it working.

**The session,** as Stonechat printed it on 10-01 and he kept it, word for word, at the top of his `Upstream.js`:
- `touched`, a date the client stamps. A ping is an empty touch.
- For each key: `name`, *"really just meant to be helpful to me"*; `have`, how much of canon the client has; `canon`, the bytes after `have` that the server's filled in, their positions implicit, `have` plus the running sum of lengths; `candidates`, the client's proposed bytes, where the same `have` is competing and successive `have`s are pipelining; and `ephemeral`, from either side, never canon.

His reasons for that shape: *"'have' is really a sync offset... should it just be an array of Opaques? the position is the sum of the previous opaque lengths plus the 'have' number? then we don't have to verify... if it's messed up then it doesn't sign"* (09-30, `@4631561`), and *"the data field could be 'canon' and only represent what's on the server... the candidates array could consolidate multiple downstream edits"* (10-01, `@4794064`).

**One writer per copy.** The client never appends to its own copy of the session. It writes into a clone, sends the clone's new bytes, and its own copy grows only from what the server sends back. Stonechat named it on 10-01: *"the client never appends to its own session copy. It only appends what arrives from the server... the session is a Record with the server as the top and the client as a mirror"* (`@6097102`). His code already does it.

**His sketch, and how far it got.** It's in his working tree on `fileSync2`, uncommitted since 10-08, and it's his. He renamed our September `Upstream` to `SchUpstream` and kept it below his.
- **Written:** what the client writes. When its hub changes, it clones the session once, and for each key it writes into that one clone `have` as the mirror's length and, if the draft is longer, a candidate `{ have, data: [new Opaque(draft.slice(mirrorLength))] }`. Then it deep-encodes the clone, stamps `touched` if the session grew, and sends the new bytes as one frame, the wire kind.
- **Stubbed:** what the client does with what comes back. The handler throws on a string and logs bytes, and that's all. In Q129 he said he *"hadn't even roughed in the other 2."* By the one-writer rule, what it would do is append what arrives to its own copy, so its mirror of canon follows. That's the design's, not his code's.
- **Where it stood,** all small. `deepEncode` reads `.address` off what `encode` returns, which is a number, so nested levels may not encode the way he meant. Nobody's run it to see. `session.clone(session.byteLength)` is always empty, since `clone` takes the address of the last byte, and `Hub.js` uses `byteLength - 1`. A candidate is checked with `includes` before it's pushed, and the deeper dedupe is deferred: *"!!! deferred: dedupe with ContentMap and Addressifier changes."* `ephemeral` is a commented-out line. With his three files in, the type check fails and some tests hang.

**The frame** has three versions, all his, and which one's right is his to say. Each is a wire frame, the bytes sent together, not one encoded value. His 10-01 words: *"the prefix is how long the append is and then the desired append point and then the append itself"* (`@4747047`). His `Upstream` sends the append point and then the length, as two 32-bit numbers in the machine's byte order. His commented-out reader in `Downstream` cuts by one 4-byte length. Today's committed frame is another shape again, in [framing](../framing.md).

**What a rewrite has to keep.**
- The client never appends to its own session.
- Nothing goes out when nothing grew.
- Each frame carries where it's meant to land, so the server can tell a current frame from a stale one.
- None of the seven absences comes back, and none of them gets a handler: no ack, no reject, no collisions slot, no session id, no handshake, no ping field beyond `touched`, no absent-marker.
- It's built polite first: *"build it without any error handling first? like it assumes that the ends are politely taking turns and that every Record starts from zero"* (09-29, `@4292318`).

**What's committed today is ours,** from September, and it's the shape his design deleted: a `want` per key, bookkeeping per key, a frame per key. His word for how that happens, from 09-15: *"I think you might be writing code when I think we're discussing and then mistaking your code for agreements? maybe it just feels that way?"* (`4bfd7f3d…@5678475`). Reading that file to learn the design is how the complexity he means crept in. Read this page, and his words behind it.

**What's open, and his.** The frame. What a client does on a collision, which for now is crash. Who prunes candidates. What ends a session. Which kind of chunk a candidate's `Opaque` is: his sketch wraps every new byte of the draft in one `Opaque`, so there it's a run of bytes for the wire, not one encoded value. That reading is ours, after his 12-26 *"I'll try to always mention what sort of chunk or frame we're considering,"* and which kind he means is his. And whether this page goes public with streamo, since it lives beside its code at his Christmas *"I think turtles living wherever they live is fine"* (`a100b5a9…@8329819`), and a push to streamo's GitHub waits for him.

*Kept as a turtle by Coot-4-a4 on 12-23, and brought up to date on 12-27 by coot-5-13-turtles: which kind each frame and chunk is, the `Opaque` question, and where the page lives.*

**Record:** the grove's `memory/upstream-downstream-round.md`, with `memory/upstream-downstream-evidence.md` and `memory/upstream-downstream-ideas.md`.
