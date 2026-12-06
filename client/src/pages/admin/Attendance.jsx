import { useCallback, useEffect, useState } from 'react'
import {
  CalendarCheck,
  CalendarDays,
  Clock3,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react'
import {
  checkInMember,
  checkOutMember,
  getAttendanceDashboard,
  getAttendanceHistory,
  getAttendanceReports,
  getMemberAttendance,
  listAttendance,
  searchAttendanceMembers,
} from '../../services/attendanceService'

const formatTime = (value, timeZone) => {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timeZone || 'Asia/Kolkata',
  }).format(new Date(value))
}

const formatDate = (value) => {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value))
}

const errorMessage = (error, fallback) =>
  error.response?.data?.message || fallback

function Attendance() {
  const [dashboard, setDashboard] = useState(null)
  const [records, setRecords] = useState([])
  const [attendancePagination, setAttendancePagination] = useState({
    page: 1,
    pages: 1,
    total: 0,
  })
  const [reports, setReports] = useState([])
  const [reportMembers, setReportMembers] = useState([])
  const [reportSummary, setReportSummary] = useState(null)
  const [reportPeriod, setReportPeriod] = useState('weekly')
  const [members, setMembers] = useState([])
  const [memberSearch, setMemberSearch] = useState('')
  const [selectedMemberId, setSelectedMemberId] = useState('')
  const [notes, setNotes] = useState('')
  const [memberDetail, setMemberDetail] = useState(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [page, setPage] = useState(1)
  const [dashboardLoading, setDashboardLoading] = useState(true)
  const [attendanceLoading, setAttendanceLoading] = useState(true)
  const [reportLoading, setReportLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [message, setMessage] = useState(null)
  const [dashboardError, setDashboardError] = useState('')
  const [attendanceError, setAttendanceError] = useState('')
  const [reportError, setReportError] = useState('')

  const loadDashboard = useCallback(async () => {
    setDashboardLoading(true)
    setDashboardError('')
    try {
      const response = await getAttendanceDashboard()
      setDashboard(response.data)
    } catch (error) {
      setDashboardError(errorMessage(error, 'Unable to load attendance summary.'))
    } finally {
      setDashboardLoading(false)
    }
  }, [])

  const loadAttendance = useCallback(async () => {
    setAttendanceLoading(true)
    setAttendanceError('')
    try {
      const params = {
        page,
        limit: 10,
        search: search.trim() || undefined,
        status: status || undefined,
      }
      const response = fromDate || toDate
        ? await getAttendanceHistory({
            ...params,
            fromDate: fromDate || undefined,
            toDate: toDate || undefined,
          })
        : await listAttendance(params)
      setRecords(response.data.attendance || [])
      setAttendancePagination({
        page: response.data.page || 1,
        pages: response.data.pages || 1,
        total: response.data.total || 0,
      })
    } catch (error) {
      setAttendanceError(errorMessage(error, 'Unable to load attendance records.'))
    } finally {
      setAttendanceLoading(false)
    }
  }, [fromDate, page, search, status, toDate])

  const loadReports = useCallback(async () => {
    setReportLoading(true)
    setReportError('')
    try {
      const response = await getAttendanceReports({ period: reportPeriod })
      setReports(response.data.trend || [])
      setReportMembers(response.data.memberWise || [])
      setReportSummary(response.data.summary || null)
    } catch (error) {
      setReports([])
      setReportMembers([])
      setReportSummary(null)
      setReportError(errorMessage(error, 'Unable to load attendance trends.'))
    } finally {
      setReportLoading(false)
    }
  }, [reportPeriod])

  useEffect(() => {
    loadDashboard()
  }, [loadDashboard])

  useEffect(() => {
    loadAttendance()
  }, [loadAttendance])

  useEffect(() => {
    loadReports()
  }, [loadReports])

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(async () => {
      try {
        const response = await searchAttendanceMembers({
          search: memberSearch.trim() || undefined,
          limit: 10,
        })
        if (active) setMembers(response.data.members || [])
      } catch (error) {
        if (active) {
          setMessage({
            type: 'danger',
            text: errorMessage(error, 'Unable to search active members.'),
          })
        }
      }
    }, 250)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [memberSearch])

  useEffect(() => {
    setPage(1)
  }, [fromDate, search, status, toDate])

  const refresh = async () => {
    await Promise.all([loadDashboard(), loadAttendance(), loadReports()])
  }

  const handleCheckIn = async (event) => {
    event.preventDefault()
    if (!selectedMemberId) {
      setMessage({ type: 'warning', text: 'Select an active member before checking in.' })
      return
    }
    setSubmitting(true)
    setMessage(null)
    try {
      const response = await checkInMember({
        memberId: selectedMemberId,
        notes: notes.trim() || undefined,
      })
      setMessage({ type: 'success', text: response.data.message })
      setNotes('')
      await Promise.all([loadDashboard(), loadAttendance(), loadReports()])
    } catch (error) {
      setMessage({
        type: 'danger',
        text: errorMessage(error, 'Unable to check in this member.'),
      })
    } finally {
      setSubmitting(false)
    }
  }

  const handleCheckOut = async (attendanceId) => {
    setMessage(null)
    try {
      const response = await checkOutMember(attendanceId)
      setMessage({ type: 'success', text: response.data.message })
      await Promise.all([loadDashboard(), loadAttendance(), loadReports()])
    } catch (error) {
      setMessage({
        type: 'danger',
        text: errorMessage(error, 'Unable to check out this member.'),
      })
    }
  }

  const showMemberDetail = async () => {
    if (!selectedMemberId) return
    try {
      const response = await getMemberAttendance(selectedMemberId, { limit: 5 })
      setMemberDetail(response.data)
    } catch (error) {
      setMessage({
        type: 'danger',
        text: errorMessage(error, 'Unable to load member attendance history.'),
      })
    }
  }

  const summary = dashboard?.summary || {}
  const trendMax = Math.max(1, ...reports.map((item) => item.attendance))
  const timezone = dashboard?.timezone

  return (
    <div className="dashboard-page attendance-page">
      <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-4">
        <div>
          <p className="dashboard-eyebrow">GYM OPERATIONS</p>
          <h1>Attendance</h1>
          <p className="dashboard-subtitle mb-0">
            Track daily check-ins and review member attendance.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-outline-secondary d-flex align-items-center gap-2"
          onClick={refresh}
          disabled={dashboardLoading || attendanceLoading}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      {message && (
        <div className={`alert alert-${message.type} py-2`} role="status">
          {message.text}
          <button
            type="button"
            className="btn-close float-end"
            aria-label="Dismiss message"
            onClick={() => setMessage(null)}
          />
        </div>
      )}
      {dashboardError && <div className="dashboard-alert mb-3" role="alert">{dashboardError}</div>}

      <div className="row g-3 mb-4">
        <div className="col-12 col-sm-6 col-xl-3">
          <div className="dashboard-panel h-100">
            <div className="d-flex align-items-center gap-3">
              <Users className="text-warning" size={21} />
              <span className="text-secondary">Active members</span>
            </div>
            <strong className="d-block fs-3 mt-2">
              {dashboardLoading ? '—' : summary.totalActiveMembers ?? 0}
            </strong>
          </div>
        </div>
        <div className="col-12 col-sm-6 col-xl-3">
          <div className="dashboard-panel h-100">
            <div className="d-flex align-items-center gap-3">
              <UserCheck className="text-success" size={21} />
              <span className="text-secondary">Present today</span>
            </div>
            <strong className="d-block fs-3 mt-2">
              {dashboardLoading ? '—' : summary.presentToday ?? 0}
            </strong>
          </div>
        </div>
        <div className="col-12 col-sm-6 col-xl-3">
          <div className="dashboard-panel h-100">
            <div className="d-flex align-items-center gap-3">
              <UserX className="text-secondary" size={21} />
              <span className="text-secondary">Absent today</span>
            </div>
            <strong className="d-block fs-3 mt-2">
              {dashboardLoading ? '—' : summary.absentToday ?? 0}
            </strong>
          </div>
        </div>
        <div className="col-12 col-sm-6 col-xl-3">
          <div className="dashboard-panel h-100">
            <div className="d-flex align-items-center gap-3">
              <CalendarCheck className="text-warning" size={21} />
              <span className="text-secondary">Attendance rate</span>
            </div>
            <strong className="d-block fs-3 mt-2">
              {dashboardLoading ? '—' : `${summary.attendancePercentage ?? 0}%`}
            </strong>
          </div>
        </div>
      </div>

      <div className="row g-4 mb-4">
        <div className="col-12 col-xl-4">
          <section className="dashboard-panel h-100">
            <div className="mb-3">
              <h3 className="h5 mb-1">Manual check-in</h3>
              <p className="dashboard-subtitle mb-0">Select an active member to mark attendance.</p>
            </div>
            <form onSubmit={handleCheckIn}>
              <label htmlFor="attendance-member-search" className="form-label">Find member</label>
              <div className="input-group mb-2">
                <span className="input-group-text"><Search size={16} /></span>
                <input
                  id="attendance-member-search"
                  className="form-control"
                  type="search"
                  value={memberSearch}
                  onChange={(event) => {
                    setMemberSearch(event.target.value)
                    setSelectedMemberId('')
                  }}
                  placeholder="Search name or member code"
                />
              </div>
              <label htmlFor="attendance-member" className="visually-hidden">Choose member</label>
              <select
                id="attendance-member"
                className="form-select mb-3"
                value={selectedMemberId}
                onChange={(event) => setSelectedMemberId(event.target.value)}
                required
              >
                <option value="">Select an active member</option>
                {members.map((member) => (
                  <option value={member.id} key={member.id}>
                    {member.user.name} · {member.memberCode}
                  </option>
                ))}
              </select>
              <label htmlFor="attendance-notes" className="form-label">Optional note</label>
              <textarea
                id="attendance-notes"
                className="form-control mb-3"
                rows="2"
                maxLength="1000"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Add a note for this check-in"
              />
              <div className="d-flex flex-wrap gap-2">
                <button className="btn btn-warning" type="submit" disabled={submitting}>
                  {submitting ? 'Checking in…' : 'Mark present'}
                </button>
                <button
                  className="btn btn-light"
                  type="button"
                  onClick={showMemberDetail}
                  disabled={!selectedMemberId}
                >
                  Member history
                </button>
              </div>
            </form>
            {memberDetail && (
              <div className="border-top mt-3 pt-3">
                <strong>{memberDetail.member.name}</strong>
                <div className="small text-secondary mt-1">
                  {memberDetail.summary.presentDays} present days · {memberDetail.summary.attendancePercentage}% overall
                </div>
                <div className="small text-secondary">
                  This month: {memberDetail.summary.currentMonth.presentDays} / {memberDetail.summary.currentMonth.eligibleDays} eligible days
                </div>
                <ul className="list-unstyled small mt-2 mb-0">
                  {memberDetail.attendance.map((record) => (
                    <li key={record.id} className="d-flex justify-content-between gap-2">
                      <span>{formatDate(record.attendanceDate)}</span>
                      <span>{record.status} · {formatTime(record.checkInAt, timezone)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>

        <div className="col-12 col-xl-8">
          <section className="dashboard-panel h-100">
            <div className="d-flex flex-wrap align-items-start justify-content-between gap-3 mb-3">
              <div>
                <h3 className="h5 mb-1">Attendance trend</h3>
                <p className="dashboard-subtitle mb-0">Check-ins grouped by gym-local day.</p>
              </div>
              <label className="visually-hidden" htmlFor="attendance-report-period">Trend period</label>
              <select
                id="attendance-report-period"
                className="form-select w-auto"
                value={reportPeriod}
                onChange={(event) => setReportPeriod(event.target.value)}
              >
                <option value="daily">Today</option>
                <option value="weekly">Last 7 days</option>
                <option value="monthly">This month</option>
              </select>
            </div>
            {reportError && <div className="dashboard-alert" role="alert">{reportError}</div>}
            {reportLoading ? (
              <p className="dashboard-empty mb-0">Loading attendance trend…</p>
            ) : reports.length === 0 ? (
              <p className="dashboard-empty mb-0">No attendance data for this period.</p>
            ) : (
              <div className="d-flex flex-column gap-2" aria-label="Attendance by date">
                {reports.map((item) => (
                  <div className="d-flex align-items-center gap-2" key={item.date}>
                    <span className="small text-secondary text-nowrap" style={{ width: 82 }}>
                      {formatDate(item.date)}
                    </span>
                    <div className="progress flex-grow-1" role="progressbar"
                      aria-label={`${item.attendance} check-ins on ${item.date}`}
                      aria-valuenow={item.attendance} aria-valuemin="0" aria-valuemax={trendMax}>
                      <div
                        className="progress-bar bg-warning"
                        style={{ width: `${Math.min(100, (item.attendance / trendMax) * 100)}%` }}
                      />
                    </div>
                    <span className="small text-nowrap" style={{ width: 32, textAlign: 'right' }}>
                      {item.attendance}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {!reportLoading && reportSummary && (
              <p className="small text-secondary mt-3 mb-0">
                Period total: {reportSummary.totalAttendance} check-ins · {reportSummary.attendancePercentage}% attendance
              </p>
            )}
            {!reportLoading && (
              <div className="border-top mt-3 pt-3">
                <h4 className="h6 mb-2">Member-wise attendance</h4>
                {reportMembers.length === 0 ? (
                  <p className="small text-secondary mb-0">No member attendance data for this period.</p>
                ) : (
                  <div className="d-flex flex-column gap-2">
                    {reportMembers.slice(0, 8).map((member) => (
                      <div className="d-flex align-items-center gap-2" key={member.memberId}>
                        <span className="small text-truncate" style={{ width: 140 }}>
                          {member.name} · {member.memberCode}
                        </span>
                        <div className="progress flex-grow-1" role="progressbar"
                          aria-label={`${member.attendancePercentage}% attendance for ${member.name}`}
                          aria-valuenow={member.attendancePercentage}
                          aria-valuemin="0" aria-valuemax="100">
                          <div className="progress-bar bg-warning"
                            style={{ width: `${Math.min(100, member.attendancePercentage)}%` }} />
                        </div>
                        <span className="small text-nowrap">{member.attendancePercentage}%</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      <section className="dashboard-panel mb-4">
        <div className="d-flex flex-wrap justify-content-between align-items-start gap-3 mb-3">
          <div>
            <h3 className="h5 mb-1">{fromDate || toDate ? 'Attendance history' : "Today's attendance"}</h3>
            <p className="dashboard-subtitle mb-0">
              {timezone ? `Times shown in ${timezone}.` : 'Review check-ins and check members out.'}
            </p>
          </div>
          <div className="small text-secondary">
            {attendancePagination.total} record{attendancePagination.total === 1 ? '' : 's'}
          </div>
        </div>

        <div className="row g-2 align-items-end mb-3">
          <div className="col-12 col-md-3">
            <label htmlFor="attendance-search" className="form-label">Member search</label>
            <input id="attendance-search" className="form-control" type="search"
              value={search} onChange={(event) => setSearch(event.target.value)}
              placeholder="Name or member code" />
          </div>
          <div className="col-6 col-md-2">
            <label htmlFor="attendance-from-date" className="form-label">From date</label>
            <input id="attendance-from-date" className="form-control" type="date"
              value={fromDate} onChange={(event) => setFromDate(event.target.value)} />
          </div>
          <div className="col-6 col-md-2">
            <label htmlFor="attendance-to-date" className="form-label">To date</label>
            <input id="attendance-to-date" className="form-control" type="date"
              value={toDate} onChange={(event) => setToDate(event.target.value)} />
          </div>
          <div className="col-8 col-md-2">
            <label htmlFor="attendance-status" className="form-label">Status</label>
            <select id="attendance-status" className="form-select" value={status}
              onChange={(event) => setStatus(event.target.value)}>
              <option value="">All statuses</option>
              <option value="present">Present</option>
              <option value="late">Late</option>
            </select>
          </div>
          <div className="col-4 col-md-3">
            <button type="button" className="btn btn-light w-100"
              onClick={() => {
                setFromDate('')
                setToDate('')
                setSearch('')
                setStatus('')
              }}>
              Clear filters
            </button>
          </div>
        </div>

        {attendanceError && <div className="dashboard-alert mb-3" role="alert">{attendanceError}</div>}
        {attendanceLoading ? (
          <div className="dashboard-empty">Loading attendance…</div>
        ) : records.length === 0 ? (
          <div className="dashboard-empty">
            <CalendarDays size={28} />
            <span>No attendance records found for these filters.</span>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table members-table align-middle mb-0">
              <thead>
                <tr>
                  <th>MEMBER</th>
                  <th>MEMBER CODE</th>
                  <th>DATE</th>
                  <th>CHECK-IN</th>
                  <th>CHECK-OUT</th>
                  <th>STATUS</th>
                  <th>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.id}>
                    <td>{record.member?.user?.name || 'Member'}</td>
                    <td>{record.member?.memberCode || '—'}</td>
                    <td>{formatDate(record.attendanceDate)}</td>
                    <td><span className="d-inline-flex align-items-center gap-1"><Clock3 size={14} />{formatTime(record.checkInAt, timezone)}</span></td>
                    <td>{formatTime(record.checkOutAt, timezone)}</td>
                    <td><span className="badge text-bg-success">{record.status}</span></td>
                    <td>
                      {record.checkOutAt ? (
                        <span className="small text-secondary">Complete</span>
                      ) : (
                        <button type="button" className="btn btn-sm btn-outline-warning"
                          onClick={() => handleCheckOut(record.id)}>
                          Check out
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-3">
          <span className="small text-secondary">
            Page {attendancePagination.page} of {attendancePagination.pages}
          </span>
          <div className="d-flex gap-2">
            <button type="button" className="btn btn-sm btn-light"
              disabled={page <= 1 || attendanceLoading}
              onClick={() => setPage((current) => current - 1)}>
              Previous
            </button>
            <button type="button" className="btn btn-sm btn-light"
              disabled={page >= attendancePagination.pages || attendanceLoading}
              onClick={() => setPage((current) => current + 1)}>
              Next
            </button>
          </div>
        </div>
      </section>

      <p className="small text-secondary mb-0">
        Absences and attendance rates use active members eligible to attend on each gym-local day.
      </p>
    </div>
  )
}

export default Attendance