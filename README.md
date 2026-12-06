# Campus IT Service Tracker

A small web application for campus users to submit IT service requests and for IT agents to work on them. The project uses a React client, an Express API, and PostgreSQL.

## Requirements

- Node.js 24 (the project version is recorded in `.nvmrc`)
- npm
- PostgreSQL 18, running locally on port `5432`

On Windows with nvm-windows, select the project version from the repository folder:

```powershell
nvm use 24.22.3
node --version
```

The version command should print `v24.22.3`.

## Install and run

From the repository folder:

```powershell
npm ci
Copy-Item .env.example .env
# Edit .env and replace CHANGE_ME with your local PostgreSQL password.
npm run db:setup
npm run dev
```

Open the Vite address shown in the terminal (normally `http://localhost:5173`). The React development server forwards `/api` requests to Express on port `3001`.

Create the `service_tracker` database in pgAdmin first. In `.env`, set `DATABASE_URL` to the provided local example and replace `CHANGE_ME` with the password you chose for the local `postgres` account. URL-encode special characters in the password. Keep this value private.

`npm run db:setup` creates the tables and fictional demo users. It is safe to run again; it resets demo account passwords to the documented values below.

For database integration tests, create a separate `service_tracker_test` database. Copy `.env.test.example` to `.env.test`, set its own `TEST_DATABASE_URL`, then run `npm run db:setup:test` before `npm test`. The integration test skips when no test URL is configured. The setup command and test reject a test URL that points to the application database. Check the test summary for skipped tests before submitting.

## Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Requester | `alex.requester@example.test` | `RequesterDemo1!` |
| Requester | `jamie.requester@example.test` | `RequesterDemo2!` |
| Agent | `morgan.agent@example.test` | `AgentDemo1!` |

These are fictional demo credentials for the local and deployed app. Passwords are stored as scrypt hashes in PostgreSQL.

## Useful commands

```powershell
npm test         # Run API and database integration tests
npm run build    # Build the React client
npm run db:setup # Create database tables and seed demo users
npm start        # Run Express (serves the built client when available)
```

The production server listens on port `3001` by default. Set `PORT` in `.env` to change it.

## Deploy with Vercel and hosted PostgreSQL

This repository includes a Vercel Express entry in `app.js`. The Vercel build copies the React build to `public/`, which Vercel serves as static assets. The local `npm run dev` workflow remains the same.

1. Create a hosted PostgreSQL database (for example, Neon) for the shared interview demo. Keep its connection string private.
2. Run `server/schema.sql` against that database and seed fictional demo accounts with `npm run db:setup`, using the hosted database's `DATABASE_URL` only for this setup command. Do not commit the connection string.
3. Import this GitHub repository into Vercel. Keep the project root at the repository root. The checked-in `vercel.json` runs `npm run build:vercel`.
4. Set `DATABASE_URL` in Vercel's project environment variables to the hosted database connection string, including its required SSL parameters. Deploy and check `/api/health` reports `connected`.
5. Test sign-in, request creation, state changes, history, and requester visibility at the deployed URL. Use a separate `TEST_DATABASE_URL` only for automated tests; never run tests against the shared demo database.

The Vercel deployment is available at https://service-tracker-mauve-kappa.vercel.app/. The hosted database connection and demo-account sign-in have been verified. Run the full live lifecycle once more before the presentation.

## Architecture overview

The React client calls the Express JSON API on the same origin in production. Express checks the signed-in user's role before reading or changing requests. PostgreSQL stores users, requests, sessions, and state-change history. State updates and history entries are written in one database transaction.

## Project layout

- `client/src/App.jsx` — page layout, signed-in session, and request-list loading
- `client/src/LoginForm.jsx`, `RequestForm.jsx`, `RequestCard.jsx` — the three main user-interface pieces
- `client/src/api.js`, `request-options.js` — API helper and request choices
- `server/app.js` — Express setup, health endpoint, API errors, and production static files
- `server/auth-routes.js`, `request-routes.js` — authentication and request endpoints
- `server/request-rules.js`, `request-query.js` — lifecycle rules and shared request query
- `server/auth.js`, `db.js` — session/password helpers and PostgreSQL connection
- `server/tests/` — API and database tests
- `server/schema.sql` — relational tables, constraints, indexes, and session storage
- `server/setup-db.js` — applies the schema and hashes the fictional demo-account passwords
- `app.js` and `vercel.json` — Vercel Express entry and build configuration
- `scripts/prepare-vercel.js` — copies the React build to Vercel's `public/` directory
- `.env.example` — local environment-variable template

