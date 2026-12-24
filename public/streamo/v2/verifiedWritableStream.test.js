import { describe } from '../utils/testing.js'
import { Recaller } from '../utils/Recaller.js'
import { Signer } from '../Signer.js'
import { Hub } from './Hub.js'
import { StreamoRecord } from '../StreamoRecord.js'
import { makeVerifiedWritableStream } from './verifiedWritableStream.js'
import { bytesToHex } from '../utils.js'

async function signedFrames (files) {
  const signer = new Signer('user', 'pass', 1000)
  const keys = await signer.keysFor('home')
  const recaller = new Recaller('author')
  const hub = new Hub({ recaller })
  const draft = hub.checkout(bytesToHex(keys.publicKey), signer, 'home')
  const working = draft.checkout()
  working.set(files)
  draft.commit(working, 'seed')
  // Signing is scheduled, not immediate: commit appends the chunks now and the
  // SIG a tick later. Capturing before it lands hands the verifier a batch with
  // no signature, which it can neither accept nor reject.
  await recaller.when(() => draft.byteLength > 0 && draft.signedLength === draft.byteLength)

  const frames = []
  const trusted = new StreamoRecord({ recaller: new Recaller('capture') })
  const reader = draft.makeReadableStream({ fromOffset: 0 }).getReader()
  const writer = trusted.makeWritableStream().getWriter()
  while (trusted.byteLength < draft.byteLength) {
    const { value, done } = await reader.read()
    if (done) break
    frames.push(value)
    await writer.write(value)
  }
  writer.releaseLock()
  reader.cancel().catch(() => {})
  return { frames, publicKey: keys.publicKey, draft }
}

async function signedBatches (batches) {
  const signer = new Signer('user', 'pass', 1000)
  const keys = await signer.keysFor('home')
  const recaller = new Recaller('author')
  const hub = new Hub({ recaller })
  const draft = hub.checkout(bytesToHex(keys.publicKey), signer, 'home')
  const lengths = []
  for (const files of batches) {
    const working = draft.checkout()
    working.set(files)
    draft.commit(working, 'seed')
    await recaller.when(() => draft.byteLength > (lengths.at(-1) ?? 0) && draft.signedLength === draft.byteLength)
    lengths.push(draft.byteLength)
  }

  const reads = []
  const trusted = new StreamoRecord({ recaller: new Recaller('capture') })
  const reader = draft.makeReadableStream({ fromOffset: 0 }).getReader()
  const writer = trusted.makeWritableStream().getWriter()
  while (trusted.byteLength < draft.byteLength) {
    const { value, done } = await reader.read()
    if (done) break
    reads.push(value)
    await writer.write(value)
  }
  writer.releaseLock()
  reader.cancel().catch(() => {})

  const grouped = [[]]
  let codeLength = 0
  for (const frame of reads.flatMap(wireFrames)) {
    grouped.at(-1).push(frame)
    codeLength += frame.length - 4
    if (codeLength === lengths[grouped.length - 1]) grouped.push([])
  }
  grouped.pop()
  return { batches: grouped, lengths, publicKey: keys.publicKey }
}

// A read can hold several frames, each a 4-byte little-endian length and then that many bytes.
function wireFrames (bytes) {
  const frames = []
  for (let at = 0; at < bytes.length;) {
    const length = new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0, true)
    frames.push(bytes.subarray(at, at + 4 + length))
    at += 4 + length
  }
  return frames
}

// Inside the code, past the 4-byte length and before the last byte, which names its codec.
function flipAByteInside (frame) {
  frame[4 + Math.floor((frame.length - 5) / 2)] ^= 0xff
}

async function writeAll (stream, frames) {
  const writer = stream.getWriter()
  try {
    for (const frame of frames) await writer.write(frame)
    return null
  } catch (error) {
    return error
  }
}

