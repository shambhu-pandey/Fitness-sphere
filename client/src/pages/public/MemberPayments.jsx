import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, RefreshCw, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import api from '../../services/api'
import {
  createMemberPaymentOrder,
  listMyPayments,
  verifyMemberPayment,
} from '../../services/paymentService'
import { PublicGymBrandMark, usePublicGym } from '../../layouts/PublicGymLayout'
import NotificationBell from '../../components/NotificationBell'

const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value || 0))
const date = (value) => value ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—'

const loadRazorpay = () => new Promise((resolve, reject) => {
  if (window.Razorpay) return resolve()
  const script = document.createElement('script')
  script.src = 'https://checkout.razorpay.com/v1/checkout.js'
  script.async = true
  script.onload = resolve
  script.onerror = () => reject(new Error('Unable to load Razorpay checkout.'))
  document.body.appendChild(script)
})
const downloadReceipt = async (id) => { const { data } = await api.get(`/payments/member/${id}/receipt`, { responseType: 'blob' }); const url = URL.createObjectURL(data); const link = document.createElement('a'); link.href = url; link.download = `member-receipt-${id}.pdf`; link.click(); URL.revokeObjectURL(url) }

function MemberPayments() {
  const { gym, settings } = usePublicGym()
  const [payments, setPayments] = useState([])
  const [plans, setPlans] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyPlan, setBusyPlan] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [paymentResponse, planResponse] = await Promise.all([
        listMyPayments({ limit: 20 }),
        api.get('/public/gym/plans'),
      ])
      setPayments(paymentResponse.data.payments || [])
      setPlans(planResponse.data.plans || [])
      setError('')
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to load your payment history.')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  const checkout = async (plan) => {
    setBusyPlan(plan.id); setError(''); setNotice('')
    try {
      const key = window.crypto?.randomUUID?.() || `member-${Date.now()}-${Math.random().toString(36).slice(2)}`
      const [{ data: checkoutData }] = await Promise.all([createMemberPaymentOrder({ planId: plan.id, purpose: 'new' }, key), loadRazorpay()])
      const checkoutWindow = new window.Razorpay({
        key: checkoutData.keyId,
        amount: checkoutData.order.amount,
        currency: checkoutData.order.currency,
        name: gym.name,
        description: `${plan.name} membership`,
        order_id: checkoutData.order.id,
        theme: { color: '#d9b65d' },
        handler: async (payment) => {
          try {
            await verifyMemberPayment(payment)
            setNotice('Payment verified. Your membership is now active.')
            await load()
          } catch (verificationError) {
            setError(verificationError.response?.data?.message || 'Payment received but verification is still pending.')
          } finally { setBusyPlan('') }
        },
        modal: { ondismiss: () => setBusyPlan('') },
      })
      checkoutWindow.on('payment.failed', (event) => { setError(event.error?.description || 'Payment failed. Please try again.'); setBusyPlan('') })
      checkoutWindow.open()
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Unable to start payment.')
      setBusyPlan('')
    }
  }

  return <main className="site-member-page"><div className="site-member-card site-member-payments-card">
    <div className="site-member-topline"><Link className="site-member-brand" to="/"><span><PublicGymBrandMark gymName={gym.name} logoUrl={settings.media?.logo?.url}/></span>{gym.name}</Link><NotificationBell /></div>
    <p className="site-eyebrow">MEMBER PAYMENTS</p><h1>Your payment history.</h1><p>Review membership transactions and securely pay for a published membership plan.</p>
    {error && <div className="site-form-alert" role="alert">{error}</div>}
    {notice && <div className="site-form-success" role="status"><CheckCircle2 size={17}/>{notice}</div>}
    <div className="site-member-payments-actions"><button type="button" className="site-button site-button-outline" onClick={load} disabled={loading}><RefreshCw size={15}/> Refresh</button><Link className="site-text-link" to="/">Back to website <ArrowRight size={15}/></Link></div>
    <section><div className="site-member-subheading"><h2>Published membership plans</h2><ShieldCheck size={17}/></div>{plans.length === 0 ? <p className="site-member-muted">No online plans are currently published. Ask the gym team for available options.</p> : <div className="site-member-plan-list">{plans.map((plan) => <article key={plan.id}><div><strong>{plan.name}</strong><span>{money(plan.price)} · {plan.durationValue} {plan.durationUnit}</span></div><button type="button" className="site-button site-button-primary" onClick={() => checkout(plan)} disabled={Boolean(busyPlan)}>{busyPlan === plan.id ? 'Opening…' : 'Pay securely'} <ArrowRight size={15}/></button></article>)}</div>}</section>
    <section><div className="site-member-subheading"><h2>Transactions</h2></div>{loading ? <p className="site-member-muted">Loading payment history…</p> : payments.length === 0 ? <p className="site-member-muted">No payment transactions yet.</p> : <div className="site-member-payment-list">{payments.map((payment) => <article key={payment.id}><div><strong>{payment.plan?.name || 'Membership payment'}</strong><span>{date(payment.paidAt || payment.createdAt)} · {payment.method || payment.provider}</span></div><div><strong>{money(payment.amount)}</strong><span className={`site-member-status status-${payment.status}`}>{payment.status === 'captured' ? 'Successful' : payment.status}</span>{['captured','partially_refunded','refunded'].includes(payment.status) && <button type="button" className="site-text-link" onClick={() => downloadReceipt(payment.id).catch(() => setError('Unable to download this receipt.'))}>Download receipt</button>}</div></article>)}</div>}</section>
  </div></main>
}

export default MemberPayments
