// One place for talking to the backend: the base URL, the write token, and errors.
//
//   request()  -->  fetch  -->  2xx: parsed JSON
//                          \->  other: throws ApiError(status, server message)
//
// Writes (anything but GET) carry the write token. With no token, or after a 401,
// request() asks the unlock dialog for one and retries once.

export const API_URL = import.meta.env.DEV ? 'http://localhost:8080/api' : window.location.origin + '/api'

const TOKEN_KEY = 'foosball_write_token'
export const UNLOCK_EVENT = 'foosball:unlock-needed'

export class ApiError extends Error {
  // details is optional extra data from the server, e.g. the matches a
  // correction would undo.
  constructor(status, message, details = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
  }
}

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (token) => localStorage.setItem(TOKEN_KEY, token)
export const clearToken = () => localStorage.removeItem(TOKEN_KEY)

// --- unlock handshake with <UnlockDialog> ---

let waiters = []

// Opens the unlock dialog and resolves once a token is saved. Calls made while
// the dialog is open share one prompt.
export function requestUnlock(reason = 'missing') {
  return new Promise((resolve, reject) => {
    waiters.push({ resolve, reject })
    if (waiters.length === 1) {
      window.dispatchEvent(new CustomEvent(UNLOCK_EVENT, { detail: { reason } }))
    }
  })
}

export function finishUnlock() {
  const pending = waiters
  waiters = []
  pending.forEach((w) => w.resolve())
}

export function cancelUnlock() {
  const pending = waiters
  waiters = []
  pending.forEach((w) => w.reject(new ApiError(401, 'Editing is locked. Enter the write token to make changes.')))
}

// Saves a token from a link like https://app/#unlock=<token> and removes it
// from the address bar. Returns true when a token was saved.
export function consumeUnlockLink(win = window) {
  const match = /^#unlock=(.+)$/.exec(win.location.hash)
  if (!match) return false
  setToken(decodeURIComponent(match[1]))
  win.history.replaceState(null, '', win.location.pathname + win.location.search)
  return true
}

// --- requests ---

async function send(path, { method, body, query }) {
  let url = `${API_URL}${path}`
  if (query) {
    const params = new URLSearchParams()
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') params.set(k, v)
    })
    const qs = params.toString()
    if (qs) url += `?${qs}`
  }

  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const token = getToken()
  if (method !== 'GET' && token) headers.Authorization = `Bearer ${token}`

  try {
    return await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.')
  }
}

async function parse(res) {
  let data = null
  try {
    data = await res.json()
  } catch {
    // no body, or not JSON
  }
  if (!res.ok) {
    throw new ApiError(res.status, data?.error || `Request failed (${res.status})`, data?.details ?? null)
  }
  return data
}

export async function request(path, { method = 'GET', body, query } = {}) {
  const isWrite = method !== 'GET'

  if (isWrite && !getToken()) {
    await requestUnlock('missing')
  }

  let res = await send(path, { method, body, query })

  if (isWrite && res.status === 401) {
    clearToken()
    await requestUnlock('rejected')
    res = await send(path, { method, body, query })
  }

  return parse(res)
}

export const get = (path, query) => request(path, { query })
export const post = (path, body) => request(path, { method: 'POST', body })
export const put = (path, body) => request(path, { method: 'PUT', body })
export const del = (path) => request(path, { method: 'DELETE' })

export const errorMessage = (err) => (err instanceof ApiError ? err.message : 'Something went wrong. Please try again.')
