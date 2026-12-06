import api from './api'

export const getSaasSubscriptionOverview = () =>
  api.get('/billing/subscription')

export const createSaasCheckout = (selection, idempotencyKey) =>
  api.post('/billing/subscription/checkout', selection, {
    headers: { 'Idempotency-Key': idempotencyKey },
  })

export const verifySaasCheckout = (payment) =>
  api.post('/billing/subscription/verify', payment)

export const cancelSaasSubscription = () =>
  api.post('/billing/subscription/cancel')
