import { useEffect, useState } from 'react'
import { ArrowRight, CalendarDays, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { listMyMemberships } from '../../services/memberPortalService'

const date = (value) => value ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(value)) : '—'
const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value || 0))
export default function MyMembership() {
  const [memberships, setMemberships] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState('')
  useEffect(() => { listMyMemberships().then(({ data }) => setMemberships(data.memberships || [])).catch((e) => setError(e.response?.data?.message || 'Membership history is unavailable.')).finally(() => setLoading(false)) }, [])
  return <div className="member-page"><header className="member-page-heading"><div><p className="member-eyebrow">MEMBERSHIP</p><h1>My membership</h1><p>Review current and past membership details from your gym.</p></div><Link className="member-button member-button-primary" to="/member/renew">View plans <ArrowRight size={15}/></Link></header>
    {error && <div className="member-alert" role="alert">{error}</div>}
    <section className="member-panel"><div className="member-panel-heading"><div><span className="member-section-icon"><ShieldCheck size={18}/></span><h2>Membership history</h2></div></div>
      {loading ? <p className="member-empty">Loading membership history…</p> : error ? <p className="member-empty">Membership records are unavailable.</p> : !memberships.length ? <div className="member-empty-state"><ShieldCheck size={22}/><strong>No membership records yet</strong><p>When your gym activates a membership, its details will appear here.</p><Link to="/member/renew">Browse available plans <ArrowRight size={14}/></Link></div> : <div className="member-record-list">{memberships.map((membership) => <article className="member-membership-row" key={membership.id}><span className="member-record-icon"><CalendarDays size={18}/></span><div className="member-record-main"><strong>{membership.plan?.name || 'Membership'}</strong><span>{date(membership.startDate)} – {date(membership.endDate)}</span>{membership.plan?.benefits?.length > 0 && <small>{membership.plan.benefits.join(' · ')}</small>}</div><div className="member-record-meta"><b>{money(membership.price)}</b><span className={`member-status ${membership.status === 'active' ? 'good' : 'muted'}`}>{membership.status}</span></div></article>)}</div>}
    </section>
  </div>
}
