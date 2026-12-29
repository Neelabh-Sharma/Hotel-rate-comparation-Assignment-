# Hotel Rate Comparator (`hotel-rate-comparator`)

A full-stack hotel rate comparison monorepo powered by **Temporal**, **Express**, **TypeScript**, and **React (Vite)**. It queries two hotel suppliers in parallel, retries transient failures, enforces independent 5-second per-supplier timeouts, supports instant mid-flight cancellation, and deterministically picks the lowest nightly rate.

## Architecture

```text
+--------------------+      POST /api/search-hotels      +-------------------------------+
|   React Frontend   | --------------------------------> |  Express API + Temporal Client|
|  (Vite :5173)      | <-------------------------------- |        (Node.js :3001)        |
+--------------------+   200 / 400 / 499 / 502 / 500     +---------------+---------------+
                                                                         |
                                                                 start / cancel
                                                                         v
+--------------------+     GET /supplierA|B/hotels       +-------------------------------+
|   Mock Suppliers   | <-------------------------------- |        Temporal Server        |
| (Express Router)   | --------------------------------> |    (gRPC :7233, UI :8233)     |
+--------------------+         JSON hotel lists          +---------------+---------------+
                                                                         |
                                                                task queue poll
                                                                         v
                                                         +-------------------------------+
                                                         |        Temporal Worker        |
                                                         |  compareHotelRatesWorkflow    |
                                                         |  + fetchHotelsFromSupplier    |
                                                         +-------------------------------+
```

## Prerequisites

