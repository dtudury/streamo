import { makeVerifiedWritableStream } from './verifiedWritableStream.js'
import { hexToBytes, bytesToHex } from '../utils.js'
import { StreamoRecord } from '../StreamoRecord.js'
import { Recaller } from '../utils/Recaller.js'

export function deepEncode(deepRefs, streamo) {
  for (const key in deepRefs) {
    if (typeof deepRefs[key] !== 'number') {
      deepRefs[key] = deepEncode(deepRefs[key], streamo).address
    }
  }
  return streamo.encode(deepRefs, true)
}

// export const enframe = unframed => {
//   const framed = new Uint8Array(4 + unframed.byteLength)
//   const dataView = new DataView(framed.buffer)
//   dataView.setUint32(0)
// }

// export const mapDeframed = handler => {
//   let buf = new Uint8Array(0)
//   let bufOffset = 0
//   return data => {
//     if (typeof data === 'string') throw new Error('string data sent to deframer', { cause: data })
//     const leftoverLength = buf.length - bufOffset
//     if (leftoverLength === 0) buf = data
//     else {
//       const leftover = buf.subarray(bufOffset)
//       buf = new Uint8Array(leftoverLength + data.length)
//       buf.set(leftover)
//       buf.set(data, leftoverLength)
//     }
//     bufOffset = 0
//     const headerLength = 4
//     while (buf.length >= bufOffset + headerLength) {
//       const updateStart = bufOffset + headerLength
//       const dataView = new DataView(buf.buffer, buf.byteOffset + bufOffset, headerLength)
//       const updateLength = dataView.getUint32(0, true)
//       const update = buf.subarray(updateStart, updateStart + updateLength)
//       handler(update, dataView)
//       bufOffset += headerLength + updateLength
//     }
//   }
// }

export class Downstream {
  constructor ({ hub, connection }) {
    let session = new StreamoRecord(new Recaller('upstream session'))
    session.recaller.watch('for outgoing session changes from the client', () => {
      console.log(' -- session.byteLength', session.byteLength)
    })
    // connection.on('message', mapDeframed(4, (update, header) => {
    //   const offset = new DataView(header.buffer).getUint32(0, true)
    //   const incomingSession = session.clone(offset)
    //   incomingSession.append(update)
    //   const incomingSessionRefs = incomingSession.decode(incomingSession.byteLength - 1, true)
    //   console.log({incomingSessionRefs})
    // }))
    connection.on('message', update => {
      console.log({update})
    })
    hub.recaller.watch('for canon updates', () => {
      /** @type {StreamoRecord} */
      const updatedSession = session.clone(session.byteLength)
      console.log({updatedSession})
    })
  }
}

const KEY_BYTES = 33

export class Shdownstream {
  #hub
  #connection
  #serving = new Set()
  #proposals = new Map()

  constructor ({ hub, connection }) {
    if (!hub) throw new TypeError('Downstream: hub is required')
    if (!connection) throw new TypeError('Downstream: connection is required')
    this.#hub = hub
    this.#connection = connection

    connection.on('message', data => {
      if (typeof data === 'string') {
        const message = JSON.parse(data)
        if (message.type === 'want') this.#serve(message.key)
        return
      }
      this.#receiveProposal(data)
    })
  }

  #serve (key) {
    if (this.#serving.has(key)) return
    this.#serving.add(key)
    const keyBytes = hexToBytes(key)
    const reader = this.#hub.getMirror(key).makeReadableStream({ fromOffset: 0 }).getReader()
    ;(async () => {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        const frame = new Uint8Array(KEY_BYTES + value.length)
        frame.set(keyBytes, 0)
        frame.set(value, KEY_BYTES)
        try { this.#connection.send(frame) } catch { break }
      }
    })()
  }

  #receiveProposal (data) {
    const key = bytesToHex(data.subarray(0, KEY_BYTES))
    const payload = data.subarray(KEY_BYTES)
    if (!payload.length) return
    let writer = this.#proposals.get(key)
    if (!writer) {
      writer = makeVerifiedWritableStream(this.#hub.getMirror(key), hexToBytes(key)).getWriter()
      this.#proposals.set(key, writer)
    }
    writer.write(payload).catch(() => {
      this.#proposals.delete(key)
      this.#connection.close()
    })
  }

  close () { this.#connection.close() }
}
