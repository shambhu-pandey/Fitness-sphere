# Database Design – Gym Management SaaS

**Version:** 1.0  
**Database:** PostgreSQL
**ORM:** Prisma
**Architecture:** Multi-Tenant Shared Database

---

## 1. Database Overview

Database name: gym_management

The SaaS billing runtime uses the Prisma models below. Amount fields are
`Decimal(10,2)` currency values; convert to paise only when creating or
verifying Razorpay orders.

The platform uses one shared MongoDB database.

Platform-level collections store SaaS administration and billing information.

Gym-level collections store individual gym operations.

All gym-level records must contain a valid gymId.

## 2. Platform-Level Collections

### 2.1 platformAdmins

Stores platform Super Admin accounts.

Fields:
- name
- email
- passwordHash
- role
- isActive
- createdAt
- updatedAt

### 2.2 gyms

Stores all registered gym tenants.

Fields:
- gymName
- slug
- ownerName
- email
- phone
- address
- status
- timezone
- subscriptionId
- createdAt
- updatedAt

### 2.3 saas_plans

Stores SaaS pricing plans.

Fields:
- code
- name
- description
- monthlyPrice
- yearlyPrice
- currency
- memberLimit
- staffLimit
- features
- isDemo
- isActive
- sortOrder
- createdAt
- updatedAt

### 2.4 saas_subscriptions

Stores SaaS subscriptions belonging to gym owners.

Fields:
- id
- gymId
- planId
- billingCycle
- status
- trialStartAt
- trialEndAt
- currentPeriodStart
- currentPeriodEnd
- nextBillingAt
- gracePeriodEndAt
- cancelledAt
- createdAt
- updatedAt

Statuses:
- trialing
- active
- past_due
- suspended
- cancelled

One subscription exists per gym. Monthly and yearly subscriptions start with a
seven-day trial; expired subscriptions receive a seven-day grace period before
suspension.

### 2.5 platform_invoices

Stores invoices issued by the platform to gym owners.

Fields:
- id
- gymId
- subscriptionId
- planId
- invoiceNumber
- amount
- currency
- billingCycle
- status
- dueDate
- paidAt
- idempotencyKey
- createdAt
- updatedAt

### 2.6 platform_payments

Stores money received from gym owners.

Fields:
- id
- gymId
- invoiceId
- amount
- currency
- provider
- razorpayOrderId
- razorpayPaymentId
- status
- paidAt
- createdAt
- updatedAt

### 2.7 domains

Stores gym website domains.

Fields:
- gymId
- hostname
- type
- status
- isPrimary
- verifiedAt
- createdAt

Domain types:
- subdomain
- custom

Domain statuses:
- pending
- verifying
- active
- failed
- suspended

### 2.8 auditLogs

Stores sensitive platform and gym administrative actions.

Fields:
- gymId (optional for platform-level actions)
- actorId
- actorType
- action
- resourceType
- resourceId
- metadata
- ipAddress
- createdAt

Audit logs must be protected from unauthorized modification.

---

## 3. Gym-Level Collections

### 3.1 users

Stores gym owners, staff and members.

Fields:
- gymId
- name
- email
- phone
- passwordHash
- role
- permissions
- status
- createdAt
- updatedAt

Roles:
- GYM_OWNER
- GYM_STAFF
- GYM_MEMBER

### 3.2 membershipPlans

Stores gym-specific membership plans.

Fields:
- gymId
- name
- description
- durationDays
- pricePaise
- currency
- features
- isActive
- createdAt
- updatedAt

### 3.3 memberships

Stores gym member subscription records.

Fields:
- gymId
- memberId
- planId
- startDate
- endDate
- amountPaise
- status
- paymentStatus
- createdAt
- updatedAt

Statuses:
- pending
- active
- expired
- cancelled
- frozen

### 3.4 membershipRequests

Stores requests for membership plans.

Fields:
- gymId
- memberId
- planId
- status
- requestedAt
- reviewedBy
- reviewedAt
- rejectionReason

Statuses:
- pending
- approved
- rejected
- cancelled

### 3.5 payments

Stores money collected by individual gyms.

Fields:
- gymId
- memberId
- membershipId
- amountPaise
- currency
- paymentMethod
- paymentGateway
- gatewayOrderId
- gatewayPaymentId
- status
- paidAt
- createdAt

