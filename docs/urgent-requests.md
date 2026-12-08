# Urgent requests

Urgent requests use the existing NestJS and PostgreSQL stack. They do not use Redis, WebSockets, or a push provider. Assistant and client web apps recover current state through authenticated polling endpoints.

## Flow and states

```mermaid
stateDiagram-v2
    [*] --> SEARCHING: Client creates request
    SEARCHING --> SEARCHING: 90 seconds elapsed / expand radius
    SEARCHING --> ACCEPTED: First eligible assistant claims
    SEARCHING --> EXPIRED: Final wave elapsed
    SEARCHING --> CANCELLED: Admin cancels
    ACCEPTED --> [*]: Ordinary Task starts ON_THE_WAY
    EXPIRED --> [*]
    CANCELLED --> [*]
```

Default radii are 2, 5, and 10 km. Wave duration is 90 seconds, maximum assistant location age is five minutes, and task duration defaults to one whole hour. Urgent requests use the active category hourly rate, zero service fee, and the same configured commission calculation as ordinary tasks.

The assistant app polls `GET /urgent-requests/assistant/offers` no more often than once every three seconds. The client polls `GET /urgent-requests/me/status`. The database stores wave and expiry state; reads and acceptance lazily advance due requests. Consequently, a request with no reads may remain marked `SEARCHING` past its expiry until the next read. An eager multi-instance cron worker is intentionally not required.

## Endpoint contract

Success responses use the existing `{ "success": true, "data": ... }` envelope.

| Method and path | Role | Purpose |
|---|---|---|
| `POST /urgent-requests` | CLIENT | Create a request with `categoryId`, `address`, `description`, `latitude`, and `longitude`. |
| `GET /urgent-requests/assistant/offers` | ASSISTANT | Return up to 50 current offers, including request/category, address, distance, wave, and expiry. |
| `POST /urgent-requests/:id/accept` | ASSISTANT | Claim an active offer; the first successful conditional claim creates a normal task. |
| `GET /urgent-requests/me/status` | CLIENT | Return the latest request or `null`; accepted requests include the ordinary task shape and exact assistant coordinates. |
| `PUT /assistants/me/location` | ASSISTANT | Store latitude/longitude and refresh the location timestamp; response contains only `updatedAt`. |
| `GET /admin/urgent-requests` | ADMIN | Paginated request visibility with status and text filters. |
| `PATCH /admin/urgent-requests/:id/cancel` | ADMIN | Cancel a searching request, notify its client, and write an `AuditLog` entry. |

Coordinates must be valid latitude/longitude values. Assistant coordinates are not returned in public assistant profiles, offer lists, or admin list results; only the assistant can update their own location, and the requesting client receives the accepted assistant's exact current coordinates from its own status endpoint.

## Authorization

```mermaid
flowchart LR
    Client[CLIENT] --> Create[Create request]
    Client --> Status[Poll own request status]
    Assistant[ASSISTANT] --> Location[Update own location]
    Assistant --> Offers[Poll own offers]
    Assistant --> Accept[Accept own offer]
    Admin[ADMIN] --> List[List urgent requests]
    Admin --> Cancel[Cancel searching request]
```

Request and offer reads are scoped to the authenticated user. A request that is missing or belongs to another client is returned as not found. Admin cancellation is limited to requests still in `SEARCHING`.

## Claim and concurrency

An assistant claim runs in a single Prisma transaction. It acquires the existing single-key assistant advisory lock first, then the urgent-request advisory lock, verifies current eligibility and task conflicts, and performs a conditional update guarded by request status, wave, and expiry. Only after that succeeds does it create the task, status log, chat room, and client notification. A failed or competing claim rolls back without creating those records. The other offered assistants are notified in a separate transaction after the winner transaction commits.

Normal and urgent task creation share the same task pricing, commission, busy-status conflict check, task include, and full-name mapping helpers.

## Configuration and rate limits

Optional environment settings:

| Variable | Default |
|---|---:|
| `URGENT_RADIUS_WAVES_KM` | `2,5,10` |
| `URGENT_WAVE_TIMEOUT_SECONDS` | `90` |
| `URGENT_LOCATION_MAX_AGE_SECONDS` | `300` |
| `URGENT_REQUEST_LIMIT` | `3` |
| `URGENT_REQUEST_WINDOW_SECONDS` | `600` |

Request creation is limited to three per minute at the route and three per ten minutes in PostgreSQL, in addition to the one-searching-request-per-client constraint. Assistant offer polling permits 25 requests per minute, compatible with the recommended three-second interval. Location updates permit 12 per minute.

The PostgreSQL concurrency test uses only `URGENT_TEST_DATABASE_URL`; it refuses database names without `test`. Apply migrations to that dedicated test database before running the concurrency test.
