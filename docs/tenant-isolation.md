# Multi-Tenant Data Isolation & Security Design

**Version:** 1.0  
**Architecture:** Shared Database, Shared Collections  
**Database:** MongoDB Atlas  
**Backend:** Node.js + Express.js + Mongoose

---

## 1. Objective

The platform supports multiple independent gyms through a shared application and database.

Every gym must have access only to its own operational data.

The system must prevent unauthorized cross-tenant access, modification or deletion of information.

## 2. Multi-Tenant Strategy

The platform uses:

- One shared application.
- One shared MongoDB database.
- Shared collections for gym-specific records.
- A unique gymId for every gym.
- Backend-enforced tenant isolation.

Example:

Gym A:
gymId = gym_001

Gym B:
gymId = gym_002

Gym C:
gymId = gym_003

## 3. Tenant Identification

### Public Website

The backend identifies a gym through its registered and verified hostname.

Example:

bmwgym.platform-domain.com

The hostname resolves to the corresponding gym record.

Unregistered hostnames must not resolve to a gym.

### Private Dashboard

The backend identifies the gym through the authenticated user's verified session.

The gymId must not be accepted from:
- Request body
- Query parameters
- Untrusted headers
- Frontend local storage

Platform Super Admin operations follow separate authorization rules.

## 4. Tenant-Level Collections

Every gym-specific document must contain a gymId.

Examples:

- Users
- Membership plans
- Memberships
- Membership requests
- Payments
- Attendance
- Trainers
- Enquiries
- Notifications
- Gym settings

Platform-level collections have separate access policies.

## 5. Authentication and Authorization

Every protected request must pass:

1. Authentication verification.
2. User account status verification.
3. Role permission verification.
4. Tenant authorization.
5. SaaS subscription access verification where required.

Supported roles:

- PLATFORM_SUPER_ADMIN
- GYM_OWNER
- GYM_STAFF
- GYM_MEMBER

## 6. Tenant Isolation Middleware

The backend must create a trusted tenant context from the verified authentication session.

Example:

req.tenant = {
    gymId: authenticatedUser.gymId
};

Controllers and services must use this trusted context.

The client must never be allowed to override the tenant context.

## 7. Database Query Rules

Every gym-specific database operation must be scoped by gymId.

Example:

Member.find({
    gymId: req.tenant.gymId
});

Unsafe query:

Member.find({
    _id: req.params.id
});

Safer query:

Member.findOne({
    _id: req.params.id,
    gymId: req.tenant.gymId
});

The same rule applies to:
- Find operations
- Update operations
- Delete operations
- Aggregation pipelines
- Payment lookups
- Membership lookups
- Attendance queries

Updates and deletes must use tenant-scoped filters as well.

## 8. Data Ownership Rules

A gym owner can manage only their own gym.

Staff access depends on assigned permissions.

Gym members can access only their own member profile and related records.

Platform Super Admin has authorized platform-level access.

All sensitive cross-tenant administrative operations must be explicitly authorized and logged.

## 9. Domain Isolation

Each gym has a unique platform subdomain.

The backend maintains a domain-to-gym mapping.

Custom domains must undergo ownership verification before activation.

A domain must map to only one active gym.

Unverified, duplicated or suspended domains must not serve another gym's content.

## 10. SaaS Subscription Access Control

The platform checks SaaS subscription status before normal gym operations.

Allowed restricted operations during suspension:

- View outstanding invoice.
- View payment instructions.
- Complete pending payment.
- Access account support.
- View subscription status.

Normal gym management operations are blocked while suspended.

The public website displays a suspension page.

Existing data remains preserved.

## 11. Database Indexing

Recommended compound indexes:

Users:
{ gymId: 1, email: 1 }

Members:
{ gymId: 1, phone: 1 }

Memberships:
{ gymId: 1, memberId: 1 }

Payments:
{ gymId: 1, createdAt: -1 }

Attendance:
{ gymId: 1, memberId: 1, date: -1 }

These indexes must be adjusted according to actual uniqueness requirements and query patterns.

## 12. Security Requirements

- Hash passwords using bcrypt or Argon2.
- Use secure HttpOnly cookies.
- Enable HTTPS in production.
- Validate every incoming request.
- Enforce role-based permissions.
- Enforce tenant-level authorization.
- Apply rate limiting.
- Protect against NoSQL injection.
- Verify payment gateway signatures.
- Validate payment webhook events.
- Prevent duplicate payment processing.
- Maintain audit logs.
- Protect environment variables.
- Back up production data.

## 13. Tenant Isolation Testing

The development team must verify:

1. Gym A cannot view Gym B members.
2. Gym A cannot modify Gym B members.
3. Gym A cannot delete Gym B payments.
4. Gym A cannot access Gym B attendance.
5. Gym A cannot access Gym B reports.
6. Gym staff cannot access owner-only functions.
7. Gym members cannot access another member's information.
8. Suspended gyms cannot access normal management functions.
9. Platform Super Admin can perform authorized platform operations.
10. Unverified domains cannot access gym websites.

Tests must include manipulated IDs, request parameters and direct API requests.

## 14. Acceptance Criteria

The tenant isolation architecture is accepted only when:

- Every gym-specific record is associated with a valid gymId.
- Every tenant-level API enforces authorization.
- Cross-tenant read access is blocked.
- Cross-tenant update access is blocked.
- Cross-tenant deletion is blocked.
- Domain resolution is verified.
- SaaS subscription restrictions are enforced by the backend.
- Automated isolation tests pass.

**Security principle: A gym must never access another gym's private data, even if it manipulates frontend requests or API parameters.**