import { create } from 'zustand';
import type {
  AcroFormFieldDescriptor,
  EditorFontFamily,
  EditorObject,
  EditorTool,
  PdfPageGeometry,
  TextAlignment,
} from '../core';

export interface EditorSnapshot {
  objects: EditorObject[];
  formValues: Record<string, string | boolean>;
}

export interface EditorStyleState {
  fontFamily: EditorFontFamily;
  fontSize: number;
  color: string;
  fillColor: string;
  bold: boolean;
  italic: boolean;
  align: TextAlignment;
  strokeWidth: number;
  opacity: number;
}

interface EditorState {
  fileName: string;
  pdfBytes: Uint8Array | null;
  pages: PdfPageGeometry[];
  activePageNumber: number;
  zoom: number;
  activeTool: EditorTool;
  style: EditorStyleState;
  objects: EditorObject[];
  formFields: AcroFormFieldDescriptor[];
  formValues: Record<string, string | boolean>;
  flattenForm: boolean;
  selectedIds: string[];
  clipboard: EditorObject[];
  past: EditorSnapshot[];
  future: EditorSnapshot[];

  loadDocument: (payload: {
    fileName: string;
    pdfBytes: Uint8Array;
    pages: PdfPageGeometry[];
    formFields: AcroFormFieldDescriptor[];
    objects?: EditorObject[];
    formValues?: Record<string, string | boolean>;
    flattenForm?: boolean;
    zoom?: number;
  }) => void;
  resetDocument: () => void;
  setZoom: (zoom: number) => void;
  setActivePage: (pageNumber: number) => void;
  setTool: (tool: EditorTool) => void;
  setStyle: (patch: Partial<EditorStyleState>) => void;
  addObject: (obj: EditorObject, select?: boolean) => void;
  updateObjects: (
    updates: Array<{ id: string; patch: Partial<EditorObject> }>,
    recordHistory?: boolean,
  ) => void;
  deleteSelected: () => void;
  selectIds: (ids: string[]) => void;
  toggleSelectId: (id: string) => void;
  copySelected: () => void;
  pasteClipboard: (targetPageNumber?: number) => void;
  setFormValue: (fieldName: string, value: string | boolean) => void;
  setFlattenForm: (flatten: boolean) => void;
  undo: () => void;
  redo: () => void;
}

const MAX_HISTORY = 50;

const DEFAULT_STYLE: EditorStyleState = {
  fontFamily: 'NotoSans',
  fontSize: 16,
  color: '#111827',
  fillColor: '#fef08a',
  bold: false,
  italic: false,
  align: 'left',
  strokeWidth: 2,
  opacity: 1,
};

function takeSnapshot(state: Pick<EditorState, 'objects' | 'formValues'>): EditorSnapshot {
  return {
    objects: state.objects,
    formValues: { ...state.formValues },
  };
}

