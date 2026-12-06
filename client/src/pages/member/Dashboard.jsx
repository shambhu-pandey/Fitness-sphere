import { useEffect, useState } from 'react'
import { ArrowRight, CalendarCheck2, CreditCard, Megaphone, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import api from '../../services/api'
import useMemberAuth from '../../hooks/useMemberAuth'

const formatDate = (value) => value ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(value)) : '—'

export default function Dashboard() {
  const { member } = useMemberAuth()
  const [data, setData] = useState({ attendance: null, announcements: [] })
  useEffect(() => {
    Promise.allSettled([api.get('/member-portal/attendance', { params: { page: 1, limit: 5 } }), api.get('/member-portal/announcements')]).then(([attendance, announcements]) => setData({ attendance: attendance.status === 'fulfilled' ? attendance.value.data : null, announcements: announcements.status === 'fulfilled' ? announcements.value.data.announcements || [] : [] }))
  }, [])
  const active = member?.membership
  return <div className="member-page">
    <header className="member-page-heading"><div><p className="member-eyebrow">YOUR ACCOUNT</p><h1>Good to see you, {member?.name?.split(' ')[0] || 'member'}.</h1><p>Here’s the latest information available for your account.</p></div><Link className="member-button member-button-quiet" to="/member/profile">View profile <ArrowRight size={15}/></Link></header>
    <section className="member-hero-card"><span className="member-hero-icon"><ShieldCheck size={22}/></span><div><p className="member-card-kicker">CURRENT MEMBERSHIP</p>{active ? <><h2>{active.plan?.name || 'Membership'}</h2><p>{active.status} · Ends {formatDate(active.endDate)}</p></> : <><h2>No current membership</h2><p>Your membership information will appear here when available.</p></>}</div><Link to="/member/membership" className="member-inline-link">Details <ArrowRight size={15}/></Link></section>
    <div className="member-shortcut-grid">
      <Link className="member-shortcut-card" to="/member/attendance"><span><CalendarCheck2 size={19}/></span><strong>Attendance</strong><small>{data.attendance ? `${data.attendance.total} record${data.attendance.total === 1 ? '' : 's'} available` : 'History unavailable right now'}</small></Link>
      <Link className="member-shortcut-card" to="/member/payments"><span><CreditCard size={19}/></span><strong>Payments</strong><small>View transactions and receipts</small></Link>
      <Link className="member-shortcut-card" to="/member/announcements"><span><Megaphone size={19}/></span><strong>Gym updates</strong><small>{data.announcements.length ? `${data.announcements.length} recent announcement${data.announcements.length === 1 ? '' : 's'}` : 'Read gym announcements'}</small></Link>
    </div>
    <section className="member-panel"><div className="member-panel-heading"><div><p className="member-eyebrow">RECENT ACTIVITY</p><h2>Attendance</h2></div><Link className="member-inline-link" to="/member/attendance">View history <ArrowRight size={14}/></Link></div>
      {!data.attendance ? <p className="member-empty">Attendance history is unavailable right now.</p> : !data.attendance.attendance?.length ? <p className="member-empty">No attendance records are available yet.</p> : <div className="member-record-list">{data.attendance.attendance.map((row) => <article key={row.id}><strong>{formatDate(row.attendanceDate)}</strong><span>{new Intl.DateTimeFormat('en-IN', { timeStyle: 'short' }).format(new Date(row.checkInAt))}{row.checkOutAt ? ` – ${new Intl.DateTimeFormat('en-IN', { timeStyle: 'short' }).format(new Date(row.checkOutAt))}` : ''}</span><small>{row.status}</small></article>)}</div>}
    </section>
  </div>
}
