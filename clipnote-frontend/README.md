# ClipNote — Frontend

Next.js 14 App Router frontend for the ClipNote video annotation platform.

## Stack

| Layer          | Technology                        |
|----------------|-----------------------------------|
| Framework      | Next.js 14 (App Router)           |
| Language       | TypeScript (strict)               |
| Styling        | Tailwind CSS + CSS variables      |
| Server state   | TanStack React Query v5           |
| Client state   | Zustand (devtools)                |
| Canvas         | react-konva (Konva.js)            |
| HTTP client    | Axios with typed envelope wrapper |
| Fonts          | Syne (display) + DM Mono          |
| Toasts         | react-hot-toast                   |
| Upload         | react-dropzone                    |

## Quick Start

```bash
cp .env.local.example .env.local   # set NEXT_PUBLIC_API_URL
npm install
npm run dev                        # http://localhost:3000
```

Make sure the backend is running at `http://localhost:8000` (see `clipnote-backend/`).

## Folder Structure

```
src/
├── app/
│   ├── (auth)/              # Login, Register (no sidebar)
│   │   ├── login/page.tsx
│   │   └── register/page.tsx
│   └── (app)/               # Authenticated shell (Sidebar + Navbar)
│       ├── dashboard/page.tsx
│       ├── videos/
│       │   ├── page.tsx           # Video library grid
│       │   ├── upload/page.tsx    # Upload dropzone
│       │   └── [videoId]/
│       │       ├── page.tsx       # Video detail
│       │       └── editor/page.tsx  # ← Main editing surface
│       ├── library/page.tsx
│       ├── exports/page.tsx
│       └── settings/page.tsx
├── components/
│   ├── common/        # Sidebar, Navbar, Modal, EmptyState, Skeleton, StatusBadge
│   ├── video/         # VideoPlayer, Timeline, ClipCreationPanel
│   ├── annotation/    # AnnotationCanvas, AnnotationToolbar, LayerPanel, PropertiesPanel
│   ├── library/       # VideoCard
│   └── forms/         # UploadDropzone
├── hooks/
│   ├── use-queries.ts     # All React Query hooks
│   └── use-debounce.ts    # useDebounce + useKeyboard
├── lib/
│   ├── api.ts             # Typed Axios API client
│   └── utils.ts           # cn, formatTime, formatBytes, etc.
├── store/
│   ├── editor-store.ts    # Zustand editor state (playback, annotations, undo/redo)
│   └── ui-store.ts        # Sidebar open/close, modal state
├── types/
│   └── index.ts           # All TypeScript interfaces (mirrors backend schemas)
└── styles/
    └── globals.css        # CSS variables, Tailwind layers, scrollbar, skeleton
```

## Key Architectural Decisions

### API Client (`src/lib/api.ts`)
All backend calls go through a single typed Axios client. The `call<T>()` helper unwraps the `APIResponse<T>` envelope automatically. Each API domain (`authApi`, `videosApi`, etc.) is a plain object of async functions — no classes, no magic.

### React Query hooks (`src/hooks/use-queries.ts`)
All server state lives in React Query. Polling is built into `useVideoStatus` and `useExportStatus` via `refetchInterval` — they automatically stop when the job completes. Query keys are centralised in `queryKeys` to avoid stale cache bugs.

### Zustand editor store (`src/store/editor-store.ts`)
The editor store owns all ephemeral editing state: playback position, clip in/out points, annotation objects, undo/redo stacks, active tool, active color. It has 50-level history. Auto-save is wired in the editor page via a 1.5s debounce.

### AnnotationCanvas (`src/components/annotation/AnnotationCanvas.tsx`)
Built on react-konva. Drawing modes (rectangle, arrow, text, blur) use `onMouseDown/Move/Up` on the Stage. Text has inline editing via a DOM textarea positioned over the canvas. The Konva Transformer handles resize and rotation for selected shapes. All shape state lives in Zustand — the canvas is a pure view of `annotationObjects`.

### Editor page modes
The editor page (`/videos/[videoId]/editor`) has two modes:
- **Video mode**: VideoPlayer + Timeline + ClipCreationPanel
- **Annotate mode**: AnnotationToolbar + AnnotationCanvas + LayerPanel + PropertiesPanel

Mode switches after extracting a frame. The extracted frame URL is passed to AnnotationCanvas as `frameUrl`.

## Keyboard Shortcuts (Editor)

| Key          | Action                |
|--------------|-----------------------|
| `Space`      | Play / Pause          |
| `I`          | Set clip in point     |
| `O`          | Set clip out point    |
| `V`          | Select tool           |
| `R`          | Rectangle tool        |
| `A`          | Arrow tool            |
| `T`          | Text tool             |
| `B`          | Blur/Redact tool      |
| `Del / ⌫`    | Delete selected       |
| `Ctrl+Z`     | Undo                  |
| `Ctrl+Shift+Z` | Redo               |
| `Escape`     | Deselect / Select tool |

## Design System

The UI uses a dark industrial aesthetic:

- **Base background**: `#0d1117` (GitHub dark-inspired)
- **Accent**: Amber `#f59e0b`
- **Font**: Syne (display), DM Mono (labels/timestamps)
- **CSS variables** defined in `globals.css` and used everywhere
- Utility classes (`panel`, `btn-primary`, `btn-ghost`, `input-base`, `label-mono`) defined in `@layer components`

## Building for Production

```bash
npm run type-check   # TypeScript strict check
npm run lint         # ESLint
npm run build        # Next.js production build
```

Deploy to Vercel:

```bash
vercel --prod
```

Set `NEXT_PUBLIC_API_URL` in Vercel environment variables to your production API URL.
