# API Documentation – Gym Management SaaS

**Version:** 1.0  
**API Style:** REST  
**Base URL:** /api/v1  
**Backend:** Node.js + Express.js

---

## 1. API Conventions

All APIs use the following conventions:

- RESTful HTTP methods.
- JSON request and response bodies.
- Versioned API routes.
- Standardized error responses.
- Authentication through secure HttpOnly cookies.
- Request validation.
- Role-based authorization.
- Tenant-level data isolation.

Development base URL:

http://localhost:5000/api/v1

Production base URL:

https://api.yourplatform.com/api/v1

## 2. Authentication APIs

Base: /auth

| Method | Endpoint | Purpose | Access |
|---|---|---|---|
| POST | /login | Login | Public |
| POST | /logout | Logout | Authenticated |
| GET | /me | Current user | Authenticated |
| POST | /forgot-password | Password reset request | Public |
| POST | /reset-password | Reset password | Public |
| POST | /change-password | Change password | Authenticated |
| POST | /accept-invitation | Activate account | Invitation |

## 3. Platform Admin APIs

Base: /platform

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /dashboard | Platform analytics |
| GET | /gyms | List gyms |
| POST | /gyms | Register gym |
| GET | /gyms/:gymId | Gym details |
| PATCH | /gyms/:gymId | Update gym |
| POST | /gyms/:gymId/suspend | Suspend gym |
| POST | /gyms/:gymId/activate | Activate gym |
| GET | /plans | List SaaS plans |
| POST | /plans | Create SaaS plan |
| PATCH | /plans/:planId | Update plan |
| GET | /subscriptions | List subscriptions |
| PATCH | /subscriptions/:id | Update subscription |
| GET | /payments | SaaS payment records |
| GET | /invoices | SaaS invoices |

Access: Platform Super Admin only.

## 4. Gym APIs

Base: /gyms

| Method | Endpoint | Purpose |
|---|---|---|
| POST | / | Create gym |
| GET | /current | Current gym details |
| PATCH | /current | Update gym |
| GET | /current/settings | Get settings |
| PATCH | /current/settings | Update settings |
| POST | /current/owner-invitation | Invite owner |

Gym registration is controlled by the platform administration workflow.

## 5. Member APIs

Base: /members

| Method | Endpoint | Purpose |
|---|---|---|
| GET | / | List members |
| POST | / | Add member |
| GET | /:memberId | Member details |
| PATCH | /:memberId | Update member |
| PATCH | /:memberId/status | Change status |
| DELETE | /:memberId | Archive member |
| GET | /:memberId/history | Membership history |

Access depends on gym role and permissions.

## 6. Membership Plan APIs

Base: /membership-plans

| Method | Endpoint | Purpose |
|---|---|---|
| GET | / | List plans |
| POST | / | Create plan |
| GET | /:planId | Plan details |
| PATCH | /:planId | Update plan |
| DELETE | /:planId | Deactivate plan |

## 7. Membership APIs

Base: /memberships

| Method | Endpoint | Purpose |
|---|---|---|
| GET | / | List memberships |
| POST | / | Create membership |
| GET | /:id | Membership details |
| PATCH | /:id | Update membership |
| POST | /:id/renew | Renew membership |
| POST | /:id/freeze | Freeze membership |
| POST | /:id/cancel | Cancel membership |
| GET | /:id/history | Membership history |

## 8. Membership Request APIs

Base: /membership-requests

| Method | Endpoint | Purpose |
|---|---|---|
| POST | / | Submit request |
| GET | / | List requests |
| POST | /:id/approve | Approve request |
| POST | /:id/reject | Reject request |
| POST | /:id/cancel | Cancel request |

## 9. Gym Payment APIs

Base: /payments

| Method | Endpoint | Purpose |
|---|---|---|
| GET | / | List payments |
| POST | /offline | Record offline payment |
| POST | /online/order | Create payment order |
| POST | /online/verify | Verify payment |
| GET | /:paymentId | Payment details |
| GET | /:paymentId/receipt | Download receipt |
| POST | /:paymentId/refund | Initiate refund |

