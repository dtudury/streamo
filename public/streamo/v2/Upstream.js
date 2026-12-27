import { Hub } from './Hub.js'
import { makeVerifiedWritableStream } from './verifiedWritableStream.js'
import { hexToBytes, bytesToHex } from '../utils.js'
import { Recaller } from '../utils/Recaller.js'
import { StreamoRecord } from '../StreamoRecord.js'
import { Opaque } from '../Opaque.js'
import { deepEncode } from './Downstream.js'
/*
{
  touched: <DATE>,                    // any write updates it; a ping is an empty touch

  records: {
    "02ab…f7": {
      name: "public",                 // label for you. display only, never derivation
      have: 1234,                     // CLIENT writes. fork point: canon[0] starts here
      canon:      [ <OPAQUE>, <OPAQUE> ],        // SERVER writes. positions implicit:
                                                 //   have + running sum of lengths
      candidates: [ { have: 1234, data: [<OPAQUE>] },      // CLIENT writes. same have = competing
                    { have: 1555, data: [<OPAQUE>] } ],    // successive have = pipelining
      ephemeral:  [ { have: 1234, data: [<OPAQUE>] } ]     // either side. never canon
    }
  }
}
*/
export class Upstream {
  constructor ({ recaller, connection }) {
    this.hub = new Hub({ recaller })
    let session = new StreamoRecord(new Recaller('upstream session'))
    session.recaller.watch('for outgoing session changes from the client', () => {
      console.log(' -- session.byteLength', session.byteLength)
    })
    connection.on('message', data => {
      if (typeof data === 'string') throw new Error('string data in Upstream message', { cause: data })
      console.log('message data', {data})
    })
    this.hub.recaller.watch('for client hub updates', () => {
      const keys = [...this.hub.keys()]
      if (!keys.length) return
      console.log({keys, byteLength: session.byteLength})
      const updatedSession = session.clone(session.byteLength)
      let sessionDeepRefs = {}
      if (updatedSession.byteLength) {
        sessionDeepRefs = updatedSession.decode(updatedSession.byteLength - 1, true)
      }
      console.log('before', {sessionDeepRefs})
      sessionDeepRefs.records ??= {}
      for (const key of keys) {
        const recordDeepRefs = (sessionDeepRefs.records[key] ??= {})
        const mirrorLength = this.hub.getMirror(key).byteLength ?? 0
        recordDeepRefs.have = updatedSession.encode(mirrorLength)
        /** @type {StreamoRecord} */
        const draft = this.hub.getDraft(key)
        if (draft && draft.byteLength > mirrorLength) {
          console.log('!!! deferred: dedupe with ContentMap and Addressifier changes')
          recordDeepRefs.candidates ??= []
          const recordVariable = updatedSession.encode({
            have: mirrorLength, 
            data: [
              new Opaque(draft.slice(mirrorLength))
            ]
          })
          if (!recordDeepRefs.candidates.includes(recordVariable)) {
            recordDeepRefs.candidates.push(recordVariable)
          }
        }
        // const ephemeralDeepRefs = (recordDeepRefs.ephemeral ??= [])
        // if (this.hub.getEphemeral(key))
      }
      console.log('after', {sessionDeepRefs})
      deepEncode(sessionDeepRefs, updatedSession)
      if (updatedSession.byteLength > session.byteLength) {
        sessionDeepRefs.touched = updatedSession.encode(new Date())
        updatedSession.encode(sessionDeepRefs, true)
        const update = updatedSession.slice(session.byteLength)
        const frame = new Uint8Array(4 + 4 + update.length)
        const prefix = new Uint32Array([session.byteLength, update.length])
        console.log({prefix})
        frame.set(new Uint8Array(prefix.buffer))
        frame.set(update, 4 + 4)
        connection.send(frame)
      }
    })
  }
}

const KEY_BYTES = 33
const LENGTH_PREFIX = 4

const chunkCount = record => (record.wireByteLength - record.byteLength) / LENGTH_PREFIX

function chunksAfter (record, afterAddress) {
  chunkCount(record)
  const fresh = []
  let address = record.byteLength - 1
  while (address > afterAddress) {
    const chunk = record.resolve(address)
    fresh.unshift({ address, chunk })
    address -= chunk.length
  }
  return fresh
}

function framed (key, chunks) {
  const size = chunks.reduce((total, { chunk }) => total + LENGTH_PREFIX + chunk.length, 0)
  const frame = new Uint8Array(KEY_BYTES + size)
  frame.set(hexToBytes(key), 0)
  const view = new DataView(frame.buffer)
  let at = KEY_BYTES
  for (const { chunk } of chunks) {
    view.setUint32(at, chunk.length, true)
    frame.set(chunk, at + LENGTH_PREFIX)
    at += LENGTH_PREFIX + chunk.length
  }
  return frame
}

export class SchUpstream {
  #connection
  #writers = new Map()
  #asked = new Set()
  #sentThrough = new Map()

  constructor ({ recaller, connection }) {
    if (!recaller) throw new TypeError('Upstream: recaller is required')
    if (!connection) throw new TypeError('Upstream: connection is required')
    this.hub = new Hub({ recaller })
    this.#connection = connection

    connection.on('message', data => this.#receive(data))

    recaller.watch('upstream:ask-for-what-the-hub-holds', () => {
      for (const key of this.hub.keys()) {
        if (this.#asked.has(key)) continue
        this.#asked.add(key)
        connection.send(JSON.stringify({ type: 'want', key }))
      }
    })

    recaller.watch('upstream:send-what-we-have-drafted', () => {
      for (const key of this.hub.keys()) {
        const draft = this.hub.getDraft(key)
        if (!draft) continue
        const sentThrough = this.#sentThrough.get(key) ?? this.hub.getMirror(key).byteLength - 1
        const fresh = chunksAfter(draft, sentThrough)
        if (!fresh.length) continue
        this.#sentThrough.set(key, fresh[fresh.length - 1].address)
        this.#connection.send(framed(key, fresh))
      }
    })
  }

  #receive (data) {
    if (typeof data === 'string') return
    const key = bytesToHex(data.subarray(0, KEY_BYTES))
    const chunk = data.subarray(KEY_BYTES)
    if (!chunk.length) return
    this.#writerFor(key).write(chunk).catch(error => {
      console.error(`Upstream: refused canon for ${key.slice(0, 8)}… — ${error.message}`)
      this.#writers.delete(key)
      this.#connection.close()
    })
  }

  #writerFor (key) {
    let writer = this.#writers.get(key)
    if (!writer) {
      writer = makeVerifiedWritableStream(this.hub.getMirror(key), hexToBytes(key)).getWriter()
      this.#writers.set(key, writer)
    }
    return writer
  }

  close () { this.#connection.close() }
}
