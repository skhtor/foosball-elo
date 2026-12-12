import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  UNLOCK_EVENT,
  cancelUnlock,
  clearToken,
  consumeUnlockLink,
  finishUnlock,
  get,
  getToken,
  post,
  setToken,
} from './api'

function jsonResponse(status, body) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

let fetchMock

beforeEach(() => {
  localStorage.clear()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cancelUnlock() // release anything a test left waiting
  vi.unstubAllGlobals()
})

describe('reads', () => {
  it('do not need a token and send no Authorization header', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, [{ id: 1 }]))
    const data = await get('/leaderboard')
    expect(data).toEqual([{ id: 1 }])
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined()
  })

  it('build the query string and skip empty values', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, []))
    await get('/games', { limit: 50, player_id: '', before: undefined, before_id: 7 })
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/games\?limit=50&before_id=7$/)
  })
})

describe('writes', () => {
  it('send the saved token as a Bearer header', async () => {
    setToken('tok')
    fetchMock.mockResolvedValue(jsonResponse(201, { id: 3 }))
    await post('/games', { a: 1 })
    const init = fetchMock.mock.calls[0][1]
    expect(init.method).toBe('POST')
    expect(init.headers.Authorization).toBe('Bearer tok')
    expect(init.body).toBe('{"a":1}')
  })

  it('ask for the token first when there is none, then send it', async () => {
    const needed = vi.fn()
    window.addEventListener(UNLOCK_EVENT, needed)
    fetchMock.mockResolvedValue(jsonResponse(200, {}))

    const pending = post('/players', { name: 'Ann' })
    await Promise.resolve()
    expect(needed).toHaveBeenCalledTimes(1)
    expect(needed.mock.calls[0][0].detail.reason).toBe('missing')
    expect(fetchMock).not.toHaveBeenCalled()

    setToken('fresh')
    finishUnlock()
    await pending
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer fresh')
    window.removeEventListener(UNLOCK_EVENT, needed)
  })

  it('fail with a clear 401 when the user cancels the unlock', async () => {
    const pending = post('/players', { name: 'Ann' })
    await Promise.resolve()
    cancelUnlock()
    await expect(pending).rejects.toMatchObject({ name: 'ApiError', status: 401 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('drop a rejected token, ask again, and retry once', async () => {
    setToken('stale')
    const needed = vi.fn()
    window.addEventListener(UNLOCK_EVENT, needed)
    fetchMock
      .mockResolvedValueOnce(jsonResponse(401, { error: 'Write token required' }))
      .mockResolvedValueOnce(jsonResponse(201, { ok: true }))

    const pending = post('/games', {})
    await vi.waitFor(() => expect(needed).toHaveBeenCalled())
    expect(needed.mock.calls[0][0].detail.reason).toBe('rejected')
    expect(getToken()).toBeNull()

    setToken('good')
    finishUnlock()
    await expect(pending).resolves.toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer good')
    window.removeEventListener(UNLOCK_EVENT, needed)
  })

  it('share one prompt when several writes need the token at once', async () => {
    const needed = vi.fn()
    window.addEventListener(UNLOCK_EVENT, needed)
    fetchMock.mockResolvedValue(jsonResponse(200, {}))

    const a = post('/players', {})
    const b = post('/players', {})
    await Promise.resolve()
    expect(needed).toHaveBeenCalledTimes(1)

    setToken('t')
    finishUnlock()
    await Promise.all([a, b])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    window.removeEventListener(UNLOCK_EVENT, needed)
  })
})

describe('errors', () => {
  beforeEach(() => setToken('t'))

  it('carry the status and the server message', async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, { error: 'scores cannot be tied' }))
    await expect(post('/games', {})).rejects.toMatchObject({ status: 400, message: 'scores cannot be tied' })
  })

  it('fall back to a generic message when the body is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('<html>bad gateway</html>', { status: 502 }))
    const err = await get('/health').catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(502)
    expect(err.message).toBe('Request failed (502)')
  })

  it('turn a network failure into status 0', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(get('/health')).rejects.toMatchObject({ status: 0 })
  })
})

describe('consumeUnlockLink', () => {
  it('saves the token and clears the address bar', () => {
    const replaceState = vi.fn()
    const win = {
      location: { hash: '#unlock=abc%20123', pathname: '/games', search: '?x=1' },
      history: { replaceState },
    }
    expect(consumeUnlockLink(win)).toBe(true)
    expect(getToken()).toBe('abc 123')
    expect(replaceState).toHaveBeenCalledWith(null, '', '/games?x=1')
  })

  it('ignores other hashes', () => {
    clearToken()
    const win = { location: { hash: '#top', pathname: '/', search: '' }, history: { replaceState: vi.fn() } }
    expect(consumeUnlockLink(win)).toBe(false)
    expect(getToken()).toBeNull()
  })
})
