import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { listMyAttendance } from '../../services/memberPortalService'

const date = (value) => value ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(value)) : '—'
const time = (value) => value ? new Intl.DateTimeFormat('en-IN', { timeStyle: 'short' }).format(new Date(value)) : '—'
export default function Attendance() {
  const [filters, setFilters] = useState({ from: '', to: '' }); const [page, setPage] = useState(1); const [result, setResult] = useState(null); const [loading, setLoading] = useState(true); const [error, setError] = useState('')
  useEffect(() => { listMyAttendance({ page, limit: 10, ...(filters.from ? { from: filters.from } : {}), ...(filters.to ? { to: filters.to } : {}) }).then(({ data }) => { setResult(data); setError('') }).catch((e) => setError(e.response?.data?.message || 'Attendance history is unavailable.')).finally(() => setLoading(false)) }, [page, filters])
  return <div className="member-page"><header className="member-page-heading"><div><p className="member-eyebrow">TRAINING HISTORY</p><h1>Attendance</h1><p>Only attendance records saved by your gym are shown here.</p></div></header>
    <section className="member-panel"><div className="member-panel-heading"><div><p className="member-eyebrow">VISIT RECORDS</p><h2>Attendance history</h2></div><div className="member-date-filters"><label>From<input type="date" value={filters.from} onChange={(e) => { setPage(1); setFilters((x) => ({ ...x, from: e.target.value })) }}/></label><label>To<input type="date" value={filters.to} onChange={(e) => { setPage(1); setFilters((x) => ({ ...x, to: e.target.value })) }}/></label></div></div>
      {error && <div className="member-alert" role="alert">{error}</div>}{loading ? <p className="member-empty">Loading records…</p> : error ? <p className="member-empty">Attendance history is currently unavailable.</p> : !result?.attendance?.length ? <p className="member-empty">No attendance records match this date range.</p> : <div className="member-table-wrap"><table className="member-table"><thead><tr><th>Date</th><th>Check in</th><th>Check out</th><th>Status</th></tr></thead><tbody>{result.attendance.map((row) => <tr key={row.id}><td>{date(row.attendanceDate)}</td><td>{time(row.checkInAt)}</td><td>{time(row.checkOutAt)}</td><td><span className="member-status muted">{row.status}</span></td></tr>)}</tbody></table></div>}
      {!!result?.pages && result.pages > 1 && <div className="member-pagination"><span>{result.total} attendance records</span><div><button className="member-icon-button" disabled={page <= 1 || loading} onClick={() => setPage((v) => v - 1)} aria-label="Previous page"><ChevronLeft size={16}/></button><span>Page {page} of {result.pages}</span><button className="member-icon-button" disabled={page >= result.pages || loading} onClick={() => setPage((v) => v + 1)} aria-label="Next page"><ChevronRight size={16}/></button></div></div>}
    </section>
  </div>
}
