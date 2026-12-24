import { Signature } from './Signature.js'
import { verifySignature } from './Signer.js'

import { arraysEqual, chainHashOf } from './utils.js'

function joined (head, tail) {
  const bytes = new Uint8Array(head.length + tail.length)
  bytes.set(head, 0)
  bytes.set(tail, head.length)
  return bytes
}

export class StreamoRecordSerializer {
  constructor (repo, publicKey) {
    this.repo = repo
    this.publicKey = publicKey
    /** @type {Promise<any>} */
    this._lock = Promise.resolve()
  }

  submit (batch) {
    const next = this._lock.then(() => this._tryApply(batch))
    this._lock = next.catch(() => {})
    return next
  }

  async _tryApply (batch) {
    const { chunks, sig } = batch
    const codec = this.repo.footerToCodec[sig.at(-1)]
    if (codec?.type !== 'SIGNATURE') {
      return { accepted: false, reason: 'malformed' }
    }
    let sigDecoded
    try {
      sigDecoded = this.repo.decode(sig)
    } catch {
      return { accepted: false, reason: 'malformed' }
    }
    if (!(sigDecoded instanceof Signature)) {
      return { accepted: false, reason: 'malformed' }
    }

    const newBytesLen = chunks.reduce((sum, c) => sum + c.length, 0)
    const newBytes = new Uint8Array(newBytesLen)
    let pos = 0
    for (const c of chunks) { newBytes.set(c, pos); pos += c.length }

    const expected = await chainHashOf(this.repo.committedChainHash, newBytes)
    if (!arraysEqual(sigDecoded.chainHash, expected)) {
      return { accepted: false, reason: 'chain-mismatch' }
    }
    const valid = await verifySignature(this.publicKey, sigDecoded.chainHash, sigDecoded.compactRawBytes)
    if (!valid) {
      return { accepted: false, reason: 'verification-failed' }
    }

    for (const c of chunks) {
      if (this.repo.addressOf(c) === undefined) this.repo.append(c)
    }
    if (this.repo.addressOf(sig) === undefined) this.repo.append(sig)
    return { accepted: true }
  }
}

export class ConnectionAccumulator {
  /** @param {any} serializer @param {(result: { accepted: boolean, reason?: string }) => void} [onBatchResult] */
  constructor (serializer, onBatchResult = () => {}) {
    this.serializer = serializer
    this.onBatchResult = onBatchResult
    this.repo = serializer.repo
    this.buf = new Uint8Array(0)
    this.bufOffset = 0
    this.chunks = []
    this.maxFrameSize = 64 * 1024 * 1024
  }

  async write (incoming) {
    const rest = this.buf.subarray(this.bufOffset)
    const bytes = rest.length ? joined(rest, incoming) : incoming
    this.buf = bytes
    this.bufOffset = 0
    while (bytes.length - this.bufOffset >= 4) {
      const length = new DataView(bytes.buffer, bytes.byteOffset + this.bufOffset, 4).getUint32(0, true)
      if (!length) throw new Error('malformed frame: zero-length chunk')
      if (length > this.maxFrameSize) throw new Error(`malformed frame: length ${length} exceeds ${this.maxFrameSize}`)
      if (bytes.length - this.bufOffset < 4 + length) break
      const chunk = bytes.subarray(this.bufOffset + 4, this.bufOffset + 4 + length)
      this.bufOffset += 4 + length
      if (this.repo.footerToCodec[chunk.at(-1)]?.type !== 'SIGNATURE') {
        this.chunks.push(chunk)
        continue
      }
      const chunks = this.chunks
      this.chunks = []
      if (this.repo.addressOf(chunk) !== undefined) continue
      this.onBatchResult(await this.serializer.submit({ chunks, sig: chunk }))
    }
  }
}
