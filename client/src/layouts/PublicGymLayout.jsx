import { createContext, useContext, useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import api from '../services/api'
import { Dumbbell } from 'lucide-react'
import '../styles/public-gym.css'
import '../styles/public-gym-theme.css'
import '../styles/public-gym-premium.css'

const PublicGymContext = createContext(null)
export const usePublicGym = () => useContext(PublicGymContext)

export function PublicGymBrandMark({ gymName, logoUrl }) {
  const [failedLogoUrl, setFailedLogoUrl] = useState('')
  return logoUrl && failedLogoUrl !== logoUrl
    ? <img src={logoUrl} alt={`${gymName} logo`} onError={() => setFailedLogoUrl(logoUrl)} />
    : <Dumbbell size={18} aria-hidden="true" />
}

export default function PublicGymLayout() {
  const [site, setSite] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api.get('/public/gym/site')
      .then(({ data }) => { if (active) setSite(data) })
      .catch((err) => { if (active) setError(err.response?.status === 503 ? 'This gym website is temporarily unavailable. Please try again shortly.' : 'This gym website is not available at this address.') })
    return () => { active = false }
  }, [])
  useEffect(() => {
    const iconUrl = site?.settings?.media?.favicon?.url
    let link = document.querySelector('link[data-fitness-sphere-favicon="true"]')
    if (!iconUrl) { link?.remove(); return undefined }
    if (!link) {
      link = document.createElement('link')
      link.rel = 'icon'
      link.dataset.fitnessSphereFavicon = 'true'
      document.head.appendChild(link)
    }
    link.href = iconUrl
    return () => { link?.remove() }
  }, [site?.settings?.media?.favicon?.url])
  useEffect(() => {
    if (site?.gym?.name) document.title = `${site.gym.name} | Fitness Sphere`
    return undefined
  }, [site?.gym?.name])

  if (error) return <main className="gym-site-state"><p className="site-eyebrow">FITNESS SPHERE</p><h1>Website unavailable</h1><p>{error}</p><button type="button" onClick={() => window.location.reload()}>Try again</button></main>
  if (!site) return <main className="gym-site-state"><span className="gym-site-spinner"/><p>Preparing your gym website…</p></main>

  const { gym, settings, plans } = site
  const primary = /^#[\da-f]{6}$/i.test(settings.primaryColor || '') ? settings.primaryColor : '#d7b35a'
  const style = {
    '--site-primary': primary,
    '--site-brand': primary,
    '--site-gold': '#d9b65d',
    '--site-border': 'rgba(246, 240, 224, .13)',
    '--site-accent': settings.accentColor || '#e5c777',
    '--site-secondary': settings.secondaryColor || '#101214',
    '--site-surface': settings.themePreference === 'light' ? '#fffaf0' : '#181b1e',
    '--site-foreground': settings.themePreference === 'light' ? '#1b1d20' : '#f6f2e8',
  }
  return <PublicGymContext.Provider value={{ gym, settings, plans }}>
    <div className={`gym-site gym-site-template-${settings.template || 'classic'}`} style={style}><Outlet/></div>
  </PublicGymContext.Provider>
}
