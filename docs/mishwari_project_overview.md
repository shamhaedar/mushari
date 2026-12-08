# Mishwari Project Overview

> A "personal assistant by the hour" platform: Clients book a verified assistant to perform errands (shopping, pickup/delivery, car wash...). Assistants execute the tasks and upload proofs, payments are made via **Sham Cash** with admin review, and then earnings are transferred to the assistant's wallet.
> This document is based strictly on the actual provided source code archive (`mushari.rar`) rather than assumptions.

## 1. Goal
- Connect **Clients** with identity-verified **Assistants** to execute hourly tasks at a fixed rate per category (`Category.hourlyRate`).
- **Ensure Trust:** Assistant identity verification (front/back ID + selfie) with admin review, execution photo proofs, ratings, and audit logs.
- **Ensure Financial Accuracy:** Precise integer amounts in cents (`Int`), a double-entry transaction ledger after every operation, and an adjustable platform commission (default 20%).

## 2. Roles
| Role | Capabilities |
|---|---|
| `CLIENT` | Creates tasks, approves/rejects expenses, approves completion, uploads payment proof, rates the assistant. |
| `ASSISTANT` | Verifies identity, manages profile/services/availability, accepts and executes tasks, adds steps/expenses/photo proofs, requests wallet settlements. |
| `ADMIN` | Reviews verifications and payments, manages categories/commissions/settlements, bans users, reassigns/cancels tasks, views analytics and audit logs. |

> An `ADMIN` cannot be created via `/auth/register` (the DTO only accepts `CLIENT`/`ASSISTANT`); they are created via `prisma/seed.ts` using `ADMIN_*` environment variables.

## 3. Core Components (13 NestJS Modules)
| Module | Responsibility | Key Details |
|---|---|---|
| `auth` | Register/Login/Refresh/Sessions/Bans | Short-lived Access JWT (900s) + SHA-256 hashed Refresh Token stored in DB with **Rotation** and reuse detection. |
| `user` | Profile, Avatar, Password | Auto-creates Wallet upon registration (+ `AssistantProfile` for assistants). |
| `assistants` | Assistant profiles, Services, Availability, Public directory | Filter/sort by rating and tasks done, direct admin verification capability. |
| `verification` | Identity verification requests | 3 specific photos, restricted download access (owner or admin only). |
| `categories` | Service types and hourly rates | Public read, Admin write. |
| `tasks` | Booking and Task Lifecycle | 9 statuses, steps, expenses, photo proofs, status logs. |
| `chat` | Chat room per task | REST (no WebSocket), cursor pagination via `beforeId/afterId`, closed upon task completion. |
| `payments` | Sham Cash payment proof + Review + Refund | On approval: Task `COMPLETED` + Wallet ledger entry + Audit. |
| `wallet` | Balances, Transactions, Settlement requests | Advisory locks to prevent exceeding available balance. |
| `reviews` | One review per task | Updates aggregated `ratingAvg/ratingCount` (Denormalization). |
| `notifications` | In-app notifications + preferences | Created within the same transaction as the triggering event. |
| `urgent-requests` | Location-based urgent offers and claims | Wave expansion and expiry are evaluated lazily from PostgreSQL; clients and assistants poll over HTTP. |
| `support` | Support tickets | Open/Answered/Closed statuses. |
| `admin` | Dashboards: Analytics, Operations, Accounts, Finance, Quality, Audit | 18 endpoints, all restricted to `ADMIN`. |

## 4. Adopted Architecture
**Modular Monolith** on NestJS: A single deployable application with independent modules communicating via Dependency Injection within the process (no Message Broker or internal HTTP). Single PostgreSQL database via Prisma 7 (`@prisma/adapter-pg`). Files are stored locally on disk in `uploads/`.

![System Architecture](diagrams/system-architecture.png)

### Request Flow
`Throttler → JwtAuthGuard (+ DB Session Check) → RolesGuard → ValidationPipe → Controller → Service (Ownership + State + Transaction) → ResponseInterceptor/ExceptionFilter`

- **Success Response:** `{ "success": true, "data": … }` 
- **Error Response:** `{ success: false, statusCode, message, errors?, timestamp, path }`
- **Global Security:** `helmet`, `ValidationPipe(whitelist + forbidNonWhitelisted)`, Rate limits (100/min globally, 5/min for auth, 20/min for messages), magic-bytes image validation, 5MB limit.

