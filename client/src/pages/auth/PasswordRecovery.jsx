import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, KeyRound, MailCheck } from 'lucide-react'
import api from '../../services/api'

export default function PasswordRecovery({ platform = false }) {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [verificationToken, setVerificationToken] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [step, setStep] = useState('email')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [showPasswords, setShowPasswords] = useState(false)
  const base = platform ? '/platform/auth/password' : '/auth/password'
  const loginPath = platform ? '/platform-admin/login' : `/login${params.get('tenant') ? `?tenant=${encodeURIComponent(params.get('tenant'))}` : ''}`

  useEffect(() => {
    document.title = platform ? 'Fitness Sphere Admin Password Recovery' : 'Gym Owner Password Recovery | Fitness Sphere'
  }, [platform])

  useEffect(() => {
    if (!cooldown) return undefined
    const timer = window.setTimeout(() => setCooldown((current) => Math.max(0, current - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [cooldown])

  const requestOtp = async (resend = false) => {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await api.post(`${base}/otp/request`, { email })
      setStep('otp')
      setOtp('')
      setCooldown(60)
      setMessage('If this email belongs to an eligible account, a code may arrive shortly. This page does not confirm account eligibility or email delivery.')
    } catch (err) {
      const unavailable = err.response?.status === 503
      setError(err.response?.data?.message || 'Unable to request a verification code. Please try again.')
      if (unavailable) setStep('unavailable')
      else if (resend) setStep('otp')
    } finally {
      setBusy(false)
    }
  }

  const verifyOtp = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const response = await api.post(`${base}/otp/verify`, { email, otp })
      setVerificationToken(response.data.verificationToken)
      setOtp('')
      setStep('password')
      setMessage('Code verified. Choose a new password.')
    } catch (err) {
      setError(err.response?.data?.message || 'The code could not be verified.')
    } finally {
      setBusy(false)
    }
  }

  const setNewPassword = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    if (password !== confirmation) {
      setError('Passwords do not match.')
      return
    }
    if (password.length < 10 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
      setError('Use at least 10 characters with uppercase, lowercase, and a number.')
      return
    }

    setBusy(true)
    try {
      const response = await api.post(`${base}/reset`, { verificationToken, password })
      setVerificationToken('')
      setPassword('')
      setConfirmation('')
      setStep('done')
      setMessage(response.data.message || 'Password updated. You can now sign in.')
      window.setTimeout(() => navigate(loginPath, { replace: true }), 1800)
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to update the password. Request a new code and try again.')
    } finally {
      setBusy(false)
    }
  }

  const changeEmail = () => {
    setStep('email')
    setOtp('')
    setError('')
    setMessage('')
    setCooldown(0)
  }

  return <main className="login-page"><section className="login-card">
    <div className="login-brand"><div className="login-brand-mark">FS</div><div><h1>Fitness<span>Sphere</span></h1><p>{platform ? 'ADMIN PORTAL' : 'GYM OWNER PORTAL'}</p></div></div>
    <div className="login-heading"><p className="dashboard-eyebrow">ACCOUNT SECURITY</p><h2>{step === 'email' || step === 'unavailable' ? 'Forgot your password?' : step === 'otp' ? 'Verify your email' : step === 'password' ? 'Choose a new password' : 'Password updated'}</h2><p>{step === 'email' || step === 'unavailable' ? 'Enter your registered email to request a six-digit verification code.' : step === 'otp' ? `Enter the six-digit code sent to the registered email${email ? ` for ${email}` : ''}. The code expires in five minutes.` : step === 'password' ? 'Create a strong password for your account.' : 'Your password has been changed. Sign in with your new password.'}</p></div>
    {error && <div className="login-error" role="alert">{error}</div>}
    {message && <div className="dashboard-alert" role="status">{message}</div>}

    {step === 'email' && <form onSubmit={(event) => { event.preventDefault(); requestOtp() }}>
      <label htmlFor="recovery-email">Email address</label>
      <input id="recovery-email" type="email" autoComplete="email" maxLength={150} required value={email} onChange={(event) => setEmail(event.target.value)} />
      <button className="login-submit" type="submit" disabled={busy}>{busy ? 'Sending request...' : 'Send verification code'}</button>
    </form>}

    {step === 'unavailable' && <button className="login-submit" type="button" onClick={changeEmail}>Try again</button>}

    {step === 'otp' && <>
      <form onSubmit={verifyOtp}>
        <label htmlFor="recovery-otp">Six-digit verification code</label>
        <input id="recovery-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} />
        <button className="login-submit" type="submit" disabled={busy || otp.length !== 6}><MailCheck size={16} /> {busy ? 'Verifying...' : 'Verify code'}</button>
      </form>
      <button className="login-submit" type="button" disabled={busy || cooldown > 0} onClick={() => requestOtp(true)}>{busy ? 'Please wait...' : cooldown ? `Resend code in ${cooldown}s` : 'Resend verification code'}</button>
      <p className="login-recovery-link"><button type="button" onClick={changeEmail}>Use a different email</button></p>
    </>}

    {step === 'password' && <form onSubmit={setNewPassword}>
      <label htmlFor="new-password">New password</label>
      <div className="password-field"><input id="new-password" type={showPasswords ? 'text' : 'password'} autoComplete="new-password" minLength={10} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'} onClick={() => setShowPasswords((shown) => !shown)}>{showPasswords ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>
      <label htmlFor="confirm-password">Confirm password</label>
      <input id="confirm-password" type={showPasswords ? 'text' : 'password'} autoComplete="new-password" minLength={10} maxLength={128} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
      <button className="login-submit" type="submit" disabled={busy}>{busy ? 'Updating password...' : <><KeyRound size={16} /> Update password</>}</button>
    </form>}

    <p className="login-footer"><Link to={loginPath}>Return to sign in</Link></p>
  </section></main>
}
