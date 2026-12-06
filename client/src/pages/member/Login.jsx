import { useEffect, useState } from 'react'
import { Dumbbell, LockKeyhole, Mail } from 'lucide-react'
import { Navigate, useNavigate } from 'react-router-dom'
import api from '../../services/api'
import useMemberAuth from '../../hooks/useMemberAuth'

export default function MemberLogin() {
  const { member, login } = useMemberAuth()
  const navigate = useNavigate()
  const [gym, setGym] = useState(null)
  const [form, setForm] = useState({ email: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { api.get('/member-auth/context').then(({ data }) => setGym(data.gym)).catch(() => setGym(null)) }, [])
  if (member) return <Navigate to="/member" replace />
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('')
    try { await login(form); navigate('/member', { replace: true }) }
    catch (requestError) { setError(requestError.response?.data?.message || 'Sign in could not be completed.') }
    finally { setBusy(false) }
  }
  return <main className="member-login-page">
    <section className="member-login-card">
      <div className="member-brand"><span className="member-brand-icon"><Dumbbell size={21}/></span><span><strong>{gym?.name || 'Fitness Sphere'}</strong><small>MEMBER PORTAL</small></span></div>
      <p className="member-eyebrow">WELCOME BACK</p><h1>Sign in to your account</h1><p className="member-subtitle">View your membership, attendance and payment history.</p>
      {error && <div className="member-alert" role="alert">{error}</div>}
      <form onSubmit={submit} className="member-form">
        <label>Email address<span className="member-input-icon"><Mail size={16}/><input type="email" autoComplete="username" required maxLength={254} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })}/></span></label>
        <label>Password<span className="member-input-icon"><LockKeyhole size={16}/><input type="password" autoComplete="current-password" required value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })}/></span></label>
        <button className="member-button member-button-primary" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in securely'}</button>
      </form>
      <p className="member-login-help">Your gym creates member accounts. Contact the gym team if you need access.</p>
    </section>
  </main>
}
