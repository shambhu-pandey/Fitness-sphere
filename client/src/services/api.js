import axios from 'axios'

const api = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
    ...(import.meta.env.DEV
      ? {
          'X-Tenant-Slug': import.meta.env.VITE_TENANT_SLUG || 'bmw-gym',
        }
      : {}),
  },
})

export default api
