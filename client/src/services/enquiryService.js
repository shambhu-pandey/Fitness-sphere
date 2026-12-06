import api from './api'

export const listEnquiries = (params = {}) =>
  api.get('/enquiries', { params })

export const listEnquiryAssignees = () =>
  api.get('/enquiries/assignees')

export const createEnquiry = (payload) =>
  api.post('/enquiries', payload)

export const updateEnquiry = (enquiryId, payload) =>
  api.patch(`/enquiries/${enquiryId}`, payload)
