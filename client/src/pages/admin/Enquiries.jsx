import { useCallback, useEffect, useState } from 'react'
import {
  CheckCheck,
  ClipboardList,
  Mail,
  MessageSquareText,
  Phone,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
  Users,
} from 'lucide-react'
import {
  createEnquiry,
  listEnquiryAssignees,
  listEnquiries,
  updateEnquiry,
} from '../../services/enquiryService'

const STATUSES = [
  { value: 'all', label: 'All statuses' },
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'converted', label: 'Converted' },
  { value: 'lost', label: 'Lost' },
]

const SOURCES = [
  { value: 'walk_in', label: 'Walk-in' },
  { value: 'website', label: 'Website' },
  { value: 'phone', label: 'Phone' },
  { value: 'referral', label: 'Referral' },
  { value: 'social_media', label: 'Social media' },
  { value: 'other', label: 'Other' },
]

const EMPTY_FORM = {
  name: '',
  phone: '',
  email: '',
  source: 'walk_in',
  message: '',
  assignedTo: '',
}

const formatDate = (value) => {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function Enquiries() {
  const [enquiries, setEnquiries] = useState([])
  const [summary, setSummary] = useState({
    total: 0,
    new: 0,
    contacted: 0,
    converted: 0,
    lost: 0,
  })
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [updatingId, setUpdatingId] = useState('')
  const [error, setError] = useState('')
  const [assigneeError, setAssigneeError] = useState('')
  const [notice, setNotice] = useState('')
  const [assignees, setAssignees] = useState([])
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState({ total: 0, pages: 1 })
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)

  const loadEnquiries = useCallback(async (showRefresh = false) => {
    try {
      setError('')
      if (showRefresh) setRefreshing(true)
      else setLoading(true)

      const response = await listEnquiries({
        page,
        limit: 10,
        search: appliedSearch,
        status,
      })
      const data = response.data
      setEnquiries(data.enquiries || [])
      setSummary(data.summary || {
        total: 0,
        new: 0,
        contacted: 0,
        converted: 0,
        lost: 0,
      })
      setPagination({
        total: data.total || 0,
        pages: data.pages || 1,
      })
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Unable to load enquiries. Please try again.'
      )
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [page, status, appliedSearch])

  useEffect(() => {
    loadEnquiries()
  }, [loadEnquiries])

  const loadAssignees = useCallback(async () => {
    try {
      const response = await listEnquiryAssignees()
      setAssignees(response.data.assignees || [])
      setAssigneeError('')
    } catch (err) {
      setAssigneeError(
        err.response?.data?.message ||
          'Unable to load enquiry assignees. Please try again.'
      )
    }
  }, [])

  useEffect(() => {
    loadAssignees()
  }, [loadAssignees])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedSearch(search.trim())
      setPage(1)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [search])

  const handleCreate = async (event) => {
    event.preventDefault()
    try {
      setSaving(true)
      setError('')
      setNotice('')
      const response = await createEnquiry({
        ...form,
        email: form.email.trim() || null,
        assignedTo: form.assignedTo || null,
      })
      const created = response.data.enquiry
      setForm(EMPTY_FORM)
      setShowForm(false)
      setPage(1)
      setAppliedSearch('')
      setSearch('')
      setStatus('all')
      setNotice('Enquiry added successfully.')
      setEnquiries((current) => [created, ...current].slice(0, 10))
      setSummary((current) => ({
        ...current,
        total: current.total + 1,
        new: current.new + 1,
      }))
      setPagination((current) => ({
        ...current,
        total: summary.total + 1,
        pages: Math.max(1, Math.ceil((summary.total + 1) / 10)),
      }))
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Unable to create the enquiry. Please check the details and try again.'
      )
    } finally {
      setSaving(false)
    }
  }

  const handleStatusChange = async (enquiry, nextStatus) => {
    if (enquiry.status === nextStatus) return
    try {
      setUpdatingId(enquiry.id)
      setError('')
      setNotice('')
      await updateEnquiry(enquiry.id, { status: nextStatus })
      setNotice(`Enquiry status updated to ${nextStatus}.`)
      await loadEnquiries()
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Unable to update this enquiry. Please try again.'
      )
    } finally {
      setUpdatingId('')
    }
  }

  const handleAssigneeChange = async (enquiry, assignedTo) => {
    if ((enquiry.assignedTo || '') === assignedTo) return
    try {
      setUpdatingId(enquiry.id)
      setError('')
      setNotice('')
      await updateEnquiry(enquiry.id, { assignedTo: assignedTo || null })
      setNotice(assignedTo ? 'Enquiry assigned successfully.' : 'Enquiry unassigned.')
      await loadEnquiries()
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Unable to update the enquiry assignee. Please try again.'
      )
    } finally {
      setUpdatingId('')
    }
  }

  const retryLoading = () => {
    loadEnquiries()
    loadAssignees()
  }

  const visibleError = error || assigneeError

  const stats = [
    { label: 'Total enquiries', value: summary.total, Icon: Users, tone: 'gold' },
    { label: 'New', value: summary.new, Icon: UserPlus, tone: 'blue' },
    { label: 'Contacted', value: summary.contacted, Icon: Phone, tone: 'purple' },
    { label: 'Converted', value: summary.converted, Icon: CheckCheck, tone: 'green' },
  ]

  return (
    <div className="dashboard-page enquiries-page">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
        <div>
          <p className="dashboard-eyebrow">LEAD MANAGEMENT</p>
          <h1>Enquiries</h1>
          <p className="dashboard-subtitle mb-0">
            Capture prospects, follow up, and track conversions.
          </p>
        </div>
        <div className="d-flex gap-2">
          <button
            type="button"
            className="enquiry-secondary-button"
            onClick={() => loadEnquiries(true)}
            disabled={loading || refreshing}
          >
            <RefreshCw size={16} className={refreshing ? 'spin' : ''} />
            Refresh
          </button>
          <button
            type="button"
            className="enquiry-primary-button"
            onClick={() => {
              setShowForm((current) => !current)
              setError('')
            }}
          >
            <Plus size={17} />
            Add enquiry
          </button>
        </div>
      </div>

      <div className="row g-3 mb-4">
        {stats.map(({ label, value, Icon, tone }) => (
          <div className="col-6 col-xl-3" key={label}>
            <div className="dashboard-panel enquiry-stat-card h-100">
              <span className={`enquiry-stat-icon enquiry-stat-icon-${tone}`}>
                <Icon size={20} />
              </span>
              <div>
                <p>{label}</p>
                <strong>{value}</strong>
              </div>
            </div>
          </div>
        ))}
      </div>

      {notice && (
        <div className="enquiry-notice" role="status">
          {notice}
          <button type="button" aria-label="Dismiss message" onClick={() => setNotice('')}>
            ×
          </button>
        </div>
      )}

      {showForm && (
        <section className="dashboard-panel enquiry-form-panel mb-4">
          <div className="enquiry-section-heading">
            <div>
              <span className="enquiry-section-kicker">NEW LEAD</span>
              <h2>Add an enquiry</h2>
            </div>
            <button
              type="button"
              className="enquiry-close-button"
              onClick={() => setShowForm(false)}
              aria-label="Close enquiry form"
            >
              ×
            </button>
          </div>
          <form onSubmit={handleCreate}>
            <div className="row g-3">
              <div className="col-12 col-md-6">
                <label className="form-label" htmlFor="enquiry-name">Name</label>
                <input
                  id="enquiry-name"
                  className="form-control"
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                  maxLength={100}
                  required
                />
              </div>
              <div className="col-12 col-md-6">
                <label className="form-label" htmlFor="enquiry-phone">Phone</label>
                <input
                  id="enquiry-phone"
                  className="form-control"
                  type="tel"
                  value={form.phone}
                  onChange={(event) => setForm({ ...form, phone: event.target.value })}
                  maxLength={20}
                  minLength={7}
                  required
                />
              </div>
              <div className="col-12 col-md-6">
                <label className="form-label" htmlFor="enquiry-email">Email <span>(optional)</span></label>
                <input
                  id="enquiry-email"
                  className="form-control"
                  type="email"
                  value={form.email}
                  onChange={(event) => setForm({ ...form, email: event.target.value })}
                  maxLength={150}
                />
              </div>
              <div className="col-12 col-md-6">
                <label className="form-label" htmlFor="enquiry-source">Source</label>
                <select
                  id="enquiry-source"
                  className="form-select"
                  value={form.source}
                  onChange={(event) => setForm({ ...form, source: event.target.value })}
                >
                  {SOURCES.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </select>
              </div>
              <div className="col-12 col-md-6">
                <label className="form-label" htmlFor="enquiry-assignee">Assign to <span>(optional)</span></label>
                <select
                  id="enquiry-assignee"
                  className="form-select"
                  value={form.assignedTo}
                  onChange={(event) => setForm({ ...form, assignedTo: event.target.value })}
                >
                  <option value="">Unassigned</option>
                  {assignees.map((assignee) => (
                    <option key={assignee.id} value={assignee.id}>
                      {assignee.name} · {assignee.role === 'GYM_OWNER' ? 'Owner' : 'Staff'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-12">
                <label className="form-label" htmlFor="enquiry-message">Notes <span>(optional)</span></label>
                <textarea
                  id="enquiry-message"
                  className="form-control"
                  rows="3"
                  value={form.message}
                  onChange={(event) => setForm({ ...form, message: event.target.value })}
                  maxLength={1000}
                />
              </div>
            </div>
            <div className="d-flex justify-content-end gap-2 mt-3">
              <button
                type="button"
                className="enquiry-secondary-button"
                onClick={() => setShowForm(false)}
                disabled={saving}
              >
                Cancel
              </button>
              <button type="submit" className="enquiry-primary-button" disabled={saving}>
                <UserPlus size={16} />
                {saving ? 'Saving…' : 'Save enquiry'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="dashboard-panel enquiries-table-panel">
        <div className="enquiry-section-heading">
          <div>
            <span className="enquiry-section-kicker">PROSPECTS</span>
            <h2>Enquiry pipeline</h2>
            <p>
              {pagination.total} matching {pagination.total === 1 ? 'enquiry' : 'enquiries'}
            </p>
          </div>
          <ClipboardList size={22} className="enquiry-heading-icon" />
        </div>

        <div className="row g-2 mb-3">
          <div className="col-12 col-md-7">
            <div className="input-group">
              <span className="input-group-text enquiry-search-icon">
                <Search size={16} aria-hidden="true" />
              </span>
              <input
                aria-label="Search enquiries"
                type="search"
                className="form-control"
                placeholder="Search name, phone, email or source..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          <div className="col-12 col-md-5">
            <select
              aria-label="Filter enquiries by status"
              className="form-select"
              value={status}
              onChange={(event) => {
                setPage(1)
                setStatus(event.target.value)
              }}
            >
              {STATUSES.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </div>
        </div>

        {visibleError && (
          <div className="enquiry-alert" role="alert">
            <span>{visibleError}</span>
            <button type="button" onClick={retryLoading} disabled={loading}>
              Retry
            </button>
          </div>
        )}

        <div className="table-responsive">
          <table className="table enquiries-table align-middle">
            <thead>
              <tr>
                <th scope="col">Prospect</th>
                <th scope="col">Source</th>
                <th scope="col">Received</th>
                <th scope="col">Status</th>
                <th scope="col">Assignee</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="5" className="enquiry-state-cell">
                    <span className="enquiry-spinner" role="status" aria-label="Loading enquiries" />
                    Loading enquiries…
                  </td>
                </tr>
              ) : error && enquiries.length === 0 ? (
                <tr><td colSpan="5" className="enquiry-state-cell">Enquiries are unavailable until the request succeeds.</td></tr>
              ) : enquiries.length === 0 ? (
                <tr>
                  <td colSpan="5" className="enquiry-state-cell enquiry-empty-state">
                    <MessageSquareText size={24} />
                    <strong>No enquiries found</strong>
                    <span>Add a prospect or adjust your search filters.</span>
                  </td>
                </tr>
              ) : enquiries.map((enquiry) => (
                <tr key={enquiry.id}>
                  <td className="enquiry-prospect-cell">
                    <strong>{enquiry.name}</strong>
                    <a href={`tel:${enquiry.phone}`}><Phone size={13} />{enquiry.phone}</a>
                    {enquiry.email && (
                      <a href={`mailto:${enquiry.email}`}><Mail size={13} />{enquiry.email}</a>
                    )}
                    {enquiry.message && (
                      <span className="enquiry-note" title={enquiry.message}>
                        <MessageSquareText size={13} />
                        {enquiry.message}
                      </span>
                    )}
                    {enquiry.assignee?.name && (
                      <small className="enquiry-assignee">Assigned to {enquiry.assignee.name}</small>
                    )}
                  </td>
                  <td>
                    <span className="enquiry-source">
                      {SOURCES.find((item) => item.value === enquiry.source)?.label || enquiry.source}
                    </span>
                  </td>
                  <td className="enquiry-date">{formatDate(enquiry.createdAt)}</td>
                  <td>
                    <span className={`enquiry-status enquiry-status-${enquiry.status}`}>
                      {enquiry.status}
                    </span>
                    <label className="visually-hidden" htmlFor={`enquiry-status-${enquiry.id}`}>
                      Update status for {enquiry.name}
                    </label>
                    <select
                      id={`enquiry-status-${enquiry.id}`}
                      className="form-select enquiry-status-select"
                      value={enquiry.status}
                      disabled={updatingId === enquiry.id}
                      onChange={(event) => handleStatusChange(enquiry, event.target.value)}
                    >
                      {STATUSES.filter((item) => item.value !== 'all').map((item) => (
                        <option key={item.value} value={item.value}>{item.label}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <label className="visually-hidden" htmlFor={`enquiry-assignee-${enquiry.id}`}>
                      Assign {enquiry.name}
                    </label>
                    <select
                      id={`enquiry-assignee-${enquiry.id}`}
                      className="form-select enquiry-assignee-select"
                      value={enquiry.assignedTo || ''}
                      disabled={updatingId === enquiry.id}
                      onChange={(event) => handleAssigneeChange(enquiry, event.target.value)}
                    >
                      <option value="">Unassigned</option>
                      {enquiry.assignedTo && !assignees.some((item) => item.id === enquiry.assignedTo) && (
                        <option value={enquiry.assignedTo}>
                          {enquiry.assignee?.name || 'Inactive assignee'}
                        </option>
                      )}
                      {assignees.map((assignee) => (
                        <option key={assignee.id} value={assignee.id}>{assignee.name}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="enquiry-pagination">
          <small>Page {page} of {pagination.pages}</small>
          <div className="d-flex gap-2">
            <button
              type="button"
              className="enquiry-secondary-button"
              disabled={page <= 1 || loading || refreshing}
              onClick={() => setPage((current) => current - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="enquiry-secondary-button"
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

export default Enquiries