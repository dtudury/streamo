import { Signature } from './Signature.js'
import { verifySignature } from './Signer.js'

import { arraysEqual, chainHashOf } from './utils.js'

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
  }

  async write (incoming) {
    throw new Error('framing cut out for a blind rewrite: see framing.md')
  }
}
