# CI Pipeline — Build · Test · Verify

> **File Status: Implemented.** `.github/workflows/ci.yml` runs validation, migrations, lint, tests, and build on pull requests and pushes to `main`. Image publishing and deployment are intentionally not configured.

## 📂 Associated Files
| File | Role |
|---|---|
| `.github/workflows/ci.yml` | Active GitHub Actions verification workflow. |
| `package.json` / `package-lock.json` | Locked dependencies and build/test scripts. |
| `prisma7.config.ts` | Prisma 7 CLI configuration. |
| `test/urgent-requests.concurrency.spec.ts` | PostgreSQL concurrency test, limited to a database with `test` in its name. |

## 🔄 Pipeline Stages
```text
PR / push ─► PostgreSQL 16 service ─► Prisma validate/migrate ─► oxlint ─► tests ─► build
```

| Stage | Actions Performed | Failure Condition |
|---|---|---|
| **Verify** | `npm ci` → `prisma validate` → `prisma migrate deploy` on PostgreSQL 16 → `oxlint` → `npm test` → `npm run build`. The concurrency test uses only the disposable `mushari_test` service database. | Any step fails. |

## 🏗️ Build Mechanism
- **Multi-stage Dockerfile:** 
  - `deps`: Runs `npm ci` and installs build tools (e.g., for bcrypt).
  - `build`: Executes `prisma generate` and `nest build`.
  - `runtime`: Uses `node:22-slim`, runs `npm prune --omit=dev`, sets up a non-root user, and defines a `HEALTHCHECK`.
- **Prisma Generation:** The `src/generated/prisma` directory is excluded from the repository (`.gitignore`) and is generated dynamically during the CI process and inside the Docker container.

## 🧪 Testing Mechanism
1. **Unit Testing:** Includes focused urgent-request dispatch and claim tests.
2. **Concurrency Testing:** Concurrent claims run against PostgreSQL and assert exactly one task is created. The test is skipped locally unless `URGENT_TEST_DATABASE_URL` is set to a dedicated database with `test` in its name.
3. **Migration Verification:** The workflow applies all migrations from scratch to its disposable PostgreSQL 16 service before tests.

## Deployment

Production deployment, container publishing, required reviewers, and secret management are not configured by this workflow. Configure and validate those separately before automating deployment.