# Mishwari — Authentication API

**Version:** 1.0.0  
**Last updated:** 2026-11-29  
**Base URL (local):** `http://localhost:3000`  
**Content type:** `application/json`  
**Auth:** `Authorization: Bearer <accessToken>`

This document covers the authentication, session-management and admin user-moderation endpoints. No other API modules are exposed yet.

---

## Contents

1. [Quick start](#1-quick-start)
2. [Environments](#2-environments)
3. [Response format](#3-response-format)
4. [Authentication model](#4-authentication-model)
5. [Endpoints](#5-endpoints)
6. [Error catalog](#6-error-catalog)
7. [Rate limits](#7-rate-limits)
8. [Frontend integration guide](#8-frontend-integration-guide)
9. [Postman collection](#9-postman-collection)
10. [Not available yet](#10-not-available-yet)

---

## 1. Quick start

1. Import `Mishwari-Frontend.postman_collection.json` and `Mishwari-Local.postman_environment.json` into Postman.
2. Select the **Mishwari - Local** environment.
3. Set `baseUrl` to a URL your machine can reach (see [Environments](#2-environments)).
4. Set `adminPhone` / `adminPassword` if you want to try the admin endpoints.
5. Run **1. Auth → Register client**, then **Login client**, then **Get my sessions**.

The collection stores the returned tokens automatically, so the next requests are already authenticated.

---

## 2. Environments

| Environment | Base URL | Notes |
|---|---|---|
| Local | `http://localhost:3000` | Only reachable from the machine running the API. From another device use the backend machine's LAN IP, e.g. `http://192.168.1.20:3000`. |
| Dev | _ask backend_ | Shared development deployment. |
| Staging | _ask backend_ | Pre-production. |

**CORS:** the current build calls `app.enableCors()` with no allow-list, so browser requests from any origin are accepted. If a request is blocked by CORS, ask the backend to add your origin explicitly.

There is **no** `/api` or `/v1` prefix. Paths start at `/auth/...`.

---

## 3. Response format

### 3.1 Success

Every successful response is wrapped:

```json
{
  "success": true,
  "data": {}
}
```

`data` is the payload described per endpoint below.

### 3.2 Error

```json
{
  "success": false,
  "statusCode": 401,
  "message": "session is no longer valid",
  "timestamp": "2026-11-29T10:15:30.123Z",
  "path": "/auth/sessions"
}
```

- `errors` is present **only** for validation errors (HTTP 400) and is a non-empty array of strings.
- `timestamp` is ISO 8601 UTC.
- `path` is the request path.

### 3.3 Validation errors

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation failed",
  "errors": [
    "role must be one of the following values: CLIENT, ASSISTANT"
  ],
  "timestamp": "2026-11-29T10:15:30.123Z",
  "path": "/auth/register"
}
```

Validation messages are English `class-validator` strings. Display them as a list, or map them to fields by matching keywords.

> The API uses NestJS `ValidationPipe` with `whitelist` and `forbidNonWhitelisted`. **Any extra field in a request body returns 400.** Send exactly the documented fields.

---

## 4. Authentication model

### 4.1 Tokens

| Token | Format | Lifetime | Suggested storage |
|---|---|---|---|
| `accessToken` | JWT | `expiresIn` seconds (default **900** = 15 min) | Memory (or `sessionStorage`) |
| `refreshToken` | Opaque string, currently `<sessionId>.<secret>` — **treat as opaque** | `REFRESH_TTL_DAYS` days (default **7**) | `localStorage` (web) / Keychain / Keystore (mobile) |

- Send the access token on every protected request: `Authorization: Bearer <accessToken>`.
- The access token is **checked against the database session on every request**. Logout or an admin block invalidates it immediately, even if the JWT has not expired yet.
- Refresh tokens are **rotated on every** `POST /auth/refresh`. The old token becomes invalid.
- Reusing an old refresh token is treated as an attack: **all sessions of that user are revoked** and the API returns `401 "refresh token reused, all sessions revoked"`.

### 4.2 Sessions

- Every successful login creates a new session (one per device / browser).
- The `User-Agent` header is stored on the session (max 255 chars).
- `GET /auth/sessions` returns active sessions, newest first. `isCurrent` marks the session belonging to the access token used for the request.
- `POST /auth/logout` revokes the current session only.
- `POST /auth/logout-others` revokes every other session of the user.

### 4.3 Flow

```
Register ──► Login ──► { user, accessToken, refreshToken, expiresIn }
                │
                ├──► protected calls with  Authorization: Bearer <accessToken>
                │
                ├── 401? ──► POST /auth/refresh (single-flight) ──► retry once
                │                 │
                │                 └── 401 ──► clear tokens ──► login screen
                │
                └──► Logout ──► current session revoked
```

### 4.4 Critical: single-flight refresh

Because refresh tokens rotate and reuse revokes every session:

- **Never** call `/auth/refresh` in parallel with the same refresh token.
- Queue concurrent 401s and perform **one** refresh, then replay the failed requests.
- Do **not** auto-refresh on a 401 from `/auth/login`, `/auth/register` or `/auth/refresh` itself.
- Across browser tabs, use a lock (`localStorage` mutex / `BroadcastChannel`) or a backend-for-frontend. Two tabs refreshing at the same moment will trigger reuse detection and log the user out everywhere.

---

## 5. Endpoints

### 5.1 `POST /auth/register`

Creates a `CLIENT` or `ASSISTANT` account. Public.

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `fullName` | string | yes | trimmed; 1–100 characters |
| `phone` | string | yes | whitespace removed; `^\+?[0-9]{8,15}$`; unique |
| `password` | string | yes | 8–64 characters |
| `role` | string | yes | `CLIENT` or `ASSISTANT` only |

`ADMIN` cannot be registered through the API. Admin accounts are provisioned by the backend.

**Example request**

```json
{
  "fullName": "Test Client",
  "phone": "+963999123456",
  "password": "Pass12345",
  "role": "CLIENT"
}
```

**201 Created**

```json
{
  "success": true,
  "data": {
    "id": 12,
    "fullName": "Test Client",
    "phone": "+963999123456",
    "role": "CLIENT"
  }
}
```

The response never contains `passwordHash`.

**Errors**

| Status | Message | When |
|---|---|---|
| 400 | `Validation failed` | invalid/missing field or extra field (`errors[]` explains) |
| 409 | `phone already exists` | phone is already registered |
| 429 | rate limit | more than 5 registrations per minute from the same IP |

---

### 5.2 `POST /auth/login`

Public.

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `phone` | string | yes | same phone rules as register |
| `password` | string | yes | 1–128 characters |

**Example request**

```json
{
  "phone": "+963999123456",
  "password": "Pass12345"
}
```

**200 OK**

```json
{
  "success": true,
  "data": {
    "user": {
      "id": 12,
      "fullName": "Test Client",
      "phone": "+963999123456",
      "role": "CLIENT"
    },
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "34.8f3c9a...",
    "expiresIn": 900
  }
}
```

`expiresIn` is a number of **seconds**.

**Errors**

| Status | Message | When |
|---|---|---|
| 400 | `Validation failed` | invalid body |
| 401 | `invalid phone or password` | unknown phone or wrong password |
| 403 | `account is blocked` | user is blocked by an admin |
| 429 | rate limit | more than 5 logins per minute from the same IP |

---

### 5.3 `POST /auth/refresh`

Public (the refresh token is the credential).

**Body**

| Field | Type | Required | Rules |
|---|---|---|---|
| `refreshToken` | string | yes | non-empty; the token returned by login/refresh |

**Example request**

```json
{ "refreshToken": "34.8f3c9a..." }
```

**200 OK**

```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "refreshToken": "34.1b7e42...",
    "expiresIn": 900
  }
}
```

Both tokens are new. **Replace both stored values atomically.** If the response is lost after the server rotated the token, the stored refresh token is stale — the user must log in again.

**Errors**

| Status | Message | When |
|---|---|---|
| 400 | `Validation failed` | missing/empty token |
| 401 | `invalid refresh token` | malformed, expired, revoked, or unknown token |
| 401 | `refresh token reused, all sessions revoked` | an older token of the same session was used |
| 403 | `account is blocked` | user was blocked without revoking the session (rare) |
| 429 | rate limit | more than 5 refreshes per minute from the same IP |

---

### 5.4 `POST /auth/logout`

Requires `Authorization: Bearer <accessToken>`.

No body.

**200 OK**

```json
{ "success": true, "data": { "message": "logged out" } }
```

Revokes the current session. The access token stops working immediately.

**Errors:** `401` when the token is missing or the session is already invalid.

---

### 5.5 `POST /auth/logout-others`

Requires `Authorization: Bearer <accessToken>`.

No body.

**200 OK**

```json
{
  "success": true,
  "data": {
    "message": "other sessions logged out",
    "revoked": 1
  }
}
```

`revoked` is the number of sessions that were revoked (can be `0`).

**Errors:** `401` when the token is missing or invalid.

---

### 5.6 `GET /auth/sessions`

Requires `Authorization: Bearer <accessToken>`.

**200 OK**

```json
{
  "success": true,
  "data": [
    {
      "id": 34,
      "userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) ...",
      "createdAt": "2026-11-29T10:00:00.000Z",
      "expiresAt": "2026-12-06T10:00:00.000Z",
      "isCurrent": true
    },
    {
      "id": 31,
      "userAgent": "PostmanRuntime/7.43.0",
      "createdAt": "2026-11-28T18:20:00.000Z",
      "expiresAt": "2026-12-05T18:20:00.000Z",
      "isCurrent": false
    }
  ]
}
```

- `userAgent` can be `null`.
- Only active sessions are returned (not revoked, not expired).
- Ordered by `createdAt` descending.

**Errors:** `401` when the token is missing or the session is no longer valid.

---

### 5.7 `PATCH /auth/block/:id`

**ADMIN only.** Requires `Authorization: Bearer <adminAccessToken>`.

No body. `:id` must be a positive integer.

**200 OK**

```json
{ "success": true, "data": { "message": "user blocked" } }
```

Effects:

- The user's status becomes `BANNED`.
- **All sessions of that user are revoked immediately** (access and refresh tokens stop working).
- The user cannot log in: `403 "account is blocked"`.

**Errors**

| Status | Message | When |
|---|---|---|
| 400 | `Validation failed (numeric string is expected)` | `:id` is not numeric |
| 401 | `Unauthorized` | missing/invalid token |
| 403 | `you do not have permission` | caller is not an admin |
| 403 | `cannot block an admin` | target user is an admin |
| 404 | `user not found` | no user with that id |

---

### 5.8 `PATCH /auth/unban/:id`

**ADMIN only.** Requires `Authorization: Bearer <adminAccessToken>`.

No body. `:id` must be a positive integer.

**200 OK**

```json
{ "success": true, "data": { "message": "user unblocked" } }
```

The user can log in again. **Old sessions are not restored** — the user must sign in.

**Errors:** `400` invalid id, `401` missing/invalid token, `403` not an admin, `404` user not found.

---

## 6. Error catalog

| Status | `message` | When | Frontend action |
|---|---|---|---|
| 400 | `Validation failed` | request body fails validation; see `errors[]` | show field/list errors |
| 400 | `Validation failed (numeric string is expected)` | non-numeric `:id` in block/unban | programming error |
| 401 | `invalid phone or password` | login with wrong credentials | inline error |
| 401 | `session is no longer valid` | access token's session revoked/expired | refresh once, then logout |
| 401 | `invalid refresh token` | refresh token malformed/expired/revoked | logout |
| 401 | `refresh token reused, all sessions revoked` | old refresh token reused | hard logout + security notice |
| 401 | `Unauthorized` | missing or malformed `Authorization` header | logout |
| 403 | `you do not have permission` | non-admin calls block/unban | hide admin UI |
| 403 | `cannot block an admin` | admin targets another admin | show error |
| 403 | `account is blocked` | blocked user tries to log in | blocked screen |
| 404 | `user not found` | block/unban unknown id | show error |
| 409 | `phone already exists` | register with an existing phone | offer login |
| 429 | `ThrottlerException: Too Many Requests` | rate limit exceeded | disable action + countdown |

Treat `statusCode` as the source of truth; message text is for display/debugging.

---

## 7. Rate limits

| Route | Limit | Window | Scope |
|---|---|---|---|
| `POST /auth/register` | 5 | 60 s | per IP |
| `POST /auth/login` | 5 | 60 s | per IP |
| `POST /auth/refresh` | 5 | 60 s | per IP (current build — confirm with backend) |
| all other routes | 100 | 60 s | per IP |

- Validation failures **count** towards the limit.
- Exceeding it returns `429`.
- The limit is **per IP**, not per user. Everyone behind the same NAT/office network shares it.
- If the API is deployed behind a reverse proxy without `trust proxy`, every client may appear to have the proxy's IP and share a single bucket. The backend must configure this correctly.

**Frontend UX:** disable the submit button while a request is in flight, show a countdown on 429, and never auto-retry login/register/refresh in a loop.

---

## 8. Frontend integration guide

### 8.1 Storage

- Access token: memory (preferred) or `sessionStorage`.
- Refresh token: `localStorage` (web) or secure storage (mobile).
- Web `localStorage` is readable by XSS. If the app has strict security requirements, use a BFF with an HttpOnly cookie instead.
- On logout, clear **both** tokens and any cached user data, even if the logout request fails.

### 8.2 Axios interceptor with single-flight refresh

```js
import axios from 'axios';

const api = axios.create({ baseURL: import.meta.env.VITE_API_URL });

let refreshPromise = null;

async function refreshTokens() {
  if (!refreshPromise) {
    refreshPromise = api
      .post('/auth/refresh', { refreshToken: storage.getRefreshToken() })
      .then(({ data }) => {
        storage.setTokens(data.data.accessToken, data.data.refreshToken);
        return data.data.accessToken;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

api.interceptors.request.use((config) => {
  const token = storage.getAccessToken();
  if (token && !config.skipAuth) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { response, config } = error;
    if (!response || !config) return Promise.reject(error);

    const url = config.url || '';
    const isAuthCall =
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/refresh');

    if (response.status === 401 && !config._retried && !isAuthCall) {
      config._retried = true;
      try {
        const token = await refreshTokens();
        config.headers = { ...config.headers, Authorization: `Bearer ${token}` };
        return api(config);
      } catch (refreshError) {
        storage.clear();
        window.location.assign('/login');
        return Promise.reject(refreshError);
      }
    }

    if (response.status === 403 && response.data?.message === 'account is blocked') {
      storage.clear();
      window.location.assign('/blocked');
    }

    return Promise.reject(error);
  }
);

export default api;
```

### 8.3 Proactive refresh

Schedule a refresh before the access token expires:

```js
function scheduleRefresh(expiresInSeconds) {
  const delay = Math.max(expiresInSeconds * 0.8 * 1000, 30_000);
  setTimeout(() => refreshTokens().catch(() => {}), delay);
}
```

Call it after login and after every successful refresh. Still keep the 401 interceptor as a fallback.

### 8.4 Multi-tab

Each tab has its own `refreshPromise`. Two tabs refreshing simultaneously will trigger reuse detection and revoke all sessions. Options:

- Serialize refresh with a `localStorage` lock + `BroadcastChannel`.
- Refresh only in one tab (leader election).
- Use a BFF.

### 8.5 Forms

- **Phone:** normalize before sending — remove spaces, keep an optional leading `+`, 8–15 digits. Example: `+963 999 123 456` → `+963999123456`.
- **Password:** minimum 8 characters on register; show the rule in the form.
- **Full name:** max 100 characters, trimmed.
- **Role:** only `CLIENT` or `ASSISTANT` at registration. Never show "Admin" in the sign-up form.

### 8.6 Sessions screen

- Show `userAgent`, `createdAt`, `expiresAt`, and a "This device" badge when `isCurrent` is true.
- "Log out other devices" → `POST /auth/logout-others`, then show the returned `revoked` count.
- "Log out" → `POST /auth/logout`, then clear local state and go to login.

### 8.7 Blocked users

- Login returns `403 account is blocked` → show a dedicated blocked screen with support contact.
- A protected call can also return `403 account is blocked` (when the ban was applied without revoking the session) → same screen.
- Do not retry or refresh in this state.

### 8.8 No current-user endpoint

There is no `GET /auth/me`. Persist the `user` object returned by login (and refresh your local copy after re-login). Do not decode the JWT for display data.

---

## 9. Postman collection

Files:

- `Mishwari-Frontend.postman_collection.json`
- `Mishwari-Local.postman_environment.json`

Import both, select the environment, set `baseUrl` and (optionally) `adminPhone` / `adminPassword`.

Folders:

1. **Auth** — register client/assistant, login, refresh, logout, logout-others.
2. **Sessions** — list active sessions.
3. **Error examples** — 400 / 401 / 403 / 409 responses with their exact messages.
4. **Admin** — login as admin, block and unban a user.

Notes:

- Register requests generate a fresh random phone on every run and store it in `clientPhone` / `assistantPhone`.
- Login uses the phone/password from the last registration in the same Postman session.
- The admin account must already exist in the database; it cannot be created through the API.
- Rate limits still apply when running the collection repeatedly: wait a minute after 5 logins/registrations.

---

## 10. Not available yet

Do not build UI against these — they do not exist:

- `GET /auth/me` or any profile endpoint
- Password reset / change password
- Email or phone verification
- Profile update / avatar upload
- Refresh-token listing or per-session revoke by id
- Pagination or search

---

## 11. Support

- Backend owner: _add name / contact_
- Repository: _add URL if the frontend needs read access_
- API status page: _add URL if available_