## API currently available

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Check API availability and PostgreSQL connection status |
| `GET` | `/api/auth/me` | Return the signed-in demo user, if any |
| `POST` | `/api/auth/login` | Sign in with a documented demo account |
| `POST` | `/api/auth/logout` | End the current session |
| `GET` | `/api/requests` | List the signed-in user's requests, or all requests for an Agent |
| `GET` | `/api/requests/:id` | View a request and its history, subject to role-based visibility |
| `POST` | `/api/requests` | Create a validated request as a Requester |
| `PATCH` | `/api/requests/:id/state` | Change a request state when allowed for the current role |

Example:

```powershell
Invoke-RestMethod http://localhost:3001/api/health
```

The response reports `database` as `not_configured`, `connected`, or `unavailable`. It does not expose database connection details.

## Manually check the lifecycle

Start the app with `npm run dev`, then use the browser at `http://localhost:5173`:

1. Sign in as a Requester and submit a uniquely titled request. Note its request number.
2. Sign in as the Agent. Move it from `New` to `In Progress`; the Agent should appear as assigned.
3. Try moving it to `On Hold` without a note. The update should be rejected. Add a reason and retry.
4. Move it back to `In Progress`, then to `Resolved` with a resolution note.
5. Sign in as the Requester. Reopen the resolved request with a reason.
6. Sign in as the Agent and resolve it again with a note. The owning Requester or an Agent can then move it to `Closed`. A closed request should have no further state controls.
7. Select **View history** on the request. Confirm the entries are chronological and include the actor, time, state, and notes.

To confirm the saved history in pgAdmin's Query Tool, replace `123` with the request number:

```sql
SELECT h.previous_state, h.new_state, h.note, h.created_at, u.display_name
FROM request_history h
JOIN users u ON u.id = h.changed_by_user_id
WHERE h.request_id = 123
ORDER BY h.created_at, h.id;
```

`npm test` also checks that invalid transitions and missing required notes are rejected by the server.

## Current assumptions

- The app uses React, Express, PostgreSQL, and JavaScript in one repository.
- Express handles the API, and Vercel serves the built client in production.
- Any Agent may work on any request; requests will not be restricted to an assigned Agent.
- Closed requests are final and read-only.
- Demo users and all request data will be fictional.

## AI usage

GitHub Copilot in VS Code was used to scaffold the client/server foundation, implement the first sign-in and request workflow, and draft this README. Codex was used to review the lifecycle implementation, correct invalid transitions and the requester's close permission, separate the test database, and prepare Vercel deployment files. The code was reviewed against the assignment; the API tests, PostgreSQL integration checks, and production build are run locally. AI-generated changes will be kept only when they are understood and verified.

## Possible future improvements

The current implementation stays focused on the assignment. If this became a campus-wide service, the following would be useful next steps:

- **Accounts and organizations:** Replace fictional demo accounts with managed registration or campus single sign-on. Add organization membership and more specific roles, such as team leads, with clear rules for who can see each request.
- **Assignment workflow:** Let a requester choose an agent or team when appropriate, while allowing an Agent to reassign work. Check permissions and agent workload before accepting an assignment.
- **Higher traffic:** Load-test concurrent request creation and state changes, then tune database connection pooling and queries based on measured bottlenecks.
- **Logging and monitoring:** Add structured API logs with a request ID, status, duration, and error category; monitor `/api/health` and alert on repeated failures. Keep session cookies, passwords, and database credentials out of logs. Request history remains the user-facing record of ticket changes.
- **Security:** Keep the existing expiring server-side sessions, and add CSRF protection, login rate limiting, session revocation after account changes, and stronger audit logging. A JWT would be an alternative only if a future client or API integration needed it; it is not required for the current browser workflow.
- **Operations and usability:** Consider Docker for a reproducible local setup, plus request search and filtering, attachment handling, and accessibility testing as the service grows.
