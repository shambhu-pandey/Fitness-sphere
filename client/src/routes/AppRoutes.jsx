import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import AdminLayout from '../layouts/AdminLayout'
import Dashboard from '../pages/admin/Dashboard'
import Members from '../pages/admin/Members'
import AddMember from '../pages/admin/AddMember'
import ViewMember from '../pages/admin/ViewMember'
import EditMember from '../pages/admin/EditMember'
import Login from '../pages/auth/Login'
import ProtectedRoute from './ProtectedRoute'

function ComingSoon({ title }) {
  return (
    <div className="dashboard-page">
      <p className="dashboard-eyebrow">GYM MANAGEMENT</p>
      <h1>{title}</h1>
      <div className="dashboard-panel mt-4">
        <h3>{title}</h3>
        <p className="dashboard-subtitle">This module is under development.</p>
      </div>
    </div>
  )
}

function AppRoutes() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route element={<ProtectedRoute allowedRoles={['GYM_OWNER', 'GYM_STAFF']} />}>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="members" element={<Members />} />
            <Route path="members/:id" element={<ViewMember />} />
            <Route path="members/:id/edit" element={<EditMember />} />
            <Route path="add-member" element={<AddMember />} />
            <Route path="membership-plans" element={<ComingSoon title="Membership Plans" />} />
            <Route path="subscriptions" element={<ComingSoon title="Subscriptions" />} />
            <Route path="attendance" element={<ComingSoon title="Attendance" />} />
            <Route path="payments" element={<ComingSoon title="Payments" />} />
            <Route path="enquiries" element={<ComingSoon title="Enquiries" />} />
            <Route path="reports" element={<ComingSoon title="Reports" />} />
            <Route path="settings" element={<ComingSoon title="Settings" />} />
          </Route>
        </Route>

        <Route path="/" element={<Navigate to="/admin" replace />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

export default AppRoutes





