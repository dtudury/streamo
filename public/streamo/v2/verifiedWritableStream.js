import { ConnectionAccumulator, StreamoRecordSerializer } from '../StreamoRecordSerializer.js'

export function makeVerifiedWritableStream (record, publicKey) {
  const accumulator = new ConnectionAccumulator(
    new StreamoRecordSerializer(record, publicKey),
    ({ accepted, reason }) => {
      if (!accepted) throw new Error(`rejected batch: ${reason}`)
    }
  )
  return new WritableStream({ write: bytes => accumulator.write(bytes) })
}
