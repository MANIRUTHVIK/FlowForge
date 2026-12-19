# FlowForge Workflow Automation Platform

A multi-tenant workflow automation engine built as a `pnpm` monorepo with **PostgreSQL Row-Level Security (RLS)**, a **custom graph execution engine**, **BullMQ v6 (PostgreSQL backend)**, **Next.js + React Flow** visual builder, and **Gemini AI-assisted workflow generation**.

---

## Tech Stack

- **Monorepo:** `pnpm` workspaces (`apps/web`, `apps/api`, `apps/worker`, `packages/*`)
- **Frontend:** Next.js 15 (App Router), TypeScript, Tailwind CSS v4, React Flow (`@xyflow/react`), Zustand, TanStack Query
- **Backend API:** NestJS 11, TypeScript, REST + OpenAPI (`/api/docs`), JWT, Argon2, Pino
- **Worker & Queue:** BullMQ v6 with PostgreSQL backend (`createPostgresBackend`)
- **Database & Isolation:** PostgreSQL (Neon DB), Drizzle ORM, `FORCE ROW LEVEL SECURITY` with `app_user`
- **Cache & Rate Limiting:** Redis (`ioredis`)
- **AI Assistant:** Google Gemini (`@google/genai`) with Zod structured output validation
- **File Uploads:** Cloudinary (for Task Node `file_upload` fields)
- **Testing:** Vitest + Supertest

---

## Directory Structure

```text
.
├── apps/
│   ├── api/                 # NestJS REST API, auth, triggers, tasks, AI chat
│   ├── web/                 # Next.js frontend, React Flow builder, task inbox, run history
│   └── worker/              # Background BullMQ worker running @flowforge/workflow-engine
├── packages/
│   ├── ai/                  # Gemini integration + tenant-scoped context + Redis cache
│   ├── contracts/           # Shared Zod schemas, graph validator, API DTOs
│   ├── database/            # Drizzle schemas, RLS policies (rls.sql), migrations, seed
│   ├── queue/               # BullMQ v6 PostgreSQL backend setup
│   ├── shared/              # ApiResponse envelope, HMAC-SHA256 webhook crypto, Pino logger
│   └── workflow-engine/     # Graph traversal, condition evaluator, template interpolation
├── .env.example             # Environment variable template
└── package.json
```

---

## Local Setup (From Clone to Running)

### 1. Prerequisites
- Node.js `>= 20`
- `pnpm` `>= 9`
- PostgreSQL database (e.g., Neon DB)
- Redis instance (e.g., Upstash / Redis Cloud)
- Gemini API key & Cloudinary credentials

### 2. Install Dependencies
```bash
pnpm install
```

### 3. Configure Environment Variables
```bash
cp .env.example .env
```
Fill in `DATABASE_URL`, `DATABASE_ADMIN_URL`, `REDIS_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, and `CLOUDINARY_*` in `.env`.

### 4. Push Schema, Apply PostgreSQL RLS, and Seed Demo Data
```bash
pnpm --filter @flowforge/database db:push
pnpm --filter @flowforge/database db:rls
pnpm db:seed
```

The seed script creates:
- **Tenant 1 (`acme-corp`):** `admin@acme.test` & `reviewer@acme.test` (password: `Password123!`), 1 Task Type (all 7 field types), and 2 published workflows.
- **Tenant 2 (`globex-health`):** `admin@globex.test` & `support@globex.test` (password: `Password123!`), 1 Task Type, and 2 published workflows.

To seed the Platform Super Admin (using `SUPER_ADMIN_EMAIL` and `SUPER_ADMIN_PASSWORD` from `.env`):
```bash
pnpm --filter @flowforge/database db:seed-admin
```

### 5. Build & Run All Processes
```bash
pnpm -r build
pnpm dev
```
- **Web UI:** `http://localhost:3000`
- **API & Swagger Docs:** `http://localhost:3001/api/docs`

---

## Running Tests

```bash
pnpm -r test
```

### Verified Test Output

```text
packages/workflow-engine test$ vitest run
 ✓ src/engine.test.ts (9 tests) 4ms
   ✓ Template Interpolation > preserves native types for exact {{path}} expressions
   ✓ Template Interpolation > interpolates embedded strings and nested objects
   ✓ Condition Expression Evaluation > evaluates numeric and equality operators
   ✓ Condition Expression Evaluation > evaluates contains, starts_with, and is_empty
   ✓ Condition Expression Evaluation > evaluates OR combinator
   ✓ WorkflowEngine Graph Traversal & Task Pause/Resume > validates the graph strictly before publish
   ✓ WorkflowEngine Graph Traversal & Task Pause/Resume > pauses at Task Node and resumes down success branch when completed
   ✓ WorkflowEngine Graph Traversal & Task Pause/Resume > routes to false branch when condition evaluates to false
   ✓ Idempotency Key Deduplication Helper > deduplicates repeated trigger requests with the same (tenantId, workflowId, key)
 Test Files  1 passed (1)
      Tests  9 passed (9)

apps/api test$ vitest run
 ✓ src/api.test.ts (4 tests) 38ms
   ✓ API Auth & Guards Integration (Supertest) > rejects unauthenticated requests to /api/v1/auth/me with 401
   ✓ API Auth & Guards Integration (Supertest) > allows valid tenant JWT on /api/v1/auth/me and blocks it on /api/v1/admin/tenants with 403
   ✓ API Auth & Guards Integration (Supertest) > allows Super Admin JWT on /api/v1/admin/tenants
   ✓ API Auth & Guards Integration (Supertest) > verifies HMAC-SHA256 X-Webhook-Signature in constant time
 ✓ src/e2e-triggers.test.ts (6 tests) 42ms
   ✓ Webhook Triggers & Tenant Isolation E2E (Supertest) > rejects missing X-Webhook-Signature with 401
   ✓ Webhook Triggers & Tenant Isolation E2E (Supertest) > rejects invalid X-Webhook-Signature with 401
   ✓ Webhook Triggers & Tenant Isolation E2E (Supertest) > rejects archived workflow triggers with 400
   ✓ Webhook Triggers & Tenant Isolation E2E (Supertest) > rejects suspended tenant triggers with 403
   ✓ Webhook Triggers & Tenant Isolation E2E (Supertest) > accepts valid HMAC-signed trigger and isolates runs between Tenant A and Tenant B
   ✓ Webhook Triggers & Tenant Isolation E2E (Supertest) > enforces per-tenant rate limit with 429
 Test Files  2 passed (2)
      Tests  10 passed (10)
```
