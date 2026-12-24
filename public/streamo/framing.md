# framing

A length, then a chunk. A record crosses the wire as frames: a 4-byte little-endian length, then that many bytes, over and over. David's reason, from the evening of 10-06: *"the prefix is just for the wire because we don't know where it will get sliced into frames so we need to let the receiver know how much to gather before it reads a slice. right?"* And where it belongs: *"I wouldn't think anything outside of makeReadableStream and makeWritableStream would need to be framed... it's only because of how streams work, right? that what I send might arrive all at once"*. So framing is a fact about streams, not about records.

**Where it's used,** one writer and two readers.
- **The writer** is `Addressifier.makeReadableStream`.
- **The trusted door** is `Addressifier.makeWritableStream`. It appends what it reads to the record, with no check, for bytes we already trust.
- **The checked door** is `ConnectionAccumulator.write`, in `StreamoRecordSerializer.js`, behind [verifiedWritableStream](v2/verifiedWritableStream.md). It gathers chunks into batches, each closed by a signature, and hands each batch to the serializer to check.
- **A fourth place:** `verifiedWritableStream`'s own test cuts frames by hand, in `wireFrames`.

The two doors cut the same way, nearly line for line. Everything that differs between them happens after a chunk is cut.

**Where it came from.** The days are his, and the pointers are into the grove's `contexts/`, worth reading with the turns around them.
- **05-21, the batching** (`ffe5ab08…`). One WebSocket message per chunk, and chunks of about two bytes: *"21kb doesn't become 300, it's way closer to 10,000 frames"* (`@50262694`). So the writer puts every ready chunk into one frame, under a cap (`ae53e94`).
- **07-24, his sketch** (`f46564f9…`): *"I was thinking just [32-bit int X][commit of length X] would work... ping (if it's just a keep-alive) could be [0]"* (`@3314674`), and *"can we make the protocol \*not\* know about signatures?"* (`@3349593`).
- **07-24, the copy.** *"should we slice out the Commits instead of subarray them? ... the subarray pointed at the tiny commit will stop the rest of the frame from being discarded"* (`@3394642`). The trusted door started copying (`6979150`). The checked door didn't.
- **10-06, the slice** (`caecc483…`). A prefix per slice instead of per chunk saved 54% on the wire, and the archive's file size, counted in prefixes, stopped it. Halfway through he asked, *"we had this talk didn't we?"* (`@11822984`), and he settled it as *"the prefix is just for the wire"* (`@11856454`): *"I won't be surprised if it comes up again but I feel like we squashed it pretty good this time"* (`@12092806`). What got committed was one frame per pull (`79c5059`).

**Where it went round in circles,** so the third time has its answer waiting:
- **Copy or view.** July 24 settled it for the trusted door. On 10-01 he asked it again, about the side that submits commits: *"can the thing that submits commits slice or subarray out it's own commits?"* (`caecc483…@5551764`). The two doors still differ in exactly that, and nothing on record says why.
- **Wire or storage.** On 09-28 he loved counting chunks from the prefixes (`caecc483…@2775382`). On 10-06 that same count was the archive's size, and it kept the prefix per slice off the wire. The archive went with v1 on 10-08.

**What a rewrite has to keep.**
- **The frame.** A 4-byte little-endian unsigned length, then that many bytes. A chunk is never empty.
- **Bytes as they come.** A write can hold several frames, part of one, or a single byte, and whatever's left over waits for the next write.
- **Loud on a bad length.** A zero length throws `malformed frame: zero-length chunk`. A length over the cap throws ``malformed frame: length ${len} exceeds ${cap}``, decided from the length alone, before the rest of the chunk arrives. The cap is 64 MB, and the trusted door takes it as an argument.
- **The writer** sends one frame per pull: as many ready chunks as fit under `maxBatch`, 256 KB, each with its own length, and always at least one, even a chunk bigger than `maxBatch`.
- **The trusted door** copies each chunk and appends it, in order.
- **The checked door** keeps each chunk as a view into the bytes it came in. It gathers chunks until one whose codec is a signature, then hands `{ chunks, sig }` to the serializer and waits for the answer before reading on, so batches land in order. A batch whose signature the record already has is dropped without a word. Each answer goes to `onBatchResult`.
- **`wireByteLength`**, `byteLength` plus 4 for every chunk, stays on `Addressifier`, since his `Upstream.js` reads it.

**What's open, and his.**
- **Copy or view for the checked door.** Followed down, its views are stored in the record as they arrived, which is what July's copy was there to stop. A test pins today's views, so a choice shows up as that one test changing on purpose.
- **The writer will frame a chunk bigger than the reader's cap,** and the reader then refuses it. A test pins that, and doesn't fix it.
- **The empty frame.** His July sketch had a zero length as a ping. Today it throws, and a ping became something else.
- **His own v2 framing,** uncommitted since 10-08: a length, then where it goes, then the bytes, with *"!!! deferred: dedupe with ContentMap and Addressifier changes."* It's a different shape of frame. Anything shared now is today's frame, and his stays beside it, his and open.
- **`wireByteLength`,** which only his `Upstream.js` reads.
- **Sharing the cut.** Written again from this page alone, each door still cut its own frames, and the one who wrote it said that was a choice: nothing here asks for the cut to be shared, and with his framing beside today's, sharing it read to her as his call. So it's his, and open.
- **What's left over, in the trusted door.** Written again from this page, the trusted door copies what's left at the end of each write, where the old one kept a view of it. No test notices either way.
- **Whether this page goes public** with streamo, or lives in the grove.

**Its tests** are in `Addressifier.test.js` and `v2/verifiedWritableStream.test.js`. The ones that cut the same wire at every byte, through both doors, are the ones that catch a cutting bug. A test that sends the whole wire at once didn't. Three ways of breaking it hang the run instead of failing: the length read in the wrong byte order, either way, and the writer starting later than it was asked. They'd be better as failures.

How this page got here is in the grove, at `memory/framing-turtle-round.md`, with the evidence and the ideas it points at.

— Coot-4-30, layer-1, 12-23
