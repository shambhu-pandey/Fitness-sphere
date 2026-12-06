import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { Building2, ShieldCheck, Sparkles, Store, Wallet, Clock3, FileText, Ban, UserPlus, RefreshCw } from 'lucide-react'
import api from '../../services/api'

const currency = (value, code = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency: code, maximumFractionDigits: 0 }).format(value || 0)
const copyrightYear = new Date().getFullYear()

export default function PlatformAdminDashboard() {
  const { admin } = useOutletContext()
  const location = useLocation()
  const navigate = useNavigate()
  const [overview, setOverview] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [applications, setApplications] = useState([])
  const [reviewError, setReviewError] = useState('')
  const [applicationsError, setApplicationsError] = useState('')
  const [supportingError, setSupportingError] = useState('')
  const [invitationLinks, setInvitationLinks] = useState({})
  const [workingId, setWorkingId] = useState('')
  const [applicationMedia, setApplicationMedia] = useState({})
  const [paymentAccounts, setPaymentAccounts] = useState([])
  const [platformPayments, setPlatformPayments] = useState([])

  const loadDashboard = useCallback(async () => {
    const requests = [
      api.get('/platform/control-center/overview')
        .then(({ data }) => setOverview(data.overview))
        .catch((err) => setError(err.response?.data?.message || 'Unable to load platform overview.')),
      api.get('/platform/applications')
        .then(({ data }) => setApplications(data.applications || []))
        .catch((err) => setApplicationsError(err.response?.data?.message || 'Unable to load gym applications.')),
      api.get('/platform/control-center/payment-accounts?limit=8')
        .then(({ data }) => setPaymentAccounts(data.accounts || []))
        .catch((err) => setSupportingError(err.response?.data?.message || 'Unable to load payment account summary.')),
      api.get('/platform/control-center/platform-payments?limit=8')
        .then(({ data }) => setPlatformPayments(data.payments || []))
        .catch((err) => setSupportingError((current) => [current, err.response?.data?.message || 'Unable to load platform payment summary.'].filter(Boolean).join(' '))),
    ]
    await Promise.all(requests)
    setLoading(false)
  }, [])

  useEffect(() => { loadDashboard() }, [loadDashboard])
  const refreshDashboard = () => {
    setLoading(true)
    setError('')
    setApplicationsError('')
    setSupportingError('')
    loadDashboard()
  }

  useEffect(() => {
    if (location.hash !== '#applications') return
    if (loading) return
    requestAnimationFrame(() => document.getElementById('applications')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }, [location.hash, loading])

  const reviewApplication = async (application, status) => {
    setReviewError('')
    setWorkingId(application.id)
    try {
      const response = await api.patch(`/platform/applications/${application.id}`, { status })
      setApplications((items) => items.map((item) => item.id === application.id ? response.data.application : item))
    } catch (err) { setReviewError(err.response?.data?.message || 'Unable to update application.') }
    finally { setWorkingId('') }
  }

  const provisionApplication = async (application) => {
    setReviewError('')
    setWorkingId(application.id)
    try {
      const response = await api.post(`/platform/applications/${application.id}/provision`, {})
      setApplications((items) => items.map((item) => item.id === application.id ? response.data.application : item))
      if (response.data.invitationUrl) setInvitationLinks((items) => ({ ...items, [application.id]: response.data.invitationUrl }))
      if (response.data.deliveryError) setReviewError(response.data.deliveryError)
    } catch (err) { setReviewError(err.response?.data?.message || 'Unable to provision gym.') }
    finally { setWorkingId('') }
  }

  const resendInvitation = async (application) => {
    setReviewError('')
    setWorkingId(application.id)
    try {
      const response = await api.post(`/platform/applications/${application.id}/resend-invitation`)
      if (response.data.invitationUrl) setInvitationLinks((items) => ({ ...items, [application.id]: response.data.invitationUrl }))
      const invitationStatus = response.data.invitationDelivery === 'unconfigured' ? 'pending' : response.data.invitationDelivery
      setApplications((items) => items.map((item) => item.id === application.id ? { ...item, gym: { ...item.gym, invitations: [{ ...(item.gym?.invitations?.[0] || {}), status: invitationStatus }] } } : item))
      if (response.data.deliveryError) setReviewError(response.data.deliveryError)
    } catch (err) { setReviewError(err.response?.data?.message || 'Unable to resend invitation.') }
    finally { setWorkingId('') }
  }

  const loadApplicationMedia = async (application) => {
    setReviewError(''); setWorkingId(application.id)
    try { const response = await api.get(`/platform/applications/${application.id}/media`); setApplicationMedia(items => ({ ...items, [application.id]: response.data })) }
    catch (err) { setReviewError(err.response?.data?.message || 'Unable to load application images.') }
    finally { setWorkingId('') }
  }

  const metrics = [
    { label: 'Total gyms', value: overview?.totalGyms, icon: Building2, tone: 'gold', note: 'Registered on the platform' },
    { label: 'Active gyms', value: overview?.activeGyms, icon: Store, tone: 'green', note: 'Currently operating' },
    { label: 'Inactive gyms', value: overview?.inactiveGyms, icon: Ban, tone: 'violet', note: 'Cancelled accounts' },
    { label: 'Suspended gyms', value: overview?.suspendedGyms, icon: Ban, tone: 'orange', note: 'Restricted accounts' },
    { label: 'Applications pending', value: overview?.pendingApplications, icon: FileText, tone: 'blue', note: 'Submitted or changes requested' },
    { label: 'Under review', value: overview?.underReviewApplications, icon: FileText, tone: 'violet', note: 'Awaiting a decision' },
    { label: 'Active trials', value: overview?.trialingSubscriptions, icon: Clock3, tone: 'gold', note: 'Trial subscriptions' },
    { label: 'Paid subscriptions', value: overview?.activePaidSubscriptions, icon: Sparkles, tone: 'green', note: 'Currently active' },
    { label: 'Past due / expired', value: (overview?.pastDueSubscriptions || 0) + (overview?.expiredSubscriptions || 0), icon: Wallet, tone: 'orange', note: 'Past due or beyond grace' },
  ]

  return <main className="platform-admin-page">
    <div className="platform-admin-content">
      <section className="platform-admin-hero"><div><p className="dashboard-eyebrow">PLATFORM OVERVIEW</p><h1>Good to see you{admin?.name ? `, ${admin.name.split(' ')[0]}` : ''}.</h1><p>Monitor gyms and subscription health across Fitness Sphere.</p></div><div className="platform-hero-actions"><button className="pc-secondary" onClick={refreshDashboard} disabled={loading}><RefreshCw size={15} className={loading ? 'platform-refresh-spin' : ''}/> Refresh</button><button className="platform-add-owner-button" onClick={() => navigate('/platform-admin/add-gym-owner')}><UserPlus size={16} /> Add gym owner</button><div className="platform-hero-badge"><ShieldCheck size={23} /><span>Secure admin session</span></div></div></section>
      {error && <div className="dashboard-alert" role="alert">{error}</div>}
      <section className="platform-metric-grid" aria-label="Platform metrics">{metrics.map(({ label, value, icon: Icon, tone, note }) => <article className="platform-metric-card" key={label}><div className={`platform-metric-icon tone-${tone}`}><Icon size={19} /></div><span>{label}</span><strong>{loading ? '···' : (value ?? 0).toLocaleString('en-IN')}</strong><small>{note}</small></article>)}</section>
      <section className="platform-applications" id="applications"><div className="platform-section-heading"><div><p className="dashboard-eyebrow">ONBOARDING</p><h2>Gym applications</h2></div><a href="/apply">Open application form ↗</a></div>
        {reviewError && <div className="dashboard-alert" role="alert">{reviewError}</div>}
        {applicationsError && <div className="dashboard-alert" role="alert">{applicationsError}</div>}
        {loading ? <p role="status">Loading applications…</p> : applicationsError ? null : applications.length === 0 ? <p>No applications have been submitted yet.</p> : <div className="platform-application-list">{applications.map((application) => <article className="platform-application" key={application.id}>
          <div><strong>{application.gymName}</strong><span>{application.ownerName} · {application.ownerEmail}</span><span>{application.address?.city}, {application.address?.state} · {application.phone}</span></div>
          <span className={`application-status status-${application.status}`}>{application.status.replaceAll('_', ' ')}</span>
          <div className="application-actions">
            <button disabled={workingId === application.id} onClick={() => loadApplicationMedia(application)}>{workingId === application.id ? 'Working…' : 'View submitted images'}</button>
            {application.status === 'submitted' && <button disabled={workingId === application.id} onClick={() => reviewApplication(application, 'under_review')}>Start review</button>}
            {['submitted', 'under_review', 'changes_requested'].includes(application.status) && <><button disabled={workingId === application.id} onClick={() => reviewApplication(application, 'changes_requested')}>Request changes</button><button disabled={workingId === application.id} onClick={() => reviewApplication(application, 'approved')}>Approve</button><button disabled={workingId === application.id} onClick={() => reviewApplication(application, 'rejected')}>Reject</button></>}
            {application.status === 'approved' && application.provisioningStatus !== 'provisioned' && <button disabled={workingId === application.id} onClick={() => provisionApplication(application)}>{workingId === application.id ? 'Provisioning…' : application.provisioningStatus === 'failed' ? 'Retry provisioning' : 'Provision gym'}</button>}
            {application.gym?.users?.[0]?.status === 'inactive' && <button disabled={workingId === application.id} onClick={() => resendInvitation(application)}>Resend owner invitation</button>}
          </div>
          {applicationMedia[application.id] && <div className="d-flex flex-wrap gap-2 mt-2" aria-label="Application images">{applicationMedia[application.id].media.map((item,index)=><a key={`${item.kind}-${index}`} href={item.url} target="_blank" rel="noreferrer" title={item.kind}><img src={item.url} alt={`${application.gymName} ${item.kind}`} style={{width:112,height:84,objectFit:'cover',borderRadius:8}}/></a>)}</div>}
          {application.provisioningError && <p className="provisioning-error">Provisioning issue: {application.provisioningError}</p>}
          {application.gym && <details className="provisioning-details"><summary>View provisioning details</summary><dl>
            <dt>Provisioning</dt><dd>{application.provisioningStatus}</dd>
            <dt>Gym</dt><dd>{application.gym.gymName} · ID {application.gym.id} · slug {application.gym.slug}</dd>
            <dt>Owner</dt><dd>{application.gym.users?.[0]?.email || application.ownerEmail} · {application.gym.users?.[0]?.status || 'not created'}</dd>
            <dt>Invitation</dt><dd>{application.gym.invitations?.[0]?.status || 'not created'}{application.gym.invitations?.[0]?.expiresAt ? ` · expires ${new Date(application.gym.invitations[0].expiresAt).toLocaleString()}` : ''}</dd>
            <dt>SaaS plan</dt><dd>{application.gym.saasSubscription?.plan?.name || 'not assigned'}</dd>
            <dt>Trial</dt><dd>{application.gym.saasSubscription?.trialStartAt ? `${new Date(application.gym.saasSubscription.trialStartAt).toLocaleDateString()} – ${new Date(application.gym.saasSubscription.trialEndAt).toLocaleDateString()}` : 'not started'}</dd>
            <dt>Reserved subdomain</dt><dd>{application.gym.domains?.[0]?.hostname || 'not reserved'} · {application.gym.domains?.[0]?.status || '—'}</dd>
          </dl>{invitationLinks[application.id] && <div className="dev-invitation-link"><strong>Development invitation link (shown only in this admin session):</strong><a href={invitationLinks[application.id]}>{invitationLinks[application.id]}</a></div>}</details>}
        </article>)}</div>}
        <p className="application-footnote">A reserved hostname is an internal mapping; it does not mean DNS or SSL is active. Development invitation links are only returned to an authenticated platform administrator when SMTP is not configured.</p>
      </section>
      <section className="pc-overview-panels">
        <article className="pc-panel"><h2 className="pc-section-title">Trials expiring in 30 days</h2>{loading ? <p>Loading…</p> : !overview?.upcomingTrials?.length ? <p className="pc-muted">No upcoming trial expirations.</p> : <div className="pc-upcoming-list">{overview.upcomingTrials.map(item=><div className="pc-upcoming-item" key={item.id}><span>{item.gym.gymName}<small>{item.plan} · {item.gym.slug}</small></span><strong>{new Date(item.trialEndAt).toLocaleDateString()}</strong></div>)}</div>}</article>
        <article className="pc-panel"><h2 className="pc-section-title">Recent registrations</h2>{loading ? <p>Loading…</p> : !overview?.recentGyms?.length ? <p className="pc-muted">No gyms registered yet.</p> : <div className="pc-upcoming-list">{overview.recentGyms.slice(0,6).map(gym=><div className="pc-upcoming-item" key={gym.id}><span>{gym.gymName}<small>{gym.slug} · {gym.users?.[0]?.email||'No owner'}</small></span><strong>{new Date(gym.createdAt).toLocaleDateString()}</strong></div>)}</div>}</article>
        <article className="pc-panel"><h2 className="pc-section-title">Recent platform activity</h2>{loading ? <p>Loading…</p> : !overview?.recentActivities?.length ? <p className="pc-muted">Administrative actions will appear here.</p> : <div className="pc-upcoming-list">{overview.recentActivities.slice(0,7).map(log=><div className="pc-upcoming-item" key={log.id}><span>{log.action}<small>{log.platformAdmin?.name||'Administrator'} · {log.entityType}</small></span><strong>{new Date(log.createdAt).toLocaleString()}</strong></div>)}</div>}</article>
        <article className="pc-panel"><h2 className="pc-section-title">Monthly recurring revenue</h2><strong className="pc-mrr-value">{overview?.monthlyRecurringRevenue == null ? 'Not available' : currency(overview.monthlyRecurringRevenue)}</strong><p className="pc-muted">Uses active subscriptions with captured payments on paid platform invoices; gym member payments are excluded.</p></article>
        <article className="pc-panel"><h2 className="pc-section-title">Gym payment accounts</h2>{loading ? <p>Loading…</p> : !paymentAccounts.length ? <p className="pc-muted">No gym payment account requests yet.</p> : <div className="pc-upcoming-list">{paymentAccounts.slice(0,6).map(({ gym, account }) => <div className="pc-upcoming-item" key={gym.id}><span>{gym.gymName}<small>{gym.slug}</small></span><strong>{account.status.replaceAll('_', ' ')}</strong></div>)}</div>}<p className="pc-muted">Online member collection is enabled only for verified linked accounts.</p>{supportingError && <p className="pc-muted" role="status">{supportingError}</p>}</article>
        <article className="pc-panel"><h2 className="pc-section-title">Recent SaaS payments</h2>{loading ? <p>Loading…</p> : !platformPayments.length ? <p className="pc-muted">No subscription payments yet.</p> : <div className="pc-upcoming-list">{platformPayments.slice(0,6).map((payment) => <div className="pc-upcoming-item" key={payment.id}><span>{payment.gym?.gymName || 'Gym'}<small>{payment.invoice?.invoiceNumber || 'Invoice'}</small></span><strong>{currency(payment.amount, payment.currency || payment.invoice?.currency || 'INR')} · {payment.status}</strong></div>)}</div>}<p className="pc-muted">Platform subscription revenue is separate from gym-member payments.</p><button className="pc-secondary" onClick={() => navigate('/platform-admin/payments')}>View all platform payments</button>{supportingError && <p className="pc-muted" role="status">{supportingError}</p>}</article>
      </section>
      <footer className="platform-admin-footer"><span>© {copyrightYear} Fitness Sphere</span><span>One Platform. Every Gym.</span></footer>
    </div>
  </main>
}
