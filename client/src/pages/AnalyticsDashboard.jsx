import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, ArrowDownToLine, Building2, CalendarDays, ChartNoAxesCombined, CircleDollarSign, RefreshCw, Users } from 'lucide-react'
import api from '../services/api'
import downloadBlob from '../utils/downloadBlob'
import '../styles/analytics.css'

const PERIODS = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['last7', 'Last 7 days'], ['last30', 'Last 30 days'],
  ['thisMonth', 'This month'], ['lastMonth', 'Last month'], ['last3Months', 'Last 3 months'],
  ['last6Months', 'Last 6 months'], ['thisYear', 'This year'], ['custom', 'Custom range'],
]
const money = (value) => value == null ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value))
const count = (value) => value == null ? '—' : new Intl.NumberFormat('en-IN').format(Number(value))
const rate = (value) => value == null ? '—' : `${Number(value).toFixed(1)}%`
const displayDate = (value) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00.000Z`))

function TrendChart({ title, description, data, valueKey = 'amount', currency = false }) {
  const values = data.map((item) => Number(item[valueKey] || 0))
  const maximum = Math.max(1, ...values)
  const points = data.map((item, index) => {
    const x = data.length < 2 ? 50 : (index / (data.length - 1)) * 100
    const y = 92 - (Number(item[valueKey] || 0) / maximum) * 78
    return { x, y, item }
  })
  const line = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ')
  const area = points.length ? `${line} L 100 100 L 0 100 Z` : ''
  const visibleLabels = data.length > 8 ? [data[0], data[Math.floor(data.length / 2)], data[data.length - 1]] : data
  return <section className="analytics-panel analytics-trend-panel">
    <div className="analytics-panel-heading"><div><span className="analytics-kicker">TREND</span><h2>{title}</h2><p>{description}</p></div><ChartNoAxesCombined size={20} /></div>
    {!data.length ? <div className="analytics-empty">No records for this date range.</div> : <>
      <div className="analytics-chart-summary">{currency ? money(values.reduce((sum, value) => sum + value, 0)) : count(values.reduce((sum, value) => sum + value, 0))}<small>{currency ? 'Net collections over selected range' : 'Records over selected range'}</small></div>
      <svg className="analytics-line-chart" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={title}>
        {[25, 50, 75].map((y) => <line key={y} x1="0" x2="100" y1={y} y2={y} />)}
        <path className="analytics-area" d={area} />
        <path className="analytics-line" d={line} />
        {points.map(({ x, y, item }) => <circle key={item.date} cx={x} cy={y} r="1.5"><title>{`${item.date}: ${currency ? money(item[valueKey]) : count(item[valueKey])}`}</title></circle>)}
      </svg>
      <div className="analytics-chart-labels">{visibleLabels.map((item) => <span key={item.date}>{displayDate(item.date)}</span>)}</div>
    </>}
  </section>
}

function Distribution({ title, description, items, valueKey = 'count', formatValue = count }) {
  const valueFor = (item) => Number(item[valueKey] || 0)
  const total = items.reduce((sum, item) => sum + valueFor(item), 0)
  const colors = ['#d8b35a', '#68b895', '#7193d0', '#a682ce', '#d27878', '#4da6b1']
  const stops = items.reduce((accumulator, item, index) => {
    const end = accumulator.cursor + (total ? (valueFor(item) / total) * 100 : 0)
    accumulator.stops.push(`${colors[index % colors.length]} ${accumulator.cursor}% ${end}%`)
    return { cursor: end, stops: accumulator.stops }
  }, { cursor: 0, stops: [] }).stops
  const gradient = total ? `conic-gradient(${stops.join(',')})` : 'conic-gradient(#333 0 100%)'
  return <section className="analytics-panel analytics-distribution-panel">
    <div className="analytics-panel-heading"><div><span className="analytics-kicker">BREAKDOWN</span><h2>{title}</h2><p>{description}</p></div></div>
    {!total ? <div className="analytics-empty">No records to display.</div> : <div className="analytics-donut-wrap">
      <div className="analytics-donut" style={{ background: gradient }} aria-label={`${title}, ${formatValue(total)} total`}><strong>{formatValue(total)}</strong><small>total</small></div>
      <ul className="analytics-legend">{items.filter((item) => valueFor(item)).map((item) => <li key={item.id || item.status || item.name || item.method}><span style={{ backgroundColor: colors[items.indexOf(item) % colors.length] }} /><span>{item.name || item.label || item.status || item.method}</span><strong>{formatValue(valueFor(item))}</strong></li>)}</ul>
    </div>}
  </section>
}

function MetricCard({ label, value, detail, icon: Icon }) {
  return <article className="analytics-metric"><span className="analytics-metric-icon"><Icon size={18} /></span><div><p>{label}</p><strong>{value}</strong><small>{detail}</small></div></article>
}

function AnalyticsDashboard({ mode }) {
  const platform = mode === 'platform'
  const basePath = platform ? '/platform/analytics' : '/analytics'
  const reportTypes = platform
    ? [['revenue', 'SaaS revenue'], ['gyms', 'Gym registrations'], ['subscriptions', 'Subscriptions'], ['payments', 'SaaS payments'], ['growth', 'Gym growth']]
    : [['members', 'Members'], ['attendance', 'Attendance'], ['revenue', 'Revenue'], ['payments', 'Payments'], ['memberships', 'Memberships'], ['enquiries', 'Enquiries']]
  const [filters, setFilters] = useState({ period: 'last30', fromDate: '', toDate: '', gymId: '', planId: '', status: '', billingCycle: '', method: '', paymentStatus: '', membershipStatus: '' })
  const [data, setData] = useState(null)
  const [reportType, setReportType] = useState('revenue')
  const [report, setReport] = useState(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [reportLoading, setReportLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [reportError, setReportError] = useState('')
  const [exporting, setExporting] = useState('')

  const queryFilters = useMemo(() => Object.fromEntries(Object.entries(filters).filter(([key, value]) => value !== '' && !(filters.period !== 'custom' && ['fromDate', 'toDate'].includes(key)))), [filters])
  const loadAnalytics = useCallback(async (refresh = false) => {
    setError('')
    if (filters.period === 'custom' && (!filters.fromDate || !filters.toDate)) {
      setData(null)
      setLoading(false)
      setError('Choose both dates to load a custom range.')
      return
    }
    if (refresh) setRefreshing(true)
    else { setLoading(true); setData(null) }
    try {
      const response = await api.get(`${basePath}/overview`, { params: queryFilters })
      setData(response.data)
    } catch (err) {
      setError(err.response?.data?.message || 'Analytics could not be loaded.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [basePath, filters.fromDate, filters.period, filters.toDate, queryFilters])

  const loadReport = useCallback(async () => {
    setReportError('')
    setReportLoading(true)
    if (filters.period === 'custom' && (!filters.fromDate || !filters.toDate)) {
      setReport(null)
      setReportLoading(false)
      return
    }
    setReport(null)
    try {
      const response = await api.get(`${basePath}/reports/${reportType}`, { params: { ...queryFilters, page, limit: 25 } })
      setReport(response.data.report)
    } catch (err) {
      setReport(null)
      setReportError(err.response?.status === 403 ? 'Your account does not have permission to view this detailed report.' : err.response?.data?.message || 'Detailed report could not be loaded.')
    } finally {
      setReportLoading(false)
    }
  }, [basePath, filters.fromDate, filters.period, filters.toDate, page, queryFilters, reportType])

  useEffect(() => { loadAnalytics() }, [loadAnalytics])
  useEffect(() => { loadReport() }, [loadReport])
  const setFilter = (key, value) => { setPage(1); setFilters((current) => ({ ...current, [key]: value })) }
  const exportReport = async (format) => {
    setExporting(format)
    try {
      const response = await api.get(`${basePath}/reports/${reportType}`, { params: { ...queryFilters, format }, responseType: 'blob' })
      downloadBlob(response.data, `${reportType}-report-${data?.range?.fromDate || 'range'}-${data?.range?.toDate || ''}.${format}`)
    } catch (err) {
      setReportError(err.response?.data?.message || 'Report download failed.')
    } finally { setExporting('') }
  }

  const metrics = data?.metrics || {}
  const cards = platform ? [
    ['Registered gyms', count(metrics.totalGyms), 'Current filtered platform total', Building2],
    ['Active gyms', count(metrics.activeGyms), 'Currently operating', Activity],
    ['Suspended gyms', count(metrics.suspendedGyms), 'Current filtered total', Building2],
    ['Cancelled gyms', count(metrics.inactiveGyms), 'Current filtered total', Building2],
    ['Gyms in trial', count(metrics.trialGyms), 'Trial subscriptions', CalendarDays],
    ['Expired subscriptions', count(metrics.expiredSubscriptions), 'Past due, suspended, or ended', CalendarDays],
    ['Registered gym owners', count(metrics.totalGymOwners), 'Current filtered total', Users],
    ['Members across gyms', count(metrics.totalMembers), 'Current platform total', Users],
    ['New registrations', count(metrics.newGyms), 'Gyms in selected period', Building2],
    ['New user registrations', count(metrics.newUserRegistrations), 'User accounts created in range', Users],
    ['Monthly recurring revenue', money(metrics.mrr), 'Annualized active paid subscriptions', CircleDollarSign],
    ['Annual recurring revenue', money(metrics.arr), 'Projected from current paid MRR', CircleDollarSign],
    ['SaaS gross collections', money(metrics.grossSaasCollections), 'Successful SaaS payments by paid date', CircleDollarSign],
    ['SaaS refunds', money(metrics.saasRefunds), 'Recorded refunds in selected period', CircleDollarSign],
    ['SaaS net collections', money(metrics.collectedSaasRevenue), 'Gross collections less refunds', CircleDollarSign],
    ['Pending SaaS payments', count(metrics.pendingSaasPayments), 'Payment records awaiting capture', CircleDollarSign],
    ['Failed SaaS payments', count(metrics.failedSaasPayments), 'Created in selected period', CircleDollarSign],
    ['Upcoming renewals', count(metrics.upcomingRenewals), 'Next 30 days', CalendarDays],
    ['Trial expiries', count(metrics.trialExpiries), 'In selected period', CalendarDays],
    ['Trial to paid', rate(metrics.trialToPaidConversionRate), 'Expired trials with a captured invoice', Activity],
    ['Gym onboarding', rate(metrics.gymOnboardingConversionRate), 'Approved applications provisioned as gyms', Activity],
    ['Invoice collection rate', rate(metrics.subscriptionInvoiceCollectionRate), 'Paid invoices divided by due invoices', Activity],
    ['Revenue growth', rate(metrics.revenueGrowthRate), 'Net collections versus previous period', Activity],
  ] : [
    ['Total members', count(metrics.totalMembers), 'Current filtered total', Users],
    ['Active members', count(metrics.activeMembers), 'Current member status', Users],
    ['Inactive members', count(metrics.inactiveMembers), 'Inactive or blocked', Users],
    ['New members', count(metrics.newMembers), 'Joined in selected period', Users],
    ['Expiring memberships', count(metrics.expiringMemberships), 'Next 30 days', CalendarDays],
    ['Expired memberships', count(metrics.expiredMemberships), 'Current filtered total', CalendarDays],
    ['Active memberships', count(metrics.activeMemberships), 'Valid today', CalendarDays],
    ['Staff users', count(metrics.totalStaff), 'Active staff accounts', Users],
    ['Peak attendance hour', metrics.peakAttendanceHour || '—', 'Gym local time', CalendarDays],
    ['Attendance today', count(metrics.attendanceToday), 'Present and late check-ins', Activity],
    ['Attendance this month', count(metrics.attendanceThisMonth), 'Present and late check-ins', Activity],
    ['Average daily attendance', count(metrics.averageDailyAttendance), 'Selected date range, including zero days', Activity],
    ['Peak attendance day', metrics.peakAttendanceDay ? displayDate(metrics.peakAttendanceDay) : '—', 'Highest check-in count in range', Activity],
    ['Gross collections', money(metrics.grossCollections), 'Successful payments by paid date', CircleDollarSign],
    ['Refunds', money(metrics.refunds), 'Recorded refund date in range', CircleDollarSign],
    ['Net collections', money(metrics.netCollections), 'Gross collections less refunds', CircleDollarSign],
    ['Cash collections', money(metrics.cashCollections), 'Manual cash payments', CircleDollarSign],
    ['UPI collections', money(metrics.upiCollections), 'UPI payment method', CircleDollarSign],
    ['Online collections', money(metrics.onlineCollections), 'Razorpay captured payments', CircleDollarSign],
    ['Pending payment amount', money(metrics.pendingPaymentAmount), 'Current outstanding payment attempts', CircleDollarSign],
    ['Pending payments', count(metrics.pendingPayments), 'Created in selected period', CircleDollarSign],
    ['Failed payments', count(metrics.failedPayments), 'Created in selected period', CircleDollarSign],
    ['Average revenue per member', money(metrics.averageRevenuePerMember), 'Net collections divided by active members', CircleDollarSign],
    ['New memberships', count(metrics.membershipSales), 'Created in selected period', CalendarDays],
    ['First time visitors', count(metrics.firstVisitMembers), 'Members with first recorded visit in range', Users],
    ['Returning visitors', count(metrics.returningMembers), 'Members with earlier recorded attendance', Users],
    ['Monthly plan sales', count(metrics.monthlyMembershipSales), 'Memberships created in range', CalendarDays],
    ['Yearly plan sales', count(metrics.yearlyMembershipSales), 'Memberships created in range', CalendarDays],
    ['New enquiries', count(metrics.newEnquiries), 'Created in selected period', Users],
    ['Enquiry conversion', rate(metrics.enquiryConversionRate), `${count(metrics.totalEnquiries)} enquiries created in range`, Activity],
  ]

  return <main className={`analytics-page ${platform ? 'analytics-platform' : 'analytics-gym'}`}>
    <header className="analytics-header"><div><p className="analytics-kicker">{platform ? 'FITNESS SPHERE / BUSINESS INTELLIGENCE' : 'GYM BUSINESS / BUSINESS INTELLIGENCE'}</p><h1>{platform ? 'Platform analytics' : 'Business analytics'}</h1><p>{platform ? 'SaaS revenue, gym growth, subscriptions, and platform activity.' : 'Membership, collections, attendance, and enquiry performance for your gym.'}</p></div><button className="analytics-refresh" onClick={() => loadAnalytics(true)} disabled={loading || refreshing}><RefreshCw size={15} className={refreshing ? 'analytics-spin' : ''} />Refresh</button></header>
    <section className="analytics-filters" aria-label="Analytics filters">
      <label><span>Date range</span><select value={filters.period} onChange={(event) => setFilter('period', event.target.value)}>{PERIODS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      {filters.period === 'custom' && <><label><span>From</span><input type="date" value={filters.fromDate} onChange={(event) => setFilter('fromDate', event.target.value)} /></label><label><span>To</span><input type="date" value={filters.toDate} onChange={(event) => setFilter('toDate', event.target.value)} /></label></>}
      {platform ? <>
        <label><span>Gym</span><select value={filters.gymId} onChange={(event) => setFilter('gymId', event.target.value)}><option value="">All gyms</option>{(data?.filterOptions?.gyms || []).map((gym) => <option key={gym.id} value={gym.id}>{gym.gymName}</option>)}</select></label>
        <label><span>SaaS plan</span><select value={filters.planId} onChange={(event) => setFilter('planId', event.target.value)}><option value="">All plans</option>{(data?.filterOptions?.plans || []).map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label>
        <label><span>Subscription</span><select value={filters.status} onChange={(event) => setFilter('status', event.target.value)}><option value="">All statuses</option>{['trialing', 'active', 'past_due', 'suspended', 'cancelled'].map((status) => <option key={status}>{status}</option>)}</select></label>
        <label><span>Billing cycle</span><select value={filters.billingCycle} onChange={(event) => setFilter('billingCycle', event.target.value)}><option value="">All cycles</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label>
      </> : <>
        <label><span>Membership plan</span><select value={filters.planId} onChange={(event) => setFilter('planId', event.target.value)}><option value="">All plans</option>{(data?.filterOptions?.plans || []).map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label>
        <label><span>Payment method</span><select value={filters.method} onChange={(event) => setFilter('method', event.target.value)}><option value="">All methods</option>{['cash', 'upi', 'card'].map((method) => <option key={method}>{method}</option>)}</select></label>
        <label><span>Payment status</span><select value={filters.paymentStatus} onChange={(event) => setFilter('paymentStatus', event.target.value)}><option value="">All payment statuses</option>{['created', 'authorized', 'captured', 'failed', 'refunded', 'partially_refunded'].map((status) => <option key={status}>{status}</option>)}</select></label>
        <label><span>Membership status</span><select value={filters.membershipStatus} onChange={(event) => setFilter('membershipStatus', event.target.value)}><option value="">All membership statuses</option>{['active', 'expired', 'cancelled'].map((status) => <option key={status}>{status}</option>)}</select></label>
      </>}
    </section>
    {filters.period === 'custom' && (!filters.fromDate || !filters.toDate) && <p className="analytics-inline-note">Choose both dates to load a custom range.</p>}
    {error && <div className="analytics-error" role="alert">{error}<button onClick={() => loadAnalytics()}>Retry</button></div>}
    <section className="analytics-metrics" aria-label="Summary metrics">{cards.map(([label, value, detail, icon]) => <MetricCard key={label} label={label} value={value} detail={detail} icon={icon} />)}</section>
    {loading && !data ? <div className="analytics-state" role="status"><span className="analytics-spinner" />Loading analytics…</div> : data && <>
      {platform ? <div className="analytics-grid analytics-grid-two">
        <TrendChart title="SaaS net collections" description="Captured platform subscription payments less recorded refunds. Gym member payments are excluded." data={data.series?.revenue || []} />
        <TrendChart title="New gym registrations" description="Gym records created in the selected period." data={data.series?.registrations || []} valueKey="count" currency={false} />
        <TrendChart title="New member accounts" description="Member user accounts registered across filtered gyms." data={data.series?.memberGrowth || []} valueKey="count" />
        <TrendChart title="New user registrations" description="Owner, staff, and member user accounts created in filtered gyms." data={data.series?.userRegistrations || []} valueKey="count" />
        <Distribution title="Gym account status" description="Current status for gyms matching the selected filters." items={data.breakdowns?.gymStatuses || []} />
        <Distribution title="Subscription plan distribution" description="Current subscriptions matching the selected filters." items={data.breakdowns?.plans || []} />
        <Distribution title="Billing cycles" description="Current subscriptions by billing cycle." items={(data.breakdowns?.billingCycles || []).map((item) => ({ ...item, name: item.name }))} />
        <Distribution title="SaaS revenue by plan" description="Gross successful collections by invoice plan." items={data.breakdowns?.revenueByPlan || []} valueKey="gross" formatValue={money} />
        <Distribution title="SaaS revenue by billing cycle" description="Gross successful collections by invoice cycle." items={data.breakdowns?.revenueByBillingCycle || []} valueKey="gross" formatValue={money} />
        <Distribution title="Subscription status" description="Current subscription state by plan cohort." items={data.breakdowns?.subscriptionStatuses || []} />
        <Distribution title="SaaS payment status" description="Payment attempts created in the selected period." items={data.breakdowns?.paymentStatuses || []} />
        <Distribution title="Gym application status" description="Applications created in the selected period." items={data.breakdowns?.applications || []} />
        <Distribution title="Platform email delivery" description="Platform email jobs created in the selected period." items={(data.breakdowns?.emailDelivery || []).map((item) => ({ ...item, name: item.status }))} />
        <section className="analytics-panel analytics-wide"><div className="analytics-panel-heading"><div><span className="analytics-kicker">PLATFORM OPERATIONS</span><h2>Platform activity</h2><p>Notifications, outbound email delivery, and recent administration events.</p></div></div><div className="analytics-activity-stats"><div><small>Platform notifications</small><strong>{count(data.activity?.platformNotifications)}</strong></div><div><small>Email delivery success</small><strong>{rate(data.activity?.emailDeliverySuccessRate)}</strong></div><div><small>Email delivery records</small><strong>{count(data.activity?.emailDeliveryTotal)}</strong></div></div><ul className="analytics-activity-list">{(data.activity?.recent || []).map((item) => <li key={item.id}><span>{item.action.replaceAll('_', ' ')}</span><small>{item.entityType} · {new Date(item.createdAt).toLocaleString('en-IN')}</small></li>)}</ul></section>
      </div> : <div className="analytics-grid analytics-grid-two">
        <TrendChart title="Net revenue trend" description="Successful member payments less recorded refunds. Pending and failed transactions are excluded." data={(data.series?.revenue || []).map((item) => ({ ...item, amount: item.net }))} />
        <TrendChart title="Attendance trend" description="Present and late check-ins by gym-local day." data={data.series?.attendance || []} valueKey="count" />
        <Distribution title="Attendance by hour" description="Check-in times grouped in the gym's local timezone." items={data.breakdowns?.attendanceByHour || []} />
        <Distribution title="Collections by payment method" description="Gross successful transactions in the selected period." items={(data.breakdowns?.paymentMethods || []).map((item) => ({ ...item, name: item.label }))} valueKey="amount" formatValue={money} />
        <Distribution title="Membership sales by plan" description="Membership records created in the selected period." items={data.breakdowns?.membershipSalesByPlan || []} />
        <Distribution title="Revenue by membership plan" description="Gross successful payment amount in the selected period." items={(data.breakdowns?.revenueByPlan || []).map((item) => ({ ...item, name: item.plan }))} valueKey="amount" formatValue={money} />
        <Distribution title="Membership status" description="Current memberships matching the selected filters." items={(data.breakdowns?.membershipStatuses || []).map((item) => ({ ...item, name: item.status }))} />
        <Distribution title="Payment status" description="Payment attempts created in the selected period." items={(data.breakdowns?.paymentStatuses || []).map((item) => ({ ...item, name: item.status }))} />
        <Distribution title="Enquiry pipeline" description={`${count(metrics.totalEnquiries)} enquiries created in the selected period.`} items={(data.breakdowns?.enquiries || []).map((item) => ({ ...item, name: item.status }))} />
        <TrendChart title="New member registrations" description="Member records by gym-local registration date." data={data.series?.memberGrowth || []} valueKey="count" />
      </div>}
      {data.limitations?.length > 0 && <details className="analytics-limitations"><summary>Metric availability</summary><ul>{data.limitations.map((item) => <li key={item}>{item}</li>)}</ul></details>}
    </>}
    <section className="analytics-panel analytics-report-panel">
      <div className="analytics-panel-heading"><div><span className="analytics-kicker">REPORTS</span><h2>Detailed report</h2><p>Exported records follow the selected date range and filters.</p></div><ArrowDownToLine size={20} /></div>
      <div className="analytics-report-controls"><label><span>Report</span><select value={reportType} onChange={(event) => { setPage(1); setReportType(event.target.value) }}>{reportTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><button onClick={() => exportReport('csv')} disabled={Boolean(exporting)}>{exporting === 'csv' ? 'Preparing…' : 'Download CSV'}</button><button onClick={() => exportReport('pdf')} disabled={Boolean(exporting)}>{exporting === 'pdf' ? 'Preparing…' : 'Download PDF'}</button></div>
      {reportError && <div className="analytics-error analytics-report-error" role="alert">{reportError}</div>}
      {reportLoading ? <div className="analytics-table-state">Loading report…</div> : report && report.rows.length ? <div className="analytics-table-wrap"><table><thead><tr>{report.columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr></thead><tbody>{report.rows.map((row, index) => <tr key={`${index}-${row.id || row.date || row.createdAt || row.memberCode || ''}`}>{report.columns.map((column) => <td key={column.key}>{row[column.key] ?? '—'}</td>)}</tr>)}</tbody></table></div> : !reportError && <div className="analytics-table-state">No records match the selected report and filters.</div>}
      {report && <div className="analytics-pager"><span>{count(report.total)} records · Page {report.page} of {report.pages}</span><div><button disabled={report.page <= 1 || reportLoading} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button><button disabled={report.page >= report.pages || reportLoading} onClick={() => setPage((value) => value + 1)}>Next</button></div></div>}
    </section>
  </main>
}

export function GymAnalytics() { return <AnalyticsDashboard mode="gym" /> }
export function PlatformAnalytics() { return <AnalyticsDashboard mode="platform" /> }
