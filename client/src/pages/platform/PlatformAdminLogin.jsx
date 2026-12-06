import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Dumbbell, ShieldCheck } from 'lucide-react'
import api from '../../services/api'

export default function PlatformAdminLogin() {
  useEffect(() => { document.title = 'Fitness Sphere Admin Portal' }, [])
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      await api.post('/platform/auth/login', { email, password })
      navigate('/platform-admin', { replace: true })
    } catch (err) {
      if (err.response?.status === 429) {
        setError('Too many sign-in attempts. Wait 15 minutes before trying again.')
      } else if (err.response) {
        const responseMessage = typeof err.response.data === 'string' ? err.response.data : err.response.data?.message
        setError(responseMessage || 'Unable to sign in to the Fitness Sphere Admin Portal.')
      } else {
        setError('The API server is unavailable. Check that the Fitness Sphere server is running on port 5000.')
      }
    } finally { setSubmitting(false) }
  }

  return <main className="platform-login-page">
    <section className="platform-login-card">
      <div className="platform-login-brand"><span><Dumbbell size={21} /></span><div><strong>Fitness <span>Sphere</span></strong><small>ADMIN PORTAL</small></div></div>
      <div className="platform-login-intro"><span className="platform-security-icon"><ShieldCheck size={18} /></span><p className="dashboard-eyebrow">RESTRICTED ACCESS</p><h1>Fitness Sphere Admin Portal</h1><p>Sign in with your Fitness Sphere administrator account to continue.</p></div>
      {error && <div className="dashboard-alert" role="alert">{error}</div>}
      <form onSubmit={submit}>
        <label htmlFor="platform-email">Email address</label>
        <input id="platform-email" type="email" autoComplete="username" required maxLength={150} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="admin@yourplatform.com" />
        <label htmlFor="platform-password">Password</label>
        <input id="platform-password" type="password" autoComplete="current-password" required maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" />
        <p className="login-recovery-link"><a href="/platform-admin/forgot-password">Forgot Password?</a></p>
        <button type="submit" disabled={submitting}>{submitting ? 'Signing in…' : <>Continue <ArrowRight size={16} /></>}</button>
      </form>
      <p className="platform-login-footnote"><ShieldCheck size={14} /> Gym Management &amp; Website Platform · One Platform. Every Gym.</p>
    </section>
  </main>
}
