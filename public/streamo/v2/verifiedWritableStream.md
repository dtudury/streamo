# verifiedWritableStream

The way into canon. Bytes that come from somewhere we don't trust get checked here, a batch at a time, before any of them land, and everything downstream of canon trusts what it's given. The split is David's, from 09-12: *"are you saying the upstream should do the vefification because they represent canon to the downstream?"* We'd been about to put it somewhere else, and his framing was better. Verify where bytes come into canon, and trust what flows down. Three places stand on that, and this is one of them.

**Where it came from.** The September conversation is `4bfd7f3d…`, and it's worth reading with the turns around each of these.
- 09-10, he asked where the new code handled bad signatures (`@4745593`). Nowhere: it appended whatever arrived.
- 09-12, he turned it around (`@4785570`), and two hours later named the shape himself (`@4808702`): *"does this.hub.getMirror(key).makeVerifiedWritableStream make sense? where the writer checks the signature of the chunk before either throwing or appending?"* The code forced two changes. Signatures cover batches, not chunks, so it waits for a batch's signature before deciding. And a record doesn't know its own key, so the key is handed in, which made it a function and not a method on the mirror. A quarter hour later: *"that's really cool!"* (`@5141615`).
- 09-28, he asked whether it should default to off, *"some sort of mistrustful flag?"* (`@8741529`). The answer was his own sentence: what it catches is our mistakes. Turned on at every place canon is written, it found two bugs that day (`9062a72`).

**What a rewrite has to keep.**
- **Its shape.** `makeVerifiedWritableStream(record, publicKey)` hands back a `WritableStream` of frames. His `Upstream.js` and `Downstream.js` call it that way, the committed ones and his uncommitted October ones.
- **Loud.** A batch that fails makes the write reject. It doesn't hand back a quiet no. *"returning null doesn't seem loud enough"* was about another file (10-06, `caecc483…@10189463`), and it's why this one throws.
- **Whole or nothing.** A rejected batch leaves the record exactly as it was.
- **Bytes as they come.** One write can hold several frames, or part of one, since a read from a draft's stream can hold several. The stream doesn't count on a write being a frame.
- **Any record with what the `.d.ts` lists.** A hub's mirror goes through it, not only a `StreamoRecord`.
- **It reads with the accumulator next door.** `ConnectionAccumulator`, in `StreamoRecordSerializer.js`, does the framing and the check. This piece adds the stream and the throw, and doesn't do its own reading. The framing is cut nearly the same in two other places, and this piece's own test cuts it a fourth time, in `wireFrames`, so it may want a turtle of its own one day.

**What's open, and his.**
- A batch the record already has is dropped without a word. A test pins that it is. Whether it should stay quiet is his: *"whatever the mirror says is right."*
- Whether the error should carry its reason as a field as well as in its message, so whoever catches it doesn't have to read text. Both sets of ideas got there separately. It's still loud, and it leaves the decision to the catcher, which fits his *"I want to enable conflict resolution decisions, not make them"* (10-13).
- The first rewrite from this page dropped the function's name from the error's message, since nothing here said to keep it. Whether it should come back is a small call for the walk-through, and it's the one thing the comparison found this page missing.
- Whether this file is one of the rough sketches or one of the precious ones (09-28).
- Whether this page goes public with streamo, or lives in the grove and points here.

**Its tests** are `verifiedWritableStream.test.js`. Each says which check it's for, so breaking a check should fail exactly its own test.

How this page got here is in the grove, at `memory/first-code-turtle-round.md`, with the evidence and the ideas it points at.

— Coot-4-29, layer-1, 12-23, the first code turtle
