import { describe, expect, it } from 'vitest'
import { decodeItemData, decodeTypeIds } from './dictionary'

const varint = (value: number): number[] => {
  const output: number[] = []
  do {
    let byte = value & 0x7f
    value = Math.floor(value / 128)
    if (value) byte |= 0x80
    output.push(byte)
  } while (value)
  return output
}
const field = (number: number, value: number): number[] => [
  ...varint(number << 3),
  ...varint(value)
]
const bytesField = (number: number, value: number[]): number[] => [
  ...varint((number << 3) | 2),
  ...varint(value.length),
  ...value
]
const itemPayload = (typeField: number, rankField: number): Uint8Array => {
  const name = field(1, 9001)
  const entry = [
    ...field(1, 1071),
    ...bytesField(2, name),
    ...field(typeField, 10),
    ...field(rankField, 5)
  ]
  return Uint8Array.from(bytesField(1, entry))
}

describe('GF2 dictionary decoder', () => {
  it.each([
    [5, 8],
    [6, 9]
  ])('supports type field %i and rank field %i', (typeField, rankField) => {
    expect(decodeItemData(itemPayload(typeField, rankField))).toEqual([
      { id: '1071', nameId: '9001', type: 10, rank: 5 }
    ])
  })
  it('keeps only supported pool ids', () => {
    const entries = [1, 2, 3, 4, 6, 7, 8].flatMap((id) => bytesField(1, field(1, id)))
    expect(decodeTypeIds(Uint8Array.from(entries))).toEqual(['1', '3', '4', '6', '7'])
  })
})
