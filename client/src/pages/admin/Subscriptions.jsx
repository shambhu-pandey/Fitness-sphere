import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock3,
  CreditCard,
  Crown,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import {
  cancelSaasSubscription,
  createSaasCheckout,
  getSaasSubscriptionOverview,
  verifySaasCheckout,
} from '../../services/saasBillingService'

const money = (value, currency = 'INR', maximumFractionDigits = 0) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    maximumFractionDigits,
  }).format(Number(value || 0))

const date = (value) => {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed)
}

const daysLeft = (value) => {
  if (!value) return 0
  const timestamp = new Date(value).getTime()
  if (Number.isNaN(timestamp)) return 0
  return Math.max(0, Math.ceil((timestamp - Date.now()) / 86400000))
}

const createIdempotencyKey = () => {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID()
  return `sub-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

const loadRazorpay = () => new Promise((resolve, reject) => {
  if (window.Razorpay) {
    resolve()
    return
  }

  const existingScript = document.querySelector(
    'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
  )
  if (existingScript) {
    existingScript.addEventListener('load', resolve, { once: true })
    existingScript.addEventListener(
      'error',
      () => reject(new Error('Unable to load the Razorpay checkout.')),
      { once: true }
    )
    return
  }

  const script = document.createElement('script')
  script.src = 'https://checkout.razorpay.com/v1/checkout.js'
  script.async = true
  script.onload = resolve
  script.onerror = () => reject(new Error('Unable to load the Razorpay checkout.'))
  document.body.appendChild(script)
})

const statusLabels = {
  trialing: 'Free trial',
  active: 'Active',
  past_due: 'Payment due',
  suspended: 'Suspended',
  cancelled: 'Cancellation scheduled',
}

function Subscriptions() {
  const { user, refreshUser } = useAuth()
  const [overview, setOverview] = useState(null)
  const [selectedPlanId, setSelectedPlanId] = useState('')
  const [billingCycle, setBillingCycle] = useState('')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const idempotencyKey = useRef(null)

  const loadOverview = useCallback(async (showRefresh = false) => {
    if (showRefresh) setRefreshing(true)
    try {
      const { data } = await getSaasSubscriptionOverview()
      setOverview(data)
      setSelectedPlanId((current) => current || data.subscription?.planId || '')
      setBillingCycle((current) => current || data.subscription?.billingCycle || 'monthly')
      setError('')
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
          'Unable to load your software subscription.'
      )
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    loadOverview()
  }, [loadOverview])

  const subscription = overview?.subscription
  const plans = overview?.plans || []
  const selectedPlan = plans.find((plan) => plan.id === selectedPlanId)
  const amount = selectedPlan
    ? Number(billingCycle === 'yearly' ? selectedPlan.yearlyPrice : selectedPlan.monthlyPrice)
    : 0
  const isSameSelection = Boolean(
    subscription &&
      subscription.planId === selectedPlanId &&
      subscription.billingCycle === billingCycle &&
      ['active', 'trialing'].includes(subscription.status)
  )
  const demoCheckoutBlocked = Boolean(
    selectedPlan?.isDemo &&
      overview?.paymentMode !== 'test'
  )
  const checkoutDisabled = !overview?.paymentConfigured ||
    checkoutBusy ||
    !selectedPlan ||
    isSameSelection ||
    demoCheckoutBlocked
  const activeUntil = subscription?.status === 'trialing'
    ? subscription.trialEndAt
    : subscription?.currentPeriodEnd
  const canCancel = ['active', 'trialing', 'past_due'].includes(subscription?.status)

  const handleCheckout = async () => {
    setError('')
    setNotice('')
    setCheckoutBusy(true)
    const selectionKey = `${selectedPlanId}:${billingCycle}`
    const requestKey = idempotencyKey.current?.selection === selectionKey
      ? idempotencyKey.current.key
      : createIdempotencyKey()
    idempotencyKey.current = { selection: selectionKey, key: requestKey }

    try {
      const [{ data: checkout }] = await Promise.all([
        createSaasCheckout({ planId: selectedPlanId, billingCycle }, requestKey),
        loadRazorpay(),
      ])
      if (!window.Razorpay) {
        throw new Error('Razorpay checkout did not initialize. Please try again.')
      }

      const checkoutWindow = new window.Razorpay({
        key: checkout.keyId,
        amount: checkout.order.amount,
        currency: checkout.order.currency,
        name: 'Fitness Sphere',
        description: `${selectedPlan.name} · ${billingCycle} subscription`,
        order_id: checkout.order.id,
        prefill: {
          name: user?.name || '',
          email: user?.email || '',
        },
        theme: { color: '#e2b95f' },
        handler: async (payment) => {
          setError('')
          try {
            await verifySaasCheckout(payment)
            idempotencyKey.current = null
            setNotice('Payment verified. Your gym subscription is now updated.')
            await Promise.all([loadOverview(true), refreshUser()])
          } catch (verificationError) {
            setError(
              verificationError.response?.data?.message ||
                'Payment was received but could not be verified. Please refresh or contact support.'
            )
          } finally {
            setCheckoutBusy(false)
          }
        },
        modal: {
          ondismiss: () => setCheckoutBusy(false),
        },
      })
      checkoutWindow.on('payment.failed', (event) => {
        setError(
          event.error?.description ||
            'Payment failed. You can retry checkout when ready.'
        )
        setCheckoutBusy(false)
      })
      checkoutWindow.open()
    } catch (checkoutError) {
      setError(
        checkoutError.response?.data?.message ||
          checkoutError.message ||
          'Unable to start checkout. Please try again.'
      )
      setCheckoutBusy(false)
    }
  }

  const handleCancel = async () => {
    if (!window.confirm('Schedule cancellation for this software subscription? Access remains available until the current paid or trial period ends.')) {
      return
    }
    setError('')
    setNotice('')
    setCancelling(true)
    try {
      await cancelSaasSubscription()
      setNotice('Cancellation is scheduled. Your access remains available until the period ends.')
      await loadOverview(true)
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
          'Unable to cancel the subscription. Please try again.'
      )
    } finally {
      setCancelling(false)
    }
  }

  const retryOverview = () => {
    setLoading(true)
    loadOverview()
  }

  if (loading) {
    return (
      <div className="dashboard-page saas-subscriptions-page">
        <p className="dashboard-eyebrow">FITNESS SPHERE BILLING</p>
        <h1>Subscriptions</h1>
        <div className="saas-loading" role="status">
          <span className="enquiry-spinner" />
          Loading your subscription…
        </div>
      </div>
    )
  }

  if (!overview) {
    return (
      <div className="dashboard-page saas-subscriptions-page">
        <p className="dashboard-eyebrow">FITNESS SPHERE BILLING</p>
        <h1>Subscriptions</h1>
        {error && <div className="enquiry-alert" role="alert">{error}</div>}
        <button
          type="button"
          className="enquiry-secondary-button"
          onClick={retryOverview}
        >
          <RefreshCw size={15} /> Retry
        </button>
      </div>
    )
  }

  return (
    <div className="dashboard-page saas-subscriptions-page">
      <header className="saas-subscription-hero">
        <div>
          <p className="dashboard-eyebrow">FITNESS SPHERE BILLING</p>
          <h1>Software subscription</h1>
        <p>Manage your gym’s access to the Fitness Sphere platform.</p>
        </div>
        <div className="saas-hero-mark" aria-hidden="true">
          <Crown size={29} />
        </div>
        <button
          type="button"
          className="enquiry-secondary-button"
          onClick={() => loadOverview(true)}
          disabled={refreshing}
        >
          <RefreshCw size={15} className={refreshing ? 'saas-spin' : ''} />
          Refresh
        </button>
      </header>

      {overview.paymentMode === 'test' && (
        <div className="saas-banner saas-banner-demo" role="status">
          <Sparkles size={17} />
          <span><strong>Demo billing:</strong> plan prices are sample values. Test checkout only; no live charge will be made.</span>
        </div>
      )}
      {!overview.paymentConfigured && (
        <div className="saas-banner saas-banner-warning" role="status">
          <AlertTriangle size={17} />
          <span>Online billing is not configured. Your current plan remains visible, but checkout is unavailable.</span>
        </div>
      )}
      {demoCheckoutBlocked && overview.paymentConfigured && (
        <div className="saas-banner saas-banner-warning" role="status">
          <ShieldCheck size={17} />
          <span>Sample prices can only be checked out using Razorpay test credentials. Live checkout is disabled for demo plans.</span>
        </div>
      )}
      {error && <div className="enquiry-alert" role="alert"><span>{error}</span></div>}
      {notice && <div className="enquiry-notice" role="status"><CheckCircle2 size={16} /><span>{notice}</span></div>}

      <section className="saas-current-panel" aria-labelledby="saas-current-heading">
        <div className="saas-current-top">
          <div className="saas-current-icon"><CreditCard size={19} /></div>
          <div className="saas-current-copy">
            <p className="panel-kicker">CURRENT SUBSCRIPTION</p>
            <h2 id="saas-current-heading">{subscription.plan.name}</h2>
            <p>{subscription.plan.description || 'Your gym software plan'}</p>
          </div>
          <span className={`saas-status saas-status-${subscription.status}`}>
            <i />
            {statusLabels[subscription.status] || subscription.status}
          </span>
        </div>
        <div className="saas-current-details">
          <div><span>Billing cycle</span><strong>{subscription.billingCycle === 'yearly' ? 'Yearly' : 'Monthly'}</strong></div>
          <div><span>{subscription.status === 'trialing' ? 'Trial ends' : 'Access until'}</span><strong>{date(activeUntil)}</strong></div>
          <div><span>Next billing date</span><strong>{subscription.status === 'cancelled' ? 'Not scheduled' : date(subscription.nextBillingAt)}</strong></div>
          {subscription.status === 'trialing' && (
            <div className="saas-detail-highlight">
              <span>Trial time left</span>
              <strong>{daysLeft(subscription.trialEndAt)} days</strong>
            </div>
          )}
          {subscription.status === 'past_due' && subscription.gracePeriodEndAt && (
            <div className="saas-detail-highlight">
              <span>Grace period ends</span>
              <strong>{date(subscription.gracePeriodEndAt)}</strong>
            </div>
          )}
        </div>
        {canCancel && (
          <div className="saas-current-actions">
            <p>
              {subscription.status === 'trialing'
                ? `Your trial includes access until ${date(subscription.trialEndAt)}.`
                : subscription.status === 'past_due'
                  ? `Your grace period continues until ${date(subscription.gracePeriodEndAt)}.`
                  : `Access continues until ${date(subscription.currentPeriodEnd)}.`}
            </p>
            <button
              type="button"
              className="saas-cancel-button"
              onClick={handleCancel}
              disabled={cancelling}
            >
              {cancelling ? 'Scheduling…' : 'Cancel subscription'}
            </button>
          </div>
        )}
      </section>

      <section className="saas-plans-section" aria-labelledby="saas-plans-heading">
        <div className="saas-section-heading">
          <div>
            <p className="panel-kicker">PLANS & PRICING</p>
            <h2 id="saas-plans-heading">Choose the right plan</h2>
            <p>Change your plan or billing cycle at any time.</p>
          </div>
          <div className="saas-cycle-toggle" role="group" aria-label="Billing cycle">
            <button
              type="button"
              className={billingCycle === 'monthly' ? 'selected' : ''}
              aria-pressed={billingCycle === 'monthly'}
              onClick={() => setBillingCycle('monthly')}
            >
              Monthly
            </button>
            <button
              type="button"
              className={billingCycle === 'yearly' ? 'selected' : ''}
              aria-pressed={billingCycle === 'yearly'}
              onClick={() => setBillingCycle('yearly')}
            >
              Yearly <span>Save more</span>
            </button>
          </div>
        </div>

        {plans.length === 0 ? (
          <div className="saas-empty-state">No subscription plans are available right now.</div>
        ) : (
          <div className="saas-plans-grid">
            {plans.map((plan) => {
              const isSelected = selectedPlanId === plan.id
              const isCurrent = subscription.planId === plan.id
              const price = billingCycle === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice
              return (
                <button
                  type="button"
                  className={`saas-plan-card ${isSelected ? 'is-selected' : ''} ${isCurrent ? 'is-current' : ''}`}
                  key={plan.id}
                  onClick={() => setSelectedPlanId(plan.id)}
                  aria-pressed={isSelected}
                >
                  <span className="saas-plan-card-top">
                    <span className="saas-plan-icon"><Crown size={16} /></span>
                    {isCurrent && <span className="saas-current-tag">CURRENT</span>}
                    {!isCurrent && isSelected && <span className="saas-current-tag">SELECTED</span>}
                  </span>
                  <strong className="saas-plan-name">{plan.name}</strong>
                  <span className="saas-plan-description">{plan.description || 'Reliable tools for your gym.'}</span>
                  <span className="saas-plan-price">
                    {money(price, plan.currency)}
                    <small>/ {billingCycle === 'yearly' ? 'year' : 'month'}</small>
                  </span>
                  {plan.isDemo && <span className="saas-demo-label">DEMO PRICE</span>}
                  <span className="saas-plan-limits">
                    <span>{plan.memberLimit ? `${plan.memberLimit.toLocaleString('en-IN')} members` : 'Unlimited members'}</span>
                    <span>{plan.staffLimit ? `${plan.staffLimit.toLocaleString('en-IN')} staff` : 'Unlimited staff'}</span>
                  </span>
                  {plan.features?.length > 0 && (
                    <span className="saas-plan-features">
                      {plan.features.map((feature) => (
                        <span key={feature}><Check size={14} />{feature}</span>
                      ))}
                    </span>
                  )}
                  <span className="saas-plan-selection">
                    {isSelected ? <><CheckCircle2 size={15} /> Selected</> : <>Select plan <ArrowUpRight size={14} /></>}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        <div className="saas-checkout-bar">
          <div>
            <span>{selectedPlan ? `${selectedPlan.name} · ${billingCycle}` : 'Select a plan'}</span>
            {selectedPlan && <strong>{money(amount, selectedPlan.currency)} <small>/ {billingCycle === 'yearly' ? 'year' : 'month'}</small></strong>}
          </div>
          <button
            type="button"
            className="enquiry-primary-button"
            onClick={handleCheckout}
            disabled={checkoutDisabled}
          >
            <CreditCard size={16} />
            {checkoutBusy ? 'Opening checkout…' : isSameSelection ? 'Current plan' : 'Continue to payment'}
          </button>
        </div>
        <p className="saas-checkout-note">
          <ShieldCheck size={14} />
          Payments are securely processed by Razorpay. Gym-member payments are separate from this subscription.
        </p>
      </section>

      <section className="saas-invoices-panel" aria-labelledby="saas-invoices-heading">
        <div className="saas-section-heading saas-invoices-heading">
          <div>
            <p className="panel-kicker">BILLING HISTORY</p>
            <h2 id="saas-invoices-heading">Invoices</h2>
            <p>Your latest platform subscription invoices.</p>
          </div>
          <Clock3 size={19} aria-hidden="true" />
        </div>
        {overview.invoices.length === 0 ? (
          <div className="saas-empty-state">Invoices will appear here after your first checkout.</div>
        ) : (
          <div className="saas-invoices-list">
            {overview.invoices.map((invoice) => (
              <article className="saas-invoice-row" key={invoice.id}>
                <div className="saas-invoice-icon"><CalendarClock size={17} /></div>
                <div className="saas-invoice-copy">
                  <strong>{invoice.invoiceNumber}</strong>
                  <span>{invoice.plan?.name || 'Software plan'} · {date(invoice.createdAt)}</span>
                </div>
                <span className={`saas-invoice-status saas-invoice-${invoice.status}`}>{invoice.status}</span>
                <strong className="saas-invoice-amount">{money(invoice.amount, invoice.currency, 2)}</strong>
                {invoice.status === 'paid' && invoice.paidAt && (
                  <span className="saas-invoice-paid"><Check size={13} /> Paid {date(invoice.paidAt)}</span>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <p className="saas-footer-note">
        <ShieldCheck size={14} />
        Subscription billing is managed by the platform and is not included in gym revenue reports.
      </p>
    </div>
  )
}

export default Subscriptions
