import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight, CalendarCheck, CalendarDays, CreditCard, Plus,
  UserRoundPlus, Users,
} from 'lucide-react'
import api from '../../services/api'
import { useAuth } from '../../context/AuthContext'

const currency = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value) || 0)

const actions = [
  { label: 'Add a member', detail: 'Create a new member profile', path: '/admin/add-member', icon: Plus, tone: 'gold' },
  { label: 'Manage plans', detail: 'Update your membership options', path: '/admin/membership-plans', icon: Users, tone: 'blue' },
  { label: 'Take attendance', detail: 'Record today’s check-ins', path: '/admin/attendance', icon: CalendarCheck, tone: 'green' },
  { label: 'Review payments', detail: 'See recent transactions', path: '/admin/payments', icon: CreditCard, tone: 'violet' },
]

function Dashboard() {
  const { user } = useAuth()
  const [members, setMembers] = useState([])
  const [totalMembers, setTotalMembers] = useState(null)
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [summaryError, setSummaryError] = useState('')

  useEffect(() => {
    let mounted = true
    const canViewReports = user?.role === 'GYM_OWNER' || user?.permissions?.includes('reports:view')
    Promise.allSettled([
      api.get('/members?page=1&limit=5'),
      canViewReports ? api.get('/reports/overview?period=month') : Promise.resolve(null),
    ]).then(([membersResult, reportResult]) => {
      if (!mounted) return
      if (membersResult.status === 'fulfilled') {
        const data = membersResult.value.data
        setMembers(data.members || [])
        setTotalMembers(data.total ?? data.count ?? 0)
      } else setError(membersResult.reason.response?.data?.message || 'Unable to load member information.')
      if (reportResult.status === 'fulfilled' && reportResult.value?.data?.summary) setSummary(reportResult.value.data.summary)
      else if (canViewReports && reportResult.status === 'rejected') setSummaryError('Dashboard metrics could not be loaded. Open Reports or try again later.')
    }).finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [user?.role, user?.permissions])

  const canViewReports = user?.role === 'GYM_OWNER' || user?.permissions?.includes('reports:view')
  const displayStats = [
    { label: 'Total members', value: totalMembers == null ? '—' : totalMembers.toLocaleString('en-IN'), detail: 'Registered in this gym', icon: Users },
    ...(canViewReports ? [
      { label: 'Active members', value: summary ? summary.activeMembers.toLocaleString('en-IN') : '—', detail: 'Currently active', icon: UserRoundPlus },
      { label: 'Revenue this month', value: summary ? currency(summary.capturedRevenue) : '—', detail: 'Captured member payments', icon: CreditCard },
      { label: "Today's check-ins", value: summary ? summary.attendanceToday.toLocaleString('en-IN') : '—', detail: summary ? `${summary.attendanceRateToday}% of eligible members` : 'Attendance summary', icon: CalendarCheck },
    ] : []),
  ]
  const initials = (name = '') => name.split(' ').filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase()

  return (
    <div className="dashboard-page">
      <section className="dashboard-hero">
        <div>
          <p className="dashboard-eyebrow">YOUR GYM, AT A GLANCE</p>
          <h1>Good to see you{user?.name ? `, ${user.name.split(' ')[0]}` : ''}.</h1>
          <p>Here’s what’s happening at your gym today.</p>
        </div>
        <div className="dashboard-date"><CalendarDays size={16} />{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
        <div className="dashboard-hero-mark" aria-hidden="true"><div className="hero-ring hero-ring-one" /><div className="hero-ring hero-ring-two" /><DumbbellGraphic /></div>
      </section>

      {error && <div className="dashboard-alert" role="alert">{error}</div>}
      {summaryError && <div className="dashboard-alert dashboard-alert-muted" role="status">{summaryError}</div>}

      <div className="stats-grid">
        {displayStats.map(({ label, value, detail, icon: Icon }, index) => <article className={`stat-card stat-card-${index}`} key={label}>
          <div className="stat-card-top"><span className="stat-label">{label}</span><span className="stat-icon"><Icon size={18} /></span></div>
          <h2>{loading ? '···' : value}</h2><p>{detail}</p>
        </article>)}
      </div>

      <div className="dashboard-content-grid">
        <section className="dashboard-panel members-panel">
          <div className="panel-heading"><div><p className="panel-kicker">PEOPLE</p><h3>Recent members</h3><p>Your latest member registrations</p></div><Link to="/admin/members" className="panel-link">View all <ArrowUpRight size={15} /></Link></div>
          {loading ? <div className="dashboard-empty">Loading your members…</div> : members.length === 0 ? <div className="dashboard-empty">No members registered yet.</div> : <div className="members-table-wrap"><table className="members-table"><thead><tr><th>MEMBER</th><th>MEMBER ID</th><th>STATUS</th></tr></thead><tbody>{members.map((member) => {
            const name = member.userId?.name || 'Unknown member'
            return <tr key={member._id}><td><div className="member-cell"><div className="member-avatar">{initials(name)}</div><div><strong>{name}</strong><span>{member.userId?.email || 'Email unavailable'}</span></div></div></td><td>{member.memberCode || '—'}</td><td><span className={`member-status ${member.status === 'active' ? 'status-active' : 'status-inactive'}`}>{member.status}</span></td></tr>
          })}</tbody></table></div>}
        </section>

        <section className="dashboard-panel quick-panel">
          <div className="panel-heading"><div><p className="panel-kicker">SHORTCUTS</p><h3>Quick actions</h3><p>Get to the things you do most</p></div></div>
          <div className="quick-actions">{actions.map(({ label, detail, path, icon: Icon, tone }) => <Link to={path} className="quick-action" key={label}><span className={`quick-action-icon quick-action-${tone}`}><Icon size={17} /></span><span><strong>{label}</strong><small>{detail}</small></span><ArrowUpRight className="quick-arrow" size={16} /></Link>)}</div>
        </section>
      </div>
      <div className="dashboard-bottom-note"><span className="note-indicator" /> Live member information from your gym workspace.</div>
    </div>
  )
}

function DumbbellGraphic() {
  return <div className="hero-dumbbell"><span /><i /><b /><i /><span /></div>
}

export default Dashboard
