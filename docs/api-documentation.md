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

Base: `/api/v1/billing`

These endpoints manage the gym owner's platform subscription and are separate
from gym-member memberships and payments. They require an authenticated
`GYM_OWNER` and are scoped to the resolved gym. The owner can still access these
routes when normal gym access is suspended so a payment can restore service.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /subscription | Current subscription, available plans, and latest invoices |
| POST | /subscription/checkout | Create a Razorpay order for a plan and billing cycle |
| POST | /subscription/verify | Verify a captured Razorpay payment and activate the subscription |
| POST | /subscription/cancel | Schedule cancellation at the end of the current access period |

Checkout requires an `Idempotency-Key` header. The API validates the selected
plan on the server and verifies Razorpay's signature and captured payment
details before changing subscription state. Demo plan prices can only be used
with Razorpay test credentials.

## 11. Attendance APIs

Base: `/api/v1/attendance`

Attendance routes require an authenticated gym owner or staff account and are
scoped to the resolved gym. Viewing routes require `attendance:view`; check-in,
check-out, and correction routes require `attendance:mark`. Gym-local dates use
the gym's configured timezone (default `Asia/Kolkata`). The database enforces
one attendance record per member and gym-local date. Absence and attendance
percentages are calculated from active members eligible to attend on the date;
the API does not create absence records.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /dashboard | Active-member summary, today's counts, recent check-ins, and seven-day trend |
| GET | /today | Paginated attendance for the gym-local current date |
| GET | /members | Search active members for attendance check-in |
| GET | /history | Paginated, date/member/search/status-filtered history |
| GET | /member/:memberId | Member attendance and current-month summary |
| GET | /reports | Daily, weekly, or monthly trend and member-wise rates |
| POST | /check-in | Mark an active member present; duplicate check-ins return `409` |
| PATCH | /:id/check-out | Check out a gym-owned attendance record |
| PATCH | /:id | Correct attendance details without changing tenant or marker |

List routes accept `page` and `limit` (maximum `100`). Date filters use valid
`YYYY-MM-DD` dates. Reports accept `period=daily|weekly|monthly` or a custom
`fromDate`/`toDate` range, capped at 366 days.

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

Base: `/api/v1/enquiries`

Routes require an authenticated gym owner or staff account and are scoped to
the resolved gym. Listing requires `enquiries:view`; creating and updating
records requires `enquiries:manage`.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /assignees | List active same-gym owners and staff |
| GET | / | Paginated list with optional `search` and `status` filters |
| POST | / | Add a prospect with contact details, source, and notes |
| PATCH | /:id | Update prospect details, status, or same-gym assignee |

Enquiry statuses are `new`, `contacted`, `converted`, and `lost`.

## 16. Reports APIs

Base: `/api/v1/reports`

Reports require an authenticated gym owner or staff account with
`reports:view` and are scoped to the resolved gym.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /overview | Member, membership, revenue, attendance, payment-status, and enquiry-conversion metrics |

The `period` query accepts `week`, `month`, or `year` (last 7 days, last 30
days, or last 12 months). Date boundaries use the gym's configured timezone.
Revenue counts captured payments by payment date; enquiry conversion is
calculated for enquiries created within the selected period.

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

## Platform gym onboarding and owner invitation APIs

All `/platform/applications` endpoints require the separate HttpOnly platform-admin session. Public application and invitation-acceptance endpoints are rate limited.

| Method and path | Access | Purpose |
|---|---|---|
| `POST /api/v1/gym-applications` | Public | Submit a validated gym and owner application. |
| `GET /api/v1/platform/applications` | Platform admin | List applications, including safe provisioning status. Optional `status` filter. |
| `PATCH /api/v1/platform/applications/:id` | Platform admin | Set review state and internal notes/message. A provisioned application cannot be unapproved. |
| `POST /api/v1/platform/applications/:id/provision` | Platform admin | Provision an approved application (defaults to active `starter` SaaS plan). Idempotent for completed applications. |
| `POST /api/v1/platform/applications/:id/resend-invitation` | Platform admin | Rotate the one-use owner invitation token and attempt delivery. |
| `POST /api/v1/auth/invitations/accept` | Public bearer token | Accept a pending invitation and set the owner's password. Requires a token and password of at least 10 characters. |

Provisioning creates the tenant, inactive owner, seven-day trial, invitation token hash, website settings, and primary domain reservation within one database transaction. The domain status remains `reserved`; these APIs do not provision DNS or SSL. SMTP delivery is only attempted when all required server-side SMTP settings exist. Without SMTP in development, the one-time invitation URL is included only in a platform-admin response.
# Batch 2 public gym website APIs

