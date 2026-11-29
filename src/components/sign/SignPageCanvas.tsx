import { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import Konva from 'konva';
import {
  Group as KonvaGroup,
  Image as KonvaImage,
  Layer as KonvaLayer,
  Rect as KonvaRect,
  Stage as KonvaStage,
  Text as KonvaText,
  Transformer as KonvaTransformer,
} from 'react-konva';
import { getEffectiveViewportSize } from '../../core';
import type { PdfPageGeometry, PlacedSignField } from '../../core';

interface SignPageCanvasProps {
  pdfJsDoc: PDFDocumentProxy | null;
  pageGeometry: PdfPageGeometry;
  zoom: number;
  fields: PlacedSignField[];
  selectedFieldId: string | null;
  onSelectField: (id: string | null) => void;
  onUpdateField: (id: string, patch: Partial<PlacedSignField>) => void;
  onClickPlaceholder: (field: PlacedSignField) => void;
}

function SignFieldImage({
  field,
  onSelect,
  onRegisterNode,
  onDragEnd,
  onTransformEnd,
}: {
  field: PlacedSignField;
  onSelect: () => void;
  onRegisterNode: (node: Konva.Node | null) => void;
  onDragEnd: (x: number, y: number) => void;
  onTransformEnd: (node: Konva.Node) => void;
}) {
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!field.imageBytes) return;
    const blob = new Blob([new Uint8Array(field.imageBytes)], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const img = new window.Image();
    img.onload = () => setImgEl(img);
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [field.imageBytes]);

  return (
    <KonvaImage
      ref={onRegisterNode}
      image={imgEl ?? undefined}
      x={field.x}
      y={field.y}
      width={field.width}
      height={field.height}
      rotation={field.rotation}
      draggable
      onClick={(e) => {
        e.cancelBubble = true;
        onSelect();
      }}
      onTap={(e) => {
        e.cancelBubble = true;
        onSelect();
      }}
      onDragEnd={(e) => onDragEnd(e.target.x(), e.target.y())}
      onTransformEnd={(e) => onTransformEnd(e.target)}
    />
  );
}