function pushHistory(
  past: EditorSnapshot[],
  snapshot: EditorSnapshot,
): EditorSnapshot[] {
  const next = [...past, snapshot];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  fileName: '',
  pdfBytes: null,
  pages: [],
  activePageNumber: 1,
  zoom: 1,
  activeTool: 'select',
  style: DEFAULT_STYLE,
  objects: [],
  formFields: [],
  formValues: {},
  flattenForm: false,
  selectedIds: [],
  clipboard: [],
  past: [],
  future: [],

  loadDocument: ({
    fileName,
    pdfBytes,
    pages,
    formFields,
    objects = [],
    formValues,
    flattenForm = false,
    zoom = 1,
  }) => {
    const initialFormValues: Record<string, string | boolean> = {};
    for (const field of formFields) {
      initialFormValues[field.name] = field.value;
    }
    set({
      fileName,
      pdfBytes,
      pages,
      activePageNumber: 1,
      zoom,
      activeTool: 'select',
      objects,
      formFields,
      formValues: formValues ?? initialFormValues,
      flattenForm,
      selectedIds: [],
      clipboard: [],
      past: [],
      future: [],
    });
  },

  resetDocument: () =>
    set({
      fileName: '',
      pdfBytes: null,
      pages: [],
      activePageNumber: 1,
      zoom: 1,
      activeTool: 'select',
      objects: [],
      formFields: [],
      formValues: {},
      flattenForm: false,
      selectedIds: [],
      clipboard: [],
      past: [],
      future: [],
    }),

  setZoom: (zoom) => set({ zoom: Math.max(0.4, Math.min(2.5, Number(zoom.toFixed(2)))) }),

  setActivePage: (pageNumber) => set({ activePageNumber: pageNumber }),

  setTool: (activeTool) => set({ activeTool }),

  setStyle: (patch) => set((state) => ({ style: { ...state.style, ...patch } })),

  addObject: (obj, select = true) =>
    set((state) => ({
      past: pushHistory(state.past, takeSnapshot(state)),
      future: [],
      objects: [...state.objects, obj],
      selectedIds: select ? [obj.id] : state.selectedIds,
    })),

  updateObjects: (updates, recordHistory = true) =>
    set((state) => {
      const updateMap = new Map(updates.map((u) => [u.id, u.patch]));
      const nextObjects = state.objects.map((obj) => {
        const patch = updateMap.get(obj.id);
        return patch ? ({ ...obj, ...patch } as EditorObject) : obj;
      });
      return {
        past: recordHistory ? pushHistory(state.past, takeSnapshot(state)) : state.past,
        future: recordHistory ? [] : state.future,
        objects: nextObjects,
      };
    }),

  deleteSelected: () =>
    set((state) => {
      if (state.selectedIds.length === 0) return state;
      const selected = new Set(state.selectedIds);
      return {
        past: pushHistory(state.past, takeSnapshot(state)),
        future: [],
        objects: state.objects.filter((o) => !selected.has(o.id)),
        selectedIds: [],
      };
    }),

  selectIds: (ids) => set({ selectedIds: Array.from(new Set(ids)) }),

  toggleSelectId: (id) =>
    set((state) => {
      const exists = state.selectedIds.includes(id);
      return {
        selectedIds: exists
          ? state.selectedIds.filter((item) => item !== id)
          : [...state.selectedIds, id],
      };
    }),

  copySelected: () => {
    const state = get();
    if (state.selectedIds.length === 0) return;
    const selected = new Set(state.selectedIds);
    const copied = state.objects.filter((o) => selected.has(o.id));
    set({ clipboard: copied });
  },

  pasteClipboard: (targetPageNumber) =>
    set((state) => {
      if (state.clipboard.length === 0) return state;
      const pageNum = targetPageNumber ?? state.activePageNumber;
      const pasted: EditorObject[] = state.clipboard.map((obj) => {
        const nextId = `obj-${crypto.randomUUID()}`;
        if (obj.kind === 'path') {
          return {
            ...obj,
            id: nextId,
            pageNumber: pageNum,
            points: obj.points.map((v) => v + 16),
          };
        }
        return {
          ...obj,
          id: nextId,
          pageNumber: pageNum,
          x: obj.x + 16,
          y: obj.y + 16,
        };
      });
      return {
        past: pushHistory(state.past, takeSnapshot(state)),
        future: [],
        objects: [...state.objects, ...pasted],
        selectedIds: pasted.map((p) => p.id),
      };
    }),

  setFormValue: (fieldName, value) =>
    set((state) => ({
      past: pushHistory(state.past, takeSnapshot(state)),
      future: [],
      formValues: { ...state.formValues, [fieldName]: value },
    })),

  setFlattenForm: (flattenForm) => set({ flattenForm }),

  undo: () =>
    set((state) => {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        future: [takeSnapshot(state), ...state.future].slice(0, MAX_HISTORY),
        objects: previous.objects,
        formValues: previous.formValues,
        selectedIds: [],
      };
    }),

  redo: () =>
    set((state) => {
      if (state.future.length === 0) return state;
      const [next, ...rest] = state.future;
      return {
        past: pushHistory(state.past, takeSnapshot(state)),
        future: rest,
        objects: next.objects,
        formValues: next.formValues,
        selectedIds: [],
      };
    }),
}));
