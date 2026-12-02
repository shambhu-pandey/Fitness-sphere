import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'

const navigation = [
  {
    title: 'MAIN MENU',
    items: [
      { label: 'Dashboard', path: '/admin', icon: '?', end: true },
      { label: 'Members', path: '/admin/members', icon: '?' },
      { label: 'Membership Plans', path: '/admin/membership-plans', icon: '?' },
      { label: 'Subscriptions', path: '/admin/subscriptions', icon: '?' },
    ],
  },
  {
    title: 'MANAGEMENT',
    items: [
      { label: 'Attendance', path: '/admin/attendance', icon: '?' },
      { label: 'Payments', path: '/admin/payments', icon: '?' },
      { label: 'Enquiries', path: '/admin/enquiries', icon: '?' },
      { label: 'Reports', path: '/admin/reports', icon: '?' },
    ],
  },
  {
    title: 'SYSTEM',
    items: [
      { label: 'Settings', path: '/admin/settings', icon: '?' },
    ],
  },
]

function AdminLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)

  return (
    <div className="admin-layout">
      {sidebarOpen && (
        <button
          className="sidebar-overlay"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside className={`admin-sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">B</div>
          <div>
            <h2>BMW<span>GYM</span></h2>
            <p>MANAGEMENT SYSTEM</p>
          </div>
          <button
            className="sidebar-close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            �
          </button>
        </div>

        <div className="sidebar-gym-card">
          <div className="gym-avatar">B</div>
          <div>
            <strong>BMW Gym</strong>
            <span>Sasaram, Bihar</span>
          </div>
          <span className="gym-status-dot" />
        </div>

        <nav className="sidebar-navigation">
          {navigation.map((group) => (
            <div className="nav-group" key={group.title}>
              <p className="nav-group-title">{group.title}</p>

              {group.items.map((item) => (
                <NavLink
                  key={item.path}
                  to={item.path}
                  end={item.end}
                  onClick={() => setSidebarOpen(false)}
                  className={({ isActive }) =>
                    `sidebar-link ${isActive ? 'active' : ''}`
                  }
                >
                  <span className="nav-icon">{item.icon}</span>
                  <span>{item.label}</span>
                  {item.end && <span className="nav-active-dot" />}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-help-icon">?</div>
          <div>
            <strong>Need help?</strong>
            <span>Contact support</span>
          </div>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <div className="topbar-left">
            <button
              className="menu-toggle"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              ?
            </button>

            <div className="breadcrumb-text">
              <span>BMW-GYM</span>
              <span className="breadcrumb-divider">/</span>
              <strong>Management Portal</strong>
            </div>
          </div>

          <div className="topbar-right">
            <div className="topbar-date">
              <span className="online-indicator" />
              System Online
            </div>

            <button className="notification-button" aria-label="Notifications">
              ?
              <span />
            </button>

            <div className="admin-profile">
              <div className="profile-avatar">A</div>
              <div className="profile-info">
                <strong>Gym Admin</strong>
                <span>Administrator</span>
              </div>
            </div>
          </div>
        </header>

        <section className="admin-content">
          <Outlet />
        </section>

        <footer className="admin-footer">
          <span>� {new Date().getFullYear()} BMW-GYM</span>
          <span>Gym Management Platform</span>
        </footer>
      </main>
    </div>
  )
}

export default AdminLayout