- **Node.js 18+** (tested on Node 22)
- **Temporal CLI** (`temporal`) — [installation guide](https://docs.temporal.io/cli)
  - *Alternative:* You can run Temporal via Docker Compose (`temporalio/auto-setup` + UI) instead of the CLI dev server, listening on `localhost:7233` (Web UI on `http://localhost:8233`).

## Quick Start

1. **Install dependencies**
   ```bash
   npm run install:all
   ```

2. **Terminal 1 — Start Temporal dev server**
   ```bash
   npm run dev:temporal
   ```
   (Runs `temporal server start-dev`.) The Temporal Web UI will be available at [http://localhost:8233](http://localhost:8233).

3. **Terminal 2 — Start API server, Worker, and Frontend together**
   ```bash
   npm run dev
   ```

4. **Open the app**
   Visit [http://localhost:5173](http://localhost:5173).

Optional environment files can be copied from `backend/.env.example` and `frontend/.env.example` if you want to override defaults.

## Scripts

Run from the repository root (`hotel-rate-comparator/`):

| Script | Description |
| --- | --- |
| `npm run install:all` | Install root, backend, and frontend dependencies |
| `npm run dev:temporal` | Start local Temporal dev server (`temporal server start-dev`) |
| `npm run dev` | Run API server, Temporal worker, and Vite frontend together with colored labels |
| `npm run dev:server` | Run Express API + mock suppliers (`tsx watch src/server.ts`) |
| `npm run dev:worker` | Run Temporal worker (`tsx watch src/worker.ts`) |
| `npm run dev:frontend` | Run Vite React dev server on `:5173` |
| `npm run build` | Compile backend (`tsc`) and build frontend (`tsc -b && vite build`) |
| `npm run typecheck` | Run `tsc --noEmit` in both `backend` and `frontend` |
| `npm test` | Run backend Jest suite (`jest --detectOpenHandles`) |

## Testing

Run the full unit and Temporal integration test suite from the repo root:

```bash
npm test
```

- `backend/tests/comparator.test.ts` — 11 unit tests for the pure, deterministic `selectBestHotel` comparator (including one empty + one failed → `"No hotels found"`).
- `backend/tests/workflow.test.ts` — 11 integration tests running against `TestWorkflowEnvironment.createTimeSkipping()` and a real Temporal `Worker`:
- `backend/tests/api.test.ts` — Supertest API tests covering `/health`, input validation, `POST /api/search-hotels` (`200`/`499`/`502`), `DELETE /api/search-hotels/:searchId` (`200`/`404`/`409`), and mock supplier modes (`normal`, `empty`, `500`, `flaky-a`).

**Basic Scenarios (7)**
1. Supplier A cheaper → returns Supplier A's cheapest hotel.
2. Supplier B cheaper → returns Supplier B's cheapest hotel.
3. Price tie → picks Supplier A deterministically.
4. Supplier A fails all retries, Supplier B succeeds → returns Supplier B with warning & summary.
5. Both suppliers fail → rejects with `WorkflowFailedError` caused by `ApplicationFailure` (`ALL_SUPPLIERS_FAILED`).
6. One supplier returns empty list, other has hotels → returns the available hotel.
7. Both suppliers return empty lists → returns `status: 'EMPTY'`, `message: 'No hotels found'`.

**Advanced Scenarios (3)**
8. Slow supplier (>5s) → cancels slow activity via per-supplier `CancellationScope.withTimeout(5000, ...)`, marks supplier `TIMEOUT`, and returns fast supplier's result with warning.
9. Flaky supplier (`flaky-a`) → fails attempts 1 & 2, succeeds on attempt 3 via Temporal retry policy (`initialInterval: '500ms'`, `backoffCoefficient: 2`, `maximumAttempts: 3`).
10. Mid-flight user cancellation → `handle.cancel()` aborts both activities via `cancellationSignal`, rejects with `CancelledFailure`, and records workflow status as `CANCELLED` (not `FAILED`).

## Deterministic Test Cities

Enter any of these values in the **Where** field (or tap the quick-select chips in the UI):

| City Input | Behavior |
| --- | --- |
| `cheaper-a` *(or normal cities like `Delhi`, `Goa`, `New York`)* | Supplier A cheaper (`$120` vs `$150`) |
| `cheaper-b` | Supplier B cheaper (`$180` vs `$110`) |
| `tie` | Both return lowest price `$140` (Supplier A wins deterministically) |
| `fail-a` | Supplier A returns HTTP 500; Supplier B succeeds (`$155`) |
| `fail-both` | Both suppliers return HTTP 500 (`502` response) |
| `empty-a` | Supplier A returns `[]`; Supplier B succeeds (`$165`) |
| `empty-both` | Both return `[]` (`No hotels found`) |
| `delay` | Supplier A waits `1200ms` (succeeds within 5s); Supplier B responds immediately (`$155`) |
| `slow-a` | Supplier A waits `8000ms` (times out at `5s`); Supplier B responds in `100ms` (`$145`) |
| `flaky-a` | Supplier A fails attempts 1 & 2 then succeeds (`$105`) on attempt 3; Supplier B returns `$150` |
| `slow-both` | Both suppliers wait `8000ms` (use to test mid-flight cancellation) |

### cURL Examples

**Normal search (`cheaper-a`):**
```bash
curl -X POST http://localhost:3001/api/search-hotels \
  -H "Content-Type: application/json" \
  -d '{"city":"cheaper-a","checkIn":"2026-12-30","checkOut":"2027-01-02"}'
```

**Slow supplier fallback (`slow-a`):**
```bash
curl -X POST http://localhost:3001/api/search-hotels \
  -H "Content-Type: application/json" \
  -d '{"city":"slow-a","checkIn":"2026-12-30","checkOut":"2027-01-02"}'
```

**Mid-flight cancellation (`slow-both`):**
```bash
# Terminal A: start a search with an explicit client searchId (workflowId = hotel-search-demo-cancel-1)
curl -X POST http://localhost:3001/api/search-hotels \
  -H "Content-Type: application/json" \
  -d '{"city":"slow-both","checkIn":"2026-12-30","checkOut":"2027-01-02","searchId":"demo-cancel-1"}'

# Terminal B: cancel it while running
curl -X DELETE http://localhost:3001/api/search-hotels/demo-cancel-1
```
*(Legacy alias `POST /api/search-hotels/:workflowId/cancel` is also supported.)*

## UI/UX Notes

- **Airbnb-inspired** floating pill search bar with hairline dividers, crisp `#FF385C` coral primary CTA, generous whitespace, and shimmer skeleton loaders while searching.
- **OYO-inspired** price-first result card highlighting the emerald **Best Rate Found** badge, exact nightly savings delta (or deterministic tie note), UTC-safe total stay estimate, side-by-side Supplier A vs Supplier B comparison strip, and quick-tap demo scenario chips.

## Known Limitations & Assumptions

- **One empty + one failed supplier** returns `EMPTY` with message `"No hotels found"` (plus a warning describing the failed supplier) rather than `ERROR`. Only when *all* suppliers fail does the workflow throw `ALL_SUPPLIERS_FAILED`.
- Picks the **single globally cheapest hotel** across both supplier lists rather than matching identical `hotelId` records across suppliers.
- Assumes a **uniform currency (USD)** across all suppliers for simplicity.
- Mock suppliers are **mounted inside the same Express app** to minimize local setup processes and use deterministic city triggers plus a bounded in-memory `Map` (500 entries, 5-minute TTL) for `flaky-a`.
- Uses **`ActivityCancellationType.TRY_CANCEL`** so fast results return immediately without waiting for slow supplier sockets to finish tearing down.
- No database, response caching, rate limiting, or authentication (out of scope for this assignment).

## Reviewer Access

If sharing via a private GitHub repository, please grant read access to `kaushal@tripare.com`.
