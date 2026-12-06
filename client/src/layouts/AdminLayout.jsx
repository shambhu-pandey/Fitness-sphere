import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
  BarChart3, CalendarCheck, CalendarDays, ClipboardList, CreditCard, ChartNoAxesCombined,
  Dumbbell, CircleHelp, LayoutDashboard, Menu, Settings, ClipboardCheck, Megaphone,
  LogOut, UserRoundPlus, Users, Wallet, X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import NotificationBell from '../components/NotificationBell'
import '../styles/admin-premium.css'

const navigation = [
  {
    title: 'WORKSPACE',
    items: [
      { label: 'Dashboard', path: '/admin', icon: LayoutDashboard, end: true },
      { label: 'Members', path: '/admin/members', icon: Users },
      { label: 'Membership plans', path: '/admin/membership-plans', icon: ClipboardList },
      { label: 'Subscriptions', path: '/admin/subscriptions', icon: CreditCard },
      { label: 'Memberships', path: '/admin/memberships', icon: CalendarDays },
      { label: 'Member requests', path: '/admin/member-requests', icon: ClipboardCheck },
    ],
  },
  {
    title: 'OPERATIONS',
    items: [
      { label: 'Attendance', path: '/admin/attendance', icon: CalendarCheck },
      { label: 'Payments', path: '/admin/payments', icon: Wallet },
      { label: 'Enquiries', path: '/admin/enquiries', icon: UserRoundPlus },
      { label: 'Reports', path: '/admin/reports', icon: BarChart3 },
      { label: 'Analytics', path: '/admin/analytics', icon: ChartNoAxesCombined },
    ],
  },
  { title: 'PREFERENCES', items: [{ label: 'Announcements', path: '/admin/announcements', icon: Megaphone }, { label: 'Settings', path: '/admin/settings', icon: Settings }] },
]

function AdminLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  useEffect(() => { document.title = 'Gym Owner Dashboard | Fitness Sphere' }, [])
  const name = user?.name || 'Gym administrator'
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
  const signOut = async () => {
    try { await logout() } finally { navigate('/login', { replace: true }) }
  }

  return (
    <div className="admin-layout">
      {sidebarOpen && <button className="sidebar-overlay" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <aside className={`admin-sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark"><Dumbbell size={22} strokeWidth={2.4} /></div>
          <div><h2>Fitness<span>Sphere</span></h2><p>GYM OWNER PORTAL</p></div>
          <button className="sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Close sidebar"><X size={19} /></button>
        </div>
        <div className="sidebar-gym-card">
          <div className="gym-avatar"><Dumbbell size={16} /></div>
          <div><strong>Your gym</strong><span>Management workspace</span></div>
          <span className="gym-status-dot" />
        </div>
        <nav className="sidebar-navigation" aria-label="Main navigation">
          {navigation.map((group) => {
            const items = group.items.filter((item) => {
              if (item.path === '/admin/subscriptions') return user?.role === 'GYM_OWNER'
              if (item.path === '/admin/settings') return user?.role === 'GYM_OWNER'
              if (item.path === '/admin/member-requests') return user?.role === 'GYM_OWNER' || user?.permissions?.includes('memberships:manage')
              if (item.path === '/admin/announcements') return user?.role === 'GYM_OWNER' || user?.permissions?.includes('settings:manage')
              return true
            })
            if (!items.length) return null
            return (
              <div className="nav-group" key={group.title}>
                <p className="nav-group-title">{group.title}</p>
                {items.map(({ icon: Icon, ...item }) => (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    end={item.end}
                    onClick={() => setSidebarOpen(false)}
                    className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
                  >
                    <span className="nav-icon"><Icon size={17} strokeWidth={1.9} /></span>
                    <span>{item.label}</span>
                    {item.end && <span className="nav-active-dot" />}
                  </NavLink>
                ))}
              </div>
            )
          })}
        </nav>
        <div className="sidebar-footer"><div className="sidebar-help-icon"><CircleHelp size={16} /></div><div><strong>Need help?</strong><span>Contact support</span></div></div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <div className="topbar-left">
            <button className="menu-toggle" onClick={() => setSidebarOpen(true)} aria-label="Open navigation"><Menu size={20} /></button>
            <div className="breadcrumb-text"><span>Fitness Sphere</span><span className="breadcrumb-divider">/</span><strong>Gym Owner Dashboard</strong></div>
          </div>
          <div className="topbar-right">
            <div className="topbar-date"><span className="online-indicator" />Secure workspace</div>
            <NotificationBell preferencesHref="/admin/notification-preferences" />
            <div className="admin-profile"><div className="profile-avatar">{initials || 'G'}</div><div className="profile-info"><strong>{name}</strong><span>{user?.role === 'GYM_OWNER' ? 'Gym owner' : 'Gym staff'}</span></div></div>
            <button className="admin-signout" type="button" onClick={signOut}><LogOut size={15} /> <span>Sign out</span></button>
          </div>
        </header>
        <section className="admin-content"><Outlet /></section>
        <footer className="admin-footer"><span>© {new Date().getFullYear()} Fitness Sphere</span><span>Powered by Fitness Sphere · One Platform. Every Gym.</span></footer>
      </main>
    </div>
  )
}

export default AdminLayout
