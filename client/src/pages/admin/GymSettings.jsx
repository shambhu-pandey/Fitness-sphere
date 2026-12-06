import { useEffect, useState } from 'react'
import { ExternalLink, ShieldCheck } from 'lucide-react'
import api from '../../services/api'
import { useAuth } from '../../context/AuthContext'

export default function GymSettings() {
  const { user } = useAuth()
  const [website, setWebsite] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    api.get('/gyms/public-link').then(({ data }) => setWebsite(data)).catch((e) => setError(e.response?.data?.message || 'Unable to load your public website status.'))
  }, [])
  return <main className="dashboard-page">
    <header className="dashboard-heading"><div><p className="dashboard-eyebrow">PREFERENCES</p><h1>Settings</h1><p className="dashboard-subtitle">Your Gym Owner Portal account and public website access.</p></div></header>
    {error && <div className="dashboard-alert" role="alert">{error}</div>}
    <section className="dashboard-panel p-4 mb-3"><p className="dashboard-eyebrow">ACCOUNT</p><h2 className="h5">{user?.name || 'Gym account'}</h2><p className="mb-1">{user?.email}</p><p className="dashboard-subtitle mb-0"><ShieldCheck size={15}/> Secure gym owner account</p></section>
    <section className="dashboard-panel p-4"><p className="dashboard-eyebrow">PUBLIC WEBSITE</p><h2 className="h5">Website managed by Fitness Sphere</h2>{website?.publicUrl ? <><p>Your public website is available at <strong>{website.domain.hostname}</strong>.</p><a className="members-add-button text-decoration-none" href={website.publicUrl} target="_blank" rel="noreferrer"><ExternalLink size={15}/> View Public Website</a></> : <><p>{website?.message || 'Loading public website status…'}</p>{website?.domain && <p className="dashboard-subtitle">Reserved domain: {website.domain.hostname} · {website.domain.status.replaceAll('_', ' ')}</p>}</>}<p className="dashboard-subtitle mt-3 mb-0">Website content, branding, media, and publishing are handled by the Fitness Sphere Admin team. Contact support to request a change.</p></section>
  </main>
}
