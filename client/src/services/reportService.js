import api from './api'

export const getReportOverview = (params = {}) =>
  api.get('/reports/overview', { params })
