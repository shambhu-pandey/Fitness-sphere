
import { useCallback, useEffect, useState } from 'react'
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'

import api from '../../services/api'
import { useAuth } from '../../context/AuthContext'
import {
  createPaymentOrder,
  verifyPayment,
} from '../../services/paymentService'
import { loadRazorpay } from '../../utils/loadRazorpay'

const today = () => {
  const date = new Date()
  const offset = date.getTimezoneOffset()

  return new Date(date.getTime() - offset * 60000)
    .toISOString()
    .slice(0, 10)
}

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '—'

const money = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value || 0))

function Memberships() {
  const { user } = useAuth()

  const canView =
    user?.role === 'GYM_OWNER' ||
    user?.permissions?.includes('memberships:view')

  const canManage =
    user?.role === 'GYM_OWNER' ||
    user?.permissions?.includes('memberships:manage')

  const [memberships, setMemberships] = useState([])
  const [members, setMembers] = useState([])
  const [plans, setPlans] = useState([])

  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')

  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [total, setTotal] = useState(0)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [formMode, setFormMode] = useState(null)
  const [selectedMembership, setSelectedMembership] = useState(null)

  const [form, setForm] = useState({
    memberId: '',
    planId: '',
    startDate: today(),
    notes: '',
  })

  const [saving, setSaving] = useState(false)

  // LOAD MEMBERSHIPS
  const loadMemberships = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '10',
        status,
      })

      if (search.trim()) {
        params.set('search', search.trim())
      }

      const { data } = await api.get(`/memberships?${params}`)

      setMemberships(data.memberships || [])
      setTotal(data.total || 0)
      setPages(data.pages || 1)
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Unable to load memberships.'
      )
    } finally {
      setLoading(false)
    }
  }, [page, search, status])

  // LOAD MEMBERS AND PLANS
  const loadFormOptions = useCallback(async () => {
    try {
      const [memberResponse, planResponse] = await Promise.all([
        api.get('/members?page=1&limit=100'),
        api.get('/plans?page=1&limit=100&status=active'),
      ])

      setMembers(memberResponse.data.members || [])

      setPlans(
        (planResponse.data.plans || []).filter(
          (plan) => plan.status === 'active'
        )
      )
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Unable to load members and plans.'
      )
    }
  }, [])

  useEffect(() => {
    if (canView) {
      loadMemberships()
    }
  }, [canView, loadMemberships])

  // OPEN CREATE FORM
  const openCreate = async () => {
    setError('')
    setNotice('')
    setSelectedMembership(null)

    setFormMode('create')

    setForm({
      memberId: '',
      planId: '',
      startDate: today(),
      notes: '',
    })

    await loadFormOptions()
  }

  // OPEN RENEW FORM
  const openRenew = async (membership) => {
    setError('')
    setNotice('')
    setSelectedMembership(membership)

    setFormMode('renew')

    setForm({
      memberId: membership.memberId,
      planId:
        membership.plan?.status === 'active'
          ? membership.planId
          : '',
      startDate: today(),
      notes: '',
    })

    await loadFormOptions()
  }

  // CLOSE FORM
  const closeForm = () => {
    setFormMode(null)
    setSelectedMembership(null)
  }

  // START RAZORPAY CHECKOUT
  const openPaymentCheckout = async (payload, mode) => {
    const loaded = await loadRazorpay()

    if (!loaded) {
      throw new Error(
        'Unable to load Razorpay Checkout. Check your internet connection.'
      )
    }

    const idempotencyKey = crypto.randomUUID()

    const { data: orderData } = await createPaymentOrder(
      payload,
      idempotencyKey
    )

    const order = orderData.order

    if (!order?.id || !orderData.keyId) {
      throw new Error(
        'Invalid payment order response from server.'
      )
    }

    return new Promise((resolve, reject) => {
      let completed = false

      const checkout = new window.Razorpay({
        key: orderData.keyId,
        amount: order.amount,
        currency: order.currency || 'INR',
        name: user?.gymName || 'Gym Membership',
        description:
          mode === 'renew'
            ? 'Membership Renewal'
            : 'Gym Membership',
        order_id: order.id,

        handler: async (response) => {
          if (completed) return
          completed = true

          try {
            const { data: verification } = await verifyPayment({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            })

            if (!verification.success) {
              throw new Error(
                'Payment verification was unsuccessful.'
              )
            }

            resolve(verification)
          } catch (err) {
            reject(
              new Error(
                err.response?.data?.message ||
                  'Payment verification is pending. Please contact support before retrying.'
              )
            )
          }
        },

        prefill: {
          name:
            mode === 'renew'
              ? selectedMembership?.member?.user?.name || ''
              : members.find(
                  (member) =>
                    (member.id || member._id) === form.memberId
                )?.userId?.name || '',
        },

        theme: {
          color: '#D4AF37',
        },

        modal: {
          ondismiss: () => {
            if (completed) return

            completed = true
            resolve({ dismissed: true })
          },
        },
      })

      checkout.on('payment.failed', (response) => {
        if (completed) return

        completed = true

        reject(
          new Error(
            response.error?.description ||
              'Payment failed. Please try again.'
          )
        )
      })

      checkout.open()
    })
  }

  // CREATE / RENEW MEMBERSHIP THROUGH PAYMENT
  const submitForm = async (event) => {
    event.preventDefault()

    setError('')
    setNotice('')

    if (!form.planId) {
      setError('Please select an active membership plan.')
      return
    }

    if (formMode === 'create' && !form.memberId) {
      setError('Please select a member.')
      return
    }

    setSaving(true)

    try {
      const payload = {
        memberId:
          form.memberId || selectedMembership?.memberId,
        planId: form.planId,
        startDate: new Date(
          `${form.startDate}T00:00:00+05:30`
        ).toISOString(),
        notes: form.notes.trim(),

        ...(formMode === 'renew'
          ? { membershipId: selectedMembership.id }
          : {}),
      }

      const result = await openPaymentCheckout(
        payload,
        formMode
      )

      if (result.dismissed) {
        setNotice(
          'Payment window closed. No membership was activated.'
        )
        return
      }

      setNotice(
        formMode === 'renew'
          ? 'Payment verified! Membership renewal completed.'
          : 'Payment verified! Membership assigned successfully.'
      )

      closeForm()

      await loadMemberships()
    } catch (err) {
      setError(
        err.response?.data?.message ||
          err.message ||
          'Unable to process payment.'
      )
    } finally {
      setSaving(false)
    }
  }

  // CANCEL MEMBERSHIP
  const cancelMembership = async (membership) => {
    const name =
      membership.member?.user?.name || 'this member'

    if (
      !window.confirm(
        `Cancel the membership for ${name}?`
      )
    ) {
      return
    }

    setError('')
    setNotice('')

    try {
      await api.patch(
        `/memberships/${membership.id}/cancel`,
        {}
      )

      setNotice('Membership cancelled successfully.')

      await loadMemberships()
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Unable to cancel membership.'
      )
    }
  }

  if (!canView) {
    return (
      <div className="members-page">
        <div className="dashboard-alert">
          You do not have permission to view memberships.
        </div>
      </div>
    )
  }

  return (
    <div className="members-page">
      <div className="members-heading">
        <div>
          <p className="dashboard-eyebrow">
            GYM MANAGEMENT
          </p>

          <h1>Memberships</h1>

          <p className="dashboard-subtitle">
            Assign, renew and manage member subscriptions.
          </p>
        </div>

        {canManage && (
          <button
            className="members-add-button"
            type="button"
            onClick={openCreate}
          >
            <Plus size={17} />
            Assign Membership
          </button>
        )}
      </div>

      {error && (
        <div className="dashboard-alert" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="plans-notice" role="status">
          <Check size={16} />
          {notice}
        </div>
      )}

      {/* CREATE / RENEW FORM */}
      {formMode && canManage && (
        <form
          className="dashboard-panel plans-editor"
          onSubmit={submitForm}
        >
          <div className="plans-editor-heading">
            <div>
              <span className="plans-editor-icon">
                <CalendarDays size={17} />
              </span>

              <div>
                <h2>
                  {formMode === 'create'
                    ? 'Assign membership'
                    : 'Renew membership'}
                </h2>

                <p>
                  {formMode === 'create'
                    ? 'Choose a member and an active membership plan.'
                    : `Renew membership for ${
                        selectedMembership?.member?.user?.name ||
                        'member'
                      }.`}
                </p>
              </div>
            </div>

            <button
              type="button"
              className="plans-close-button"
              onClick={closeForm}
              aria-label="Close form"
              disabled={saving}
            >
              <X size={18} />
            </button>
          </div>

          <div className="row g-3">
            {formMode === 'create' && (
              <div className="col-md-6">
                <label
                  className="form-label"
                  htmlFor="membership-member"
                >
                  Member
                </label>

                <select
                  id="membership-member"
                  className="form-select"
                  required
                  disabled={saving}
                  value={form.memberId}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      memberId: e.target.value,
                    })
                  }
                >
                  <option value="">Select a member</option>

                  {members
                    .filter(
                      (member) => member.status === 'active'
                    )
                    .map((member) => (
                      <option
                        key={member.id || member._id}
                        value={member.id || member._id}
                      >
                        {member.userId?.name || 'Unknown'} —{' '}
                        {member.memberCode}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div className="col-md-6">
              <label
                className="form-label"
                htmlFor="membership-plan"
              >
                Membership plan
              </label>

              <select
                id="membership-plan"
                className="form-select"
                required
                disabled={saving}
                value={form.planId}
                onChange={(e) =>
                  setForm({
                    ...form,
                    planId: e.target.value,
                  })
                }
              >
                <option value="">
                  Select an active plan
                </option>

                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name} — {money(plan.price)}
                  </option>
                ))}
              </select>

              {plans.length === 0 && (
                <small>
                  No active plans available. Create a plan first.
                </small>
              )}
            </div>

            <div className="col-md-6">
              <label
                className="form-label"
                htmlFor="membership-start"
              >
                Start date
              </label>

              <input
                id="membership-start"
                className="form-control"
                type="date"
                required
                disabled={saving}
                value={form.startDate}
                onChange={(e) =>
                  setForm({
                    ...form,
                    startDate: e.target.value,
                  })
                }
              />
            </div>

            <div className="col-12">
              <label
                className="form-label"
                htmlFor="membership-notes"
              >
                Notes
              </label>

              <textarea
                id="membership-notes"
                className="form-control"
                rows="2"
                maxLength={1000}
                disabled={saving}
                value={form.notes}
                onChange={(e) =>
                  setForm({
                    ...form,
                    notes: e.target.value,
                  })
                }
                placeholder="Optional membership notes"
              />
            </div>
          </div>

          <div className="plans-editor-actions">
            <button
              type="button"
              className="plans-cancel-button"
              onClick={closeForm}
              disabled={saving}
            >
              Cancel
            </button>

            <button
              className="members-add-button"
              type="submit"
              disabled={saving || plans.length === 0}
            >
              <Check size={16} />

              {saving
                ? 'Processing payment...'
                : formMode === 'create'
                  ? 'Pay & Assign Membership'
                  : 'Pay & Renew Membership'}
            </button>
          </div>
        </form>
      )}

      {/* SUMMARY */}
      <div className="plans-summary">
        <article>
          <span className="plans-summary-icon">
            <CalendarDays size={17} />
          </span>

          <div>
            <small>Membership records</small>
            <strong>{total}</strong>
          </div>
        </article>

        <article>
          <span className="plans-summary-icon plans-summary-green">
            <Check size={17} />
          </span>

          <div>
            <small>Active on this page</small>
            <strong>
              {
                memberships.filter(
                  (item) => item.status === 'active'
                ).length
              }
            </strong>
          </div>
        </article>

        <article>
          <span className="plans-summary-icon plans-summary-blue">
            <Clock3 size={17} />
          </span>

          <div>
            <small>Current page</small>
            <strong>
              {page} / {pages}
            </strong>
          </div>
        </article>
      </div>

      {/* MEMBERSHIP LIST */}
      <section className="dashboard-panel members-list-panel">
        <div className="members-toolbar">
          <div>
            <h3>All Memberships</h3>
            <p>Search and manage membership records.</p>
          </div>

          <button
            className="members-refresh"
            type="button"
            onClick={loadMemberships}
            disabled={loading}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>

        <div className="members-filters">
          <div className="members-search">
            <Search size={17} />

            <input
              type="search"
              placeholder="Search member or member ID..."
              value={search}
              onChange={(e) => {
                setPage(1)
                setSearch(e.target.value)
              }}
            />
          </div>

          <select
            value={status}
            onChange={(e) => {
              setPage(1)
              setStatus(e.target.value)
            }}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="expired">Expired</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>

        {loading ? (
          <div className="dashboard-empty">
            Loading memberships...
          </div>
        ) : memberships.length === 0 ? (
          <div className="members-empty">
            <CalendarDays size={35} />
            <strong>No memberships found</strong>
            <span>
              Assign a membership to an active member to get started.
            </span>
          </div>
        ) : (
          <div className="members-table-wrap">
            <table className="members-table full-members-table">
              <thead>
                <tr>
                  <th>MEMBER</th>
                  <th>PLAN</th>
                  <th>START DATE</th>
                  <th>END DATE</th>
                  <th>PRICE</th>
                  <th>STATUS</th>
                  {canManage && <th>ACTIONS</th>}
                </tr>
              </thead>

              <tbody>
                {memberships.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="member-cell">
                        <div className="member-avatar">
                          {(item.member?.user?.name || 'M')
                            .slice(0, 1)
                            .toUpperCase()}
                        </div>

                        <div>
                          <strong>
                            {item.member?.user?.name ||
                              'Unknown member'}
                          </strong>

                          <span>
                            {item.member?.memberCode || '—'}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td>{item.plan?.name || '—'}</td>
                    <td>{formatDate(item.startDate)}</td>
                    <td>{formatDate(item.endDate)}</td>
                    <td>{money(item.price)}</td>

                    <td>
                      <span
                        className={`member-status ${
                          item.status === 'active'
                            ? 'status-active'
                            : 'status-inactive'
                        }`}
                      >
                        {item.status}
                      </span>
                    </td>

                    {canManage && (
                      <td>
                        <div className="member-row-actions">
                          {item.status !== 'cancelled' && (
                            <button
                              type="button"
                              title="Renew membership"
                              onClick={() => openRenew(item)}
                            >
                              <RefreshCw size={15} />
                            </button>
                          )}

                          {item.status === 'active' && (
                            <button
                              type="button"
                              title="Cancel membership"
                              onClick={() =>
                                cancelMembership(item)
                              }
                            >
                              <X size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* PAGINATION */}
        <div className="members-pagination">
          <span>
            Showing {memberships.length} of {total} memberships
          </span>

          <div>
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() =>
                setPage((value) => value - 1)
              }
            >
              <ChevronLeft size={16} />
              Previous
            </button>

            <strong>
              {page} / {pages}
            </strong>

            <button
              type="button"
              disabled={page >= pages || loading}
              onClick={() =>
                setPage((value) => value + 1)
              }
            >
              Next
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}

export default Memberships
