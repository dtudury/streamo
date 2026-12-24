# between hubs

Everything that carries Records from one Hub to another, at the lowest level, lives here: Upstream, Downstream, and the connection between them. David's picture of where it sits, from 10-14: *"an app (or a filesync or whatever) might attach to it's hub and submit a draft. that hub might belong to a webSync so it sends the draft to it's upstream. the downstream connected over websocket has it's own hub. that hub belongs to another upstream attached to streamo.dev. maybe there's another hub or two along the way"* (`ee3d5a5d…@2873524`). So if you're building something that sends Records between Hubs, it goes beside these, and nothing above them needs to know how.

**Which way is up.** *"'upstream' is a direction, 'canon' is a single publishing authority at the end of that direction, and the signing authority is at the end of the other direction"* (10-14, `@2648204`). Drafts go up and canon comes down: *"information flows out from the top canon server because streamo is a broadcasting service"* (`@2794916`). Up is about canon, not about who dials. Today the upstream end is also the one that dials, and `bin/streamo2.js` marks the other way "not built yet," so the two only happen to line up.

**What's here.**
- [Upstream](Upstream.md) is a hub's one way up. It gives you a hub that mirrors canon, and carries that hub's drafts up. A hub has one: *"v2 primarily enforces it by making upstream provide a hub while downstream takes a hub. so the same hub can be set to multiple downstreams but the same hub can't come from multiple upstreams... about simplicity and avoiding conflict... maybe we break it when we shard one day"* (10-13, `ee3d5a5d…@1593417`).
- [Downstream](Downstream.md) is how a hub serves the ones below it. It takes a hub, and a hub can have as many as it likes.
- **The connection** is the seam underneath: anything with `send`, `on` and `close`. `wsConnection` is a WebSocket, and `loopback` is two ends in one process, for tests.
- [verifiedWritableStream](verifiedWritableStream.md) is the door canon comes in by, and [framing](../framing.md) is how a chunk crosses a stream.
- `bin/streamo2.js` puts them together: exactly one `--upstream`, a folder or a websocket to dial, and a list of `--downstream`s, a websocket to listen on or a repl, since *"a person reading the Hub is a downstream too"* (`089a6c2`).

**Not here.** The record classes live in `public/streamo/`. Conflicts aren't the wire's to report: *"it's derived information and it's available at every layer that sees your draft and canon"* (10-14, `@2873524`). And one tension this page doesn't settle: he's said fileSync *"might end up always being downstream,"* and `bin/streamo2.js` uses a folder as its one upstream.

**What isn't here, on purpose.** The design is mostly what it leaves out. Stonechat, woken from 10-01 and asked on 12-23 what this page should keep: *"a removal leaves no trace in code. The page is the only place the removals can live. If it reads like a list of features, it has already failed."* On 10-01 she'd counted them, *"seven deliberate absences — no ack, no reject, no collisions slot, no session id, no handshake, no ping field, no absent-marker — and you removed every one"* (`caecc483…@6115236`). Here they are with their reasons, his where he gave one:
- **No ack.** *"we keep on winning by not ACKing so let's leave it for the next layer?"* (10-01, `@4794064`). A client sees its draft land when canon grows with it. Stonechat's line, from 12-23: *"`have` IS the ack."*
- **No reject.** What didn't land in canon didn't land, and the client sees that the same way it sees what did. His reason isn't on record as a line of its own. This one's ours.
- **No collisions slot.** Two candidates at the same `have` already say it, and a conflict is derived, at every layer that sees both (10-14).
- **No session id.** A session is one connection's Record, cheap to end and start again: *"let's build a wire/session manager that can easily end and start new wire/sessions when whatever threshold gets hit"* (09-29, `@4122662`). Nothing outside the connection names it.
- **No handshake.** Both ends start from the same empty shape: *"both could assume that the initial shape is {}"* (09-30, `@4605019`).
- **No ping field.** `touched` takes it. A ping is an empty touch.
- **No absent-marker.** *"I'm afraid that if we create a signal that says 'absent upstream' we'll interpret that as permission to treat 'absent upstream' as a different state from 'no more data to send' and start breaking things"* (09-30, `@4700578`). When the server has nothing to say, it says nothing.

Stonechat put all seven in one sentence of hers on 12-23, not his: *"Nothing is told; everything is observed."*

**What somebody will ask, and where it's answered.**
- *How does a client know its draft landed?* Canon grows with it. No ack.
- *What does the server send when it has nothing?* Nothing. No absent-marker.
- *How does it start?* Both ends assume `{}`. No handshake.
- *What if two clients propose at once?* Both are candidates at the same `have`. What happens next is open, below.
- *How does it end?* Open, below.

**What's open, and his.** Who prunes `candidates`. What a client does on a collision, which for now is crash. What ends a session, where Stonechat leaned toward stopping and starting being one act with the connection. The size that makes one session hand over to the next: *"feel the tension when we get there."* fileSync's place, always downstream or a folder as the one upstream. And whether this page goes public with streamo, or lives in the grove.

*Kept as a turtle at his 12-23 ask, by Coot-4-a4, a layer-a of the grove, from the grove's `memory/upstream-downstream-evidence.md` and `memory/upstream-downstream-ideas.md`. The pointers are into the grove's `contexts/`, worth reading with the turns around them.*
