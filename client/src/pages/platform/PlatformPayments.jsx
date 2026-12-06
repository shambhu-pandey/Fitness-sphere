import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import api from '../../services/api'

const STATUSES = ['all', 'created', 'captured', 'failed', 'refunded']
const money = (value, currency = 'INR') => new Intl.NumberFormat('en-IN', {
  style: 'currency', currency, maximumFractionDigits: 2,
}).format(Number(value) || 0)
const messageOf = (error) => error.response?.data?.message || 'Unable to load platform payments.'

export default function PlatformPayments() {
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [payments, setPayments] = useState([])
  const [summary, setSummary] = useState({ capturedByCurrency: [] })
  const [pagination, setPagination] = useState({ pages: 1, total: 0 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/platform/control-center/platform-payments', {
        params: { status, page, limit: 25 },
      })
      setPayments(data.payments || [])
      setSummary(data.summary || { capturedByCurrency: [] })
      setPagination({ pages: data.pages || 1, total: data.total || 0 })
    } catch (requestError) {
      setError(messageOf(requestError))
    } finally {
      setLoading(false)
    }
  }, [page, status])

  useEffect(() => { load() }, [load])
  const refresh = () => { setLoading(true); setError(''); load() }

  return <main className="pc-page">
    <header className="pc-heading">
      <div><p className="pc-kicker">FITNESS SPHERE BILLING</p><h1>Platform payments</h1><p>Track subscription payments received by Fitness Sphere. Gym member collections are managed separately.</p></div>
      <button className="pc-secondary" onClick={refresh} disabled={loading}><RefreshCw size={14}/> Refresh</button>
    </header>
    <section className="platform-payment-summary" aria-label="Captured platform payments summary">
      <article className="platform-payment-summary-card"><span>Captured total by currency</span>{summary.capturedByCurrency?.length ? <div className="platform-payment-currency-list">{summary.capturedByCurrency.map((item) => <strong key={item.currency}>{money(item.amount, item.currency)}</strong>)}</div> : <strong>No captured payments</strong>}<small>Fitness Sphere subscription payments, kept separate by currency</small></article>
      <article className="platform-payment-summary-card"><span>Matching payments</span><strong>{pagination.total.toLocaleString('en-IN')}</strong><small>Current payment status filter</small></article>
    </section>
    <section className="pc-panel">
      <div className="pc-filters">
        <label className="platform-payment-filter"><Search size={15} aria-hidden="true"/><select className="pc-select" aria-label="Payment status" value={status} onChange={(event) => { setLoading(true); setError(''); setPage(1); setStatus(event.target.value) }}>{STATUSES.map((value) => <option key={value} value={value}>{value === 'all' ? 'All payment statuses' : value}</option>)}</select></label>
      </div>
      {error && <div className="pc-error" role="alert">{error}</div>}
      {loading ? <div className="pc-empty" role="status">Loading platform payments…</div> : !payments.length ? <div className="pc-empty">No platform payments match this status.</div> : <div className="pc-table-wrap"><table className="pc-table">
        <thead><tr><th>Payment</th><th>Gym</th><th>Invoice / plan</th><th>Amount</th><th>Status</th><th>Provider reference</th><th>Paid</th></tr></thead>
        <tbody>{payments.map((payment) => <tr key={`${payment.gymId}-${payment.id}`}>
          <td><strong>{payment.id}</strong><small>Created {new Date(payment.createdAt).toLocaleString()}</small></td>
          <td>{payment.gym?.gymName || 'Gym unavailable'}<small>{payment.gym?.slug || '—'}</small></td>
          <td>{payment.invoice?.invoiceNumber || 'Invoice unavailable'}<small>{payment.invoice?.plan?.name || 'Plan unavailable'}</small></td>
          <td>{money(payment.amount, payment.currency || payment.invoice?.currency || 'INR')}{Number(payment.refundAmount) > 0 && <small>Refunded {money(payment.refundAmount, payment.currency || 'INR')}</small>}</td>
          <td><span className={`pc-badge ${payment.status}`}>{String(payment.status).replaceAll('_', ' ')}</span></td>
          <td>{payment.razorpayPaymentId || payment.razorpayOrderId || '—'}</td>
          <td>{payment.paidAt ? new Date(payment.paidAt).toLocaleString() : '—'}</td>
        </tr>)}</tbody>
      </table></div>}
      <div className="pc-pager"><button className="pc-secondary" disabled={loading || page <= 1} onClick={() => { setLoading(true); setPage((current) => current - 1) }}>Previous</button><span>Page {page} of {pagination.pages}</span><button className="pc-secondary" disabled={loading || page >= pagination.pages} onClick={() => { setLoading(true); setPage((current) => current + 1) }}>Next</button></div>
    </section>
  </main>
}
