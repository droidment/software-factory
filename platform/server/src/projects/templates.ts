import type {
  AiPersonaId,
  AuthorIdentity,
  BackendStack,
  DecisionItem,
  FrontendStack,
} from './types.js';

export interface StackOptionMeta<T extends string> {
  id: T;
  label: string;
  tagline: string;
  description: string;
  highlights: string[];
}

export const FRONTEND_STACKS: StackOptionMeta<FrontendStack>[] = [
  {
    id: 'react',
    label: 'React + TypeScript',
    tagline: 'Vite, Tailwind CSS & TanStack Query',
    description:
      'Modern web SPA with component libraries, offline cache support, and OData V4 / REST typed hooks.',
    highlights: ['Fast browser iteration', 'Rich charts & tables', 'REST / OData V4 JSON'],
  },
  {
    id: 'sapui5',
    label: 'SAPUI5 / Fiori',
    tagline: 'SAP Fiori Elements & Horizon UX',
    description:
      'Native SAP Fiori Launchpad compatibility with XML Views, Smart/FE controls, i18n bundles, and OData V4.',
    highlights: ['Fiori Launchpad ready', 'Standard SAP annotations', 'OData V4 native'],
  },
  {
    id: 'flutter',
    label: 'Flutter',
    tagline: 'Cross-platform Mobile, Tablet & Web',
    description:
      'Ideal for field technicians and shop-floor inspectors needing barcode scanning, offline queues, and iOS/Android.',
    highlights: ['iOS / Android / Web', 'Offline-first sync', 'Field technician UX'],
  },
  {
    id: 'rust',
    label: 'Rust (Leptos WASM / Tauri)',
    tagline: 'Type-safe WebAssembly SPA or Desktop App',
    description:
      'Memory-safe Rust frontend with shared domain types, live WebAssembly browser preview, or Tauri v2 desktop binary.',
    highlights: ['Shared Rust domain crate', 'Live WASM preview', 'Optional Tauri desktop'],
  },
];

export const BACKEND_STACKS: StackOptionMeta<BackendStack>[] = [
  {
    id: 'rust-server',
    label: 'Rust Server (Axum + SQLx)',
    tagline: 'High-throughput side-by-side S/4HANA Extension API',
    description:
      'Standalone Axum + Tokio REST/OData gateway on BTP/Cloud/VM with SQLite/Postgres state and SAP Cloud SDK HTTP/OData V4 integration.',
    highlights: ['Compiled & tested in container', 'Sub-ms API gateway', 'OData V4 client & cache'],
  },
  {
    id: 'abap-rap',
    label: 'ABAP RAP (Clean Core)',
    tagline: 'On-Stack S/4HANA ABAP Cloud / Steampunk',
    description:
      'Generates abapGit-structured CDS View Entities, Behavior Definitions (draft, ETag, validations, actions), Behavior Pools, Service Bindings, and local OData V4 mock.',
    highlights: ['S/4HANA Clean Core Tier 1', 'Draft & ETag semantics', 'abapGit + local OData mock'],
  },
];

export interface AiPersonaMeta {
  id: AiPersonaId;
  label: string;
  role: string;
  mention: string;
  description: string;
}

export const AI_PERSONAS: AiPersonaMeta[] = [
  {
    id: 'co-author',
    label: 'Spec Co-Author',
    role: 'AI Spec Co-Author',
    mention: '@ai',
    description: 'Synthesizes group discussion into concrete spec sections, acceptance criteria, and diagrams.',
  },
  {
    id: 'sap-expert',
    label: 'SAP S/4HANA Expert',
    role: 'SAP S/4HANA & EAM Specialist',
    mention: '@sap-expert',
    description: 'Knows S/4HANA PM/EAM, Clean Core RAP, OData V4 APIs, BAPI/CDS models, and Fiori UX patterns.',
  },
  {
    id: 'architect',
    label: 'Systems Architect',
    role: 'AI Systems Architect',
    mention: '@architect',
    description: 'Designs clean API boundaries, security/RBAC, offline sync, and stack-specific module layouts.',
  },
  {
    id: 'challenger',
    label: 'Critical Reviewer',
    role: 'AI Devil’s Advocate',
    mention: '@challenger',
    description: 'Surfaces edge cases, missing authorizations, concurrency conflicts, and ambiguous requirements.',
  },
];

