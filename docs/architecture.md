# System Architecture – Gym Management SaaS

**Version:** 1.0  
**Architecture Style:** Multi-Tenant Modular Monolith  
**Technology:** MERN Stack

---

## 1. Architecture Overview

The platform uses a shared application architecture where multiple gyms operate independently through one deployed software system.

Each gym receives:
- A unique gym identifier.
- An automatically generated public website.
- An independent gym owner account.
- Separate members and staff.
- Independent membership plans and payments.
- A private management dashboard.

The application uses a shared MongoDB database with tenant-level data isolation.

## 2. Application Architecture

### Frontend
- React.js
- Vite
- React Router
- Bootstrap 5
- Axios
- Recharts

Frontend responsibilities:
- Public gym websites.
- Platform Super Admin dashboard.
- Gym Owner dashboard.
- Staff dashboard.
- Member portal.
- Dynamic gym branding.
- Role-based navigation.

### Backend
- Node.js
- Express.js
- Mongoose

Backend responsibilities:
- Authentication and authorization.
- Tenant identification.
- Gym onboarding.
- Member management.
- Membership management.
- Payment processing.
- SaaS billing.
- Domain management.
- Notifications.
- Reports.

### Database
MongoDB Atlas stores:
- Platform administration data.
- Gym information.
- Users.
- Gym membership records.
- Payment records.
- SaaS subscriptions.
- Domain configuration.
- Audit logs.

## 3. Application URL Architecture

Platform website:
yourplatform.com

Platform administration:
app.yourplatform.com/platform-admin

Common gym login:
app.yourplatform.com/login

Gym public websites:
bmwgym.yourplatform.com
powerfitness.yourplatform.com

Custom gym domains:
www.bmwgym.in

The platform uses hostname-based tenant resolution for public gym websites.

## 4. Request Flow

### Public Website Request

1. Visitor opens a gym subdomain.
2. Frontend identifies the requested hostname.
3. Backend resolves the hostname to a gym record.
4. Backend checks the gym's website status.
5. Gym branding and website configuration are retrieved.
6. Appropriate public pages are rendered.

### Gym Owner Login

1. Owner opens the common login page.
2. Enters email/phone and password.
3. Backend verifies credentials.
4. Backend identifies the owner's gym.
5. Backend checks role and gym subscription status.
6. Owner is directed to the correct dashboard.

### Platform Admin Request

1. Platform admin opens the platform admin route.
2. Backend verifies platform-level authentication.
3. Platform admin permissions are checked.
4. Platform management features are made available.

## 5. Backend Architecture

The backend follows a modular monolith architecture.

Main modules:

- Authentication
- Platform Administration
- Gym Management
- Tenant Management
- User Management
- Member Management
- Membership Plans
- Gym Subscriptions
- Gym Payments
- Attendance
- Trainers
- Reports
- Notifications
- SaaS Billing
- Domain Management

Each module contains its own routes, controllers, services and validators where appropriate.

## 6. Multi-Tenant Architecture

The platform uses a shared database and shared application.

Each gym-specific record must contain a gymId.

The authenticated user's gymId is resolved by the backend and applied to every tenant-specific database operation.

The frontend cannot choose or override its authorized gymId.

Platform-level collections are separated from gym operational collections.

## 7. Authentication and Authorization

Authentication uses secure sessions based on JWT stored in HttpOnly cookies.

Authorization uses role-based access control.

Supported roles:

- PLATFORM_SUPER_ADMIN
- GYM_OWNER
- GYM_STAFF
- GYM_MEMBER

Every protected endpoint must verify:
- Authentication.
- Role permissions.
- Tenant authorization.
- Gym subscription access where required.

## 8. SaaS Billing Architecture

SaaS billing and gym membership payments operate independently.

### SaaS Billing
The gym owner pays the platform for software access.

Supports:
- Monthly subscriptions.
- Yearly subscriptions.
- Seven-day free trials.
- Invoices.
- Payment verification.
- Renewals.
- Suspension.
- Reactivation.

Gym owners manage the current plan, billing cycle, cancellation, and invoice
history through `/api/v1/billing`. This billing access remains available when
ordinary gym operations are suspended. SaaS invoices and payments are stored
separately from member memberships and gym payment records. Demo plan prices
are accepted only when Razorpay is configured with test credentials.

### Gym Membership Billing
Gym members pay their gym for fitness memberships.

Supports:
- Online payments.
- Cash.
- Offline UPI.
- Payment history.
- Receipts.
- Refund records.

## 9. Subscription Access Control

The backend checks SaaS subscription status before allowing normal gym operations.

When a gym is suspended:
- Public website displays a suspension page.
- Normal owner dashboard access is blocked.
- Restricted billing access remains available.
- Existing data is preserved.
- Successful payment or authorized admin action restores access.

## 10. Website and Domain Architecture

Every gym receives a unique subdomain.

The platform resolves subdomains to the corresponding gym.

Custom domains are supported as a premium feature.

Domain management includes:
- Unique hostname registration.
- Ownership verification.
- DNS configuration.
- SSL certificate provisioning.
- Domain activation.
- Domain suspension.

Only verified and activated domains may serve gym websites.

## 11. External Integrations

- Razorpay: Payment processing.
- Cloudinary: Gym images and media.
- Email provider: Invitations and notifications.
- Domain and DNS provider: Subdomain and custom domain management.

External integrations must use secure environment variables and backend-side verification.

## 12. Security Requirements

- Password hashing.
- HttpOnly secure cookies.
- Authentication middleware.
- Role-based access control.
- Tenant isolation middleware.
- Request validation.
- Rate limiting.
- Payment signature verification.
- Webhook idempotency.
- Audit logging.
- Environment variable protection.
- Database backups.

## 13. Deployment Architecture

Frontend:
React application hosted on a suitable static hosting platform.

Backend:
Node.js Express application hosted on a production server.

Database:
MongoDB Atlas.

Media:
Cloudinary.

DNS and domains:
A managed DNS and hosting provider supporting wildcard subdomains and custom domains.

Production deployment must support HTTPS, secure cookies, monitoring and backups.

## 14. Architectural Principles

1. One shared application for multiple gyms.
2. No gym-specific hardcoding.
3. Strict tenant data isolation.
4. Independent SaaS and gym billing.
5. Reusable frontend components.
6. Modular backend architecture.
7. Centralized gym configuration.
8. Secure payment processing.
9. Configurable feature limits.
10. Scalable deployment without unnecessary microservices.