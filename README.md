<div align="center">

# مشواري · Mishwari

### A trusted assistant, for whatever the day brings.

Connect with verified local assistants for errands, shopping, pickup and delivery, and everyday tasks.

<br />

![NestJS](https://img.shields.io/badge/NestJS-API-EA2845?style=for-the-badge&logo=nestjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Database-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-ORM-2D3748?style=for-the-badge&logo=prisma&logoColor=white)

</div>

---

## The platform

Mishwari is a modular backend for an hourly personal-assistant marketplace. Clients book trusted assistants; assistants manage services and availability, complete tasks, and submit proof; admins review identity checks and payments.

| For clients | For assistants | For admins |
| --- | --- | --- |
| Book and track tasks, chat, approve expenses, pay, and leave reviews. | Manage a profile, services, availability, task progress, and wallet settlements. | Review verifications and payments, manage operations, and inspect finance and audit data. |

## At a glance

- **Task lifecycle:** Booking, scheduling, progress, expenses, proof, review, and completion.
- **Trust and safety:** Identity verification, role-based access, validation, and audit logs.
- **Wallet and payments:** Sham Cash payment review and transaction-backed assistant earnings.
- **Built for clarity:** Modular NestJS architecture, PostgreSQL, Prisma, and documented REST endpoints.

## Architecture

<div align="center">
  <img src="system-architecture.png" alt="Mishwari system architecture diagram" width="820" />
</div>

<details>
<summary><strong>Roles and permissions</strong></summary>
<br />
<div align="center">
  <img src="roles-permissions.png" alt="Mishwari roles and permissions diagram" width="820" />
</div>
</details>

## Database ERD

The diagram below is rendered directly by GitHub from the Prisma data model in [`prisma/schema.prisma`](prisma/schema.prisma).

```mermaid
erDiagram
    USER {
        int id PK
        string role
        string phone UK
    }
    SESSION {
        int id PK
        int userId FK
    }
    NOTIFICATION_PREFERENCE {
        int id PK
        int userId FK, UK
    }
    WALLET {
        int id PK
        int userId FK, UK
        int balance
    }
    TRANSACTION {
        int id PK
        int walletId FK
        int taskId FK
        int settlementId FK
        string type
        int amount
    }
    SETTLEMENT {
        int id PK
        int walletId FK
        int amount
        string status
    }
    ASSISTANT_PROFILE {
        int id PK
        int userId FK, UK
        string city
        float ratingAvg
    }
    ASSISTANT_SERVICE {
        int id PK
        int assistantId FK
        int categoryId FK
    }
    AVAILABILITY_SLOT {
        int id PK
        int assistantId FK
        int dayOfWeek
    }
    IDENTITY_VERIFICATION {
        int id PK
        int assistantId FK
        int reviewedById FK
        string status
    }
    CATEGORY {
        int id PK
        string name UK
        int hourlyRate
    }
    TASK {
        int id PK
        int clientId FK
        int assistantId FK
        int categoryId FK
        string status
    }
    TASK_STEP {
        int id PK
        int taskId FK
        string title
    }
    TASK_EXPENSE {
        int id PK
        int taskId FK
        int amount
    }
    TASK_PROOF {
        int id PK
        int taskId FK
        string imageUrl
    }
    TASK_STATUS_LOG {
        int id PK
        int taskId FK
        int changedById FK
    }
    PAYMENT {
        int id PK
        int taskId FK
        int reviewedById FK
        int refundedById FK
        string status
    }
    REVIEW {
        int id PK
        int taskId FK, UK
        int clientId FK
        int assistantId FK
        int rating
    }
    CHAT_ROOM {
        int id PK
        int taskId FK, UK
    }
    MESSAGE {
        int id PK
        int roomId FK
        int senderId FK
    }
    NOTIFICATION {
        int id PK
        int userId FK
        int taskId
    }
    SUPPORT_TICKET {
        int id PK
        int userId FK
        string status
    }
    AUDIT_LOG {
        int id PK
        int actorId FK
        string entityType
    }
    FINANCE_SETTING {
        int id PK
        int commissionRateBps
    }

    USER ||--o{ SESSION : has
    USER ||--o| NOTIFICATION_PREFERENCE : configures
    USER ||--o| WALLET : owns
    WALLET ||--o{ TRANSACTION : records
    WALLET ||--o{ SETTLEMENT : requests
    SETTLEMENT o|--o{ TRANSACTION : groups
    USER ||--o| ASSISTANT_PROFILE : has
    ASSISTANT_PROFILE ||--o{ ASSISTANT_SERVICE : offers
    CATEGORY ||--o{ ASSISTANT_SERVICE : includes
    ASSISTANT_PROFILE ||--o{ AVAILABILITY_SLOT : sets
    ASSISTANT_PROFILE ||--o{ IDENTITY_VERIFICATION : submits
    USER o|--o{ IDENTITY_VERIFICATION : reviews
    USER ||--o{ TASK : books
    USER ||--o{ TASK : performs
    CATEGORY ||--o{ TASK : categorizes
    TASK ||--o{ TASK_STEP : contains
    TASK ||--o{ TASK_EXPENSE : incurs
    TASK ||--o{ TASK_PROOF : documents
    TASK ||--o{ TASK_STATUS_LOG : tracks
    USER ||--o{ TASK_STATUS_LOG : changes
    TASK ||--o{ PAYMENT : receives
    USER o|--o{ PAYMENT : reviews
    USER o|--o{ PAYMENT : refunds
    TASK ||--o| REVIEW : receives
    USER ||--o{ REVIEW : writes
    USER ||--o{ REVIEW : is_rated
    TASK ||--o| CHAT_ROOM : opens
    CHAT_ROOM ||--o{ MESSAGE : contains
    USER ||--o{ MESSAGE : sends
    USER ||--o{ NOTIFICATION : receives
    USER ||--o{ SUPPORT_TICKET : opens
    USER o|--o{ AUDIT_LOG : performs
    TASK o|--o{ TRANSACTION : relates_to
```

## Tech stack

| Layer | Technologies |
| --- | --- |
| API | Node.js, NestJS, TypeScript |
| Data | PostgreSQL, Prisma |
| Authentication | JWT, refresh-token sessions, role-based authorization |
| API reference | OpenAPI specification and Swagger UI |
| Tests | Vitest |

## Quick start

**Requirements:** Node.js 18+, PostgreSQL, and npm.

```bash
git clone https://github.com/shamhaedar/mushari.git
cd mushari
npm ci
cp .env.example .env
```

Set `DATABASE_URL`, `JWT_SECRET`, and the `ADMIN_*` values in `.env`, then run:

```bash
npm exec prisma generate
npm exec prisma migrate deploy
npm exec prisma db seed
npm run start:dev
```

The API starts at `http://localhost:3000`; Swagger UI is available at [`/docs`](http://localhost:3000/docs). Run the test suite with `npm test`.

## Project map

```text
├── prisma/          Schema, migrations, and seed data
├── src/              NestJS modules and shared utilities
├── test/             API end-to-end tests
├── handoff/          OpenAPI specs and Postman collection
├── docs/             Project, performance, and CI/CD documentation
├── system-architecture.png
└── roles-permissions.png
```

## Documentation

- [API handoff and endpoint reference](handoff/README.md)
- [OpenAPI specification](handoff/mishwari-openapi.json)
- [Project overview](docs/mishwari_project_overview.md)
- [Performance report](docs/performance_report.md)
- [CI/CD documentation](docs/ci_cd_pipeline_documentation.md)
- [AI tools report](docs/AI_TOOLS.md)
