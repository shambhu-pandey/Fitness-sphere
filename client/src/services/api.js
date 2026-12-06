import axios from 'axios'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api/v1',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
})

api.interceptors.request.use((config) => {
  if (import.meta.env.DEV) {
    config.headers['X-Tenant-Slug'] = new URLSearchParams(window.location.search).get('tenant') || import.meta.env.VITE_TENANT_SLUG || 'bmw-gym'
  }
  return config
})

// React Strict Mode replays mount effects in development. Share an identical
// in-flight GET so one replay does not issue duplicate authenticated requests.
const pendingGets = new Map()
const axiosGet = api.get.bind(api)

api.get = (url, config = {}) => {
  // A shared request cannot safely honor independent cancellation signals.
  if (config.signal) return axiosGet(url, config)

  const key = JSON.stringify([
    url,
    config.params || null,
    config.headers || null,
    config.responseType || null,
  ])
  const pending = pendingGets.get(key)
  if (pending) return pending

  const request = axiosGet(url, config).finally(() => {
    if (pendingGets.get(key) === request) pendingGets.delete(key)
  })
  pendingGets.set(key, request)
  return request
}

export default api