export function SignPageCanvas({
  pdfJsDoc,
  pageGeometry,
  zoom,
  fields,
  selectedFieldId,
  onSelectField,
  onUpdateField,
  onClickPlaceholder,
}: SignPageCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const nodeRefs = useRef<Map<string, Konva.Node>>(new Map());
  const renderTaskRef = useRef<RenderTask | null>(null);

  const viewportSize = useMemo(() => getEffectiveViewportSize(pageGeometry), [pageGeometry]);
  const stageWidth = Math.round(viewportSize.width * zoom);
  const stageHeight = Math.round(viewportSize.height * zoom);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!pdfJsDoc || !canvas) return;
    let cancelled = false;

    const renderPage = async () => {
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // ignore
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
      } catch {
        // ignore cancellation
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
  }, [pdfJsDoc, pageGeometry.pageNumber, zoom]);

  useEffect(() => {
    const tr = transformerRef.current;
    if (!tr) return;
    if (!selectedFieldId) {
      tr.nodes([]);
      return;
    }
    const node = nodeRefs.current.get(selectedFieldId);
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [selectedFieldId, fields, zoom]);

  const registerNode = (id: string) => (node: Konva.Node | null) => {
    if (node) nodeRefs.current.set(id, node);
    else nodeRefs.current.delete(id);
  };

  const commitTransform = (field: PlacedSignField, node: Konva.Node) => {
    const sx = node.scaleX();
    const sy = node.scaleY();
    node.scaleX(1);
    node.scaleY(1);
    onUpdateField(field.id, {
      x: node.x(),
      y: node.y(),
      width: Math.max(18, field.width * sx),
      height: Math.max(18, field.height * sy),
      rotation: node.rotation(),
    });
  };

  return (
    <div
      className="relative mx-auto rounded-lg shadow-md border border-slate-200 dark:border-slate-800 bg-white overflow-hidden"
      style={{ width: stageWidth, height: stageHeight }}
    >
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
          onMouseDown={(e) => {
            if (e.target === e.target.getStage()) onSelectField(null);
          }}
          onTouchStart={(e) => {
            if (e.target === e.target.getStage()) onSelectField(null);
          }}
        >
          <KonvaLayer>
            {fields.map((field) => {
              if (field.signerRole === 'signer2' && !field.completed) {
                return (
                  <KonvaGroup
                    key={field.id}
                    ref={registerNode(field.id)}
                    x={field.x}
                    y={field.y}
                    width={field.width}
                    height={field.height}
                    rotation={field.rotation}
                    draggable
                    onClick={(e) => {
                      e.cancelBubble = true;
                      onSelectField(field.id);
                    }}
                    onDblClick={(e) => {
                      e.cancelBubble = true;
                      onClickPlaceholder(field);
                    }}
                    onTap={(e) => {
                      e.cancelBubble = true;
                      onSelectField(field.id);
                    }}
                    onDragEnd={(e) =>
                      onUpdateField(field.id, { x: e.target.x(), y: e.target.y() })
                    }
                    onTransformEnd={(e) => commitTransform(field, e.target)}
                  >
                    <KonvaRect
                      width={field.width}
                      height={field.height}
                      fill="rgba(219, 234, 254, 0.72)"
                      stroke="#2563eb"
                      strokeWidth={1.5}
                      dash={[5, 3]}
                      cornerRadius={4}
                    />
                    <KonvaText
                      width={field.width}
                      height={field.height}
                      text={`${field.label}\n(Double-click to fill)`}
                      fontSize={10}
                      fontStyle="bold"
                      fill="#1d4ed8"
                      align="center"
                      verticalAlign="middle"
                      padding={4}
                    />
                  </KonvaGroup>
                );
              }

              if ((field.kind === 'signature' || field.kind === 'initials') && field.imageBytes) {
                return (
                  <SignFieldImage
                    key={field.id}
                    field={field}
                    onSelect={() => onSelectField(field.id)}
                    onRegisterNode={registerNode(field.id)}
                    onDragEnd={(x, y) => onUpdateField(field.id, { x, y })}
                    onTransformEnd={(node) => commitTransform(field, node)}
                  />
                );
              }

              if (field.kind === 'checkbox') {
                return (
                  <KonvaGroup
                    key={field.id}
                    ref={registerNode(field.id)}
                    x={field.x}
                    y={field.y}
                    width={field.width}
                    height={field.height}
                    rotation={field.rotation}
                    draggable
                    onClick={(e) => {
                      e.cancelBubble = true;
                      onSelectField(field.id);
                    }}
                    onDblClick={(e) => {
                      e.cancelBubble = true;
                      onUpdateField(field.id, { checked: !field.checked });
                    }}
                    onTap={(e) => {
                      e.cancelBubble = true;
                      onSelectField(field.id);
                    }}
                    onDragEnd={(e) =>
                      onUpdateField(field.id, { x: e.target.x(), y: e.target.y() })
                    }
                    onTransformEnd={(e) => commitTransform(field, e.target)}
                  >
                    <KonvaRect
                      width={field.width}
                      height={field.height}
                      fill="rgba(255,255,255,0.85)"
                      stroke="#0f172a"
                      strokeWidth={1.5}
                    />
                    {field.checked && (
                      <KonvaText
                        width={field.width}
                        height={field.height}
                        text="✓"
                        fontSize={Math.max(12, field.height * 0.78)}
                        fontStyle="bold"
                        fill="#15803d"
                        align="center"
                        verticalAlign="middle"
                      />
                    )}
                  </KonvaGroup>
                );
              }

              return (
                <KonvaGroup
                  key={field.id}
                  ref={registerNode(field.id)}
                  x={field.x}
                  y={field.y}
                  width={field.width}
                  height={field.height}
                  rotation={field.rotation}
                  draggable
                  onClick={(e) => {
                    e.cancelBubble = true;
                    onSelectField(field.id);
                  }}
                  onTap={(e) => {
                    e.cancelBubble = true;
                    onSelectField(field.id);
                  }}
                  onDragEnd={(e) =>
                    onUpdateField(field.id, { x: e.target.x(), y: e.target.y() })
                  }
                  onTransformEnd={(e) => commitTransform(field, e.target)}
                >
                  <KonvaRect
                    width={field.width}
                    height={field.height}
                    fill="rgba(255, 255, 255, 0.75)"
                    stroke="#94a3b8"
                    strokeWidth={1}
                    dash={[3, 2]}
                  />
                  <KonvaText
                    width={field.width}
                    height={field.height}
                    text={field.textValue || field.label}
                    fontSize={Math.max(10, Math.min(18, field.height * 0.55))}
                    fill="#0f172a"
                    verticalAlign="middle"
                    padding={4}
                  />
                </KonvaGroup>
              );
            })}

            <KonvaTransformer ref={transformerRef} rotateEnabled />
          </KonvaLayer>
        </KonvaStage>
      </div>
    </div>
  );
}
