import api from './api'

export const createPaymentOrder = (payload, idempotencyKey) => {
  return api.post('/payments/create-order', payload, {
    headers: {
      'Idempotency-Key': idempotencyKey,
    },
  })
}

export const verifyPayment = (payload) => {
  return api.post('/payments/verify', payload)
}

export const listPayments = (params = {}) => {
  return api.get('/payments', { params })
}

export const getPayment = (id) => {
  return api.get(`/payments/${id}`)
}

export const listMyPayments = (params = {}) => api.get('/payments/member', { params })
export const createMemberPaymentOrder = (payload, idempotencyKey) => api.post('/payments/member/create-order', payload, { headers: { 'Idempotency-Key': idempotencyKey } })
export const verifyMemberPayment = (payload) => api.post('/payments/member/verify', payload)
export const getPaymentAccount = () => api.get('/payments/account')
export const requestPaymentAccount = () => api.post('/payments/account/request')
export const approveOfflinePayment = (id, notes = '') => api.post(`/payments/${id}/approve-offline`, { notes })
export const refundPayment = (id, payload = {}) => api.post(`/payments/${id}/refund`, payload)
