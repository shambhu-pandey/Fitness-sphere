import api from './api'

export const getAttendanceDashboard = () => api.get('/attendance/dashboard')

export const listAttendance = (params = {}) =>
  api.get('/attendance/today', { params })

export const searchAttendanceMembers = (params = {}) =>
  api.get('/attendance/members', { params })

export const getAttendanceHistory = (params = {}) =>
  api.get('/attendance/history', { params })

export const getMemberAttendance = (memberId, params = {}) =>
  api.get(`/attendance/member/${memberId}`, { params })

export const getAttendanceReports = (params = {}) =>
  api.get('/attendance/reports', { params })

export const checkInMember = (payload) =>
  api.post('/attendance/check-in', payload)

export const checkOutMember = (attendanceId) =>
  api.patch(`/attendance/${attendanceId}/check-out`)
