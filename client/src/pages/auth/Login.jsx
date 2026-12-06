import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'

function Login() {
  const { login, user, loading } = useAuth()
  const navigate = useNavigate()

  const [form, setForm] = useState({ email: '', password: '' })
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  useEffect(() => { document.title = 'Gym Owner Portal | Fitness Sphere' }, [])

  if (!loading && user) {
    return <Navigate to="/admin" replace />
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setSubmitting(true)

    try {
      const response = await login(form)
      const role = response.user?.role

      if (role && role !== 'GYM_OWNER' && role !== 'GYM_STAFF') {
        setError('This login is for gym administrators only.')
        return
      }

      navigate('/admin', { replace: true })
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to login. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <div className="login-brand-mark" aria-hidden="true">FS</div>
          <div>
            <h1>Fitness<span>Sphere</span></h1>
            <p>GYM OWNER PORTAL</p>
          </div>
        </div>

        <div className="login-heading">
          <p className="dashboard-eyebrow">WELCOME BACK</p>
          <h2>Gym Owner Portal</h2>
          <p>Sign in to manage your gym operations.</p>
        </div>

        {error && <div className="login-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <label htmlFor="email">Email Address</label>
          <input
            id="email"
            type="email"
            placeholder="admin@example.com"
            autoComplete="username"
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
            required
          />

          <label htmlFor="password">Password</label>
          <div className="password-field">
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder="Enter your password"
              autoComplete="current-password"
              value={form.password}
              onChange={(event) => setForm({ ...form, password: event.target.value })}
              required
            />
            <button type="button" onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>

          <p className="login-recovery-link"><a href={`/forgot-password${new URLSearchParams(window.location.search).get('tenant') ? `?tenant=${encodeURIComponent(new URLSearchParams(window.location.search).get('tenant'))}` : ''}`}>Forgot Password?</a></p>

          <button className="login-submit" type="submit" disabled={submitting || loading}>
            {submitting ? 'Signing in...' : 'Sign In ?'}
          </button>
        </form>

        <div className="login-footer">
          Secure access to the Fitness Sphere Gym Owner Portal<br />
          One Platform. Every Gym.
        </div>
      </div>
    </div>
  )
}

export default Login