### Core Workflow (Booking → Payment → Wallet)
```text
CLIENT  POST /tasks ───────────────► PENDING        (Advisory lock on assistant + schedule conflict prevention)
ASSISTANT accept ───────────────────► ACCEPTED
ASSISTANT on-the-way / start ───────► ON_THE_WAY → IN_PROGRESS   (Adds steps + expenses + photos)
ASSISTANT complete (needs ≥1 photo) ► PENDING_CLIENT_REVIEW
CLIENT  approve-completion ─────────► AWAITING_PAYMENT           (Requires no pending expenses)
CLIENT  POST /payments/tasks/:id ───► Payment=PENDING (Uploads Sham Cash proof)
ADMIN   approve ────────────────────► COMPLETED + EARNING(+total) + COMMISSION(−fee) in Wallet
```
*Exits:* `REJECTED` (Assistant from PENDING), `CANCELLED` (Both parties from PENDING/ACCEPTED, or Admin override), `REFUNDED` (for payments).

### Urgent request flow (HTTP polling only)
```mermaid
sequenceDiagram
    participant C as Client web app
    participant API as NestJS API
    participant DB as PostgreSQL
    participant A as Assistant web app
    C->>API: POST /urgent-requests
    API->>DB: Save SEARCHING request and first-wave offers
    loop Every 3-5 seconds
        A->>API: GET /urgent-requests/assistant/offers
        API->>DB: Evaluate due waves / return open offers
    end
    A->>API: POST /urgent-requests/{id}/accept
    API->>DB: Assistant advisory lock + conditional claim + Task
    C->>API: GET /urgent-requests/me/status
    API-->>C: ACCEPTED + ordinary Task + assistant coordinates
```
No Redis, WebSocket, or push provider is involved. Offer radii default to 2/5/10 km, each wave lasts 90 seconds, and assistant locations older than five minutes are excluded.

## 5. Data Model (26 Tables)
`User, Session, AssistantProfile, AssistantService, AvailabilitySlot, IdentityVerification, Category, Task, UrgentRequest, UrgentOffer, TaskStep, TaskExpense, TaskProof, TaskStatusLog, Payment, Wallet, Transaction, Settlement, FinanceSetting, Review, ChatRoom, Message, Notification, NotificationPreference, SupportTicket, AuditLog` — Details are in `prisma/schema.prisma` and the migrations directory.

## 6. APIs
**105 endpoints** across 14 Controllers, with no global prefix. Automated documentation via `docs/swagger.json` (OpenAPI 3.0.3) and live Swagger UI at `/docs` when running. Postman examples include the urgent request polling flow.

| Module Group | Endpoint Count |
|---|---|
| Tasks: 18 · Admin: 18 · Assistants: 11 · Auth: 9 | 56 |
| Categories: 6 · Notifications: 6 · Users: 6 · Verification: 6 · Wallet: 6 | 30 |
| Payments: 5 · Chat: 4 · Support: 4 · Reviews: 2 | 15 |
| Urgent requests: 4 | 4 |

## 7. Local Setup
```bash
cp .env.example .env          # Edit DATABASE_URL and JWT_SECRET
npm ci && npx prisma generate
npx prisma migrate deploy && npx prisma db seed
npm run start:dev             # http://localhost:3000  ·  Swagger: /docs
# OR: docker compose up --build
```

## 8. Directory Structure (`project/`)
```text
project/
├─ prisma/            schema.prisma · migrations/ (3) · seed.ts
├─ src/
│  ├─ main.ts · app.module.ts
│  ├─ common/         decorators (Auth/Roles/CurrentUser) · guards · filters · interceptors · utils
│  ├─ prisma/         PrismaModule (@Global) + PrismaService
│  └─ <module>/       controller · service · module · dto/   (x14)
├─ test/              unit and PostgreSQL concurrency tests
├─ .github/workflows/ci.yml
├─ prisma.config.ts · .env.example · .gitignore                   ← Added for submission
```
`src/generated/prisma` is excluded (`npx prisma generate` builds it).

## 9. Notes & Missing Files (Full Disclosure)
1. **Missing in Archive:** `package.json`/lock, `tsconfig.json`, `nest-cli.json`, `prisma.config.ts` (Prisma 7 requires this), and `.env.example`. Without these, the project doesn't build and CI fails. `prisma.config.ts` and `.env.example` were added as proposals.
2. **No native CI/CD files or Dockerfile:** The ones currently in `project/` are **proposed** and untested.
3. **Linux Deployment Breaking Bug:** `src/tasks/tasks.service.ts` imports `join` from `node:path/win32` (Line 24). This builds proof image paths in Windows format on Linux. Fix: `import { join } from 'node:path'`. (Source code was left unmodified).
4. File naming anomaly: `src/assistants/assistants.module.ts.ts` (double extension), imported as `assistants.module.ts.js`. It works but is confusing.
5. Image validation logic is duplicated in `tasks.service.ts`, `payments.service.ts`, and `common/utils/store-image.ts`. Consolidation is recommended.
6. Automated Tests: Only one spec file exists (`create-user.dto.spec.ts`). The Postman collection is the sole integration test, containing a `PATCH /users/me` request tagged with "known DTO mismatch".
7. Chat and Notifications rely entirely on HTTP Polling (in-app only). No Push/SMS/WebSocket applied.