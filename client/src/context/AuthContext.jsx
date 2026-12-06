import { createContext, useContext, useEffect, useState } from 'react'
import api from '../services/api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  const refreshUser = async () => {
    try {
      const response = await api.get('/auth/me')
      const currentUser = response.data.user
      setUser(currentUser || null)
      return currentUser || null
    } catch {
      setUser(null)
      return null
    }
  }

  useEffect(() => {
    if (window.location.pathname.startsWith('/platform-admin') || window.location.pathname.startsWith('/member')) {
      setLoading(false)
      return undefined
    }
    refreshUser().finally(() => setLoading(false))
  }, [])

  const login = async (credentials) => {
    const response = await api.post('/auth/login', credentials)
    const loggedInUser = response.data.user

    if (loggedInUser) {
      setUser(loggedInUser)
    } else {
      await refreshUser()
    }

    return response.data
  }

  const logout = async () => {
    try {
      await api.post('/auth/logout')
    } finally {
      setUser(null)
    }
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)

  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider')
  }

  return context
}
