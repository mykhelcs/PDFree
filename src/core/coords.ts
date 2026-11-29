import type { PdfPageGeometry, Point2D, Rect2D } from './editorTypes';
import type { RotationDegrees } from './types';

export function normalizeRotation(angle: number): RotationDegrees {
  const normalized = (((Math.round(angle / 90) * 90) % 360) + 360) % 360;
  if (normalized === 90 || normalized === 180 || normalized === 270) {
    return normalized;
  }
  return 0;
}

export function getEffectiveViewportSize(page: PdfPageGeometry): { width: number; height: number } {
  const rot = normalizeRotation(page.rotation);
  if (rot === 90 || rot === 270) {
    return { width: page.rawHeight, height: page.rawWidth };
  }
  return { width: page.rawWidth, height: page.rawHeight };
}

export function canvasPointToViewportPoint(point: Point2D, zoom: number): Point2D {
  const safeZoom = zoom > 0 ? zoom : 1;
  return {
    x: point.x / safeZoom,
    y: point.y / safeZoom,
  };
}

export function viewportPointToCanvasPoint(point: Point2D, zoom: number): Point2D {
  const safeZoom = zoom > 0 ? zoom : 1;
  return {
    x: point.x * safeZoom,
    y: point.y * safeZoom,
  };
}

export function viewportPointToPdfPoint(point: Point2D, page: PdfPageGeometry): Point2D {
  const rot = normalizeRotation(page.rotation);
  switch (rot) {
    case 0:
      return { x: point.x, y: page.rawHeight - point.y };
    case 90:
      return { x: point.y, y: point.x };
    case 180:
      return { x: page.rawWidth - point.x, y: point.y };
    case 270:
      return { x: page.rawWidth - point.y, y: page.rawHeight - point.x };
  }
}

export function pdfPointToViewportPoint(point: Point2D, page: PdfPageGeometry): Point2D {
  const rot = normalizeRotation(page.rotation);
  switch (rot) {
    case 0:
      return { x: point.x, y: page.rawHeight - point.y };
    case 90:
      return { x: point.y, y: point.x };
    case 180:
      return { x: page.rawWidth - point.x, y: point.y };
    case 270:
      return { x: page.rawHeight - point.y, y: page.rawWidth - point.x };
  }
}

export function canvasPointToPdfPoint(
  point: Point2D,
  page: PdfPageGeometry,
  zoom: number,
): Point2D {
  return viewportPointToPdfPoint(canvasPointToViewportPoint(point, zoom), page);
}

export function pdfPointToCanvasPoint(
  point: Point2D,
  page: PdfPageGeometry,
  zoom: number,
): Point2D {
  return viewportPointToCanvasPoint(pdfPointToViewportPoint(point, page), zoom);
}

function boundingRectOfPoints(points: Point2D[]): Rect2D {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function viewportRectToPdfRect(rect: Rect2D, page: PdfPageGeometry): Rect2D {
  const corners = [
    viewportPointToPdfPoint({ x: rect.x, y: rect.y }, page),
    viewportPointToPdfPoint({ x: rect.x + rect.width, y: rect.y }, page),
    viewportPointToPdfPoint({ x: rect.x, y: rect.y + rect.height }, page),
    viewportPointToPdfPoint({ x: rect.x + rect.width, y: rect.y + rect.height }, page),
  ];
  return boundingRectOfPoints(corners);
}

export function pdfRectToViewportRect(rect: Rect2D, page: PdfPageGeometry): Rect2D {
  const corners = [
    pdfPointToViewportPoint({ x: rect.x, y: rect.y }, page),
    pdfPointToViewportPoint({ x: rect.x + rect.width, y: rect.y }, page),
    pdfPointToViewportPoint({ x: rect.x, y: rect.y + rect.height }, page),
    pdfPointToViewportPoint({ x: rect.x + rect.width, y: rect.y + rect.height }, page),
  ];
  return boundingRectOfPoints(corners);
}

export function canvasRectToPdfRect(rect: Rect2D, page: PdfPageGeometry, zoom: number): Rect2D {
  const safeZoom = zoom > 0 ? zoom : 1;
  return viewportRectToPdfRect(
    {
      x: rect.x / safeZoom,
      y: rect.y / safeZoom,
      width: rect.width / safeZoom,
      height: rect.height / safeZoom,
    },
    page,
  );
}

export function pdfRectToCanvasRect(rect: Rect2D, page: PdfPageGeometry, zoom: number): Rect2D {
  const safeZoom = zoom > 0 ? zoom : 1;
  const vp = pdfRectToViewportRect(rect, page);
  return {
    x: vp.x * safeZoom,
    y: vp.y * safeZoom,
    width: vp.width * safeZoom,
    height: vp.height * safeZoom,
  };
}
