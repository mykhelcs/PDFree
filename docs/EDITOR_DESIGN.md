# PDF Editor Design Document (`/editor`)

## 1. Architecture & Layer Boundaries

- **Pure Core (`src/core/coords.ts`, `src/core/editorTypes.ts`, `src/core/editorExport.ts`)**:
  - Zero React/DOM dependencies.
  - Deterministic coordinate transforms (`pdfToCanvasPoint`, `canvasToPdfPoint`, `pdfRectToCanvasRect`, `canvasRectToPdfRect`), PDF export/burn-in via `pdf-lib` + `@pdf-lib/fontkit`, AcroForm value application & optional flattening, and permanent redaction assembly.
- **Browser Services (`src/services/editorPdfService.ts`, `src/services/editorAutosave.ts`)**:
  - `pdfjs-dist` rendering onto per-page `<canvas>` elements, `page.getTextContent()` extraction, AcroForm widget discovery, and page-level redaction rasterization.
  - IndexedDB autosave (`pdf-toolkit-editor-db`) storing the active PDF bytes, file metadata, annotations, and form field values.
- **State Store (`src/stores/useEditorStore.ts`)**:
  - Zustand store managing pages metadata, zoom, active tool, tool style defaults, per-page objects, AcroForm field values, selection IDs, clipboard, and bounded undo/redo history stacks (`past` / `future`).
- **UI & Virtualized Overlay (`src/pages/EditorPage.tsx`, `src/components/editor/*`)**:
  - `react-konva` `<Stage>` + `<Layer>` mounted over each visible page `<canvas>`.
  - `IntersectionObserver`-driven virtualization rendering only visible pages (plus a small overscan buffer) so 50+ page PDFs remain responsive at 60fps.

---

## 2. State Model (Zustand)

All editable objects are stored in **unscaled PDF-display space (scale = 1, top-left origin in points, matching unrotated/effective page viewport dimensions `pageWidthPts × pageHeightPts`)**, OR stored in canonical unzoomed viewport points `(x, y, width, height)` and scaled linearly by `zoom` on the Konva Stage!
Wait: why store objects in **zoom-independent viewport points (scale = 1, top-left origin)**?
- Changing `zoom` (e.g., 50% -> 150%) simply scales the `<canvas>` and Konva `<Stage scaleX={zoom} scaleY={zoom}>` without mutating any stored object coordinates!
- On export, every object converts cleanly from top-left viewport points -> PDF bottom-left user-space coordinates via deterministic `viewportToPdfCoords(rect, pageMeta)`.

```ts
export type EditorTool =
  | 'select'
  | 'text'
  | 'editText'
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'draw'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'image'
  | 'redact';

export type EditorFontFamily = 'Helvetica' | 'TimesRoman' | 'Courier' | 'NotoSans';

export interface BaseEditorObject {
  id: string;
  pageNumber: number; // 1-based
  rotation: number;   // degrees clockwise around top-left or object origin
  opacity: number;    // 0..1
}

export interface TextBoxObject extends BaseEditorObject {
  kind: 'text';
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fontFamily: EditorFontFamily;
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  backgroundColor?: string; // used by Overlay Text Editing to cover original span
}
```
Additional object variants (`kind`):
- `'shape'`: `shapeType: 'rect' | 'ellipse' | 'line' | 'arrow' | 'highlight' | 'underline' | 'strikethrough'`, `x`, `y`, `width`, `height`, `points?: number[]` (for line/arrow), `stroke`, `fill`, `strokeWidth`.
- `'path'`: freehand strokes (`points: number[]` flat `[x0, y0, x1, y1, ...]`, `stroke`, `strokeWidth`).
- `'image'`: `x`, `y`, `width`, `height`, `imageBytes: Uint8Array`, `mimeType: 'image/png' | 'image/jpeg'`.
- `'redact'`: `x`, `y`, `width`, `height`, `fill: '#000000'`.

Undo/Redo snapshots capture `{ objects, formValues }` (structural sharing / shallow array clones; image `Uint8Array`s are immutable references so snapshots are tiny and instant).

---

## 3. Coordinate Mapping (Canvas Space ↔ PDF Space)

