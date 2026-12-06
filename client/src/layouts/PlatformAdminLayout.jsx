import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Activity, Bell, Building2, ChartNoAxesCombined, CreditCard, FileText, Globe2, LayoutDashboard, LogOut, Mail, ShieldCheck, Sparkles, UserPlus, WalletCards } from 'lucide-react'
import api from '../services/api'
import NotificationBell from '../components/NotificationBell'
import '../styles/platform-control.css'
import '../styles/platform-control-extra.css'
import '../styles/platform-admin-premium.css'
import '../styles/admin-premium.css'

const links = [
  { label: 'Overview', to: '/platform-admin', icon: LayoutDashboard, end: true },
  { label: 'Analytics & reports', to: '/platform-admin/analytics', icon: ChartNoAxesCombined },
  { label: 'Gym Applications', to: '/platform-admin#applications', icon: Building2, applicationAnchor: true },
  { label: 'Add Gym Owner', to: '/platform-admin/add-gym-owner', icon: UserPlus },
  { label: 'All Gyms', to: '/platform-admin/gyms', icon: Building2 },
  { label: 'Gym Websites', to: '/platform-admin/websites', icon: Globe2 },
  { label: 'SaaS Plans', to: '/platform-admin/plans', icon: Sparkles },
  { label: 'Subscriptions', to: '/platform-admin/subscriptions', icon: CreditCard },
  { label: 'Platform payments', to: '/platform-admin/payments', icon: CreditCard },
  { label: 'Payment Accounts', to: '/platform-admin/payment-accounts', icon: WalletCards },
  { label: 'Domains', to: '/platform-admin/domains', icon: Globe2 },
  { label: 'Audit Logs', to: '/platform-admin/audit', icon: Activity },
  { label: 'Email delivery', to: '/platform-admin/communications', icon: Mail },
  { label: 'SaaS invoices', to: '/platform-admin/invoices', icon: FileText },
  { label: 'Notification settings', to: '/platform-admin/notification-preferences', icon: Bell },
]

export default function PlatformAdminLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const [admin, setAdmin] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => { document.title = 'Fitness Sphere Admin Portal' }, [])
  useEffect(() => {
    let alive = true
    api.get('/platform/auth/me').then(({ data }) => { if (alive) setAdmin(data.admin) })
      .catch((err) => { if (alive) { if (err.response?.status === 401) navigate('/platform-admin/login', { replace: true }); else setError(err.response?.data?.message || 'Unable to verify the Fitness Sphere administrator session.') } })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [navigate])
  const logout = async () => { try { await api.post('/platform/auth/logout') } finally { navigate('/platform-admin/login', { replace: true }) } }
  if (loading) return <div className="platform-control-state" role="status">Checking secure Fitness Sphere administrator session…</div>
  if (!admin) return <div className="platform-control-state" role="alert">{error || 'Fitness Sphere administrator authentication required.'}</div>
  return <div className="platform-control-shell">
    <aside className="platform-control-sidebar"><div className="platform-control-mark"><span><ShieldCheck size={18}/></span><div><b>Fitness <em>Sphere</em></b><small>ADMIN PORTAL</small></div></div><nav aria-label="Fitness Sphere administration">{links.map(({label,to,icon:Icon,applicationAnchor})=>{
      const pathname = to.split('#')[0]
      const active = applicationAnchor
        ? location.pathname === pathname && location.hash === '#applications'
        : (location.pathname === pathname && (pathname !== '/platform-admin' || location.hash !== '#applications')) || (pathname !== '/platform-admin' && location.pathname.startsWith(`${pathname}/`))
      return <Link key={label} to={to} aria-current={active ? 'page' : undefined} className={`platform-control-link ${active?'active':''}`}><Icon size={17}/><span>{label}</span></Link>
    })}</nav><div className="platform-control-sidebar-foot">Restricted access<br/><strong>{admin.email}</strong></div></aside>
    <div className="platform-control-main"><header className="platform-control-topbar"><div><span>FITNESS SPHERE / ADMIN PORTAL</span><strong>{admin.name}</strong></div><div className="platform-topbar-actions"><NotificationBell platform preferencesHref="/platform-admin/notification-preferences"/><button onClick={logout}><LogOut size={16}/> Sign out</button></div></header><Outlet context={{admin}}/></div>
  </div>
}