Gateway webhook:

POST /webhooks/razorpay

Payment processing must verify gateway signatures and prevent duplicate transactions.

## 10. SaaS Billing APIs

Base: /billing

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /subscription | Current SaaS subscription |
| GET | /plans | Available software plans |
| POST | /checkout | Create SaaS payment order |
| POST | /verify-payment | Verify SaaS payment |
| GET | /invoices | Owner invoices |
| GET | /invoices/:id | Invoice details |
| GET | /invoices/:id/download | Download invoice |
| GET | /payments | SaaS payment history |
| POST | /renew | Renew subscription |

## 11. Attendance APIs

Base: /attendance

| Method | Endpoint | Purpose |
|---|---|---|
| GET | / | Attendance records |
| POST | /check-in | Check-in |
| POST | /check-out | Check-out |
| GET | /member/:memberId | Member history |
| GET | /summary | Attendance analytics |

## 12. Website APIs

Base: /website

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /public | Public gym website data |
| PATCH | /settings | Update website settings |
| PATCH | /branding | Update branding |
| PATCH | /content | Update content |
| PATCH | /seo | Update SEO |
| GET | /preview | Preview configuration |

## 13. Domain APIs

Base: /domains

| Method | Endpoint | Purpose |
|---|---|---|
| GET | / | List domains |
| POST | /custom | Request custom domain |
| GET | /:id/verification | Verification status |
| POST | /:id/verify | Verify ownership |
| POST | /:id/activate | Activate domain |
| DELETE | /:id | Remove domain |

## 14. Trainer APIs

Base: /trainers

| Method | Endpoint | Purpose |
|---|---|---|
| GET | / | List trainers |
| POST | / | Add trainer |
| PATCH | /:id | Update trainer |
| DELETE | /:id | Archive trainer |

## 15. Enquiry APIs

Base: /enquiries

| Method | Endpoint | Purpose |
|---|---|---|
| POST | / | Submit public enquiry |
| GET | / | List enquiries |
| PATCH | /:id | Update enquiry |

## 16. Reports APIs

Base: /reports

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /dashboard | Gym dashboard analytics |
| GET | /revenue | Revenue reports |
| GET | /members | Member statistics |
| GET | /attendance | Attendance reports |

Platform analytics use separate platform-level endpoints.

## 17. Notification APIs

Base: /notifications

| Method | Endpoint | Purpose |
|---|---|---|
| GET | / | List notifications |
| PATCH | /:id/read | Mark as read |

## 18. Standard API Response

Success:

{
  "success": true,
  "message": "Member created successfully",
  "data": {
    "id": "member_id",
    "name": "Rahul Kumar"
  }
}

Error:

{
  "success": false,
  "message": "Access denied",
  "errorCode": "FORBIDDEN"
}

## 19. HTTP Status Codes

| Code | Meaning |
|---|---|
| 200 | Success |
| 201 | Created |
| 400 | Invalid request |
| 401 | Unauthorized |
| 403 | Forbidden |
| 404 | Not found |
| 409 | Conflict |
| 422 | Validation error |
| 429 | Rate limited |
| 500 | Internal server error |

## 20. API Security Rules

1. Authenticate every protected request.
2. Verify role permissions.
3. Derive gymId from trusted server-side context.
4. Never trust frontend-supplied gymId.
5. Enforce tenant-scoped database operations.
6. Validate request bodies and parameters.
7. Protect payment endpoints.
8. Verify payment gateway webhooks.
9. Prevent duplicate payment processing.
10. Restrict suspended gym operations.
11. Keep SaaS billing separate from gym payments.
12. Log sensitive administrative actions.

## 21. API Development Strategy

APIs will be implemented progressively according to the development roadmap.

Each API must have:
- Defined authorization.
- Request validation.
- Controller and service logic.
- Tenant isolation where applicable.
- Standardized response handling.
- Automated tests.

**End of API Documentation v1.0**