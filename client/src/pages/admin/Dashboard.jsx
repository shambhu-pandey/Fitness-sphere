import { useEffect, useState } from 'react'
import api from '../../services/api'

const initialStats = [
  { label: 'Total Members', value: '�', change: 'Registered members', icon: '?' },
  { label: 'Active Members', value: '�', change: 'Currently active', icon: '?' },
  { label: 'Monthly Revenue', value: '�', change: 'Collected this month', icon: '?' },
  { label: "Today's Attendance", value: '�', change: 'Attendance marked today', icon: '?' },
]

function Dashboard() {
  const [members, setMembers] = useState([])
  const [totalMembers, setTotalMembers] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let mounted = true

    const loadDashboard = async () => {
      try {
        const response = await api.get('/members?page=1&limit=5')

        if (!mounted) return

        const data = response.data
        setMembers(data.members || [])
        setTotalMembers(data.total ?? data.count ?? 0)
      } catch (err) {
        if (mounted) {
          setError(err.response?.data?.message || 'Unable to load member information. Please check your login.')
        }
      } finally {
        if (mounted) setLoading(false)
      }
    }

    loadDashboard()

    return () => {
      mounted = false
    }
  }, [])

  const stats = [
    { ...initialStats[0], value: totalMembers === null ? '�' : totalMembers.toLocaleString('en-IN') },
    { ...initialStats[1], value: '�' },
    { ...initialStats[2], value: '�' },
    { ...initialStats[3], value: '�' },
  ]

  const getMemberName = (member) =>
    member.userId?.name || 'Unknown member'

  const getInitials = (name) =>
    name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()

  return (
    <div className="dashboard-page">
      <div className="dashboard-heading">
        <div>
          <p className="dashboard-eyebrow">OVERVIEW</p>
          <h1>Dashboard</h1>
          <p className="dashboard-subtitle">
            Welcome back! Here's what's happening at your gym today.
          </p>
        </div>

        <div className="dashboard-date">
          <span>?</span>
          {new Date().toLocaleDateString('en-IN', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })}
        </div>
      </div>

      {error && (
        <div className="dashboard-alert">
          {error}
        </div>
      )}

      <div className="stats-grid">
        {stats.map((stat, index) => (
          <div className="stat-card" key={stat.label}>
            <div className="stat-card-top">
              <span className="stat-label">{stat.label}</span>
              <span className={`stat-icon stat-icon-${index}`}>{stat.icon}</span>
            </div>
            <h2>{loading ? '...' : stat.value}</h2>
            <p>{stat.change}</p>
          </div>
        ))}
      </div>

      <div className="dashboard-content-grid">
        <section className="dashboard-panel members-panel">
          <div className="panel-heading">
            <div>
              <h3>Recent Members</h3>
              <p>Latest registered gym members</p>
            </div>
            <a href="/admin/members" className="panel-link">View all ?</a>
          </div>

          {loading ? (
            <div className="dashboard-empty">Loading members...</div>
          ) : members.length === 0 ? (
            <div className="dashboard-empty">No members found yet.</div>
          ) : (
            <div className="members-table-wrap">
              <table className="members-table">
                <thead>
                  <tr>
                    <th>MEMBER</th>
                    <th>MEMBER ID</th>
                    <th>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => {
                    const name = getMemberName(member)
                    return (
                      <tr key={member._id}>
                        <td>
                          <div className="member-cell">
                            <div className="member-avatar">{getInitials(name)}</div>
                            <div>
                              <strong>{name}</strong>
                              <span>{member.userId?.email || '�'}</span>
                            </div>
                          </div>
                        </td>
                        <td>{member.memberCode || '�'}</td>
                        <td>
                          <span className={`member-status ${member.status === 'active' ? 'status-active' : 'status-inactive'}`}>
                            {member.status}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="dashboard-panel quick-panel">
          <div className="panel-heading">
            <div>
              <h3>Quick Actions</h3>
              <p>Common management tasks</p>
            </div>
          </div>

          <div className="quick-actions">
            <a href="/admin/add-member" className="quick-action">
              <span className="quick-action-icon">+</span>
              <span>
                <strong>Add Member</strong>
                <small>Register a new member</small>
              </span>
              <span className="quick-arrow">?</span>
            </a>

            <a href="/admin/membership-plans" className="quick-action">
              <span className="quick-action-icon">?</span>
              <span>
                <strong>Manage Plans</strong>
                <small>View gym membership plans</small>
              </span>
              <span className="quick-arrow">?</span>
            </a>

            <a href="/admin/attendance" className="quick-action">
              <span className="quick-action-icon">?</span>
              <span>
                <strong>Mark Attendance</strong>
                <small>Manage daily attendance</small>
              </span>
              <span className="quick-arrow">?</span>
            </a>

            <a href="/admin/payments" className="quick-action">
              <span className="quick-action-icon">?</span>
              <span>
                <strong>View Payments</strong>
                <small>Track member payments</small>
              </span>
              <span className="quick-arrow">?</span>
            </a>
          </div>
        </section>
      </div>

      <div className="dashboard-bottom-note">
        <span className="note-indicator" />
        BMW-GYM Management System
        <span className="note-divider">�</span>
        Live member data is loaded from your backend API.
      </div>
    </div>
  )
}

export default Dashboard
