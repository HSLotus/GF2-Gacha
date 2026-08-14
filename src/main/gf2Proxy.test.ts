import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { extractGF2Authorization, filterExpectedSocketResets } from './gf2Proxy'

describe('GF2 token proxy', () => {
  it('captures only the target host list request', () => {
    expect(
      extractGF2Authorization('gf2-gacha-record.sunborngame.com', '/list?page=1', 'token-a')
    ).toBe('token-a')
    expect(extractGF2Authorization('example.com', '/list', 'token-b')).toBe('')
    expect(extractGF2Authorization('gf2-gacha-record.sunborngame.com', '/other', 'token-c')).toBe(
      ''
    )
    expect(extractGF2Authorization('gf2-gacha-record.sunborngame.com', '/list', ['token-d'])).toBe(
      'token-d'
    )
  })

  it('silences expected connection resets without hiding other socket errors', () => {
    const socket = new PassThrough()
    const listener = vi.fn()
    filterExpectedSocketResets(socket)
    socket.on('error', listener)
    socket.emit(
      'error',
      Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET', errno: -4077 })
    )
    const unexpected = Object.assign(new Error('socket failed'), { code: 'EPIPE' })
    socket.emit('error', unexpected)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(unexpected)
  })
})
