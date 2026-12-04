# CI/CD Pipeline — Build · Test · Deploy

> **File Status: Proposed — Not Implemented.** The submitted archive does not currently contain active workflows, deployment scripts, or a `package.json`. The structure described here is designed to be ready for activation once the missing configuration files are added, but it has not been executed in the current state.

## 📂 Associated Files
| File | Role |
|---|---|
| `.github/workflows/ci.yml` | The complete CI/CD Pipeline definition (GitHub Actions). |
| `Dockerfile` | Multi-stage production Docker image build configuration. |
| `docker-compose.yml` | Local/Server orchestration: API + PostgreSQL + Volume management. |
| `prisma.config.ts` & `.env.example` | Prisma 7 initialization and required environment variables. |
| `test/mishwari.postman_collection.json` | Integration testing suite (98 routes) executed via Newman. |

## 🔄 Pipeline Stages
```text
PR / push ─► verify ─┬─► image (main only) ─► deploy (manual approval: environment=production)
             security┘
```

| Stage | Actions Performed | Failure Condition |
|---|---|---|
| **Verify** | `npm ci` → `prisma generate` → `prisma validate` → lint → **build** → unit tests → apply migrations & seed on PostgreSQL 16 (service container) → start API → **run Newman** | Any step fails (except Newman currently). |
| **Security** | `npm audit --audit-level=high` + Gitleaks (detects exposed secrets in the repo). | High+ vulnerability or exposed secret found. |
| **Image** | Docker Buildx → Push to GHCR (GitHub Container Registry) with tags: `sha` and `latest` (utilizing build cache). | Docker build fails. |
| **Deploy** | SSH into server → `docker compose pull/up` → Container executes `prisma migrate deploy` then starts → health check `curl /docs`. | Health check fails. |

## 🏗️ Build Mechanism
- **Multi-stage Dockerfile:** 
  - `deps`: Runs `npm ci` and installs build tools (e.g., for bcrypt).
  - `build`: Executes `prisma generate` and `nest build`.
  - `runtime`: Uses `node:22-slim`, runs `npm prune --omit=dev`, sets up a non-root user, and defines a `HEALTHCHECK`.
- **Prisma Generation:** The `src/generated/prisma` directory is excluded from the repository (`.gitignore`) and is generated dynamically during the CI process and inside the Docker container.

## 🧪 Testing Mechanism
1. **Unit Testing:** Currently limited to a single spec (`create-user.dto.spec.ts`). Code coverage needs significant improvement.
2. **Integration/Smoke Testing:** The Postman collection covering all 98 routes is executed via Newman. Currently set to `continue-on-error: true` because specific IDs (e.g., `taskRejectId`, `expenseRejectId`) require manual setup. 
   * **Next Step:** Add Postman pre-request scripts to seed this data dynamically, then remove the `continue-on-error` flag.
3. **Migration Verification:** Ensures migrations can be applied seamlessly from scratch on every Pull Request.

## 🚀 Deployment Mechanism
- **Environment:** Single `production` environment with **Required Reviewers** (configured via GitHub Environments).
- **Required Secrets:** `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `GHCR_PAT`, alongside application environment variables on the server (`DATABASE_URL`, `JWT_SECRET`, etc.).
- **Rollback Strategy:** To rollback, re-run the deployment job using a previous `sha` tag (`IMAGE_TAG=<old-sha>`). *Note: Current migrations are roll-forward only; destructive migrations require manual intervention.*
- **Volume Persistence:** The `uploads/` directory (containing identity documents and payment proofs) is mapped to a persistent volume and requires automated backups along with the database.

## ⚠️ Pre-Activation Requirements
Before activating this pipeline, the following must be resolved:
1. Add `package.json` and `package-lock.json` containing the necessary scripts: `build`, `lint`, `test`, `start:dev`.
2. Fix the import path in `tasks.service.ts` (Change `node:path/win32` to a standard path import to prevent image path breakage on Linux/Docker environments).
3. Add `tsconfig.json` and `nest-cli.json`, ensuring the build output is correctly routed to `dist/main.js`.
4. Replace the placeholder `OWNER` in `docker-compose.yml` with the actual GitHub account/organization name.