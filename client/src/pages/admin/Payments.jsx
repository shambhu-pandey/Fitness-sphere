import { useCallback, useEffect, useState } from 'react'
import {
  CreditCard,
  IndianRupee,
  RefreshCw,
  Search,
  Wallet,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { getPaymentAccount, listPayments, approveOfflinePayment, refundPayment, requestPaymentAccount } from '../../services/paymentService'

const STATUSES = [
  { value: 'all', label: 'All payments' },
  { value: 'captured', label: 'Captured' },
  { value: 'created', label: 'Pending' },
  { value: 'authorized', label: 'Authorized' },
  { value: 'failed', label: 'Failed' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'partially_refunded', label: 'Partially refunded' },
]

const formatMoney = (amount) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(amount || 0))

const formatDate = (value) => {
  if (!value) return '—'

  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

const statusLabel = (status) =>
  ({ captured: 'Successful', created: 'Pending', failed: 'Failed', refunded: 'Refunded', partially_refunded: 'Partially refunded', authorized: 'Authorized' }[status] || STATUSES.find((item) => item.value === status)?.label || status)

function Payments() {
  const { user } = useAuth()
  const [payments, setPayments] = useState([])
  const [paymentAccount, setPaymentAccount] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState({
    total: 0,
    pages: 1,
    limit: 10,
  })
  const [actionId, setActionId] = useState('')

  const loadPayments = useCallback(async (showRefresh = false) => {
    try {
      setError('')
      if (showRefresh) setRefreshing(true)
      else setLoading(true)

      const [paymentResult, accountResult] = await Promise.allSettled([listPayments({
        page,
        limit: 10,
        status,
        search: appliedSearch,
      }), getPaymentAccount()])
      if (paymentResult.status === 'rejected') throw paymentResult.reason
      const response = paymentResult.value

      const data = response.data

      setPayments(data.payments || [])
      setPagination({
        total: data.total || 0,
        pages: data.pages || 1,
        limit: data.limit || 10,
      })
      setPaymentAccount(accountResult.status === 'fulfilled' ? accountResult.value.data.account || null : null)
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Unable to load payment history. Please try again.'
      )
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [page, status, appliedSearch])

  const handleAccountRequest = async () => {
    setActionId('account')
    setError('')
    try {
      const response = await requestPaymentAccount()
      setPaymentAccount(response.data.account)
    } catch (err) { setError(err.response?.data?.message || 'Unable to request payment account onboarding.') }
    finally { setActionId('') }
  }

  const handleApprove = async (payment) => {
    setActionId(payment.id); setError('')
    try { await approveOfflinePayment(payment.id); await loadPayments(true) }
    catch (err) { setError(err.response?.data?.message || 'Unable to approve offline payment.') }
    finally { setActionId('') }
  }

  const handleRefund = async (payment) => {
    const answer = window.prompt('Refund amount in INR (leave blank for the remaining balance):', '')
    if (answer === null) return
    const amount = answer.trim() ? Number(answer) : undefined
    if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0)) { setError('Enter a valid refund amount.'); return }
    setActionId(payment.id); setError('')
    try { await refundPayment(payment.id, amount === undefined ? {} : { amount }); await loadPayments(true) }
    catch (err) { setError(err.response?.data?.message || 'Unable to refund payment.') }
    finally { setActionId('') }
  }

  useEffect(() => {
    loadPayments()
  }, [loadPayments])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedSearch(search.trim())
      setPage(1)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [search])

  const capturedOnPage = payments
    .filter((payment) => payment.status === 'captured')
    .reduce((sum, payment) => sum + Number(payment.amount || 0), 0)

  const failedOnPage = payments.filter(
    (payment) => payment.status === 'failed'
  ).length

  return (
    <div className="dashboard-page payments-page">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
        <div>
          <p className="dashboard-eyebrow">FINANCIAL MANAGEMENT</p>
          <h1>Payments</h1>
          <p className="dashboard-subtitle mb-0 payments-subtitle">
            View and track membership payment transactions.
          </p>
        </div>

        <button
          type="button"
          className="payments-refresh-button"
          onClick={() => loadPayments(true)}
          disabled={loading || refreshing}
        >
          <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
          Refresh
        </button>
      </div>

      <section className="dashboard-panel mb-4 payment-account-panel">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-3">
          <div><p className="payments-section-kicker">RAZORPAY ROUTE ACCOUNT</p><h2 className="h5 mb-1">Gym payment account</h2><p className="mb-0 text-muted">Online member payments are enabled only after Razorpay verifies this gym's linked account.</p></div>
          <div className="d-flex align-items-center gap-2"><span className={`payment-status payment-status-${paymentAccount?.status || 'not_started'}`}>{(paymentAccount?.status || 'not_started').replaceAll('_', ' ')}</span>{user?.role === 'GYM_OWNER' && ['not_started', 'rejected', 'restricted'].includes(paymentAccount?.status || 'not_started') && <button type="button" className="payments-refresh-button" onClick={handleAccountRequest} disabled={actionId === 'account'}>{actionId === 'account' ? 'Submitting…' : 'Request onboarding'}</button>}</div>
        </div>
        {paymentAccount?.rejectionReason && <p className="payments-alert mt-3 mb-0">{paymentAccount.rejectionReason}</p>}
      </section>

      <div className="row g-3 mb-4 payments-summary">
        <div className="col-12 col-md-4">
          <div className="dashboard-panel payment-stat-card h-100">
            <div className="payment-stat-icon payment-stat-icon-green">
              <IndianRupee size={22} />
            </div>
            <div className="payment-stat-content">
              <p className="payment-stat-label">Captured on this page</p>
              <strong>{formatMoney(capturedOnPage)}</strong>
            </div>
          </div>
        </div>

        <div className="col-12 col-md-4">
          <div className="dashboard-panel payment-stat-card h-100">
            <div className="payment-stat-icon payment-stat-icon-blue">
              <Wallet size={22} />
            </div>
            <div className="payment-stat-content">
              <p className="payment-stat-label">Matching transactions</p>
              <strong>{pagination.total}</strong>
            </div>
          </div>
        </div>

        <div className="col-12 col-md-4">
          <div className="dashboard-panel payment-stat-card h-100">
            <div className="payment-stat-icon payment-stat-icon-red">
              <CreditCard size={22} />
            </div>
            <div className="payment-stat-content">
              <p className="payment-stat-label">Failed on this page</p>
              <strong>{failedOnPage}</strong>
            </div>
          </div>
        </div>
      </div>

      <section className="dashboard-panel payments-history">
        <div className="payments-history-heading">
          <div>
            <p className="payments-section-kicker">PAYMENTS</p>
            <h2>Transaction history</h2>
            <p className="payments-result-count">
              Showing {payments.length} of {pagination.total} matching transactions
            </p>
          </div>
          <span className="payments-secure-label">
            <CreditCard size={15} />
            Secure payment records
          </span>
        </div>

        <div className="row g-2 mb-3 payments-filters">
          <div className="col-12 col-md-7">
            <div className="input-group">
              <span className="input-group-text payments-search-icon">
                <Search size={16} aria-hidden="true" />
              </span>
              <input
                aria-label="Search payments"
                type="search"
                className="form-control"
                placeholder="Search member, member code or payment ID..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>

          <div className="col-12 col-md-5">
            <select
              aria-label="Filter payments by status"
              className="form-select"
              value={status}
              onChange={(event) => {
                setPage(1)
                setStatus(event.target.value)
              }}
            >
              {STATUSES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error && (
          <div className="payments-alert" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="payments-retry-button"
              onClick={() => loadPayments()}
              disabled={loading || refreshing}
            >
              Retry
            </button>
          </div>
        )}

        <div className="table-responsive">
          <table className="table payments-table align-middle">
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Plan</th>
                <th scope="col">Amount</th>
                <th scope="col">Payment method</th>
                <th scope="col">Status</th>
                <th scope="col">Date</th>
                <th scope="col">Payment ID</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="8" className="text-center py-5">
                    <div
                      className="payments-spinner"
                      role="status"
                      aria-label="Loading transactions"
                    />
                    <span className="payments-state-label">Loading transactions…</span>
                  </td>
                </tr>
              ) : error && payments.length === 0 ? (
                <tr>
                  <td colSpan="8" className="payments-state-cell">
                    Payment records are unavailable until the request succeeds.
                  </td>
                </tr>
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan="8" className="text-center py-5">
                    <div className="payments-empty-icon"><CreditCard size={21} /></div>
                    <p className="payments-empty-title">No payments found</p>
                    <p className="payments-empty-copy">Try another search or status filter.</p>
                  </td>
                </tr>
              ) : (
                payments.map((payment) => (
                  <tr key={payment.id}>
                    <td>
                      <div className="fw-semibold">
                        {payment.member?.user?.name || 'Unknown member'}
                      </div>
                      <small className="payment-member-code">
                        {payment.member?.memberCode || payment.memberId}
                      </small>
                    </td>
                    <td>{payment.plan?.name || '—'}</td>

                    <td className="fw-semibold">
                      {formatMoney(payment.amount)}
                    </td>

                    <td className="text-capitalize">
                      {payment.method || payment.metadata?.providerMethod || '—'}
                    </td>

                    <td>
                      <span
                        className={`payment-status payment-status-${payment.status}`}
                      >
                        {statusLabel(payment.status)}
                      </span>
                    </td>

                    <td className="text-nowrap">
                      {formatDate(payment.paidAt || payment.createdAt)}
                    </td>

                    <td>
                      <span
                        className="payment-reference"
                        title={payment.razorpayPaymentId || payment.razorpayOrderId || ''}
                      >
                        {payment.razorpayPaymentId ||
                          payment.razorpayOrderId ||
                          '—'}
                      </span>
                    </td>
                    <td className="text-nowrap">
                      {payment.provider === 'manual' && payment.status === 'created' && <button type="button" className="payments-row-button" disabled={actionId === payment.id} onClick={() => handleApprove(payment)}>{actionId === payment.id ? 'Approving...' : 'Approve'}</button>}
                      {payment.provider === 'razorpay' && ['captured', 'partially_refunded'].includes(payment.status) && <button type="button" className="payments-row-button payments-row-button-danger" disabled={actionId === payment.id} onClick={() => handleRefund(payment)}>{actionId === payment.id ? 'Refunding...' : 'Refund'}</button>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="payments-pagination">
          <small>
            Page {page} of {pagination.pages}
          </small>

          <div>
            <button
              type="button"
              className="payments-page-button"
              disabled={page <= 1 || loading || refreshing}
              onClick={() => setPage((current) => current - 1)}
            >
              Previous
            </button>

            <button
              type="button"
              className="payments-page-button"
              disabled={page >= pagination.pages || loading || refreshing}
              onClick={() => setPage((current) => current + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}

export default Payments
