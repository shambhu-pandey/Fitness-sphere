import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, Clock3, CreditCard, RefreshCw } from 'lucide-react'
import api from '../../services/api'
import { createMembershipRequest, listMemberPlans, listMembershipRequests, listMyMemberships } from '../../services/memberPortalService'

const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value || 0))
const date = (value) => value ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(value)) : '—'
const loadRazorpay = () => new Promise((resolve, reject) => { if (window.Razorpay) return resolve(); const script = document.createElement('script'); script.src = 'https://checkout.razorpay.com/v1/checkout.js'; script.async = true; script.onload = resolve; script.onerror = () => reject(new Error('Unable to load Razorpay checkout.')); document.body.appendChild(script) })
const statusText = { pending: 'Awaiting gym review', approved: 'Approved · payment due', rejected: 'Not approved', completed: 'Completed' }

export default function RenewMembership() {
  const [plans, setPlans] = useState([]); const [memberships, setMemberships] = useState([]); const [requests, setRequests] = useState([])
  const [type, setType] = useState(''); const [planId, setPlanId] = useState(''); const [membershipId, setMembershipId] = useState(''); const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [busy, setBusy] = useState(''); const [error, setError] = useState(''); const [notice, setNotice] = useState('')
  const load = useCallback(async () => { try { const [p, m, r] = await Promise.all([listMemberPlans(), listMyMemberships(), listMembershipRequests()]); const nextMemberships = m.data.memberships || []; setPlans(p.data.plans || []); setMemberships(nextMemberships); setRequests(r.data.requests || []); setType((current) => current || (nextMemberships.some((item) => item.status === 'active') ? 'renewal' : 'purchase')); setError('') } catch (e) { setError(e.response?.data?.message || 'Plans and requests are unavailable.') } finally { setLoading(false) } }, [])
  useEffect(() => { load() }, [load])
  const availableMemberships = memberships.filter((item) => item.status !== 'cancelled')
  const activeMemberships = memberships.filter((item) => item.status === 'active')
  const membershipChoices = type === 'upgrade' ? activeMemberships : availableMemberships
  const selectedMembership = membershipChoices.find((item) => item.id === membershipId) || membershipChoices[0]
  const selectedMembershipId = selectedMembership?.id || ''
  const submit = async (event) => {
    event.preventDefault(); setSaving(true); setError(''); setNotice('')
    try { await createMembershipRequest({ requestType: type, requestedPlanId: planId, ...(type !== 'purchase' ? { currentMembershipId: selectedMembershipId } : {}), message }); setNotice('Your request was sent to the gym for review.'); setMessage(''); setPlanId(''); await load() }
    catch (e) { setError(e.response?.data?.message || 'Could not submit the membership request.') }
    finally { setSaving(false) }
  }
  const checkout = async (request) => {
    setBusy(request.id); setError(''); setNotice('')
    try {
      const key = window.crypto?.randomUUID?.() || `member-${Date.now()}-${Math.random().toString(36).slice(2)}`
      const [{ data }] = await Promise.all([api.post(`/member-portal/requests/${request.id}/payment-order`, {}, { headers: { 'Idempotency-Key': key } }), loadRazorpay()])
      const popup = new window.Razorpay({ key: data.keyId, amount: data.order.amount, currency: data.order.currency, name: 'Fitness Sphere', description: `${request.requestedPlan?.name || 'Membership'} membership`, order_id: data.order.id, handler: async (payment) => { try { await api.post('/member-portal/payments/verify', payment); setNotice('Payment verification was submitted. Membership details will update after confirmation.'); await load() } catch (e) { setError(e.response?.data?.message || 'Payment verification is still pending.') } finally { setBusy('') } }, modal: { ondismiss: () => setBusy('') } })
      popup.on('payment.failed', (event) => { setError(event.error?.description || 'Payment failed. You can try again.'); setBusy('') }); popup.open()
    } catch (e) { setError(e.response?.data?.message || e.message || 'Could not start checkout.'); setBusy('') }
  }
  const activeForUpgrade = type === 'upgrade' ? selectedMembership : null
  const candidatePlans = type === 'upgrade' && activeForUpgrade ? plans.filter((plan) => Number(plan.price) > Number(activeForUpgrade.plan?.price ?? activeForUpgrade.price)) : plans
  return <div className="member-page"><header className="member-page-heading"><div><p className="member-eyebrow">MEMBERSHIP OPTIONS</p><h1>Plans & requests</h1><p>Send a request to your gym. Membership changes take effect after approval and verified payment.</p></div><button className="member-button member-button-quiet" type="button" onClick={load} disabled={loading}><RefreshCw size={15}/> Refresh</button></header>
    {error && <div className="member-alert" role="alert">{error}</div>}{notice && <div className="member-success" role="status"><CheckCircle2 size={17}/>{notice}</div>}
    <section className="member-panel"><div className="member-panel-heading"><div><p className="member-eyebrow">REQUEST A CHANGE</p><h2>Choose a plan</h2></div></div>
      {loading ? <p className="member-empty">Loading available plans…</p> : !plans.length ? <p className="member-empty">No public membership plans are available right now. Please contact your gym.</p> : <form className="member-request-form" onSubmit={submit}>
        <div className="member-request-fields"><label>Request type<select value={type} onChange={(e) => setType(e.target.value)}>{activeMemberships.length === 0 && <option value="purchase">New membership</option>}{availableMemberships.length > 0 && <option value="renewal">Renew a membership</option>}{activeMemberships.length > 0 && <option value="upgrade">Upgrade current membership</option>}</select></label>
          {type !== 'purchase' && <label>Membership<select value={selectedMembershipId} onChange={(e) => setMembershipId(e.target.value)} required>{membershipChoices.map((item) => <option key={item.id} value={item.id}>{item.plan?.name || 'Membership'} · ends {date(item.endDate)}</option>)}</select></label>}
          <label>Plan<select value={planId} onChange={(e) => setPlanId(e.target.value)} required><option value="">Select a plan</option>{candidatePlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {money(plan.price)}</option>)}</select></label>
        </div>
        {type === 'upgrade' && activeForUpgrade && <p className="member-form-hint">Upgrade choices are priced above your current plan.</p>}
        {!candidatePlans.length && <p className="member-empty">There are no higher-priced public plans available for this membership.</p>}
        <label className="member-full-field">Note for the gym (optional)<textarea rows="3" maxLength="1000" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Add any details the gym team should know."/></label>
        <button className="member-button member-button-primary" disabled={saving || !candidatePlans.length || !planId || (type !== 'purchase' && !selectedMembershipId)}>{saving ? 'Sending request…' : 'Request gym approval'} <ArrowRight size={15}/></button>
      </form>}
    </section>
    <section className="member-panel"><div className="member-panel-heading"><div><p className="member-eyebrow">REQUEST STATUS</p><h2>Your requests</h2></div></div>
      {loading ? <p className="member-empty">Loading requests…</p> : !requests.length ? <p className="member-empty">You have not submitted a membership request.</p> : <div className="member-record-list">{requests.map((request) => <article key={request.id}><span className="member-record-icon"><Clock3 size={18}/></span><div className="member-record-main"><strong>{request.requestedPlan?.name || 'Membership'} · {request.requestType}</strong><span>Requested {date(request.createdAt)}{request.reviewerNote ? ` · ${request.reviewerNote}` : ''}</span></div><div className="member-request-status"><span className={`member-status ${request.status === 'approved' ? 'good' : 'muted'}`}>{statusText[request.status] || request.status}</span>{request.status === 'approved' && <button className="member-button member-button-primary member-button-small" disabled={Boolean(busy)} onClick={() => checkout(request)}>{busy === request.id ? 'Opening…' : <><CreditCard size={14}/> Pay securely</>}</button>}</div></article>)}</div>}
    </section>
  </div>
}