Public website requests resolve a gym by an exact verified `GymDomain.hostname` in production. During local development only, the API client may send `X-Tenant-Slug` to select a fixture tenant.

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/api/v1/public/gym/site` | Public, active verified gym | Safe profile, website settings, signed media, and active membership plan data for the shared website. |
| GET | `/api/v1/public/gym/plans` | Public, active verified gym | Active membership plans only. |
| GET | `/api/v1/public/gym/gallery` | Public, active verified gym | Signed gallery media only. |
| GET | `/api/v1/public/gym/facilities` | Public, active verified gym | Signed facility media only. |
| GET | `/api/v1/public/gym/trainers` | Public, active verified gym | Signed trainer media only. |
| POST | `/api/v1/public/gym/enquiries` | Public, active verified gym; rate limited | Creates a website enquiry for the resolved gym; optional plan must be active and belong to that gym. |
| GET/PATCH | `/api/v1/gyms/website` | Authenticated gym owner/staff with settings permission | Read/update public website settings. |
| POST | `/api/v1/gyms/media/:kind` | Authenticated gym owner/staff with settings permission | Upload logo, cover, gallery, facility, or trainer images. |
| DELETE | `/api/v1/gyms/media/:kind/:assetId` | Authenticated gym owner/staff with settings permission | Delete a tenant-owned non-logo media asset. |

Application images use a one-time upload token returned only with the application submission response. An authenticated platform administrator can retrieve signed application image previews at `GET /api/v1/platform/applications/:id/media`.

## Batch 7 analytics APIs

Gym analytics use the resolved tenant and require `reports:view`. Detailed reports also require the matching member, attendance, payment, membership, or enquiry view permission for staff accounts. Platform analytics require the separate platform administrator session.

| Method and path | Access | Purpose |
|---|---|---|
| `GET /api/v1/analytics/overview` | Authenticated tenant user with `reports:view` | Tenant scoped membership, payment, refund, attendance, member growth, and enquiry aggregates. |
| `GET /api/v1/analytics/reports/:reportType` | Authenticated tenant user with `reports:view` and report permission | Paginated member, attendance, revenue, payment, membership, and enquiry detail. |
| `GET /api/v1/platform/analytics/overview` | Platform administrator | Platform gym, SaaS billing, subscription, application, notification, email, and growth aggregates. |
| `GET /api/v1/platform/analytics/reports/:reportType` | Platform administrator | Paginated SaaS revenue, gym registration, subscription, and payment detail. |

Analytics accepts `period=today|yesterday|last7|last30|thisMonth|lastMonth|last3Months|last6Months|thisYear|custom`. A custom range requires `fromDate` and `toDate` in `YYYY-MM-DD` format and cannot exceed two years. Gym analytics additionally accepts `planId`, `method`, `paymentStatus`, and `membershipStatus`. Platform analytics accepts `gymId`, `planId`, subscription `status`, and `billingCycle`.

Report endpoints accept `page` and `limit` for JSON tables, or `format=csv|pdf` for downloads. CSV exports are capped at 10,000 rows and PDF exports at 500 rows, with a truncation notice when a report exceeds the cap. SaaS revenue is calculated only from platform payments. Gym collections use captured payment records and recorded refunds. Attendance hour groupings use server-recorded check-in timestamps converted to the gym timezone. Missing historical subscription snapshots, trainer records, and membership-to-payment allocation are surfaced as metric limitations rather than estimated.

## Batch 8 member portal APIs

Member sessions use a dedicated HttpOnly `memberAccessToken` cookie with a `member_portal` token type. Member requests resolve the gym before verifying the session, and every self-service query is scoped to the authenticated member and gym. Gym-owner and authorized staff sessions continue to use `accessToken`.

| Method and path | Access | Purpose |
|---|---|---|
| `GET /api/v1/member-auth/context` | Public, active gym | Safe gym name and logo for the sign-in screen. |
| `POST /api/v1/member-auth/login` | Public, rate limited | Sign in an existing active gym member; there is no public member registration. |
| `POST /api/v1/member-auth/logout` | Public | Clear the member session cookie. |
| `GET /api/v1/member-portal/me` | Member | Own profile and current membership summary. |
| `PATCH /api/v1/member-portal/profile` | Member | Change own phone and address. |
| `POST /api/v1/member-portal/password` | Member | Change own password and invalidate the current session. |
| `POST/DELETE /api/v1/member-portal/profile-image` | Member | Upload or remove the authenticated member's profile photo. |
| `GET /api/v1/member-portal/memberships` | Member | Own membership history. |
| `GET /api/v1/member-portal/plans` | Member | Active, public plans for the resolved gym. |
| `GET/POST /api/v1/member-portal/requests` | Member | View own requests or ask the gym to approve a purchase, renewal, or upgrade. |
| `POST /api/v1/member-portal/requests/:id/payment-order` | Member | Start checkout for an approved request only. |
| `GET /api/v1/member-portal/attendance` | Member | Own attendance, with inclusive `from`/`to` dates and bounded pagination. |
| `GET /api/v1/member-portal/payments` | Member | Own paginated payment history. |
| `GET /api/v1/member-portal/payments/:id/receipt` | Member | Download a receipt for an own captured or refunded payment. |
| `GET /api/v1/member-portal/announcements` | Member | Read published announcements for the resolved gym. |
| `GET /api/v1/member-portal/notifications` | Member | List own notifications. |
| `PATCH /api/v1/member-portal/notifications/:id/read` and `PATCH /api/v1/member-portal/notifications/read-all` | Member | Mark one or all of the member's notifications as read. |
| `GET /api/v1/member-requests` and `PATCH /api/v1/member-requests/:id/review` | Gym owner/staff with `memberships:manage` | List and approve or reject member requests. |
| `GET/POST /api/v1/announcements` | Gym owner/staff with `settings:manage` | Review or publish a gym-wide announcement and notify members. |

Membership requests do not activate a membership. The gym must approve the request, and a membership is created only after payment capture is verified. Upgrade activation cancels the prior active membership and creates the replacement in the same transaction. The member portal migration adds only `MemberPortalRequest` and `GymAnnouncement` tables and their indexes and tenant-scoped foreign keys.
