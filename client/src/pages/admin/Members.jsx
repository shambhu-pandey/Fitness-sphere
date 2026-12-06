import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Search, Plus, Users, UserCheck, UserX,
  Eye, Pencil, RefreshCw
} from 'lucide-react'
import api from '../../services/api'

function Members() {
  const [members, setMembers] = useState([])
  const [search, setSearch] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const searchTimer = useRef(null)

  useEffect(() => {
    return () => {
      if (searchTimer.current) window.clearTimeout(searchTimer.current)
    }
  }, [])

  const searchPending = search.trim() !== appliedSearch

  const loadMembers = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '10',
      })

      if (appliedSearch) params.set('search', appliedSearch)
      if (status !== 'all') params.set('status', status)

      const response = await api.get(`/members?${params.toString()}`)
      const data = response.data

      setMembers(data.members || [])
      setTotal(data.total || 0)
      setPages(data.pages || 1)
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to load members.')
    } finally {
      setLoading(false)
    }
  }, [page, appliedSearch, status])

  useEffect(() => {
    if (!searchPending) loadMembers()
  }, [loadMembers, searchPending])

  const activeCount = members.filter(member => member.status === 'active').length
  const inactiveCount = members.filter(member => member.status !== 'active').length

  const getInitials = (name = '') =>
    name.split(' ').filter(Boolean).map(part => part[0]).join('').slice(0, 2).toUpperCase()

  return (
    <div className="members-page">
      <div className="members-heading">
        <div>
          <p className="dashboard-eyebrow">GYM MANAGEMENT</p>
          <h1>Members</h1>
          <p className="dashboard-subtitle">Manage your gym members and their profiles.</p>
        </div>

        <Link to="/admin/add-member" className="members-add-button">
          <Plus size={17} /> Add Member
        </Link>
      </div>

      <div className="members-stats">
        <div className="members-stat-card">
          <Users size={20} />
          <span>Total Members</span>
          <strong>{total}</strong>
        </div>
        <div className="members-stat-card">
          <UserCheck size={20} />
          <span>Active on this page</span>
          <strong>{activeCount}</strong>
        </div>
        <div className="members-stat-card">
          <UserX size={20} />
          <span>Inactive on this page</span>
          <strong>{inactiveCount}</strong>
        </div>
      </div>

      <section className="dashboard-panel members-list-panel">
        <div className="members-toolbar">
          <div>
            <h3>All Members</h3>
            <p>Search and manage registered members</p>
          </div>
          <button className="members-refresh" onClick={loadMembers} disabled={loading || searchPending}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>

        <div className="members-filters">
          <div className="members-search">
            <Search size={17} />
            <input
              type="search"
              placeholder="Search name, email or phone..."
              value={search}
              onChange={event => {
                const value = event.target.value
                setSearch(value)
                setPage(1)
                if (searchTimer.current) window.clearTimeout(searchTimer.current)
                searchTimer.current = window.setTimeout(() => {
                  setAppliedSearch(value.trim())
                  searchTimer.current = null
                }, 300)
              }}
            />
          </div>

          <select
            value={status}
            onChange={event => {
              setStatus(event.target.value)
              setPage(1)
            }}
          >
            <option value="all">All Status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="blocked">Blocked</option>
          </select>
        </div>

        {error && <div className="dashboard-alert">{error}</div>}

        {loading ? (
          <div className="dashboard-empty">Loading members...</div>
        ) : members.length === 0 ? (
          <div className="members-empty">
            <Users size={35} />
            <strong>No members found</strong>
            <span>Try changing your search or add a new member.</span>
          </div>
        ) : (
          <div className="members-table-wrap">
            <table className="members-table full-members-table">
              <thead>
                <tr>
                  <th>MEMBER</th>
                  <th>MEMBER ID</th>
                  <th>PHONE</th>
                  <th>JOINING DATE</th>
                  <th>STATUS</th>
                  <th>ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {members.map(member => {
                  const name = member.userId?.name || 'Unknown member'
                  return (
                    <tr key={member._id}>
                      <td>
                        <div className="member-cell">
                          <div className="member-avatar">{getInitials(name)}</div>
                          <div>
                            <strong>{name}</strong>
                            <span>{member.userId?.email || 'ï¿½'}</span>
                          </div>
                        </div>
                      </td>
                      <td>{member.memberCode}</td>
                      <td>{member.userId?.phone || 'ï¿½'}</td>
                      <td>{member.joiningDate ? new Date(member.joiningDate).toLocaleDateString('en-IN') : 'ï¿½'}</td>
                      <td>
                        <span className={`member-status ${member.status === 'active' ? 'status-active' : 'status-inactive'}`}>
                          {member.status}
                        </span>
                      </td>
                      <td>
                        <div className="member-row-actions">
                          <Link to={`/admin/members/${member._id}`} className="member-action-button" title="View member" aria-label="View member">
                            <Eye size={15} />
                          </Link>
                          <button title="Edit member" aria-label="Edit member" disabled>
                            <Pencil size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="members-pagination">
          <span>Showing {members.length} of {total} members</span>
          <div>
            <button disabled={page <= 1 || loading || searchPending} onClick={() => setPage(p => p - 1)}>Previous</button>
            <strong>{page} / {pages}</strong>
            <button disabled={page >= pages || loading || searchPending} onClick={() => setPage(p => p + 1)}>Next</button>
          </div>
        </div>
      </section>
    </div>
  )
}

export default Members



