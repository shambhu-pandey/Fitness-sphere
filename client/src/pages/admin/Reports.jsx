import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  CalendarDays,
  ChartNoAxesCombined,
  CircleDollarSign,
  ClipboardList,
  RefreshCw,
  TrendingUp,
  UserRoundPlus,
  Users,
} from 'lucide-react'
import { getReportOverview } from '../../services/reportService'

const PERIODS = [
  { value: 'week', label: 'Last 7 days' },
  { value: 'month', label: 'Last 30 days' },
  { value: 'year', label: 'Last 12 months' },
]

const EMPTY_REPORT = {
  summary: {
    activeMembers: 0,
    activeMemberships: 0,
    newMembers: 0,
    capturedRevenue: 0,
    attendanceToday: 0,
    attendanceRateToday: 0,
    totalEnquiries: 0,
    convertedEnquiries: 0,
    enquiryConversionRate: 0,
  },
  attendanceTrend: [],
  paymentsByStatus: [],
  enquiriesByStatus: [],
}

const STATUS_LABELS = {
  created: 'Pending',
  authorized: 'Authorized',
  captured: 'Captured',
  failed: 'Failed',
  refunded: 'Refunded',
  partially_refunded: 'Partially refunded',
  new: 'New',
  contacted: 'Contacted',
  converted: 'Converted',
  lost: 'Lost',
}

const formatMoney = (amount) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(amount || 0))

const formatDateRange = (from, to) => {
  if (!from || !to) return ''
  const dateFormat = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
  return `${dateFormat.format(new Date(`${from}T00:00:00.000Z`))} – ${dateFormat.format(new Date(`${to}T00:00:00.000Z`))}`
}