Payment methods:
- cash
- upi
- razorpay
- card
- net_banking

Offline payments must be distinguished from gateway-verified payments.

### 3.6 attendance

Stores one attendance record per member and gym-local calendar day.

Fields:
- id
- gymId
- memberId
- attendanceDate
- checkInAt
- checkOutAt (optional)
- status (`present` or `late`)
- notes
- markedBy
- method (`manual` or `qr`)
- createdAt
- updatedAt

`attendanceDate` is stored as a PostgreSQL `DATE` derived using the gym's
configured timezone (default `Asia/Kolkata`); check-in and check-out timestamps
are stored as timezone-aware instants. A database unique constraint on
`gymId + memberId + attendanceDate` prevents duplicate check-ins. Member and
marker references include `gymId` to enforce tenant-safe relationships.

### 3.7 trainers

Stores gym trainer profiles.

Fields:
- gymId
- name
- email
- phone
- specialization
- profileImage
- status
- createdAt

### 3.8 enquiries

Stores potential gym customers.

Fields:
- id
- gymId
- name
- phone
- email (optional)
- message
- source
- status (`new`, `contacted`, `converted`, or `lost`)
- assignedTo (optional, an owner or staff user in the same gym)
- createdAt
- updatedAt

Enquiry and assignee references are scoped to the owning gym. Indexes support
gym-local status/date filtering, chronological listing, and phone searches.

### 3.9 notifications

Stores gym-specific notifications.

Fields:
- gymId
- userId
- title
- message
- type
- isRead
- createdAt

### 3.10 gymSettings

Stores gym-specific website and operational settings.

Fields:
- gymId
- branding
- contact
- address
- websiteContent
- seo
- features
- timezone
- createdAt
- updatedAt

---

## 4. Important Relationships

- One gym can have multiple users.
- One gym can have multiple membership plans.
- One member can have multiple historical memberships.
- One member can have at most one attendance record per gym-local date.
- One membership can have multiple payment records where partial payments are supported.
- One gym can have multiple trainers.
- One gym can have multiple website domains, but only one primary public domain.
- One gym can have multiple SaaS invoice and payment records over time.
- One SaaS subscription belongs to one gym at a time.
- One platform plan can be assigned to multiple gyms.

## 5. Indexing Strategy

Recommended indexes:

gyms:
- Unique slug

domains:
- Unique hostname
- gymId + status

users:
- Unique gymId + email
- gymId + phone

membershipPlans:
- gymId + isActive

memberships:
- gymId + memberId + endDate
- gymId + status

payments:
- gymId + createdAt
- gymId + memberId + createdAt

attendance:
- Unique gymId + memberId + attendanceDate
- gymId + attendanceDate + status
- gymId + status + attendanceDate
- gymId + checkInAt

platformSubscriptions:
- Unique gymId for one current subscription
- status + currentPeriodEnd

platformInvoices:
- Unique invoiceNumber
- gymId + createdAt

All indexes must be reviewed against actual application queries and uniqueness requirements.

## 6. Financial Data Rules

SaaS invoice and payment amounts are stored as decimal currency values with
two fractional digits. Currency is stored explicitly. Razorpay order amounts
are sent in paise (for example, ₹999 is sent as `99900`).

Gym membership payments and SaaS payments must use independent collections and reporting logic.

Payment status must be updated only after trusted payment verification.

Gateway webhook events must be processed idempotently to prevent duplicate financial entries.

Invoices and payment history must be preserved for audit purposes.

## 7. Security Rules

- Every gym-level document must contain gymId.
- Backend must derive authorized gymId from verified authentication.
- Never trust gymId supplied by the frontend.
- All reads and writes must be tenant-scoped.
- Use schema validation.
- Use compound indexes.
- Prevent duplicate payments.
- Use secure authentication.
- Protect platform-level collections using platform admin authorization.
- Preserve data after subscription suspension.

## 8. Database Acceptance Criteria

The database architecture is complete when:

1. All platform collections are defined.
2. All gym collections are defined.
3. Tenant relationships are documented.
4. Financial collections are separated.
5. Important indexes are identified.
6. Unique constraints are specified.
7. Monetary data uses integer paise.
8. Data ownership rules are documented.
9. Subscription lifecycle fields are defined.
10. Tenant isolation can be enforced through backend queries.

**End of Database Design v1.0**