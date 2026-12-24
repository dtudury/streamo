import { ContentMap } from './ContentMap.js'

function joined (head, tail) {
  const bytes = new Uint8Array(head.length + tail.length)
  bytes.set(head, 0)
  bytes.set(tail, head.length)
  return bytes
}

export class Addressifier {
  _chunks = []
  #contentMap = new ContentMap()

  #resolveNext
  #nextChunk = new Promise(resolve => { this.#resolveNext = resolve })
  #closed = false

  get byteLength () {
    if (!this._chunks.length) return 0
    const last = this._chunks[this._chunks.length - 1]
    return last.offset + last.uint8Array.length
  }

  get wireByteLength () {
    return this.byteLength + 4 * this._chunks.length
  }

  resolve (address) {
    return this.#chunkAt(address).uint8Array
  }

  _index (code, address) {
    this.#contentMap.set(code, address)
  }

  addressOf (code) {
    return this.#contentMap.get(code)
  }

  append (code) {
    if (this.#closed) throw new Error('cannot append to a closed Addressifier')
    if (!code.length) throw new Error('chunk must not be empty')
    this._chunks.push({ uint8Array: code, offset: this.byteLength })
    const address = this.byteLength - 1
    const prev = this.#resolveNext
    this.#nextChunk = new Promise(resolve => { this.#resolveNext = resolve })
    prev(code)
    return address
  }

  close () {
    if (this.#closed) return
    this.#closed = true
    const prev = this.#resolveNext
    this.#nextChunk = new Promise(resolve => { this.#resolveNext = resolve })
    prev()
  }

  get isClosed () {
    return this.#closed
  }

  clone (address) {
    return this._applyClone(new Addressifier(), address)
  }

  _applyView (target) {
    if (typeof (/** @type {any} */ (target)).attachSigner === 'function') {
      throw new TypeError('_applyView: a view is a reader — two writers on one store is what checkout refuses')
    }
    target._chunks = this._chunks
    target.#contentMap = new ContentMap()
    return target
  }

  _applyClone (target, address) {
    const idx = this.#indexAt(address, false)
    target._chunks = this._chunks.slice(0, idx + 1)
    target.#contentMap = this.#contentMap.clone(address)
    return target
  }

  slice (start = 0, end = this.byteLength) {
    const parts = []
    for (const { uint8Array, offset } of this._chunks) {
      const chunkEnd = offset + uint8Array.length
      if (chunkEnd <= start || offset >= end) continue
      parts.push(uint8Array.slice(Math.max(0, start - offset), Math.min(uint8Array.length, end - offset)))
    }
    if (parts.length === 1) return parts[0]
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let pos = 0
    for (const p of parts) { out.set(p, pos); pos += p.length }
    return out
  }

  byteAt (byteIndex) {
    const chunk = this.#chunkAt(byteIndex, false)
    if (!chunk) return undefined
    return chunk.uint8Array[byteIndex - chunk.offset]
  }

  makeReadableStream ({ fromOffset = 0, maxBatch = 256 * 1024 } = {}) {
    let index = this._chunks.findIndex(({ offset }) => offset >= fromOffset)
    if (index === -1) index = this._chunks.length
    return new ReadableStream({
      pull: async controller => {
        while (index >= this._chunks.length) {
          if (this.#closed) return controller.close()
          await this.#nextChunk
        }
        const batch = []
        let size = 0
        while (index < this._chunks.length) {
          const { uint8Array } = this._chunks[index]
          if (batch.length && size + 4 + uint8Array.length > maxBatch) break
          batch.push(uint8Array)
          size += 4 + uint8Array.length
          index++
        }
        const frame = new Uint8Array(size)
        const view = new DataView(frame.buffer)
        let at = 0
        for (const chunk of batch) {
          view.setUint32(at, chunk.length, true)
          frame.set(chunk, at + 4)
          at += 4 + chunk.length
        }
        controller.enqueue(frame)
      }
    })
  }

  makeWritableStream (maxFrameSize = 64 * 1024 * 1024) {
    let leftover = new Uint8Array(0)
    return new WritableStream({
      write: incoming => {
        const bytes = leftover.length ? joined(leftover, incoming) : incoming
        let at = 0
        while (bytes.length - at >= 4) {
          const length = new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0, true)
          if (!length) throw new Error('malformed frame: zero-length chunk')
          if (length > maxFrameSize) throw new Error(`malformed frame: length ${length} exceeds ${maxFrameSize}`)
          if (bytes.length - at < 4 + length) break
          this.append(bytes.slice(at + 4, at + 4 + length))
          at += 4 + length
        }
        leftover = bytes.slice(at)
      }
    })
  }

  #indexAt (byteIndex, strict = true) {
    const chunks = this._chunks
    if (!chunks.length) return -1
    let lo = 0
    let hi = chunks.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      const { offset, uint8Array } = chunks[mid]
      const end = offset + uint8Array.length - 1
      if (strict) {
        if (byteIndex === end) return mid
        if (byteIndex < offset) hi = mid - 1
        else lo = mid + 1
      } else {
        if (byteIndex >= offset && byteIndex < offset + uint8Array.length) return mid
        if (byteIndex < offset) hi = mid - 1
        else lo = mid + 1
      }
    }
    return -1
  }

  #chunkAt (byteIndex, strict = true) {
    const idx = this.#indexAt(byteIndex, strict)
    return idx >= 0 ? this._chunks[idx] : undefined
  }
}