function Reports() {
  const [period, setPeriod] = useState('month')
  const [report, setReport] = useState(EMPTY_REPORT)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')

  const loadReport = useCallback(async (showRefresh = false) => {
    try {
      setError('')
      if (showRefresh) setRefreshing(true)
      else setLoading(true)
      const response = await getReportOverview({ period })
      setReport(response.data)
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Unable to load reports. Please try again.'
      )
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [period])

  useEffect(() => {
    loadReport()
  }, [loadReport])

  const maxAttendance = useMemo(
    () => Math.max(1, ...report.attendanceTrend.map((item) => item.count)),
    [report.attendanceTrend]
  )

  const summary = report.summary || EMPTY_REPORT.summary
  const cards = [
    {
      label: 'Active members',
      value: summary.activeMembers,
      detail: 'Current gym members',
      Icon: Users,
      tone: 'gold',
    },
    {
      label: 'Active memberships',
      value: summary.activeMemberships,
      detail: 'Valid today',
      Icon: ClipboardList,
      tone: 'blue',
    },
    {
      label: 'New members',
      value: summary.newMembers,
      detail: `Joined · ${PERIODS.find((item) => item.value === period)?.label.toLowerCase()}`,
      Icon: UserRoundPlus,
      tone: 'purple',
    },
    {
      label: 'Revenue collected',
      value: formatMoney(summary.capturedRevenue),
      detail: `Captured · ${PERIODS.find((item) => item.value === period)?.label.toLowerCase()}`,
      Icon: CircleDollarSign,
      tone: 'green',
    },
    {
      label: 'Attendance today',
      value: summary.attendanceToday,
      detail: `${summary.attendanceRateToday}% of eligible active members`,
      Icon: Activity,
      tone: 'purple',
    },
    {
      label: 'New enquiries',
      value: summary.totalEnquiries,
      detail: `${summary.enquiryConversionRate}% converted in this period`,
      Icon: ClipboardList,
      tone: 'orange',
    },
  ]

  return (
    <div className="dashboard-page reports-page">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
        <div>
          <p className="dashboard-eyebrow">BUSINESS INSIGHTS</p>
          <h1>Reports</h1>
          <p className="dashboard-subtitle mb-0">
            Track gym performance across attendance, revenue, and lead conversion.
          </p>
        </div>
        <div className="reports-actions">
          <label className="reports-period-select">
            <CalendarDays size={16} aria-hidden="true" />
            <span className="visually-hidden">Report period</span>
            <select
              aria-label="Report period"
              className="form-select"
              value={period}
              onChange={(event) => setPeriod(event.target.value)}
            >
              {PERIODS.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="enquiry-secondary-button"
            onClick={() => loadReport(true)}
            disabled={loading || refreshing}
          >
            <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      <p className="reports-range">
        {report.fromDate && report.toDate
          ? `Reporting period: ${formatDateRange(report.fromDate, report.toDate)}`
          : 'Select a reporting period'}
      </p>

      {error && (
        <div className="enquiry-alert mb-3" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => loadReport()} disabled={loading}>
            Retry
          </button>
        </div>
      )}

      <div className="row g-3 mb-4">
        {cards.map(({ label, value, detail, Icon, tone }) => (
          <div className="col-6 col-xl-2" key={label}>
            <div className="dashboard-panel report-stat-card h-100">
              <span className={`enquiry-stat-icon enquiry-stat-icon-${tone}`}>
                <Icon size={20} />
              </span>
              <div className="report-stat-copy">
                <p>{label}</p>
                <strong>{loading || (error && !report.fromDate) ? '—' : value}</strong>
                <small>{detail}</small>
              </div>
            </div>
          </div>
        ))}
      </div>

      {loading && !report.fromDate ? (
        <section className="dashboard-panel reports-loading" role="status">
          <span className="enquiry-spinner" aria-hidden="true" />
          Loading your reports…
        </section>
      ) : error && !report.fromDate ? (
        <section className="dashboard-panel reports-loading">
          Reports are unavailable until the request succeeds.
        </section>
      ) : (
        <div className="row g-3">
          <div className="col-12">
            <section className="dashboard-panel report-chart-panel">
              <div className="enquiry-section-heading">
                <div>
                  <span className="enquiry-section-kicker">MEMBER ACTIVITY</span>
                  <h2>Attendance trend</h2>
                  <p>Completed check-ins by day, including present and late visits.</p>
                </div>
                <ChartNoAxesCombined size={22} className="enquiry-heading-icon" />
              </div>
              {report.attendanceTrend.length === 0 ? (
                <div className="reports-empty">No attendance records for this period.</div>
              ) : (
                <div className="attendance-chart-scroll">
                  <div
                    className={`attendance-chart attendance-chart-${period}`}
                    role="img"
                    aria-label={`Attendance trend for ${PERIODS.find((item) => item.value === period)?.label}`}
                  >
                    {report.attendanceTrend.map((item) => (
                      <div className="attendance-chart-item" key={item.date} title={`${item.label}: ${item.count} check-ins`}>
                        <strong>{item.count || ''}</strong>
                        <div className="attendance-chart-track">
                          <span style={{ height: `${Math.max(3, (item.count / maxAttendance) * 100)}%` }} />
                        </div>
                        <small>{item.label}</small>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          <div className="col-12 col-xl-6">
            <section className="dashboard-panel report-breakdown-panel h-100">
              <div className="enquiry-section-heading">
                <div>
                  <span className="enquiry-section-kicker">FINANCIALS</span>
                  <h2>Payment breakdown</h2>
                  <p>Transactions created during the selected period.</p>
                </div>
                <TrendingUp size={21} className="enquiry-heading-icon" />
              </div>
              <div className="report-breakdown-list">
                {(report.paymentsByStatus || []).map((item) => (
                  <div className="report-breakdown-row" key={item.status}>
                    <span className={`report-status-dot report-status-dot-${item.status}`} />
                    <span className="report-breakdown-label">
                      {STATUS_LABELS[item.status] || item.status}
                    </span>
                    <strong>{item.count}</strong>
                    <span className="report-breakdown-amount">{formatMoney(item.amount)}</span>
                  </div>
                ))}
                {(!report.paymentsByStatus || report.paymentsByStatus.length === 0) && (
                  <div className="reports-empty">No payment activity for this period.</div>
                )}
              </div>
            </section>
          </div>

          <div className="col-12 col-xl-6">
            <section className="dashboard-panel report-breakdown-panel h-100">
              <div className="enquiry-section-heading">
                <div>
                  <span className="enquiry-section-kicker">LEAD MANAGEMENT</span>
                  <h2>Enquiry pipeline</h2>
                  <p>
                    {summary.convertedEnquiries} of {summary.totalEnquiries} enquiries converted in this period.
                  </p>
                </div>
                <UserRoundPlus size={21} className="enquiry-heading-icon" />
              </div>
              <div className="report-enquiry-total">
                <strong>{summary.enquiryConversionRate}%</strong>
                <span>conversion rate</span>
              </div>
              <div className="report-breakdown-list">
                {(report.enquiriesByStatus || []).map((item) => {
                  const percentage = summary.totalEnquiries
                    ? Math.round((item.count / summary.totalEnquiries) * 100)
                    : 0
                  return (
                    <div className="report-enquiry-row" key={item.status}>
                      <div className="report-enquiry-label">
                        <span>{STATUS_LABELS[item.status] || item.status}</span>
                        <strong>{item.count}</strong>
                      </div>
                      <div
                        className="report-enquiry-track"
                        role="progressbar"
                        aria-label={`${STATUS_LABELS[item.status] || item.status} enquiries`}
                        aria-valuenow={percentage}
                        aria-valuemin="0"
                        aria-valuemax="100"
                      >
                        <span className={`report-enquiry-fill report-enquiry-fill-${item.status}`} style={{ width: `${percentage}%` }} />
                      </div>
                    </div>
                  )
                })}
                {(!report.enquiriesByStatus || report.enquiriesByStatus.length === 0) && (
                  <div className="reports-empty">No enquiry activity for this period.</div>
                )}
              </div>
            </section>
          </div>

          <div className="col-12">
            <section className="report-insight-note">
              <CalendarDays size={16} />
              <span>
                Revenue includes captured payments by payment date. Enquiry conversion is based on enquiries created during the selected period.
              </span>
            </section>
          </div>
        </div>
      )}
    </div>
  )
}

export default Reports