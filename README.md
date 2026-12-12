# AI Workflow Builder

![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%2B-336791?logo=postgresql&logoColor=white)
![ChromaDB](https://img.shields.io/badge/ChromaDB-0.5.23-FF6B35)
![Docker](https://img.shields.io/badge/Docker-containerised-2496ED?logo=docker&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-green)

A visual Agentic AI workflow platform for designing and executing multi-step AI pipelines without writing code. It combines document intelligence, semantic retrieval, configurable LLMs, and workflow orchestration through an interactive drag-and-drop interface. Nodes can be connected in any order, and the orchestrator runs the graph you design.

---
## 🎥 Demo (Click To Open)

<a href="https://www.loom.com/share/4175ff7a7e5647749622cd305c39d6ec" target="_blank">
  <img width="960" height="499" alt="AI Workflow Builder Demo" src="https://github.com/user-attachments/assets/9e2b1ba4-0d15-49b7-b4ea-9da304b0ff47" />
</a>

---

## Results

| Metric | Result |
|---|---|
| Node types | 4 (User Query, Knowledge Base, LLM Engine, Output) |
| First-token latency (SSE streaming) | ~800 ms |
| Automated tests | 50 pytest tests |
| Test coverage | 85% |

---

## Features

- **Visual graph editor**: drag, drop, and connect AI nodes on a React Flow canvas, in any order
- **4 built-in AI nodes**: User Query, Knowledge Base (RAG), LLM Engine, Output
- **PDF knowledge base**: upload → PyMuPDF text extraction → overlap-chunked embedding → ChromaDB per-workflow collections
- **Agentic orchestration**: `WorkflowOrchestrator` traverses the saved edge graph, executes each connected node, and accumulates context across stages
- **Real-time LLM streaming**: Server-Sent Events (SSE) deliver token-by-token responses to the UI (~800 ms to first token)
- **Voice chat** with microphone dictation, editable transcripts, and spoken replies alongside the streamed text
- **Dual LLM + embedding support**: Google Gemini (`gemini-2.5-flash`, `gemini-embedding-001`) and OpenAI (`gpt-3.5-turbo`, `text-embedding-ada-002`), plus a mock provider for local development
- **Per-node configuration**: custom prompt templates, top-K retrieval, output format (`text` / `json` / `markdown`)
- **Chat session management**: full CRUD: create, rename, delete, and switch named sessions per workflow
- **REST API + Swagger UI**: FastAPI auto-generates interactive docs at `/docs`; Alembic manages schema migrations
- **Containerised**: Docker support for the backend

---
## Highlights

- Visual AI workflow orchestration
- Retrieval-Augmented Generation (RAG)
- Semantic search using vector embeddings
- Multi-LLM support (Gemini & OpenAI)
- Streaming AI responses (SSE)
- Modular workflow execution engine
- Persistent workflow and chat management
- 50 pytest tests with 85% coverage


## Architecture

```
┌──────────────────────────────────────────┐
│  Browser  ·  React 18 + Vite            │
│  React Flow  ·  Zustand  ·  TanStack Query│
│  Tailwind CSS  ·  Shadcn UI  ·  Port 5173 │
└─────────────────┬────────────────────────┘
                  │  REST + SSE
┌─────────────────▼────────────────────────┐
│            FastAPI                       │
│  /api/workflows  /api/kb  /api/health    │
│  WorkflowOrchestrator (graph runner)     │
└──────────┬───────────────────────────────┘
           │
     ┌─────┴──────┐      ┌───────────────────┐
     │ PostgreSQL  │      │ ChromaDB (embedded)│
     │             │      │  ./chroma_data     │
     └────────────┘      └───────────────────┘
```

**Execution**: the user connects nodes in any order on the canvas. A typical graph is `userQuery → knowledgeBase → llmEngine → output`.

The orchestrator follows the directed edges saved in PostgreSQL, runs each node, builds a shared context object (e.g. KB results → prompt → LLM response), and streams the final answer over SSE.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, Vite, TypeScript, React Flow 11 |
| State / Data | Zustand, TanStack Query v4 |
| UI | Shadcn UI, Radix UI, Tailwind CSS 3, Lucide Icons |
| Backend | FastAPI 0.115, Uvicorn, Python 3.11 |
| ORM / DB | SQLAlchemy 2.0, Alembic, PostgreSQL 16+ |
| Vector store | ChromaDB 0.5.23 (embedded persistent) |
| PDF extraction | PyMuPDF (fitz) |
| LLM / Embeddings | `google-genai` (Gemini), `openai` SDK |
| Config / Testing | Pydantic Settings v2, pytest, pytest-asyncio, httpx |
| Containers | Docker |

---

## Project Structure

```
ai-workflow-builder/
├── backend/
│   ├── app/
│   │   ├── api/            # Route handlers: workflows, kb, health
│   │   ├── core/           # Config (Pydantic Settings), DB engine
│   │   ├── models/         # SQLAlchemy ORM: Workflow, Node, Edge, Chat, Message, Document
│   │   ├── runners/        # WorkflowOrchestrator: graph execution engine
│   │   ├── services/       # LLMService, EmbeddingService, KnowledgeBaseService
│   │   ├── schemas/        # Pydantic request / response schemas
│   │   ├── utils/          # PromptBuilder
│   │   └── main.py
│   ├── alembic/            # Database migrations
│   ├── tests/              # pytest tests (50 tests, 85% coverage)
│   ├── e2e_test.py         # End-to-end API test script
│   ├── Dockerfile
│   └── .env.example
│
└── frontend/
    └── src/
        ├── components/
        │   ├── builder/    # BuilderPage, WorkflowCanvas, NodePalette,
        │   │               # ConfigPanel, TopBar, ChatWindow
        │   ├── nodes/      # UserQueryNode, KnowledgeBaseNode,
        │   │               # LlmEngineNode, OutputNode
        │   └── WorkflowList.tsx
        ├── lib/            # api.ts (typed client + SSE), types.ts
        └── store/          # builderStore.ts (Zustand)
```

---

## Quick Start

**Prerequisites:** Python 3.11, Node.js 20+, PostgreSQL 16+ (database named `workflow_builder`), or Docker

> **Note (Windows):** ChromaDB 0.5.x requires Python 3.11. Pre-built wheels are unavailable for 3.12+ without C++ Build Tools.

### Backend

```bash
cd backend
python -m venv venv && source venv/bin/activate  # Windows: .\venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env          # set DATABASE_URL and choose an LLM provider
python -m uvicorn app.main:app --reload
```

API → `http://localhost:8000` · Swagger UI → `http://localhost:8000/docs`

The backend initializes tables on startup for local development. Set `LLM_PROVIDER=mock` and `EMBEDDING_PROVIDER=mock` in `backend/.env` to run without provider keys.

### Frontend

```bash
cd frontend
npm ci && npm run dev
```

App → `http://localhost:5173`

### Voice chat

1. Save your workflow and open **Test Workflow**.
2. Select the microphone button (**Start dictation**), grant microphone access, and speak. Select **Stop dictation** to finish early.
3. Review or edit the transcript in the message field, then send it. The answer streams as text and plays aloud after the stream completes when voice replies are enabled.
4. Use **Mute voice replies** to silence playback and future replies, **Unmute voice replies** to resume automatic playback for future replies, **Stop playback** to interrupt the current answer, and **Play reply** to listen to a saved answer.

The first successful dictation enables spoken replies unless you already chose a preference. The browser remembers that preference. You can enable spoken replies for typed messages, too.

Dictation requires HTTPS or localhost, microphone permission, and a browser that supports the Web Speech API. Try a current version of Chrome or Safari. Dictation and playback use your browser’s preferred language and available speech services. The browser may send microphone audio to its speech provider. The app sends the reviewed transcript to the workflow API and stores the conversation as text. You can keep typing if microphone access or speech recognition is unavailable.

### Docker

```bash
docker build -t ai-workflow-builder-backend ./backend
docker run -p 8000:8000 --env-file backend/.env ai-workflow-builder-backend
```

---

## Environment Variables

Copy `backend/.env.example` to `backend/.env`:

| Variable | Description | Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://postgres:password@localhost:5432/workflow_builder` |
| `LLM_PROVIDER` | `gemini` \| `openai` \| `mock` | `mock` |
| `GEMINI_API_KEY` | Required when using Gemini | — |
| `GEMINI_MODEL` | Gemini chat model | `gemini-2.5-flash` |
| `GEMINI_EMBEDDING_MODEL` | Gemini embedding model | `gemini-embedding-001` |
| `OPENAI_API_KEY` | Required when using OpenAI | — |
| `EMBEDDING_PROVIDER` | Auto-inherits `LLM_PROVIDER` if unset | `mock` |
| `CHROMA_PERSIST_DIR` | ChromaDB storage path | `./chroma_data` |
| `CORS_ORIGINS` | Allowed origins (JSON array) | `["http://localhost:5173"]` |

> Get a Gemini API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey)

---

## Testing

```bash
# Run from backend/
pytest tests/ --cov=app -q

# Run against a local server configured with mock LLM and embedding providers
python e2e_test.py --mock
```

The API test covers workflow creation, PDF upload, ChromaDB ingestion, build validation, chat creation, SSE completion, and persisted history. Run it against a development database since it creates test records. For a live pricing answer, configure a supported LLM provider and run `python e2e_test.py` without `--mock`.

With the backend and Vite dev server running, run the browser tests from `frontend/`.

```bash
npx playwright-core install chromium
npm run test:voice
```

Set `CHROMIUM_EXECUTABLE` to use an installed Chromium binary or `APP_URL` to use a different frontend origin. The tests exercise the real workflow API and simulate browser speech events to verify dictation, edited transcripts, SSE, playback controls, permission denial, and typed fallback. For a device check, follow the voice chat steps with a real microphone and speakers, including muting during an answer and replaying it after unmuting.
