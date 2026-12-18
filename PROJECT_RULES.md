# FlowForge Workflow Automation Platform — Project Rules & Engineering Standards

> **Purpose:** Mandatory architectural invariants, coding standards, security rules, and operational instructions for every file written in this repository.

---

## 1. Architectural Invariants (Non-Negotiable)

1. **PostgreSQL (Neon DB) is the single source of truth** for all domain data, workflow versions, execution checkpoints, BullMQ jobs, and complete AI chat transcripts.
2. **Redis is strictly a cache & rate-limit store** (for active AI conversation context and per-tenant API rate limiting). Never store conversation history *only* in Redis; if Redis is unavailable or keys expire, reconstruct from PostgreSQL.
3. **BullMQ v6 (`createPostgresBackend`) manages background jobs; our custom engine interprets workflow graphs.** Neither BullMQ nor Gemini is the workflow engine.
4. **Separate runtime processes, shared codebase:** `apps/api` (NestJS) and `apps/worker` (BullMQ worker) run as separate processes in the `pnpm` monorepo and share `packages/*`.
5. **Published workflow versions are immutable.** Editing creates or updates a `draft` version; publishing snapshots an immutable version; executions always pin to a specific `workflow_version_id`.
6. **Task Node pauses survive process restarts.** Reaching a Task Node persists the task + execution checkpoint in PostgreSQL, sets run status to `WAITING_FOR_TASK`, and releases the worker immediately.
7. **Contracts-first development:** Define all Zod schemas, graph invariants, and DTOs in `packages/contracts` before implementing `apps/api`, `apps/worker`, `packages/ai`, or `apps/web`.
8. **AI-assisted creation is strictly human-in-the-loop.** AI only produces/updates a `draft` workflow graph. It must ask clarifying questions when ambiguous, must never guess missing details, and must never auto-publish.

---

## 2. Multi-Tenancy & Security Rules

1. **Database-layer isolation via PostgreSQL Row-Level Security (RLS):**
   - Every tenant-owned table (`users`, `tenant_settings`, `task_types`, `workflows`, `workflow_versions`, `workflow_runs`, `node_runs`, `tasks`, `notifications`, `audit_logs`, `idempotency_keys`, `ai_conversations`, `ai_messages`) must carry a non-null `tenant_id` column.
   - Only `tenants` and `platform_admins` (single Super Admin) sit at the platform level without `tenant_id`.
   - The application database role (`app_user`) must **not** be a `SUPERUSER` and must **not** have `BYPASSRLS`.
   - Enable `FORCE ROW LEVEL SECURITY` on every tenant-owned table.
   - Every DB transaction sets `SET LOCAL app.current_tenant_id = '<tenant-uuid>'`.
   - RLS policies must use `current_setting('app.current_tenant_id', true)` and **fail closed** (return 0 rows on read / reject writes) when `app.current_tenant_id` is unset or empty.
2. **Single Super Admin & Application-layer verification:**
   - Exactly **one Platform Super Admin** (in `platform_admins`) can create, suspend, and delete tenants and provision each tenant's initial Tenant Admin.
   - JWT carries authenticated `userId` and `tenantId` (or `superAdminId` for platform routes); NestJS guards validate both on every protected route.
   - Suspended tenants (`status = 'SUSPENDED'`) must be rejected on API requests and inbound webhook triggers.
   - Inbound API triggers use an **opaque `webhookToken`** (`POST /api/v1/webhooks/:webhookToken`) instead of exposing `tenantId` in the URL.
   - Each workflow has its own **rotatable `webhookSigningSecret`** (alongside the tenant-level `webhookSigningSecret` in `tenant_settings`), verified via `X-Webhook-Signature` (HMAC-SHA256 with `crypto.timingSafeEqual`). Key rotation is logged in `audit_logs`.
3. **AI Tenant Isolation:**
   - Context injected into Gemini must contain **only** the requesting tenant's `task_types` and active `users`. Never leak cross-tenant data into prompts or Redis keys (always namespace Redis keys with `tenant:<tenantId>:...`).
4. **Audit Logging:**
   - Every write action (create, update, delete, publish, rollback, task completion/rejection/reassignment, tenant suspension) must write an immutable, timestamped, user-attributed record to `audit_logs`.
5. **Secrets & Environment:**
   - Never hardcode secrets or commit `.env`. Keep `.env.example` up to date with every required variable (`DATABASE_URL`, `REDIS_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `JWT_SECRET`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`).

---

## 3. Coding Conventions (Adapted from `Medsimplify` + NestJS Best Practices)

1. **File Naming:** Strict `kebab-case` for all files and folders (`workflow-canvas.tsx`, `condition-node.tsx`, `workflow-runs.service.ts`).
2. **Frontend (`apps/web`) Structure:**
   - Next.js App Router with route groups `(auth)/login`, `(auth)/signup`, and `dashboard/...`.
   - Every major route includes `loading.tsx` (Suspense skeleton) and `error.tsx` (error boundary with retry).
   - Route-specific components live in `_components/` colocated inside the route directory.
   - Reusable UI primitives (shadcn/ui) live in `src/components/ui/`; shared layout components live in `src/components/shared/`.
   - Client editor state (nodes, edges, selection, dirty flag) lives in **Zustand**; server state & mutations live in **TanStack Query**.
   - **No pre-filled form defaults:** Never pre-fill create/login form inputs with hardcoded default text or passwords — always start empty (`''`) with descriptive `placeholder` attributes (only populate inputs when editing an existing saved record).
3. **API Response Envelope:**
   - Consistent structured response envelope across API and frontend:
     `{ success: boolean, data?: T, error?: string, message?: string }`.
4. **Validation:**
   - Use **Zod** schemas from `packages/contracts` for request validation, React Flow builder validation, and Gemini structured output validation.
   - Graph validation rules (must pass before saving/publishing):
     - Exactly 1 `trigger` node.
     - Unique node IDs and valid edge `source` / `target` references.
     - `condition` nodes must have both `true` and `false` branches connected before publishing.
     - `task` nodes must reference a valid tenant `task_type_id` (and valid static `assignee_id` if static).
5. **Logging:**
   - Use **Pino** structured logging in `apps/api` and `apps/worker` (include `tenantId`, `runId`, `workflowId`, `nodeId` in execution logs).
6. **File Storage:**
   - Task `file upload` fields use a `StorageProvider` interface backed by **Cloudinary** in production/cloud mode, with a clean fallback for automated tests.

---

## 4. Testing, Seed Data & Submission Rules

1. **Unit Tests (Vitest):**
   - Must cover at minimum: condition expression evaluation (`==`, `!=`, `>`, `>=`, `<`, `<=`, `contains`, `starts_with`, `is_empty`, `AND`/`OR`), template variable interpolation, node traversal logic, and idempotency key deduplication.
2. **Integration Tests (Supertest):**
   - Must cover tenant isolation (RLS fail-safe), API trigger (`sync` & `async` modes, rate limiting `429`, idempotency), and Task Node pause/resume.
3. **Seed Script (`packages/database`):**
   - Must create **at least 2 tenants**, each with **at least 2 workflows** demonstrating all node types (`trigger`, `condition`, `outbound_webhook`, `task`), API trigger, and Task Node pause/resume.
4. **Submission Hygiene:**
   - Final ZIP must exclude `node_modules`, `.venv`, `.next`, `dist`, and `.env`.
   - `README.md` must enable an evaluator to set up, seed, run, and test from scratch, and must include the passing test run output.
