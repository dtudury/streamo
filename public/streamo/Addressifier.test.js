import { describe } from './utils/testing.js'
import { Addressifier } from './Addressifier.js'

// Pinned to today: these say what the trusted door and its writer do now, so that a
// rewrite, or a later choice about the framing, shows up as a test changing on purpose.

function filled (length, value) {
  return new Uint8Array(length).fill(value)
}

function sourceOf (...chunks) {
  const source = new Addressifier()
  for (const chunk of chunks) source.append(chunk)
  return source
}

// Every read the readable side hands out, until there's nothing left to send.
async function readsOf (source, options) {
  source.close()
  const reads = []
  const reader = source.makeReadableStream(options).getReader()
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    reads.push(value)
  }
  return reads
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

function chunksOf (addressifier) {
  return addressifier._chunks.map(({ uint8Array }) => [...uint8Array])
}

async function writeAll (stream, pieces) {
  const writer = stream.getWriter()
  try {
    for (const piece of pieces) await writer.write(piece)
    return null
  } catch (error) {
    return error
  }
}

describe(import.meta.url, ({ test }) => {
  test('what one Addressifier writes, another reads back, chunk for chunk', async ({ assert }) => {
    const source = sourceOf(filled(1, 1), filled(3, 2), filled(300, 3))
    const wire = joined(await readsOf(source))
    const target = new Addressifier()

    assert.equal(await writeAll(target.makeWritableStream(), [wire]), null)
    assert.deepEqual(chunksOf(target), chunksOf(source))
  })

  test('the wire cut at any byte, in two writes, reads back the same chunks', async ({ assert }) => {
    const source = sourceOf(filled(1, 1), filled(3, 2), filled(5, 3))
    const wire = joined(await readsOf(source))

    for (let at = 0; at <= wire.length; at++) {
      const target = new Addressifier()
      const error = await writeAll(target.makeWritableStream(), [wire.subarray(0, at), wire.subarray(at)])
      assert.equal(error, null, `cut at ${at}`)
      assert.deepEqual(chunksOf(target), chunksOf(source), `cut at ${at}`)
    }
  })

  test('the wire one byte at a time reads back the same chunks', async ({ assert }) => {
    const source = sourceOf(filled(1, 1), filled(3, 2), filled(5, 3))
    const bytes = [...joined(await readsOf(source))].map(byte => new Uint8Array([byte]))
    const target = new Addressifier()

    assert.equal(await writeAll(target.makeWritableStream(), bytes), null)
    assert.deepEqual(chunksOf(target), chunksOf(source))
  })

  test('each chunk it reads is a copy, not a view into what was written, for now', async ({ assert }) => {
    const source = sourceOf(filled(3, 7), filled(3, 8))
    const wire = joined(await readsOf(source))
    const target = new Addressifier()
    assert.equal(await writeAll(target.makeWritableStream(), [wire]), null)

    assert.ok(target._chunks.every(({ uint8Array }) => uint8Array.buffer !== wire.buffer), 'none of them shares the written bytes')
    wire.fill(0)
    assert.deepEqual(chunksOf(target), chunksOf(source), 'so changing those bytes afterwards changes nothing it kept')
  })

  test('a frame of zero bytes fails loudly', async ({ assert }) => {
    const target = new Addressifier()

    const error = await writeAll(target.makeWritableStream(), [new Uint8Array(4)])
    assert.ok(error, 'an empty frame is an error')
    assert.ok(/zero-length/.test(error.message), 'and it says so')
    assert.equal(target.byteLength, 0)
  })

  test('a frame longer than the limit fails from its length alone, before its body arrives', async ({ assert }) => {
    const prefix = new Uint8Array(4)
    new DataView(prefix.buffer).setUint32(0, 9, true)
    const target = new Addressifier()

    const error = await writeAll(target.makeWritableStream(8), [prefix])
    assert.ok(error, 'nine bytes against a limit of eight is an error')
    assert.ok(/exceeds 8/.test(error.message), 'and it says so')
    assert.equal(target.byteLength, 0)
  })

  test('the writer frames a chunk the reader will refuse, for now', async ({ assert }) => {
    const wire = joined(await readsOf(sourceOf(filled(9, 1))))
    assert.equal(wire.length, 4 + 9, 'nothing on the writing side looks at the limit')

    const error = await writeAll(new Addressifier().makeWritableStream(8), [wire])
    assert.ok(/exceeds 8/.test(error?.message), 'and the reading side refuses it')
  })

  test('several chunks share one read, up to the batch size, and a bigger one goes alone', async ({ assert }) => {
    const reads = await readsOf(sourceOf(filled(3, 1), filled(3, 2), filled(3, 3), filled(20, 4)), { maxBatch: 14 })

    assert.deepEqual(reads.map(read => read.length), [14, 7, 24], 'two frames of seven, then one, then the big one by itself')
  })
})
