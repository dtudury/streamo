/**
 * The way into canon. Frames go in, and each batch is checked against the
 * record's chain and against `publicKey` before any of it is appended. A batch
 * that fails makes the write reject, and none of it lands.
 */
export function makeVerifiedWritableStream (record: VerifiableRecord, publicKey: Uint8Array): WritableStream<Uint8Array>

/** What the stream needs of a record. A `StreamoRecord` has it, and so does a hub's mirror. */
export interface VerifiableRecord {
  footerToCodec: { [footer: number]: { type: string } | undefined }
  committedChainHash: Uint8Array
  decode (code: Uint8Array): unknown
  addressOf (code: Uint8Array): number | undefined
  append (code: Uint8Array): unknown
}