function joined (parts) {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

function chunksOf (record) {
  return record._chunks.map(({ uint8Array }) => [...uint8Array])
}

describe(import.meta.url, ({ test }) => {
  test('a correctly signed batch is appended', async ({ assert }) => {
    const { frames, publicKey, draft } = await signedFrames({ 'hello.md': 'signed\n' })
    const record = new StreamoRecord({ recaller: new Recaller('good') })

    const error = await writeAll(makeVerifiedWritableStream(record, publicKey), frames)
    assert.equal(error, null)
    assert.equal(record.byteLength, draft.byteLength, 'the whole chain landed')
    assert.deepEqual(record.get(), { 'hello.md': 'signed\n' })
  })

  test('a batch signed by someone else is rejected and nothing lands', async ({ assert }) => {
    const { frames } = await signedFrames({ 'hello.md': 'signed\n' })
    const stranger = await new Signer('someone', 'else', 1000).keysFor('home')
    const record = new StreamoRecord({ recaller: new Recaller('wrong-key') })

    const error = await writeAll(makeVerifiedWritableStream(record, stranger.publicKey), frames)
    assert.ok(error, 'the write fails loudly')
    assert.ok(/verification-failed/.test(error.message), 'for the reason that matters')
    assert.equal(record.byteLength, 0, 'and the record is exactly as it was')
  })

  test('a tampered batch is rejected and nothing lands', async ({ assert }) => {
    const { frames, publicKey } = await signedFrames({ 'hello.md': 'signed\n' })
    const tampered = frames.map(frame => frame.slice())
    const target = tampered[0]
    target[Math.floor(target.length / 2)] ^= 0xff
    const record = new StreamoRecord({ recaller: new Recaller('tampered') })

    const error = await writeAll(makeVerifiedWritableStream(record, publicKey), tampered)
    assert.ok(error, 'flipping one byte is enough to fail')
    assert.ok(/chain-mismatch/.test(error.message), 'because the bytes no longer match what was signed')
    assert.equal(record.byteLength, 0, 'and nothing partial is left behind')
  })

  test('when a second batch fails, the first one stays', async ({ assert }) => {
    const { batches, lengths, publicKey } = await signedBatches([
      { 'hello.md': 'signed\n' },
      { 'hello.md': 'signed\n', 'later.md': 'signed later\n' }
    ])
    const second = batches[1].map(frame => frame.slice())
    flipAByteInside(second[0])
    const record = new StreamoRecord({ recaller: new Recaller('second') })

    const error = await writeAll(makeVerifiedWritableStream(record, publicKey), [...batches[0], ...second])
    assert.ok(error, 'the second batch fails loudly')
    assert.ok(/chain-mismatch/.test(error.message), 'because its bytes no longer match what was signed')
    assert.equal(record.byteLength, lengths[0], 'the first batch is still there, whole')
    assert.deepEqual(record.get(), { 'hello.md': 'signed\n' })
  })

  test('a batch the record already has is skipped without a word, for now', async ({ assert }) => {
    const { frames, publicKey, draft } = await signedFrames({ 'hello.md': 'signed\n' })
    const record = new StreamoRecord({ recaller: new Recaller('again') })
    assert.equal(await writeAll(makeVerifiedWritableStream(record, publicKey), frames), null)

    const error = await writeAll(makeVerifiedWritableStream(record, publicKey), frames)
    assert.equal(error, null, 'sending it again is not an error')
    assert.equal(record.byteLength, draft.byteLength, 'and nothing lands twice')
    assert.deepEqual(record.get(), { 'hello.md': 'signed\n' })
  })

  test('frames that arrive one write at a time all land', async ({ assert }) => {
    const { frames, publicKey, draft } = await signedFrames({ 'hello.md': 'signed\n' })
    const oneAtATime = frames.flatMap(wireFrames)
    const record = new StreamoRecord({ recaller: new Recaller('one-at-a-time') })

    const error = await writeAll(makeVerifiedWritableStream(record, publicKey), oneAtATime)
    assert.equal(error, null)
    assert.equal(record.byteLength, draft.byteLength, 'the whole chain landed')
  })

  test('a frame split across writes, even inside its length, still lands', async ({ assert }) => {
    const { frames, publicKey, draft } = await signedFrames({ 'hello.md': 'signed\n' })
    const pieces = frames.flatMap(wireFrames).flatMap(frame => [frame.subarray(0, 2), frame.subarray(2)])
    const record = new StreamoRecord({ recaller: new Recaller('split') })

    const error = await writeAll(makeVerifiedWritableStream(record, publicKey), pieces)
    assert.equal(error, null)
    assert.equal(record.byteLength, draft.byteLength, 'the whole chain landed')
  })

  test('a frame of zero bytes fails loudly', async ({ assert }) => {
    const { publicKey } = await new Signer('user', 'pass', 1000).keysFor('home')
    const record = new StreamoRecord({ recaller: new Recaller('zero') })

    const error = await writeAll(makeVerifiedWritableStream(record, publicKey), [new Uint8Array(4)])
    assert.ok(error, 'an empty frame is an error')
    assert.ok(/zero-length/.test(error.message), 'and it says so')
    assert.equal(record.byteLength, 0)
  })

  test('a frame longer than the limit fails loudly', async ({ assert }) => {
    const { publicKey } = await new Signer('user', 'pass', 1000).keysFor('home')
    const record = new StreamoRecord({ recaller: new Recaller('too-long') })
    const prefix = new Uint8Array(4)
    new DataView(prefix.buffer).setUint32(0, 64 * 1024 * 1024 + 1, true)

    const error = await writeAll(makeVerifiedWritableStream(record, publicKey), [prefix])
    assert.ok(error, 'a frame past the limit is an error, before its body arrives')
    assert.ok(/exceeds/.test(error.message), 'and it says so')
    assert.equal(record.byteLength, 0)
  })

  // Pinned to today, for the framing both doors share: the trusted one, a record's own
  // writable side, and the checked one, here. A rewrite of the framing, or a later choice
  // about copying, shows up as one of these changing on purpose.

  test('the same wire, cut at any byte, lands the same chunks through both doors', async ({ assert }) => {
    const { frames, publicKey, draft } = await signedFrames({ 'hello.md': 'signed\n' })
    const wire = joined(frames)
    const whole = new StreamoRecord({ recaller: new Recaller('whole') })
    assert.equal(await writeAll(whole.makeWritableStream(), [wire]), null)
    assert.equal(whole.byteLength, draft.byteLength, 'the whole wire is the whole chain')
    const expected = chunksOf(whole)

    for (let at = 0; at <= wire.length; at++) {
      const pieces = [wire.subarray(0, at), wire.subarray(at)]
      const trusted = new StreamoRecord({ recaller: new Recaller(`trusted-${at}`) })
      const checked = new StreamoRecord({ recaller: new Recaller(`checked-${at}`) })
      assert.equal(await writeAll(trusted.makeWritableStream(), pieces), null, `trusted, cut at ${at}`)
      assert.equal(await writeAll(makeVerifiedWritableStream(checked, publicKey), pieces), null, `checked, cut at ${at}`)
      assert.deepEqual(chunksOf(trusted), expected, `trusted, cut at ${at}`)
      assert.deepEqual(chunksOf(checked), expected, `checked, cut at ${at}`)
    }
  })

  test('the trusted door keeps copies, and the checked door keeps views into what it was given, for now', async ({ assert }) => {
    const { frames, publicKey } = await signedFrames({ 'hello.md': 'signed\n' })
    const trustedWire = joined(frames)
    const checkedWire = joined(frames)
    const trusted = new StreamoRecord({ recaller: new Recaller('copies') })
    const checked = new StreamoRecord({ recaller: new Recaller('views') })
    assert.equal(await writeAll(trusted.makeWritableStream(), [trustedWire]), null)
    assert.equal(await writeAll(makeVerifiedWritableStream(checked, publicKey), [checkedWire]), null)

    assert.ok(trusted._chunks.every(({ uint8Array }) => uint8Array.buffer !== trustedWire.buffer), 'the trusted door copied every chunk')
    assert.ok(checked._chunks.every(({ uint8Array }) => uint8Array.buffer === checkedWire.buffer), 'the checked door kept every chunk as a view into the bytes it was given')
  })

  test('two batches in one write both land, in order', async ({ assert }) => {
    const { batches, lengths, publicKey } = await signedBatches([
      { 'hello.md': 'signed\n' },
      { 'hello.md': 'signed\n', 'later.md': 'signed later\n' }
    ])
    const record = new StreamoRecord({ recaller: new Recaller('in-order') })

    const error = await writeAll(makeVerifiedWritableStream(record, publicKey), [joined(batches.flat())])
    assert.equal(error, null)
    assert.equal(record.byteLength, lengths[1], 'both batches landed')
    assert.deepEqual(record.get(), { 'hello.md': 'signed\n', 'later.md': 'signed later\n' })
  })
})
