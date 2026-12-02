# Gym Management SaaS Platform
## Product Requirements Document (PRD)

**Version:** 1.0  
**Product Type:** White-Label Multi-Tenant SaaS  
**Technology:** MERN Stack  
**Initial Pilot Customer:** BMW Gym, Sasaram, Bihar

---

## 1. Product Overview

The Gym Management SaaS Platform is a cloud-based software solution that allows multiple independent gyms to manage their websites, members, subscriptions, payments, attendance and business operations.

The platform owner manually registers gyms and creates gym owner accounts. Each gym receives its own public website through an automatically generated subdomain and a private management dashboard.

The software will be reusable across multiple gyms without requiring separate application development.

## 2. Business Model

The platform follows a subscription-based SaaS business model.

- Platform owner registers gyms manually.
- Every gym receives a seven-day free trial.
- Gym owners choose Starter, Professional or Enterprise plans.
- Monthly and yearly billing options are supported.
- Gym owners pay the platform owner for software access.
- Custom domains are available as a premium option.
- Gym websites are generated using reusable templates.

## 3. User Roles

### 3.1 Platform Super Admin
- Register and onboard gyms.
- Create gym owner accounts.
- Manage SaaS pricing plans.
- Assign software subscriptions.
- Manage platform invoices and payments.
- Suspend and reactivate gyms.
- Manage domains and website provisioning.
- View platform analytics.

### 3.2 Gym Owner
- Manage gym profile and branding.
- Manage staff and members.
- Create membership plans.
- Approve membership requests.
- Manage subscriptions and renewals.
- Manage payments and attendance.
- View reports and analytics.
- Customize public website.
- Manage SaaS software subscription.

### 3.3 Gym Staff
- Add and manage members according to permissions.
- Record attendance.
- Record offline payments.
- Assist with membership renewals.
- View authorized member information.

### 3.4 Gym Member
- View personal profile.
- View membership details.
- Check remaining membership days.
- View payment history.
- Pay for approved memberships.
- Renew memberships.
- Download receipts.

## 4. Public Gym Website

Every gym receives an independent public website containing:

- Home
- About
- Facilities
- Trainers
- Membership Plans
- Gallery
- Testimonials
- Contact
- Membership Enquiry

Each website supports independent branding, pricing, contact details, images and SEO configuration.

## 5. Gym Management Features

- Member management
- Staff management
- Membership plan management
- Subscription management
- Payment management
- Attendance management
- Enquiry management
- Revenue reports
- Notifications
- Website management

## 6. SaaS Subscription Management

The platform supports:

- Starter plan
- Professional plan
- Enterprise plan
- Monthly billing
- Yearly billing
- Seven-day free trial
- Invoice generation
- Online payment
- Payment verification
- Renewal reminders
- Subscription expiry
- Suspension and reactivation

SaaS billing must remain separate from gym membership payments.

## 7. Suspension Policy

When a gym's SaaS subscription expires and the grace period ends:

- Public website becomes suspended.
- Normal management dashboard becomes inaccessible.
- Owner retains access to a restricted billing and reactivation page.
- Gym data remains preserved.
- Successful payment reactivates the gym.

Initial proposed grace period: 7 days.

## 8. Website Hosting

Each gym receives an automatically generated subdomain.

Example:
- bmwgym.platform-domain.com
- powerfitness.platform-domain.com

Custom domain connection is a premium feature.

## 9. Multi-Tenant Architecture

All gym-specific records must be associated with a gymId.

A gym must only access its own:
- Members
- Payments
- Memberships
- Attendance
- Trainers
- Settings
- Reports

Platform-level data must remain separate from gym operational data.

## 10. Payment Systems

### Gym Payments
Money collected by gym owners from their members.

### SaaS Payments
Money collected by the platform owner from gym owners.

Both systems require independent:
- Payment records
- Invoices
- Transaction references
- Reports
- Payment verification

## 11. Technology Stack

- Frontend: React.js + Vite
- Styling: Bootstrap 5
- Backend: Node.js + Express.js
- Database: MongoDB Atlas
- ODM: Mongoose
- Authentication: JWT and secure cookies
- Payment Gateway: Razorpay
- Image Storage: Cloudinary
- Charts: Recharts

## 12. Initial Development Strategy

The product will be developed as a modular monolith with multi-tenant architecture.

The first customer used for real-world validation will be BMW Gym, Sasaram.

The platform must be designed so additional gyms can be onboarded through configuration instead of separate codebases.