import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { Bell, CalendarCheck2, CreditCard, Dumbbell, LayoutDashboard, LogOut, Menu, Megaphone, ShieldCheck, UserRound, Wallet, X } from 'lucide-react'
import useMemberAuth from '../hooks/useMemberAuth'
import '../styles/member-portal.css'

const links = [
  { to: '/member', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/member/membership', label: 'My membership', icon: ShieldCheck },
  { to: '/member/renew', label: 'Plans & requests', icon: CreditCard },
  { to: '/member/attendance', label: 'Attendance', icon: CalendarCheck2 },
  { to: '/member/payments', label: 'Payments', icon: Wallet },
  { to: '/member/announcements', label: 'Announcements', icon: Megaphone },
  { to: '/member/notifications', label: 'Notifications', icon: Bell },
  { to: '/member/profile', label: 'My profile', icon: UserRound },
]

export default function MemberLayout() {
  const { member, gym, logout } = useMemberAuth()
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const signOut = async () => { await logout(); navigate('/member/login', { replace: true }) }
  return <div className="member-shell">
    {open && <button className="member-sidebar-overlay" aria-label="Close navigation" onClick={() => setOpen(false)}/>}
    <aside className={`member-sidebar${open ? ' is-open' : ''}`}>
      <div className="member-brand member-sidebar-brand"><span className="member-brand-icon"><Dumbbell size={20}/></span><span><strong>{gym?.name || 'Fitness Sphere'}</strong><small>YOUR GYM ACCOUNT</small></span><button className="member-close-nav" aria-label="Close navigation" onClick={() => setOpen(false)}><X size={18}/></button></div>
      <div className="member-sidebar-account"><span className="member-avatar">{(member?.name || 'M').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span><span><strong>{member?.name || 'Member'}</strong><small>{member?.memberCode || 'Gym member'}</small></span></div>
      <nav className="member-navigation" aria-label="Member portal navigation">{links.map(({ to, label, icon: Icon, end }) => <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)} className={({ isActive }) => `member-nav-link${isActive ? ' active' : ''}`}><Icon size={17}/><span>{label}</span></NavLink>)}</nav>
      <button type="button" className="member-signout" onClick={signOut}><LogOut size={16}/> Sign out</button>
    </aside>
    <main className="member-main">
      <header className="member-topbar"><button className="member-menu-button" aria-label="Open navigation" onClick={() => setOpen(true)}><Menu size={20}/></button><div><span>{gym?.name || 'Fitness Sphere'}</span><b>/</b><strong>Member portal</strong></div><button className="member-topbar-profile" onClick={() => navigate('/member/profile')}><span className="member-avatar member-avatar-small">{(member?.name || 'M').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span><span>{member?.name || 'Member'}</span></button></header>
      <section className="member-content"><Outlet/></section>
      <footer className="member-footer">Fitness Sphere <span>•</span> Member account</footer>
    </main>
  </div>
}