export interface ProjectTemplateSectionSeed {
  id: string;
  title: string;
  content: string;
}

export interface ProjectTemplateDefinition {
  id: 'blank' | 'sap-s4hana-mro';
  name: string;
  domain: string;
  tagline: string;
  defaultStack: { frontend: FrontendStack; backend: BackendStack };
  sections: ProjectTemplateSectionSeed[];
  starterDecisions: Array<{
    question: string;
    context: string;
    options: string[];
  }>;
}

export const SYSTEM_AI_AUTHOR: AuthorIdentity = {
  id: 'ai-co-author',
  name: 'Gemini',
  role: 'AI Spec Co-Author',
  kind: 'ai',
  persona: 'co-author',
};

export const PROJECT_TEMPLATES: Record<'blank' | 'sap-s4hana-mro', ProjectTemplateDefinition> = {
  blank: {
    id: 'blank',
    name: 'Blank Solution Spec',
    domain: 'Custom Enterprise Solution',
    tagline: 'Clean 7-section collaborative specification ready for any domain or stack.',
    defaultStack: { frontend: 'react', backend: 'rust-server' },
    sections: [
      {
        id: 'overview',
        title: '1. Vision, Personas & Scope',
        content:
          '### Problem Statement\nDescribe the operational problem, target users, and measurable business outcomes.\n\n### In Scope / Out of Scope\n- **In scope:** Core workflows, integrations, and MVP deliverables.\n- **Out of scope:** Deferred phases and legacy behaviors not carried forward.',
      },
      {
        id: 'domain-model',
        title: '2. Domain Model & Data Entities',
        content:
          '### Core Entities & Relationships\nDefine entities, key fields, status lifecycles, and concurrency / ETag fields.\n\n```mermaid\nerDiagram\n  ENTITY_A ||--o{ ENTITY_B : contains\n```',
      },
      {
        id: 'workflows',
        title: '3. User Workflows & UI Screens',
        content:
          '### Primary Journeys\nList views, role permissions, offline/mobile expectations, and state transitions.',
      },
      {
        id: 'integrations',
        title: '4. APIs & System Integrations',
        content:
          '### Contracts & External APIs\nDocument REST/OData endpoints, event payloads, auth/CSRF/OAuth flows, and mock mode behavior.',
      },
      {
        id: 'architecture',
        title: '5. Target Architecture & Stack Plan',
        content:
          '### Module Layout\nDetail how the selected Frontend and Backend communicate, share contracts, and handle deployment.',
      },
      {
        id: 'acceptance',
        title: '6. Acceptance Criteria & Test Scenarios',
        content:
          '- [ ] Happy-path end-to-end flow verified\n- [ ] Validation & authorization failures return structured errors\n- [ ] Optimistic concurrency conflict (409/412) handled cleanly',
      },
      {
        id: 'nfr',
        title: '7. Security, Performance & NFRs',
        content:
          '### Security & Operations\nAuthorization checks, audit logging, PII handling, latency targets, and observability.',
      },
    ],
    starterDecisions: [],
  },

  'sap-s4hana-mro': {
    id: 'sap-s4hana-mro',
    name: 'SAP S/4HANA MRO Solution',
    domain: 'SAP S/4HANA Asset Management & MRO',
    tagline:
      'Starter blueprint for Maintenance, Repair & Operations on SAP S/4HANA (Notifications, Work Orders, Spare Parts & Clean Core APIs).',
    defaultStack: { frontend: 'sapui5', backend: 'abap-rap' },
    sections: [
      {
        id: 'overview',
        title: '1. Vision, Personas & Scope',
        content:
          '### Purpose\nDeliver an end-to-end **Maintenance, Repair & Operations (MRO)** workbench integrated with **SAP S/4HANA Enterprise Asset Management (EAM)**, enabling field technicians, maintenance planners, and reliability engineers to inspect assets, triage breakdown notifications, execute work orders, and reserve/issue spare parts.\n\n### Core Personas\n- **Field Technician / Inspector:** Captures malfunction notifications, executes order operations, records time/measurement readings, and consumes spares.\n- **Maintenance Planner / Scheduler:** Reviews notifications, converts to maintenance orders, checks material availability (ATP), and releases work orders.\n- **Reliability Engineer / Supervisor:** Analyzes failure codes, MTBF/MTTR trends, and approves high-cost repairs.\n\n### MVP Boundaries\n- Covers corrective & preventive maintenance cycles (`M1`/`M2` notifications, `PM01`/`PM02` orders), spare-part reservations, and attachment/checklist capture.\n- Supports live S/4HANA OData V4 integration plus deterministic seeded mock datasets for sandbox & automated testing.',
      },
      {
        id: 'domain-model',
        title: '2. Domain Model & S/4HANA Entities',
        content:
          '### Primary MRO Entities\n| Entity | Key Identifiers | S/4HANA Mapping | Notes |\n|---|---|---|---|\n| **Functional Location** | `FunctionalLocation` | `IFunctionallocation` / `API_FUNCTIONALLOCATION` | Plant, maintenance plant, criticality |\n| **Equipment** | `Equipment` | `IEquipment` / `API_EQUIPMENT` | Serial number, manufacturer, BOM link |\n| **Maintenance Notification** | `MaintenanceNotification` | `API_MAINTNOTIFICATION` | Type (`M1`/`M2`), priority, damage/cause codes |\n| **Maintenance Order** | `MaintenanceOrder` | `API_MAINTORDER` | Status (`CRTD`/`REL`/`TECO`/`CLSD`), operations, ETag |\n| **Order Operation** | `MaintenanceOrder` + `Operation` | `API_MAINTORDER/Operation` | Work center, planned/actual hours, confirmation |\n| **Spare Part Reservation** | `Reservation` + `ReservationItem` | `API_RESERVATION_DOCUMENT_SRV` | Material, storage location, required/withdrawn qty |\n| **Measurement Document** | `MeasurementDocument` | `API_MEASUREMENTDOCUMENT` | Counter / gauge reading, valuation code |\n\n```mermaid\nerDiagram\n  FUNCTIONAL_LOCATION ||--o{ EQUIPMENT : houses\n  EQUIPMENT ||--o{ MAINT_NOTIFICATION : triggers\n  MAINT_NOTIFICATION o|--|| MAINT_ORDER : converts_to\n  MAINT_ORDER ||--o{ ORDER_OPERATION : schedules\n  ORDER_OPERATION ||--o{ SPARE_RESERVATION : requires\n```',
      },
      {
        id: 'workflows',
        title: '3. MRO Workflows & UX Journeys',
        content:
          '### 1. Breakdown Notification Triage\n1. Technician selects Equipment (via scan/search) and submits Malfunction Notification (`M2`) with priority, breakdown flag, and failure catalog codes.\n2. Planner filters open notifications by plant/priority and creates or links a Maintenance Order.\n\n### 2. Work Order Planning & Execution\n1. Planner reviews operations, assigns work center, reserves BOM spare parts, and executes **Release (`REL`)** action.\n2. Technician opens assigned orders, steps through safety/inspection checklist per operation, records measurement readings and time confirmations, and issues spares (`261` movement concept).\n3. Supervisor reviews actual vs. planned cost/hours and triggers **Technically Complete (`TECO`)**.\n\n### 3. Conflict & Draft Handling\n- Concurrent planner edits respect optimistic ETag (`If-Match`) locking and surface clear conflict banners.',
      },
      {
        id: 'integrations',
        title: '4. S/4HANA Clean Core APIs & Integration',
        content:
          '### Whitelisted SAP S/4HANA APIs (Clean Core Tier 1 / Released)\n- `API_EQUIPMENT` — Asset master read/search\n- `API_FUNCTIONALLOCATION` — Technical structure hierarchy\n- `API_MAINTNOTIFICATION` — Notification create, update, status actions\n- `API_MAINTORDER` — Work order, operations, components, confirmations\n- `API_RESERVATION_DOCUMENT_SRV` — Spare-part reservation lookup\n\n### Dual-Mode Runtime\n- **Connected Mode:** Uses SAP Destination / OAuth2 / Principal Propagation (or Basic/CSRF fetch for S/4HANA On-Premise Cloud Connector).\n- **Sandbox / Offline Demo Mode:** Seeded realistic refinery/fleet MRO dataset supporting full CRUD, state transitions, and deterministic concurrency testing.',
      },
      {
        id: 'architecture',
        title: '5. Target Architecture & Stack Decisions',
        content:
          '### Clean Separation of UI & Service Layer\n- **Frontend Layer:** Driven directly by the community-selected Frontend stack (React, SAPUI5, Flutter, or Rust).\n- **Backend / Core Layer:** Either an **ABAP RAP** clean-core OData V4 service on S/4HANA (with local OData V4 mock server) or a **Rust Axum** side-by-side gateway acting as BFF + S/4HANA OData V4 client.\n- *Discuss and refine exact auth, offline queue, and deployment topology in the Decisions tab.*',
      },
      {
        id: 'acceptance',
        title: '6. Acceptance Criteria',
        content:
          '- [ ] End-to-end lifecycle: Create Breakdown Notification -> Convert to Order -> Release -> Confirm Operation & Spares -> TECO\n- [ ] Filter work orders and notifications by Plant, Work Center, Priority, and System Status\n- [ ] Optimistic ETag conflict returns structured 412 error without overwriting concurrent edits\n- [ ] Unauthorized role actions (e.g., technician attempting TECO if restricted) are blocked server-side\n- [ ] Seeded S/4HANA MRO mock dataset starts cleanly with zero manual setup',
      },
      {
        id: 'nfr',
        title: '7. Security, Authorization & Auditability',
        content:
          '### SAP Authorization & Clean Core Controls\n- Enforce role-based authorization checks (`I_MAINTORDER`, plant/work-center scope, `B_USERSTAT` equivalent in side-by-side or DCL/authority-check in ABAP RAP).\n- Log audit events for order release, spare-part reservation edits, and TECO without exposing sensitive PII in plaintext logs.\n- Support multilingual i18n bundles (EN/DE baseline) matching SAP Fiori standards.',
      },
    ],
    starterDecisions: [
      {
        question: 'Which SAP S/4HANA deployment & integration topology should we target first?',
        context:
          'Determines whether the core MRO service runs side-by-side (BTP/Cloud) consuming standard S/4HANA APIs, or directly on S/4HANA ABAP Cloud.',
        options: [
          'Side-by-side extension (Rust/Web) consuming S/4HANA Cloud OData V4 APIs',
          'On-stack S/4HANA Clean Core ABAP RAP (custom Z-BO + Fiori/Frontend)',
          'Hybrid: ABAP RAP on S/4HANA for core BOs + Rust edge gateway for offline mobile sync',
        ],
      },
      {
        question: 'How should field technicians handle disconnected / low-connectivity plant zones?',
        context: 'Offline capability impacts local persistence, conflict resolution, and frontend framework choices.',
        options: [
          'Online-first with optimistic UI & automatic retry queue',
          'Full offline-first local database with background sync & ETag conflict queue',
        ],
      },
    ],
  },
};
