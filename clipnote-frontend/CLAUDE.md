# ClipNote Frontend — Claude Code Briefing

See `../clipnote-backend/CLAUDE.md` for the full project context.
This file covers frontend-specific details.

---

## Stack

- Next.js 14 App Router, React 18, TypeScript
- TanStack Query v5 (server state), Zustand (editor state)
- Konva / react-konva (annotation canvas)
- Axios (API client with JWT interceptor)
- Tailwind CSS (utility-first, custom design tokens in globals.css)
- react-hot-toast (notifications)
- lucide-react (icons)

---

## Starting the frontend

```bash
cp .env.example .env.local
# Set: NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1

npm install
npm run dev          # http://localhost:3000
npm run build        # production build
npm run type-check   # TypeScript only, no emit
```

The backend must be running at port 8000 first.

---

## Auth flow

1. `src/middleware.ts` (Edge) — runs on every request. Reads `clipnote_access` cookie.
   If missing, tries `clipnote_refresh` cookie → calls `/auth/refresh` → sets new cookies.
   If both missing → redirects to `/login?next=<path>`.

2. `src/hooks/use-auth.ts` — `useAuth()` hook. On mount, validates existing localStorage
   token by calling `/auth/me`. Installs an Axios interceptor that auto-retries 401s
   after calling `/auth/refresh`. Login/register store the access_token in localStorage
   AND mirror it in the `clipnote_access` cookie (for the middleware).

3. `src/app/(app)/layout.tsx` — client-side auth guard. Shows spinner while `isLoading`,
   redirects if `!isLoggedIn`. Belt-and-suspenders alongside the middleware.

---

## State management

### editor-store.ts (Zustand)

The single source of truth for the editor page. Key state:

```typescript
{
  // Video
  currentTime, duration, isPlaying, playbackRate,
  clipStart, clipEnd,          // in/out points for clip creation

  // Annotations
  activeTool,                  // 'select' | 'rectangle' | 'polygon' | 'arrow' | 'text' | 'blur'
  selectedObjectId,
  annotationObjects,           // AnnotationObject[] — Konva nodes derive from this
  activeColor, activeStrokeWidth, activeFontSize,
  undoStack, redoStack,        // AnnotationObject[][] — max 100 snapshots each

  // Canvas
  canvasZoom, canvasWidth, canvasHeight,
  activeFrameId, activeAnnotationId,
}
```

Key rule: `pushHistory()` fires BEFORE any destructive mutation (delete, drag end,
transform end). Never push during live drawing — only on mouseup.

### ui-store.ts

Just `sidebarOpen: boolean`.

---

## API client (src/lib/api.ts)

Typed Axios instance. All API calls go through it.

Interceptors:
- Request: attaches `Authorization: Bearer <token>` from localStorage
- Response error: on 401, calls `doRefresh()` (deduped), retries original request

API modules exported: `authApi`, `videosApi`, `clipsApi`, `framesApi`,
`annotationsApi`, `exportsApi`, `libraryApi`, `tagsApi`, `tasksApi`

All return unwrapped data (not the envelope). Throws `ApiError` with `.status` and `.code`.

---

## TanStack Query hooks (src/hooks/use-queries.ts)

Key hooks and their refetch behaviour:

| Hook | Auto-refetch |
|---|---|
| `useVideoStatus(id)` | Every 2s while status is uploading/processing |
| `useExportStatus(id)` | Every 2s while status is pending/processing |
| `useTaskProgress(taskId)` | Every 1.5s while pct < 100 and pct >= 0 |
| `useLibrary(params)` | On mount, stale after 60s |
| `useTags()` | Stale after 60s |

---

## Annotation canvas (src/components/annotation/AnnotationCanvas.tsx)

Konva Stage with these layers (bottom to top):
1. Background image layer (frame PNG, listening=false)
2. Shape layer (ShapeRenderer — all annotation objects sorted by zIndex)
3. Transformer layer (SelectionLayer — Konva Transformer attached to selectedId)

Drawing interaction per tool:
- **rectangle / blur**: mousedown creates object at click position with 1×1 size;
  mousemove updates width/height; mouseup selects it
- **arrow**: mousedown starts with points=[x,y,x,y]; mousemove updates endpoint
- **text**: single click creates TextObject; double-click opens native textarea overlay
- **polygon**: each click appends a vertex pair to `points[]`; double-click sets `closed=true`
- **select**: click selects (Konva handles hit detection); Transformer handles resize/rotate

---

## Keyboard shortcuts (active in editor)

```
V          select tool
R          rectangle
P          polygon (click vertices, double-click to close)
A          arrow
T          text (double-click shape to edit)
B          blur/redact
I          set clip in-point
O          set clip out-point
Space      play/pause
Delete     delete selected object
Escape     deselect / cancel polygon in progress
Ctrl+Z     undo
Ctrl+Shift+Z  redo
Ctrl+=     zoom in canvas
Ctrl+-     zoom out canvas
Ctrl+0     reset canvas zoom
```

---

## Tailwind custom utilities (defined in globals.css / tailwind.config.ts)

```
.panel          card with background, border, rounded corners
.btn-primary    amber filled button
.btn-ghost      transparent button with hover state
.btn-icon       square icon button
.input-base     styled text input
.label-mono     small muted monospace label
```

CSS variables for theming (dark by default):
```css
--bg-base, --bg-elevated, --bg-overlay, --bg-subtle
--border-default, --border-muted, --border-strong
--text-primary, --text-secondary, --text-muted
--accent, --accent-dim, --accent-border
```

---

## Known issues to fix

See `../clipnote-backend/CLAUDE.md` bugs section for the critical ones.

Frontend-specific remaining work:

1. **Pagination UI** — `useVideos()` and `useLibrary()` return `meta.total` and `meta.has_next`
   but the pages have no Load More button. Add one that increments the `page` param.

2. **Video detail page clips** — `/videos/[videoId]/page.tsx` doesn't call
   `GET /videos/{id}/clips`. Add a clips section that lists them with thumbnails.

3. **Polygon preview line** — while drawing a polygon, there's no live line from the
   last vertex to the current cursor. Track mouse position in state and render a dashed
   line in a separate non-listening Konva layer.

4. **Rectangle label captions** — shapes with a `label` field don't render it on the
   canvas. In `AnnotationCanvas.tsx`, add a `<Text>` node below the rect for shapes
   where `obj.label` is set.

5. **Error boundaries** — add `error.tsx` files alongside the key `page.tsx` files
   so crashes don't white-screen. Next.js App Router uses these automatically.

6. **Upload progress on videos page** — after uploading, the videos page should
   auto-poll the newly created video's status until it becomes 'ready'.
   `useVideoStatus` already does this but it needs to be triggered on the list page.
