🚀 Mishwari (مشواري) - Core Backend API

📖 Project Overview

Mishwari is a comprehensive freelance and personal assistant platform designed to seamlessly connect clients with verified local assistants for daily tasks, errands, and specialized services.

This repository contains the Core Backend API, built with a focus on scalability, data integrity, and high performance. It handles the entire business logic, including complex task lifecycles, ledger-based financial transactions, real-time messaging, and strict role-based access control (RBAC).

🏛️ System Architecture

The system follows a modular, domain-driven design pattern utilizing NestJS.

System Architecture Diagram: docs/diagrams/system-architecture.png

Roles & Permissions Flow: docs/diagrams/roles-permissions.png

Detailed Architectural Decisions: docs/PROJECT_OVERVIEW.md

✨ Key Features & Technical Highlights

1. Robust Financial Ledger (Wallets & Transactions)

Implemented a double-entry ledger system for Users and Assistants.

Utilizes Prisma $transaction to ensure ACID compliance for all financial movements (Earnings, Commissions, Payouts, Adjustments), guaranteeing zero data anomalies during race conditions.

2. Complex Task Lifecycle Management

State-machine-like tracking of tasks from PENDING to COMPLETED or CANCELLED.

Full audit trails using the TaskStatusLog entity to track who changed a status and when.

3. Role-Based Access Control (RBAC) & Security

Custom JWT Authentication strategies.

Granular endpoint protection using custom @Roles() and @CurrentUser() decorators.

Strict validation pipelines using class-validator and class-transformer.

4. Real-Time Capabilities

Database schema optimized for real-time chat (ChatRoom, Message) and system notifications, ready for WebSocket/Socket.io integration.

🚀 Performance Optimizations

We implemented several strategies to ensure the API remains blazing fast under load:

Strategic Database Indexing: Applied composite B-Tree indexes on frequently filtered columns (e.g., @@index([assistantId, status, scheduledAt]) on Tasks).

Cascade Operations: Enforced onDelete: Cascade at the database level to prevent orphaned records and reduce manual cleanup queries.

Detailed Performance Report: docs/PERFORMANCE.md

🛠️ Tech Stack

Framework: Node.js / NestJS (TypeScript)

Database: PostgreSQL

ORM: Prisma Client

API Documentation: Swagger (OpenAPI 3.0.3)

Containerization & CI/CD: Docker, Docker Compose, GitHub Actions

📂 Project Structure

mishwari-backend/
├── .github/workflows/   # CI/CD Pipelines (Build, Test, Deploy)
├── docs/                # Architectural diagrams, OpenAPI specs, and MD docs
├── prisma/              # Schema definition, Migrations, and Seeders
├── src/
│   ├── admin/           # Admin analytics and operations
│   ├── auth/            # JWT strategies and guards
│   ├── tasks/           # Core task state machine and logs
│   ├── wallet/          # Ledger, transactions, and settlements
│   ├── chat/            # Real-time messaging entities
│   └── common/          # Global filters, interceptors, and decorators
├── Dockerfile           # Production container configuration
└── docker-compose.yml   # Local infrastructure setup (DB, App)


⚙️ Local Development & Setup

Prerequisites

Node.js (v18 or higher)

Docker & Docker Compose

PostgreSQL (if running locally without Docker)

Installation Steps

Clone the repository:

git clone <repo-url>
cd mishwari-backend


Install dependencies:

npm ci


Environment Setup:
Copy the example environment file and update the credentials.

cp .env.example .env


Make sure to set DATABASE_URL, JWT_SECRET, and the admin seed credentials.

Spin up the Database (Optional - if using Docker):

docker-compose up -d db


Generate Prisma Client:

npm exec -- prisma generate


Run Migrations & Seed the Database:
For an empty database, create the schema and seed the admin account:

npm exec -- prisma migrate deploy
npm exec -- prisma db seed


(Note: If migrating an existing database, ensure you follow the baseline alignment instructions detailed in the original documentation).

Start the Application:

# Development watch mode
npm run build
npm run start:dev


📚 API Documentation (Swagger)

The API is fully documented using OpenAPI 3.0.3 specifications.
Once the server is running, the interactive Swagger UI can be accessed at:
👉 http://localhost:3000/docs

🧪 Running Tests

# unit tests
npm run test

# e2e tests
npm run test:e2e

# test coverage
npm run test:cov


🔄 CI/CD Pipeline

We use GitHub Actions for continuous integration and continuous deployment. The pipeline includes:

Automated linting and TypeScript compilation checks.

Building Docker images.

Automated staging deployment.

Pipeline Documentation: docs/CI_CD.md

🤖 AI Tools in Development

Artificial Intelligence tools were utilized to accelerate development, generate boilerplate code, optimize complex SQL queries, and assist in documentation drafting.

AI Usage Report: docs/AI_TOOLS.md