import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { KeyRound, ShieldCheck } from 'lucide-react'
import api from '../../services/api'

export default function AcceptInvitation() {
  useEffect(() => { document.title = 'Activate Gym Owner Portal | Fitness Sphere' }, [])
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const token = searchParams.get('token') || ''
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [invitation, setInvitation] = useState(null)
  useEffect(() => {
    if (!token) return
    api.post('/auth/invitations/inspect', { token }).then((response) => setInvitation(response.data.invitation)).catch((err) => setError(err.response?.data?.message || 'This invitation is invalid or expired.'))
  }, [token])

  const submit = async (event) => {
    event.preventDefault()
    if (password !== confirmation) return setError('The passwords do not match.')
    if (password.length < 10 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) return setError('Use at least 10 characters with uppercase, lowercase, and a number.')
    setBusy(true)
    setError('')
    try {
      const response = await api.post('/auth/invitations/accept', { token, password })
      navigate(`/login?tenant=${encodeURIComponent(response.data.gymSlug || '')}`, { replace: true, state: { invitationAccepted: true } })
    } catch (err) {
      setError(err.response?.data?.message || 'This invitation could not be accepted. Ask Fitness Sphere Admin for a new link.')
    } finally { setBusy(false) }
  }

  return <main className="invitation-page">
    <section className="invitation-card">
      <span className="invitation-icon"><ShieldCheck size={24} /></span>
      <p className="dashboard-eyebrow">FITNESS SPHERE INVITATION</p><h1>Activate Gym Owner Portal</h1>
      <p className="application-intro">Choose a strong password to activate your gym owner account. This invitation can only be used once.</p>
      {invitation && <p className="application-intro"><strong>{invitation.gymName}</strong><br />{invitation.ownerEmail}</p>}
      {error && <div className="dashboard-alert" role="alert">{error}</div>}
      {!token ? <div className="dashboard-alert" role="alert">Invitation token is missing. Open the complete invitation link or request a resend.</div> : <form className="invitation-form" onSubmit={submit}>
        <label>New password<input type="password" autoComplete="new-password" minLength={10} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <label>Confirm password<input type="password" autoComplete="new-password" minLength={10} maxLength={128} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
        <button className="application-submit" disabled={busy}><KeyRound size={16} /> {busy ? 'Activating account…' : 'Set password'}</button>
      </form>}
    </section>
  </main>
}
