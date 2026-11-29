import { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import Konva from 'konva';
import {
  Arrow as KonvaArrow,
  Ellipse as KonvaEllipse,
  Group as KonvaGroup,
  Image as KonvaImage,
  Layer as KonvaLayer,
  Line as KonvaLine,
  Rect as KonvaRect,
  Stage as KonvaStage,
  Text as KonvaText,
  Transformer as KonvaTransformer,
} from 'react-konva';
import { getEffectiveViewportSize } from '../../core';
import type {
  AcroFormFieldDescriptor,
  EditorFontFamily,
  EditorObject,
  FreehandPathObject,
  ImageOverlayObject,
  PdfPageGeometry,
  RedactionObject,
  ShapeObject,
  TextBoxObject,
} from '../../core';
import {
  extractPageTextSpans,
  sampleCanvasBackgroundHex,
} from '../../services/editorPdfService';
import type { DetectedTextSpan } from '../../services/editorPdfService';
import { useEditorStore } from '../../stores/useEditorStore';

interface EditorPageCanvasProps {
  pdfJsDoc: PDFDocumentProxy | null;
  pageGeometry: PdfPageGeometry;
  isVisible: boolean;
  pageFormFields: AcroFormFieldDescriptor[];
  registerPageRef: (pageNumber: number, el: HTMLDivElement | null) => void;
}

interface DraftBox {
  startX: number;
  startY: number;
  currX: number;
  currY: number;
}

function mapFontFamilyToCss(family: EditorFontFamily): string {
  switch (family) {
    case 'NotoSans':
      return '"Noto Sans", sans-serif';
    case 'TimesRoman':
      return '"Times New Roman", Times, serif';
    case 'Courier':
      return '"Courier New", Courier, monospace';
    case 'Helvetica':
    default:
      return 'Helvetica, Arial, sans-serif';
  }
}

function KonvaDecodedImage({
  obj,
  isSelectTool,
  onSelect,
  onRegisterNode,
  onDragEnd,
  onTransformEnd,
}: {
  obj: ImageOverlayObject;
  isSelectTool: boolean;
  onSelect: (shiftKey: boolean) => void;
  onRegisterNode: (node: Konva.Node | null) => void;
  onDragEnd: (x: number, y: number) => void;
  onTransformEnd: (node: Konva.Node) => void;
}) {
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    const blob = new Blob([new Uint8Array(obj.imageBytes)], { type: obj.mimeType });
    const url = URL.createObjectURL(blob);
    const img = new window.Image();
    img.onload = () => setImgEl(img);
    img.src = url;
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [obj.imageBytes, obj.mimeType]);

  return (
    <KonvaImage
      ref={onRegisterNode}
      id={obj.id}
      image={imgEl ?? undefined}
      x={obj.x}
      y={obj.y}
      width={obj.width}
      height={obj.height}
      rotation={obj.rotation}
      opacity={obj.opacity}
      draggable={isSelectTool}
      onClick={(e) => {
        e.cancelBubble = true;
        onSelect(e.evt.shiftKey);
      }}
      onTap={(e) => {
        e.cancelBubble = true;
        onSelect(false);
      }}
      onDragEnd={(e) => onDragEnd(e.target.x(), e.target.y())}
      onTransformEnd={(e) => onTransformEnd(e.target)}
    />
  );
}

