# Mishwari — Frontend Handoff

This package lets you integrate the Mishwari authentication API without waiting for backend access.

## What's inside

| File | Purpose |
|---|---|
| `API.md` | Full API contract and frontend integration guide. **Start here.** |
| `Mishwari-Frontend.postman_collection.json` | Ready-to-run requests for every endpoint, with tokens stored automatically. |
| `Mishwari-Local.postman_environment.json` | Environment with `baseUrl` and admin credentials. |
| `mishwari-openapi.json` | OpenAPI 3.0 spec — import into Swagger UI, Postman, Insomnia, or use for client codegen. |

## 1. Get a reachable API URL

`http://localhost:3000` only works on the machine running the backend.

From another device use one of:

- the backend machine's LAN IP, e.g. `http://192.168.1.20:3000`
- the deployed dev/staging URL (ask the backend)

Update `baseUrl` in the Postman environment or in your app's `.env`.

## 2. Import into Postman

1. **Import** → select both JSON files.
2. Select the **Mishwari - Local** environment (top-right).
3. Open **Variables** and set:
   - `baseUrl` — a URL you can reach
   - `adminPhone` / `adminPassword` — only needed for the **Admin** folder

## 3. Run the happy path

Run the folders **1 → 5** in order, or step through these requests:

1. **1. Auth → Register client** — creates a `CLIENT` with a fresh random phone.
2. **1. Auth → Login client** — saves `clientAccessToken` and `clientRefreshToken`.
3. **2. Sessions → Get my sessions** — should return one current session.
4. **1. Auth → Refresh tokens** — rotates both tokens and stores the new ones.
5. **5. Logout → Logout other sessions**, then **Logout** — revokes other sessions, then the current one.

## 4. Try the admin flow

1. Set `adminPhone` / `adminPassword` in the environment.
2. **4. Admin → Login admin**.
3. **1. Auth → Register assistant** (if you have not already).
4. **4. Admin → Block assistant**, then **Unban assistant**.

After a block, the assistant's existing tokens stop working and login returns `403 account is blocked`.

## 5. Read before building

- **Single-flight refresh is mandatory.** Never call `/auth/refresh` twice in parallel with the same token — reuse detection revokes every session. See `API.md` §4.4 and §8.2.
- The access token is checked against the database on every request: logout and admin blocks take effect immediately.
- There is no `GET /auth/me`. Persist the `user` object returned by login.
- Register/login/refresh are limited to **5 requests per minute per IP**. Validation failures count. The whole office behind one NAT shares the limit.
- Extra body fields return `400`. Send exactly the documented fields.

## 6. OpenAPI

`mishwari-openapi.json` is a standard OpenAPI 3.0 document. You can:

- open it in [Swagger Editor](https://editor.swagger.io/)
- import it into Postman (it creates a collection with examples)
- generate a typed client (`openapi-generator`, `orval`, etc.)

## Support

- Backend owner: _add name / contact_
- Repository: _add URL if read access is needed_
- Questions about a status code or message: check `API.md` §6 first.
