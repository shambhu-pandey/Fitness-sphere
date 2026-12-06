import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import AdminLayout from '../layouts/AdminLayout'
import PlatformAdminLayout from '../layouts/PlatformAdminLayout'
import PublicGymLayout from '../layouts/PublicGymLayout'
import ProtectedRoute from './ProtectedRoute'
import MemberProtectedRoute from './MemberProtectedRoute'
import MemberLayout from '../layouts/MemberLayout'

const Dashboard = lazy(() => import('../pages/admin/Dashboard'))
const Members = lazy(() => import('../pages/admin/Members'))
const AddMember = lazy(() => import('../pages/admin/AddMember'))
const ViewMember = lazy(() => import('../pages/admin/ViewMember'))
const EditMember = lazy(() => import('../pages/admin/EditMember'))
const GymSettings = lazy(() => import('../pages/admin/GymSettings'))
const GymWebsiteManager = lazy(() => import('../pages/admin/GymWebsiteManager'))
const Login = lazy(() => import('../pages/auth/Login'))
const AcceptInvitation = lazy(() => import('../pages/auth/AcceptInvitation'))
const PasswordRecovery = lazy(() => import('../pages/auth/PasswordRecovery'))
const MembershipPlans = lazy(() => import('../pages/admin/MembershipPlans'))
const Memberships = lazy(() => import('../pages/admin/Memberships'))
const Payments = lazy(() => import('../pages/admin/Payments'))
const Attendance = lazy(() => import('../pages/admin/Attendance'))
const Enquiries = lazy(() => import('../pages/admin/Enquiries'))
const Reports = lazy(() => import('../pages/admin/Reports'))
const GymAnalytics = lazy(() => import('../pages/AnalyticsDashboard').then((module) => ({ default: module.GymAnalytics })))
const PlatformAnalytics = lazy(() => import('../pages/AnalyticsDashboard').then((module) => ({ default: module.PlatformAnalytics })))
const Subscriptions = lazy(() => import('../pages/admin/Subscriptions'))
const PlatformAdminLogin = lazy(() => import('../pages/platform/PlatformAdminLogin'))
const PlatformAdminDashboard = lazy(() => import('../pages/platform/PlatformAdminDashboard'))
const PlatformAddGymOwner = lazy(() => import('../pages/platform/PlatformAddGymOwner'))
const PlatformWebsites = lazy(() => import('../pages/platform/PlatformWebsites'))
const GymApplication = lazy(() => import('../pages/public/GymApplication'))
const PlatformAuditLogs = lazy(() => import('../pages/platform/PlatformAdminSections').then((module) => ({ default: module.PlatformAuditLogs })))
const PlatformDomains = lazy(() => import('../pages/platform/PlatformAdminSections').then((module) => ({ default: module.PlatformDomains })))
const PlatformGyms = lazy(() => import('../pages/platform/PlatformAdminSections').then((module) => ({ default: module.PlatformGyms })))
const PlatformSaasPlans = lazy(() => import('../pages/platform/PlatformAdminSections').then((module) => ({ default: module.PlatformSaasPlans })))
const PlatformSubscriptions = lazy(() => import('../pages/platform/PlatformAdminSections').then((module) => ({ default: module.PlatformSubscriptions })))
const PlatformPaymentAccounts = lazy(() => import('../pages/platform/PlatformPaymentAccounts'))
const PlatformPayments = lazy(() => import('../pages/platform/PlatformPayments'))
const PlatformCommunications = lazy(() => import('../pages/platform/PlatformCommunications'))
const PlatformInvoices = lazy(() => import('../pages/platform/PlatformInvoices'))
const NotificationPreferences = lazy(() => import('../pages/NotificationPreferences'))
const PublicHome = lazy(() => import('../pages/public/PublicPagesExpanded').then((module) => ({ default: module.Home })))
const MemberLogin = lazy(() => import('../pages/member/Login'))
const MemberDashboard = lazy(() => import('../pages/member/Dashboard'))
const MyMembership = lazy(() => import('../pages/member/MyMembership'))
const MemberRequests = lazy(() => import('../pages/member/RenewMembership'))
const MemberAttendance = lazy(() => import('../pages/member/Attendance'))
const MyPayments = lazy(() => import('../pages/member/MyPayments'))
const MemberAnnouncements = lazy(() => import('../pages/member/Announcements'))
const MemberNotifications = lazy(() => import('../pages/member/Notifications'))
const MemberProfile = lazy(() => import('../pages/member/Profile'))
const MemberRequestReview = lazy(() => import('../pages/admin/MemberPortalRequests'))
const GymAnnouncements = lazy(() => import('../pages/admin/GymAnnouncements'))

