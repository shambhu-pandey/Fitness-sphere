import { Navigate, Outlet } from 'react-router-dom'
import useMemberAuth from '../hooks/useMemberAuth'

export default function MemberProtectedRoute() {
  const { member, loading } = useMemberAuth()
  if (loading) return <div className="member-loading" role="status">Checking your member account…</div>
  if (!member) return <Navigate to="/member/login" replace />
  return <Outlet />
}
