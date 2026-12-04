---
name: new-api-route
description: Add or change a route of the Shorts Agent JSON API so the backend and the React frontend stay in step — contract type, server route with its security checks, backend tests, and the frontend call. Use whenever a dashboard feature needs new data or a new action (GET or POST under /api).
---

# Add or change an API route

The backend and frontend meet **only** here. The contract is `backend/src/api/types.ts` (no imports; the frontend
imports it as `@contract`, types only). A route change updates the contract, the server, the tests and the client together.

1. **Contract** — in `backend/src/api/types.ts` add the response type (and the request body type for a POST), with a
   one-line comment naming the route: `/** POST /api/<name>?x= */`.
2. **Server** — in `backend/src/api/server.ts` add the route inside `createDashboard`:
   - GET: `if (get && url.pathname === "/api/<name>") return json(res, 200, value satisfies <Type>)`. Read local data
     only (through `deps.store`); **the API never calls YouTube**.
   - POST: it is already behind `allowed()` (Host check, `x-shorts-dashboard: 1`, known Origin). Validate every input
     (ids against `^e\d+$`, lengths, enums) and answer 400 with a message a human can act on. Starting a CLI job goes
     through the existing job runner (one job at a time, 409 otherwise).
   - Anything that reveals a secret also needs `isLocal()`.
   - State the page polls belongs in `src/api/state.ts`; page-specific data gets its own route (like `/api/drafts`).
3. **Tests** — `backend/test/dashboard.test.ts`: success, 403 without the header / from another origin, 400 on bad
   input. `backend/test/contract.test.ts`: `fits<RealValue, ContractType>()` so the type can't drift from what the
   server really returns.
4. **Client** — in the frontend use `get<T>()` / `usePolled<T>()` / `post<T>()` from `frontend/src/api/client.ts` and
   `AppState.tsx` with the contract types, and `<Button action>` for the control that triggers a POST.
5. **Fixture** — if the e2e tests need data for it, add it in `backend/test/fixture-server.ts`.
6. Run the `checks` skill (typecheck, unit, e2e).
