# FlowForge Workflow Automation Platform — Project Context

> **Purpose:** Single source of truth for requirements, architecture decisions, technical boundaries, and deliverables for the **FlowForge Workflow Automation Platform** (NIAT India · MINT Program · 2025–26).
>
> **Project Rules & Coding Standards:** See [PROJECT_RULES.md](file:///Users/katkurimaniruthvik/Desktop/MINT%20PROJECT/PROJECT_RULES.md) for all mandatory architectural invariants, RLS security rules, `kebab-case`/colocation conventions, and testing requirements.

---

## 1. Project Overview

We are building a **working, locally runnable multi-tenant workflow automation platform** where organizations (tenants) can visually create, configure, publish, and execute automated workflows, or generate them via a human-in-the-loop AI assistant.

### Submission Deliverables
1. **Part A — Working Code (ZIP + 15–20 min Live Interview Demo)**
   - Complete source code in a `pnpm` monorepo (excluding `node_modules`, `.venv`, build artifacts, and secrets).
   - `.env.example` listing every required environment variable.
   - `README.md` with project overview, tech stack, local setup steps (from clone to running), seed instructions, test instructions, and **test run output**.
   - **Seed script** creating **at least 2 tenants**, each with **at least 2 workflows** demonstrating all node types, the API trigger, and the Task Node pause/resume flow.
   - **Automated tests** (Vitest + Supertest) covering at minimum: condition expression evaluation, node traversal logic, idempotency key deduplication, and tenant isolation.
2. **Part B — Architecture Document (8–12 page PDF)**
   - Section 1 (2–3 pp): System context diagram, execution engine state machine (including Task Node pause/resume), API contract (trigger, task-completion, run-status), AI agent design.
   - Section 2 (2–3 pp): ERD, full schema definition (with tenant ID annotations), DB-level multi-tenancy enforcement (SQL/ORM config), indexing strategy for `WorkflowRun` & `NodeRun`.
   - Section 3 (1–2 pp): Directory structure, execution loop structure, tenant context propagation, AI agent integration.
   - Section 4 (1–2 pp): Design decisions & trade-offs (DB isolation, persistence model across restarts, Task Node pause/resume, structured output validation).

---

## 2. Architecture & Technology Stack

**Chosen Architecture:** Modular Monolith + Separate Worker Process in a `pnpm` workspace.

| Layer | Technology | Primary Responsibility |
|---|---|---|
| Monorepo | `pnpm` workspaces | Code organization & shared packages |
| Frontend | Next.js + TypeScript | Application UI, routing, builder, task inbox, run history |
| Styling & UI | Tailwind CSS + shadcn/ui | Consistent, accessible UI components |
| Graph Editor | React Flow (`@xyflow/react`) | Visual node-based workflow canvas |
| Client State | Zustand | Unsaved editor nodes, edges, selection state |
| Server State | TanStack Query | API queries, mutations, caching, invalidation |
| Backend API | NestJS + TypeScript | Control plane, auth, tenant context, REST + OpenAPI |
| Auth & Security | JWT + Passport + Argon2 | Authentication & password hashing |
| Database | PostgreSQL (Neon DB) | Primary persistent store & source of truth |
| DB Isolation | PostgreSQL Row-Level Security (RLS) | Database-enforced multi-tenant isolation |
| ORM | Drizzle ORM + Drizzle Kit | Type-safe schema, queries, and migrations |
| Job Queue | BullMQ v6 (`createPostgresBackend`) | Background job processing on PostgreSQL |
| Cache | Redis (Cloud Redis) | AI conversation context cache (& rate limiting) |
| File Storage | Cloudinary (via Storage adapter) | Task Node `file upload` field storage |
| AI Provider | Gemini API | Natural-language workflow generation & clarification |
| Validation | Zod | Shared schemas for API, builder, and AI structured output |
| Logging | Pino | Structured logging across API and worker |
| Testing | Vitest + Supertest | Unit and HTTP API integration tests |

---

## 3. Monorepo Directory Structure

```text
.
├── apps/
│   ├── web/                  # Next.js frontend (visual builder, AI chat, tasks, runs)
│   ├── api/                  # NestJS REST API & control plane
│   └── worker/               # Separate BullMQ worker process executing workflows
├── packages/
│   ├── contracts/            # Shared Zod schemas, graph validation, API DTOs
│   ├── database/             # Drizzle schemas, migrations, RLS policies, seed script
│   ├── workflow-engine/      # Custom graph traversal, condition eval, template interpolation
│   ├── queue/                # BullMQ v6 PostgreSQL backend setup & job definitions
│   ├── ai/                   # Gemini integration, tenant-scoped context builder
│   └── shared/               # Shared utilities, logger helpers, types
├── docker-compose.yml        # Local PostgreSQL 14+ & Redis
├── .env.example              # Required environment variables
└── README.md                 # Setup, seed, and test documentation
```

---

## 4. Core Functional Requirements

### 4.1 Multi-Tenant System
- **Tenant Provisioning (Single Super Admin):** Exactly one Platform Super Admin (`platform_admins`) can create, suspend, and delete a tenant and all its data. Suspended tenants are blocked from API access and workflow triggers.
- **User & Session Binding:** Tenant users (`users`) belong to a single tenant. JWT carries user identity and `tenantId`; every API request is validated against it.
- **Database-Layer Isolation (PostgreSQL RLS):**
  - Every tenant-owned table includes `tenant_id NOT NULL` (annotated in schema & ERD).
  - Application DB role must **not** be a `SUPERUSER` and must **not** have `BYPASSRLS`.
  - `FORCE ROW LEVEL SECURITY` enabled on tenant-owned tables.
  - Per-transaction context set via `SET LOCAL app.current_tenant_id = '<uuid>'`.
  - RLS policies use `current_setting('app.current_tenant_id', true)` and **fail closed** (no rows returned / writes rejected) if omitted or unset.
- **Tenant Settings:** `timezone`, `webhookSigningSecret`, `rateLimitCeiling`.
- **Per-Tenant Audit Log:** Every write action is timestamped, attributed to a user, and queryable.

### 4.2 Workflow Builder & Versioning
- Create, rename, duplicate, archive, and delete workflows.
- Visual React Flow canvas: drag nodes, connect edges, delete, and reorder.
- **Invariant:** Every workflow has **exactly one Trigger Node** as its entry point.
- **Versioning:** Save mutable drafts, publish **immutable** live versions, roll back to a previous published version.
- **Run History:** View past executions with status (`success` / `failed` / `paused` / `cancelled`), input payload, and step-by-step output per node.

### 4.3 API Trigger
- Unique, opaque `webhookToken` URL per workflow (`POST /api/v1/webhooks/:webhookToken`) so `tenantId` is never exposed in public URLs.
- Per-workflow **rotatable `webhookSigningSecret`** verified via `X-Webhook-Signature` (HMAC-SHA256), plus tenant-level `webhookSigningSecret` in `tenant_settings`.
- Payload accessible throughout the workflow via template syntax: `{{trigger.payload.<field>}}` (and prior node outputs via `{{nodes.<nodeId>.output.<field>}}`).
- **Idempotency Key:** Re-sending the same request with the same key returns the existing run without creating a duplicate execution.
- **Synchronous Mode:** Returns final workflow status and output in the response (or returns `WAITING_FOR_TASK` / `paused` with `runId` and task info if a Task Node is reached).
- **Asynchronous Mode:** Returns `runId` immediately; caller polls a run-status endpoint.
- **Per-Tenant Rate Limiting:** Reject requests exceeding the tenant's configured ceiling with `429 Too Many Requests`.

### 4.4 Workflow Nodes (3 Action/Logic Types + Trigger)
1. **Trigger Node:** Entry point receiving inbound HTTP JSON payload.
2. **Condition Node:**
   - Evaluates boolean expressions against execution context (`trigger.payload` and prior node outputs).
   - Operators: `==`, `!=`, `>`, `>=`, `<`, `<=`, `contains`, `starts_with`, `is_empty`.
   - Compound logic: `AND` / `OR` across multiple expressions.
   - Both `true` and `false` branches must be connected before publishing.
3. **Outbound Webhook Node:**
   - Configurable method (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`), URL, headers, and request body (all supporting `{{...}}` template variables).
   - Stores response body and HTTP status code in node output for downstream nodes.
   - Configurable retry policy (attempts + backoff interval) and per-node timeout.
   - Configurable `onFailure`: route to a `failure` branch OR halt the run with an error record.
4. **Task Node:**
   - Assigns a task to a tenant user (selected statically at build time or resolved dynamically via template variable).
   - Uses tenant-defined **Task Types** with configurable field schemas: `text`, `number`, `date`, `single-select`, `multi-select`, `file upload`, `user picker`, `required` flag, and `defaultValue`.
   - **Pauses** workflow execution (`WAITING_FOR_TASK`) without holding a worker thread until the assignee marks it **complete** (`success` branch) or **rejected** (`failure` branch).
   - Sends an in-app notification with a direct link to the task form.
   - If the assigned user is deactivated before completion, a tenant admin can reassign the task.

### 4.5 AI-Assisted Workflow Creation
- Plain-English chat interface powered by **Gemini API** (model configurable via env var).
- Asks clarifying questions when requirements are ambiguous — does not guess missing details.
- Context builder injects **only the requesting tenant's** task types and user list (zero cross-tenant leakage).
- Outputs a complete workflow graph (trigger, nodes, edges, configs) validated by the **exact same `packages/contracts` Zod + graph validator** used by the manual builder.
- **Human-in-the-loop:** Generated workflows are saved/previewed as drafts; the user must explicitly accept & publish, request modifications in natural language, or discard.

---

## 5. Execution Engine State Machine

```text
PENDING ──► QUEUED ──► RUNNING ──┬──► COMPLETED
                                 ├──► FAILED
                                 ├──► WAITING_FOR_TASK ──► (task acted) ──► QUEUED ──► RUNNING
                                 └──► CANCELLED
```

- Every run is pinned to an **immutable published workflow version**.
- On reaching a **Task Node**: persist task + execution checkpoint in PostgreSQL → set run status to `WAITING_FOR_TASK` → release worker.
- On task completion/rejection: validate assignee & form payload → persist task result → enqueue resume job in BullMQ → worker reloads checkpoint and continues down `success` or `failure` branch.

---

## 6. Architectural Invariants (Non-Negotiable Rules)

1. **PostgreSQL is the source of truth** for all domain data, workflow versions, execution state, BullMQ jobs, and full AI chat transcripts.
2. **Redis is strictly a cache** (for active AI conversation context / rate limiting) and must never be the sole store of conversation history.
3. **BullMQ manages background jobs; our custom engine interprets workflow graphs.**
4. **API and worker are separate processes** sharing one codebase.
5. **Published workflow versions are immutable**; every execution runs against a specific published version.
6. **Task pauses survive process restarts** via PostgreSQL checkpoints.
7. **All tenant-owned queries are protected by PostgreSQL RLS** and fail closed if tenant context is missing.
8. **AI-generated graphs pass the exact same Zod + graph validation** as manually built graphs and **never auto-publish**.
9. **Define `packages/contracts` first** before parallel implementation across `apps/` and `packages/`.
