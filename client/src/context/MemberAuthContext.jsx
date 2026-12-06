import { useEffect, useState } from 'react'
import api from '../services/api'
import MemberAuthContext from './MemberAuthState'

export function MemberAuthProvider({ children }) {
  const [member, setMember] = useState(null)
  const [gym, setGym] = useState(null)
  const [loading, setLoading] = useState(() => window.location.pathname.startsWith('/member') && window.location.pathname !== '/member/login')

  const refreshMember = async () => {
    try {
      const { data } = await api.get('/member-portal/me')
      setMember(data.member || null)
      return data.member || null
    } catch {
      setMember(null)
      return null
    }
  }

  useEffect(() => {
    const inMemberPortal = window.location.pathname.startsWith('/member')
    const onLogin = window.location.pathname === '/member/login'
    if (!inMemberPortal) return undefined
    api.get('/member-auth/context').then(({ data }) => setGym(data.gym)).catch(() => setGym(null))
    if (onLogin) return undefined
    refreshMember().finally(() => setLoading(false))
  }, [])

  const login = async (credentials) => {
    const { data } = await api.post('/member-auth/login', credentials)
    setMember(data.member || null)
    return data
  }
  const logout = async () => {
    try { await api.post('/member-auth/logout') } finally { setMember(null) }
  }

  return <MemberAuthContext.Provider value={{ member, gym, loading, login, logout, refreshMember }}>{children}</MemberAuthContext.Provider>
}