PDF pages use a **bottom-left origin** `(0, 0)` with `+Y` pointing **upward** (in PDF points, 1 pt = 1/72 in), whereas HTML `<canvas>` and Konva use a **top-left origin** `(0, 0)` with `+Y` pointing **downward** scaled by `zoom`.

Given a page with unrotated PDF MediaBox/CropBox size `(rawWidth, rawHeight)`, effective PDF rotation `rotationDeg ∈ {0, 90, 180, 270}`, and CSS/render zoom `zoom > 0`:

1. **Viewport Dimensions (unzoomed top-left points)**:
   - If `rotationDeg` is `90` or `270`: `viewWidth = rawHeight`, `viewHeight = rawWidth`.
   - Otherwise: `viewWidth = rawWidth`, `viewHeight = rawHeight`.
2. **Canvas Pixel / Stage Space ↔ Unzoomed Viewport Space**:
   - `viewX = canvasX / zoom`
   - `viewY = canvasY / zoom`
   - `canvasX = viewX * zoom`
   - `canvasY = viewY * zoom`
3. **Unzoomed Viewport Space `(vx, vy)` ↔ Raw PDF User Space `(px, py)`**:
   - For `rotationDeg = 0`:
     - `px = vx`
     - `py = rawHeight - vy`
   - For `rotationDeg = 90` (clockwise):
     - `px = vy`
     - `py = vx`
   - For `rotationDeg = 180`:
     - `px = rawWidth - vx`
     - `py = vy`
   - For `rotationDeg = 270`:
     - `px = rawWidth - vy`
     - `py = rawHeight - vx`
   *(Tested for exact round-trip invertibility across all 4 rotations and arbitrary zoom factors in `tests/core/coords.test.ts`.)*

4. **Rectangle Mapping (`canvasRectToPdfRect` / `pdfRectToCanvasRect`)**:
   - Map all 4 corners `(vx, vy)`, `(vx + vw, vy)`, `(vx, vy + vh)`, `(vx + vw, vy + vh)` through `viewportPointToPdfPoint` and take `[minX, minY, maxX - minX, maxY - minY]` in PDF space! This handles any rotation (`0/90/180/270`) uniformly without special-case width/height bugs.

---

## 4. 60fps Virtualization Strategy (50+ Pages)

- Pre-compute lightweight page dimensions (`widthPts`, `heightPts`, `rotation`) once on PDF load without rendering all pages.
- Render page containers at their exact scaled dimensions (`widthPts * zoom`, `heightPts * zoom`) inside the scroll viewport so scrollbar height and page jump positions never shift.
- An `IntersectionObserver` tracks which pages are currently visible (plus ±1 page overscan).
- Only mounted visible pages hold an active `<canvas>` bitmap and `<Stage>` Konva layer; off-screen pages render lightweight placeholder shells and release their GPU canvas memory (`canvas.width = 0; canvas.height = 0`).
- A small LRU bitmap cache or immediate re-render on scroll entry keeps memory bounded well under browser limits even on 50–100 page documents.

---

## 5. Redaction, Overlay Editing & Forms

- **Overlay Editing**: `page.getTextContent()` returns text items with PDF transform matrices. We project each span's bounding box to viewport space, sample the background color from the rendered `<canvas>` around the span edge (fallback `#ffffff`), and when clicked, create a `TextBoxObject` with `backgroundColor` covering the original text and pre-filled with the detected text. The UI explicitly labels this **"Overlay Editing"**.
- **Permanent Redaction**: On export, any page containing `kind === 'redact'` boxes is rasterized at high resolution (`2x`, ~144–216 DPI) via `pdfjs-dist` with solid black redaction rectangles painted directly onto the raster canvas, then embedded as an image-backed replacement page before burning remaining non-redaction vector overlays (text/shapes/images). This permanently destroys underlying text/vector operators in redacted regions.
- **AcroForm Filling**: `pdf-lib` inspects `doc.getForm().getFields()` and widget rectangles (`getWidgets()`), exposing interactive overlay inputs over the page canvas; on export, values are written back to the AcroForm fields, with an optional **"Flatten forms"** toggle calling `form.flatten()`.