function AppRoutes() {
  return (
    <BrowserRouter>
      <Suspense fallback={<div className="app-loading" role="status">Loading…</div>}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/platform-admin/login" element={<PlatformAdminLogin />} />
          <Route path="/forgot-password" element={<PasswordRecovery />} />
          <Route path="/platform-admin/forgot-password" element={<PasswordRecovery platform />} />
          <Route path="/platform-admin" element={<PlatformAdminLayout />}>
            <Route index element={<PlatformAdminDashboard />} />
            <Route path="analytics" element={<PlatformAnalytics />} />
            <Route path="add-gym-owner" element={<PlatformAddGymOwner />} />
            <Route path="gyms" element={<PlatformGyms />} />
            <Route path="websites" element={<PlatformWebsites />} />
            <Route path="websites/:gymId" element={<GymWebsiteManager platformAdmin />} />
            <Route path="websites/:gymId/preview" element={<GymWebsiteManager platformAdmin section="preview" />} />
            <Route path="plans" element={<PlatformSaasPlans />} />
            <Route path="subscriptions" element={<PlatformSubscriptions />} />
            <Route path="payment-accounts" element={<PlatformPaymentAccounts />} />
            <Route path="payments" element={<PlatformPayments />} />
            <Route path="domains" element={<PlatformDomains />} />
            <Route path="audit" element={<PlatformAuditLogs />} />
            <Route path="communications" element={<PlatformCommunications />} />
            <Route path="invoices" element={<PlatformInvoices />} />
            <Route path="notification-preferences" element={<NotificationPreferences platform />} />
          </Route>
          <Route path="/apply" element={<GymApplication />} />
          <Route path="/accept-invitation" element={<AcceptInvitation />} />
          <Route path="/member/login" element={<MemberLogin />} />
          <Route element={<MemberProtectedRoute />}>
            <Route path="/member" element={<MemberLayout />}>
              <Route index element={<MemberDashboard />} />
              <Route path="membership" element={<MyMembership />} />
              <Route path="renew" element={<MemberRequests />} />
              <Route path="attendance" element={<MemberAttendance />} />
              <Route path="payments" element={<MyPayments />} />
              <Route path="announcements" element={<MemberAnnouncements />} />
              <Route path="notifications" element={<MemberNotifications />} />
              <Route path="profile" element={<MemberProfile />} />
              <Route path="*" element={<Navigate to="/member" replace />} />
            </Route>
          </Route>
          <Route element={<PublicGymLayout />}>
            <Route path="/" element={<PublicHome />} />
            <Route path="/about" element={<Navigate to="/#about" replace />} />
            <Route path="/plans" element={<Navigate to="/#plans" replace />} />
            <Route path="/facilities" element={<Navigate to="/#facilities" replace />} />
            <Route path="/trainers" element={<Navigate to="/#trainers" replace />} />
            <Route path="/gallery" element={<Navigate to="/#gallery" replace />} />
            <Route path="/contact" element={<Navigate to="/#contact" replace />} />
          </Route>
          <Route element={<ProtectedRoute allowedRoles={['GYM_OWNER', 'GYM_STAFF']} />}>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<Dashboard />} />
              <Route path="members" element={<Members />} />
              <Route path="members/:id" element={<ViewMember />} />
              <Route path="members/:id/edit" element={<EditMember />} />
              <Route path="add-member" element={<AddMember />} />
              <Route path="membership-plans" element={<MembershipPlans />} />
              <Route path="memberships" element={<Memberships />} />
              <Route path="member-requests" element={<MemberRequestReview />} />
              <Route path="announcements" element={<GymAnnouncements />} />
              <Route element={<ProtectedRoute allowedRoles={['GYM_OWNER']} />}><Route path="subscriptions" element={<Subscriptions />} /></Route>
              <Route path="attendance" element={<Attendance />} />
              <Route path="payments" element={<Payments />} />
              <Route path="enquiries" element={<Enquiries />} />
              <Route path="reports" element={<Reports />} />
              <Route path="analytics" element={<GymAnalytics />} />
              <Route path="notification-preferences" element={<NotificationPreferences />} />
              <Route element={<ProtectedRoute allowedRoles={['GYM_OWNER']} />}><Route path="settings" element={<GymSettings />} /></Route>
              <Route path="gym-profile" element={<Navigate to="/admin" replace />} />
              <Route path="website" element={<Navigate to="/admin" replace />} />
              <Route path="facilities" element={<Navigate to="/admin" replace />} />
              <Route path="trainers" element={<Navigate to="/admin" replace />} />
              <Route path="gallery" element={<Navigate to="/admin" replace />} />
              <Route path="website-preview" element={<Navigate to="/admin" replace />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default AppRoutes