export function EditorPageCanvas({
  pdfJsDoc,
  pageGeometry,
  isVisible,
  pageFormFields,
  registerPageRef,
}: EditorPageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const nodeRefs = useRef<Map<string, Konva.Node>>(new Map());
  const renderTaskRef = useRef<RenderTask | null>(null);

  const {
    zoom,
    activeTool,
    style,
    objects,
    selectedIds,
    formValues,
    setFormValue,
    addObject,
    updateObjects,
    selectIds,
    toggleSelectId,
    setTool,
    setActivePage,
  } = useEditorStore();

  const [detectedSpans, setDetectedSpans] = useState<DetectedTextSpan[]>([]);
  const [draftBox, setDraftBox] = useState<DraftBox | null>(null);
  const [draftPoints, setDraftPoints] = useState<number[] | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);

  const viewportSize = useMemo(() => getEffectiveViewportSize(pageGeometry), [pageGeometry]);
  const stageWidth = Math.round(viewportSize.width * zoom);
  const stageHeight = Math.round(viewportSize.height * zoom);

  const pageObjects = useMemo(
    () => objects.filter((o) => o.pageNumber === pageGeometry.pageNumber),
    [objects, pageGeometry.pageNumber],
  );

  // Render PDF page bitmap only when visible
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!isVisible || !pdfJsDoc || !canvas) {
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      return;
    }

    let cancelled = false;
    const renderPage = async () => {
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // ignore cancel error
      }

      const page = await pdfJsDoc.getPage(pageGeometry.pageNumber);
      if (cancelled) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: zoom * dpr });
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));

      const task = page.render({ canvas, viewport });
      renderTaskRef.current = task;

      try {
        await task.promise;
      } catch (err) {
        if ((err as { name?: string })?.name !== 'RenderingCancelledException') {
          // ignore cancellation; surface real failures silently or via console
        }
      } finally {
        page.cleanup();
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // ignore
      }
    };
  }, [isVisible, pdfJsDoc, pageGeometry.pageNumber, zoom]);

  // Extract text spans lazily only when Overlay Edit Text tool is active & page is visible
  useEffect(() => {
    if (!isVisible || !pdfJsDoc || activeTool !== 'editText') {
      return;
    }
    let cancelled = false;
    void extractPageTextSpans(pdfJsDoc, pageGeometry.pageNumber).then((spans) => {
      if (!cancelled) {
        setDetectedSpans(spans);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isVisible, pdfJsDoc, activeTool, pageGeometry.pageNumber]);

  // Sync Konva Transformer to selected nodes on this page
  useEffect(() => {
    const tr = transformerRef.current;
    if (!tr) return;
    if (activeTool !== 'select') {
      tr.nodes([]);
      return;
    }
    const pageSelectedNodes: Konva.Node[] = [];
    for (const obj of pageObjects) {
      if (selectedIds.includes(obj.id) && obj.kind !== 'path') {
        const node = nodeRefs.current.get(obj.id);
        if (node) pageSelectedNodes.push(node);
      }
    }
    tr.nodes(pageSelectedNodes);
    tr.getLayer()?.batchDraw();
  }, [selectedIds, pageObjects, activeTool, zoom]);

  const registerNode = (id: string) => (node: Konva.Node | null) => {
    if (node) {
      nodeRefs.current.set(id, node);
    } else {
      nodeRefs.current.delete(id);
    }
  };

  const handleSelectNode = (id: string, shiftKey: boolean) => {
    setActivePage(pageGeometry.pageNumber);
    if (shiftKey) {
      toggleSelectId(id);
    } else {
      selectIds([id]);
    }
  };

  const handleTransformCommit = (obj: EditorObject, node: Konva.Node) => {
    const sx = node.scaleX();
    const sy = node.scaleY();
    node.scaleX(1);
    node.scaleY(1);

    if (obj.kind === 'text') {
      updateObjects([
        {
          id: obj.id,
          patch: {
            x: node.x(),
            y: node.y(),
            width: Math.max(24, obj.width * sx),
            height: Math.max(18, obj.height * sy),
            rotation: node.rotation(),
          },
        },
      ]);
      return;
    }

    if (obj.kind === 'shape' || obj.kind === 'image' || obj.kind === 'redact') {
      updateObjects([
        {
          id: obj.id,
          patch: {
            x: node.x(),
            y: node.y(),
            width: Math.max(8, obj.width * sx),
            height: Math.max(8, obj.height * sy),
            rotation: node.rotation(),
          },
        },
      ]);
    }
  };

  const handleStagePointerDown = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    setActivePage(pageGeometry.pageNumber);
    const stage = e.target.getStage();
    if (!stage) return;

    const pointer = stage.getPointerPosition();
    if (!pointer) return;
    const vx = pointer.x / zoom;
    const vy = pointer.y / zoom;

    if (activeTool === 'select') {
      if (e.target === stage) {
        selectIds([]);
        setEditingTextId(null);
      }
      return;
    }

    if (activeTool === 'editText') {
      return;
    }

    if (activeTool === 'text') {
      const id = `text-${crypto.randomUUID()}`;
      const newText: TextBoxObject = {
        id,
        kind: 'text',
        pageNumber: pageGeometry.pageNumber,
        x: vx,
        y: vy,
        width: 180,
        height: Math.max(28, style.fontSize * 1.6),
        text: 'Type text here',
        fontFamily: style.fontFamily,
        fontSize: style.fontSize,
        color: style.color,
        bold: style.bold,
        italic: style.italic,
        align: style.align,
        rotation: 0,
        opacity: style.opacity,
      };
      addObject(newText, true);
      setTool('select');
      setEditingTextId(id);
      return;
    }

    if (activeTool === 'draw') {
      setDraftPoints([vx, vy]);
      return;
    }

    // Shape / highlight / underline / strikethrough / redact box drag
    setDraftBox({ startX: vx, startY: vy, currX: vx, currY: vy });
  };

  const handleStagePointerMove = (e: Konva.KonvaEventObject<MouseEvent | TouchEvent>) => {
    const stage = e.target.getStage();
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;
    const vx = pointer.x / zoom;
    const vy = pointer.y / zoom;

    if (draftPoints) {
      setDraftPoints((prev) => (prev ? [...prev, vx, vy] : null));
      return;
    }

    if (draftBox) {
      setDraftBox((prev) => (prev ? { ...prev, currX: vx, currY: vy } : null));
    }
  };

  const handleStagePointerUp = () => {
    if (draftPoints) {
      if (draftPoints.length >= 4) {
        const pathObj: FreehandPathObject = {
          id: `path-${crypto.randomUUID()}`,
          kind: 'path',
          pageNumber: pageGeometry.pageNumber,
          points: draftPoints,
          stroke: style.color,
          strokeWidth: style.strokeWidth,
          rotation: 0,
          opacity: style.opacity,
        };
        addObject(pathObj, false);
      }
      setDraftPoints(null);
      return;
    }

    if (!draftBox) return;

    const minX = Math.min(draftBox.startX, draftBox.currX);
    const minY = Math.min(draftBox.startY, draftBox.currY);
    const width = Math.abs(draftBox.currX - draftBox.startX);
    const height = Math.abs(draftBox.currY - draftBox.startY);
    setDraftBox(null);

    if (width < 4 && height < 4) return;

    if (activeTool === 'redact') {
      const redactObj: RedactionObject = {
        id: `redact-${crypto.randomUUID()}`,
        kind: 'redact',
        pageNumber: pageGeometry.pageNumber,
        x: minX,
        y: minY,
        width: Math.max(12, width),
        height: Math.max(10, height),
        rotation: 0,
        opacity: 1,
      };
      addObject(redactObj, true);
      return;
    }

    if (activeTool === 'line' || activeTool === 'arrow') {
      const shapeObj: ShapeObject = {
        id: `shape-${crypto.randomUUID()}`,
        kind: 'shape',
        shapeType: activeTool,
        pageNumber: pageGeometry.pageNumber,
        x: minX,
        y: minY,
        width: Math.max(4, width),
        height: Math.max(4, height),
        points: [
          draftBox.startX - minX,
          draftBox.startY - minY,
          draftBox.currX - minX,
          draftBox.currY - minY,
        ],
        stroke: style.color,
        strokeWidth: style.strokeWidth,
        rotation: 0,
        opacity: style.opacity,
      };
      addObject(shapeObj, true);
      return;
    }

    if (
      activeTool === 'rect' ||
      activeTool === 'ellipse' ||
      activeTool === 'highlight' ||
      activeTool === 'underline' ||
      activeTool === 'strikethrough'
    ) {
      const shapeObj: ShapeObject = {
        id: `shape-${crypto.randomUUID()}`,
        kind: 'shape',
        shapeType: activeTool,
        pageNumber: pageGeometry.pageNumber,
        x: minX,
        y: minY,
        width: Math.max(10, width),
        height: Math.max(8, height),
        stroke: activeTool === 'highlight' ? '#facc15' : style.color,
        fill: activeTool === 'highlight' ? '#fef08a' : undefined,
        strokeWidth: style.strokeWidth,
        rotation: 0,
        opacity: activeTool === 'highlight' ? Math.min(style.opacity, 0.45) : style.opacity,
      };
      addObject(shapeObj, true);
    }
  };

  const handleOverlaySpanClick = (span: DetectedTextSpan) => {
    const bgHex = sampleCanvasBackgroundHex(canvasRef.current, span.rect, zoom);
    const id = `overlay-${crypto.randomUUID()}`;
    const replacement: TextBoxObject = {
      id,
      kind: 'text',
      pageNumber: pageGeometry.pageNumber,
      x: span.rect.x - 2,
      y: span.rect.y - 2,
      width: Math.max(40, span.rect.width + 16),
      height: Math.max(18, span.rect.height + 4),
      text: span.text,
      fontFamily: style.fontFamily,
      fontSize: Math.max(8, Math.round(span.fontSize)),
      color: style.color,
      bold: false,
      italic: false,
      align: 'left',
      rotation: 0,
      opacity: 1,
      backgroundColor: bgHex,
    };
    addObject(replacement, true);
    setTool('select');
    setEditingTextId(id);
  };

  const editingTextObj = editingTextId
    ? (pageObjects.find((o) => o.id === editingTextId && o.kind === 'text') as
        | TextBoxObject
        | undefined)
    : undefined;

  return (
    <div
      ref={(el) => registerPageRef(pageGeometry.pageNumber, el)}
      data-page-number={pageGeometry.pageNumber}
      className="relative mx-auto rounded-lg shadow-md border border-slate-200 dark:border-slate-800 bg-white overflow-hidden"
      style={{ width: stageWidth, height: stageHeight }}
    >
      {!isVisible ? (
        <div className="flex h-full w-full items-center justify-center bg-slate-100 dark:bg-slate-900 text-xs font-medium text-slate-400">
          Page {pageGeometry.pageNumber}
        </div>
      ) : (
        <>
          <canvas
            ref={canvasRef}
            style={{ width: stageWidth, height: stageHeight }}
            className="block select-none pointer-events-none"
          />

          <div className="absolute inset-0">
            <KonvaStage
              width={stageWidth}
              height={stageHeight}
              scaleX={zoom}
              scaleY={zoom}
              onMouseDown={handleStagePointerDown}
              onMouseMove={handleStagePointerMove}
              onMouseUp={handleStagePointerUp}
              onTouchStart={handleStagePointerDown}
              onTouchMove={handleStagePointerMove}
              onTouchEnd={handleStagePointerUp}
            >
              <KonvaLayer>
                {pageObjects.map((obj) => {
                  const isSelect = activeTool === 'select';

                  if (obj.kind === 'text') {
                    const fontStyle =
                      obj.bold && obj.italic
                        ? 'bold italic'
                        : obj.bold
                          ? 'bold'
                          : obj.italic
                            ? 'italic'
                            : 'normal';

                    return (
                      <KonvaGroup
                        key={obj.id}
                        ref={registerNode(obj.id)}
                        id={obj.id}
                        x={obj.x}
                        y={obj.y}
                        width={obj.width}
                        height={obj.height}
                        rotation={obj.rotation}
                        opacity={obj.opacity}
                        draggable={isSelect}
                        onClick={(e) => {
                          e.cancelBubble = true;
                          handleSelectNode(obj.id, e.evt.shiftKey);
                        }}
                        onDblClick={(e) => {
                          e.cancelBubble = true;
                          setEditingTextId(obj.id);
                        }}
                        onDragEnd={(e) =>
                          updateObjects([
                            { id: obj.id, patch: { x: e.target.x(), y: e.target.y() } },
                          ])
                        }
                        onTransformEnd={(e) => handleTransformCommit(obj, e.target)}
                      >
                        {obj.backgroundColor && (
                          <KonvaRect
                            width={obj.width}
                            height={obj.height}
                            fill={obj.backgroundColor}
                          />
                        )}
                        <KonvaText
                          width={obj.width}
                          height={obj.height}
                          text={obj.text}
                          fontFamily={mapFontFamilyToCss(obj.fontFamily)}
                          fontSize={obj.fontSize}
                          fontStyle={fontStyle}
                          fill={obj.color}
                          align={obj.align}
                          padding={2}
                          lineHeight={1.25}
                        />
                      </KonvaGroup>
                    );
                  }

                  if (obj.kind === 'shape') {
                    if (obj.shapeType === 'ellipse') {
                      return (
                        <KonvaEllipse
                          key={obj.id}
                          ref={registerNode(obj.id)}
                          id={obj.id}
                          x={obj.x + obj.width / 2}
                          y={obj.y + obj.height / 2}
                          radiusX={obj.width / 2}
                          radiusY={obj.height / 2}
                          stroke={obj.stroke}
                          strokeWidth={obj.strokeWidth}
                          fill={obj.fill}
                          opacity={obj.opacity}
                          rotation={obj.rotation}
                          draggable={isSelect}
                          onClick={(e) => {
                            e.cancelBubble = true;
                            handleSelectNode(obj.id, e.evt.shiftKey);
                          }}
                          onDragEnd={(e) =>
                            updateObjects([
                              {
                                id: obj.id,
                                patch: {
                                  x: e.target.x() - obj.width / 2,
                                  y: e.target.y() - obj.height / 2,
                                },
                              },
                            ])
                          }
                          onTransformEnd={(e) => {
                            const node = e.target;
                            const sx = node.scaleX();
                            const sy = node.scaleY();
                            node.scaleX(1);
                            node.scaleY(1);
                            const nextW = Math.max(8, obj.width * sx);
                            const nextH = Math.max(8, obj.height * sy);
                            updateObjects([
                              {
                                id: obj.id,
                                patch: {
                                  x: node.x() - nextW / 2,
                                  y: node.y() - nextH / 2,
                                  width: nextW,
                                  height: nextH,
                                  rotation: node.rotation(),
                                },
                              },
                            ]);
                          }}
                        />
                      );
                    }

                    if (obj.shapeType === 'line' || obj.shapeType === 'arrow') {
                      const pts = obj.points ?? [0, 0, obj.width, obj.height];
                      const Comp = obj.shapeType === 'arrow' ? KonvaArrow : KonvaLine;
                      return (
                        <Comp
                          key={obj.id}
                          ref={registerNode(obj.id)}
                          id={obj.id}
                          x={obj.x}
                          y={obj.y}
                          points={pts}
                          stroke={obj.stroke}
                          fill={obj.stroke}
                          strokeWidth={obj.strokeWidth}
                          hitStrokeWidth={12}
                          lineCap="round"
                          opacity={obj.opacity}
                          draggable={isSelect}
                          onClick={(e) => {
                            e.cancelBubble = true;
                            handleSelectNode(obj.id, e.evt.shiftKey);
                          }}
                          onDragEnd={(e) =>
                            updateObjects([
                              { id: obj.id, patch: { x: e.target.x(), y: e.target.y() } },
                            ])
                          }
                        />
                      );
                    }

                    if (obj.shapeType === 'underline' || obj.shapeType === 'strikethrough') {
                      const lineY = obj.shapeType === 'underline' ? obj.height : obj.height / 2;
                      return (
                        <KonvaLine
                          key={obj.id}
                          ref={registerNode(obj.id)}
                          id={obj.id}
                          x={obj.x}
                          y={obj.y}
                          points={[0, lineY, obj.width, lineY]}
                          stroke={obj.stroke}
                          strokeWidth={Math.max(2, obj.strokeWidth)}
                          hitStrokeWidth={12}
                          opacity={obj.opacity}
                          draggable={isSelect}
                          onClick={(e) => {
                            e.cancelBubble = true;
                            handleSelectNode(obj.id, e.evt.shiftKey);
                          }}
                          onDragEnd={(e) =>
                            updateObjects([
                              { id: obj.id, patch: { x: e.target.x(), y: e.target.y() } },
                            ])
                          }
                        />
                      );
                    }

                    return (
                      <KonvaRect
                        key={obj.id}
                        ref={registerNode(obj.id)}
                        id={obj.id}
                        x={obj.x}
                        y={obj.y}
                        width={obj.width}
                        height={obj.height}
                        stroke={obj.shapeType === 'highlight' ? undefined : obj.stroke}
                        strokeWidth={obj.shapeType === 'highlight' ? 0 : obj.strokeWidth}
                        fill={obj.fill}
                        opacity={obj.opacity}
                        rotation={obj.rotation}
                        draggable={isSelect}
                        onClick={(e) => {
                          e.cancelBubble = true;
                          handleSelectNode(obj.id, e.evt.shiftKey);
                        }}
                        onDragEnd={(e) =>
                          updateObjects([
                            { id: obj.id, patch: { x: e.target.x(), y: e.target.y() } },
                          ])
                        }
                        onTransformEnd={(e) => handleTransformCommit(obj, e.target)}
                      />
                    );
                  }

                  if (obj.kind === 'path') {
                    return (
                      <KonvaLine
                        key={obj.id}
                        points={obj.points}
                        stroke={obj.stroke}
                        strokeWidth={obj.strokeWidth}
                        hitStrokeWidth={12}
                        lineCap="round"
                        lineJoin="round"
                        opacity={obj.opacity}
                        onClick={(e) => {
                          e.cancelBubble = true;
                          handleSelectNode(obj.id, e.evt.shiftKey);
                        }}
                      />
                    );
                  }

                  if (obj.kind === 'image') {
                    return (
                      <KonvaDecodedImage
                        key={obj.id}
                        obj={obj}
                        isSelectTool={isSelect}
                        onSelect={(shift) => handleSelectNode(obj.id, shift)}
                        onRegisterNode={registerNode(obj.id)}
                        onDragEnd={(x, y) => updateObjects([{ id: obj.id, patch: { x, y } }])}
                        onTransformEnd={(node) => handleTransformCommit(obj, node)}
                      />
                    );
                  }

                  // Redact box preview
                  return (
                    <KonvaRect
                      key={obj.id}
                      ref={registerNode(obj.id)}
                      id={obj.id}
                      x={obj.x}
                      y={obj.y}
                      width={obj.width}
                      height={obj.height}
                      fill="#000000"
                      stroke="#dc2626"
                      strokeWidth={1.5}
                      dash={[4, 3]}
                      opacity={0.85}
                      rotation={obj.rotation}
                      draggable={isSelect}
                      onClick={(e) => {
                        e.cancelBubble = true;
                        handleSelectNode(obj.id, e.evt.shiftKey);
                      }}
                      onDragEnd={(e) =>
                        updateObjects([
                          { id: obj.id, patch: { x: e.target.x(), y: e.target.y() } },
                        ])
                      }
                      onTransformEnd={(e) => handleTransformCommit(obj, e.target)}
                    />
                  );
                })}

                {draftPoints && draftPoints.length >= 2 && (
                  <KonvaLine
                    points={draftPoints}
                    stroke={style.color}
                    strokeWidth={style.strokeWidth}
                    lineCap="round"
                    lineJoin="round"
                    opacity={style.opacity}
                  />
                )}

                {draftBox && (
                  <KonvaRect
                    x={Math.min(draftBox.startX, draftBox.currX)}
                    y={Math.min(draftBox.startY, draftBox.currY)}
                    width={Math.abs(draftBox.currX - draftBox.startX)}
                    height={Math.abs(draftBox.currY - draftBox.startY)}
                    stroke={activeTool === 'redact' ? '#dc2626' : style.color}
                    fill={
                      activeTool === 'redact'
                        ? 'rgba(0,0,0,0.65)'
                        : activeTool === 'highlight'
                          ? 'rgba(250,204,21,0.4)'
                          : undefined
                    }
                    strokeWidth={1.5}
                    dash={[4, 4]}
                  />
                )}

                <KonvaTransformer ref={transformerRef} rotateEnabled />
              </KonvaLayer>
            </KonvaStage>
          </div>

          {/* Overlay Edit Existing Text hit targets */}
          {activeTool === 'editText' && (
            <div className="absolute inset-0 pointer-events-none">
              {detectedSpans.map((span) => (
                <button
                  key={span.id}
                  type="button"
                  onClick={() => handleOverlaySpanClick(span)}
                  title={`Overlay edit: "${span.text}"`}
                  style={{
                    left: span.rect.x * zoom,
                    top: span.rect.y * zoom,
                    width: span.rect.width * zoom,
                    height: span.rect.height * zoom,
                  }}
                  className="pointer-events-auto absolute border border-dashed border-amber-500/80 bg-amber-300/15 hover:bg-amber-400/35 transition-colors cursor-text"
                />
              ))}
            </div>
          )}

          {/* Interactive AcroForm Fields Overlay */}
          {pageFormFields.length > 0 && (
            <div className="absolute inset-0 pointer-events-none">
              {pageFormFields.map((field) => {
                const val = formValues[field.name] ?? field.value;
                const boxStyle = {
                  left: field.rect.x * zoom,
                  top: field.rect.y * zoom,
                  width: Math.max(18, field.rect.width * zoom),
                  height: Math.max(18, field.rect.height * zoom),
                };

                if (field.type === 'checkbox') {
                  return (
                    <input
                      key={field.name}
                      id={`form-field-${field.name}`}
                      name={field.name}
                      type="checkbox"
                      aria-label={field.name}
                      checked={Boolean(val)}
                      onChange={(e) => setFormValue(field.name, e.target.checked)}
                      style={boxStyle}
                      className="pointer-events-auto absolute cursor-pointer accent-blue-600"
                    />
                  );
                }

                if (field.type === 'dropdown' || field.type === 'radio') {
                  return (
                    <select
                      key={field.name}
                      id={`form-field-${field.name}`}
                      name={field.name}
                      aria-label={field.name}
                      value={String(val ?? '')}
                      onChange={(e) => setFormValue(field.name, e.target.value)}
                      style={{ ...boxStyle, fontSize: Math.max(10, 12 * zoom) }}
                      className="pointer-events-auto absolute rounded border border-blue-400 bg-blue-50 px-1 text-slate-900"
                    >
                      <option value="">Select...</option>
                      {(field.options ?? []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  );
                }

                return (
                  <input
                    key={field.name}
                    id={`form-field-${field.name}`}
                    name={field.name}
                    type="text"
                    aria-label={field.name}
                    value={String(val ?? '')}
                    onChange={(e) => setFormValue(field.name, e.target.value)}
                    style={{ ...boxStyle, fontSize: Math.max(10, 12 * zoom) }}
                    className="pointer-events-auto absolute rounded border border-blue-400 bg-blue-50 px-1 text-slate-900"
                  />
                );
              })}
            </div>
          )}

          {/* Inline Textarea when editing a TextBoxObject */}
          {editingTextObj && (
            <textarea
              autoFocus
              value={editingTextObj.text}
              onChange={(e) =>
                updateObjects(
                  [{ id: editingTextObj.id, patch: { text: e.target.value } }],
                  false,
                )
              }
              onBlur={() => setEditingTextId(null)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setEditingTextId(null);
                }
              }}
              style={{
                left: editingTextObj.x * zoom,
                top: editingTextObj.y * zoom,
                width: Math.max(80, editingTextObj.width * zoom),
                minHeight: Math.max(28, editingTextObj.height * zoom),
                fontSize: editingTextObj.fontSize * zoom,
                fontFamily: mapFontFamilyToCss(editingTextObj.fontFamily),
                color: editingTextObj.color,
                backgroundColor: editingTextObj.backgroundColor ?? 'rgba(255,255,255,0.92)',
              }}
              className="absolute z-20 rounded border-2 border-blue-600 p-0.5 leading-tight outline-none resize"
            />
          )}
        </>
      )}
    </div>
  );
}
