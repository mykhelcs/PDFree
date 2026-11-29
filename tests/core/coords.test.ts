import { describe, expect, it } from 'vitest';
import {
  canvasPointToPdfPoint,
  canvasRectToPdfRect,
  getEffectiveViewportSize,
  pdfPointToCanvasPoint,
  pdfRectToCanvasRect,
  viewportPointToPdfPoint,
} from '../../src/core/coords';
import type { PdfPageGeometry } from '../../src/core/editorTypes';

describe('coordinate transforms (Canvas <-> PDF space)', () => {
  const basePage: PdfPageGeometry = {
    pageNumber: 1,
    rawWidth: 600,
    rawHeight: 800,
    rotation: 0,
  };

  it('computes viewport dimensions for rotated and unrotated pages', () => {
    expect(getEffectiveViewportSize({ ...basePage, rotation: 0 })).toEqual({ width: 600, height: 800 });
    expect(getEffectiveViewportSize({ ...basePage, rotation: 90 })).toEqual({ width: 800, height: 600 });
    expect(getEffectiveViewportSize({ ...basePage, rotation: 180 })).toEqual({ width: 600, height: 800 });
    expect(getEffectiveViewportSize({ ...basePage, rotation: 270 })).toEqual({ width: 800, height: 600 });
  });

  it('flips Y axis and applies zoom accurately at rotation 0', () => {
    const zoom = 1.5;
    const pdfPt = canvasPointToPdfPoint({ x: 150, y: 300 }, basePage, zoom);
    // viewport = (100, 200) -> pdf = (100, 800 - 200 = 600)
    expect(pdfPt).toEqual({ x: 100, y: 600 });

    const roundTrip = pdfPointToCanvasPoint(pdfPt, basePage, zoom);
    expect(roundTrip).toEqual({ x: 150, y: 300 });
  });

  it.each([0, 90, 180, 270] as const)(
    'round-trips arbitrary points cleanly at rotation %i and zoom 1.75',
    (rotation) => {
      const page: PdfPageGeometry = { ...basePage, rotation };
      const zoom = 1.75;
      const canvasPt = { x: 210, y: 385 };
      const pdfPt = canvasPointToPdfPoint(canvasPt, page, zoom);
      const back = pdfPointToCanvasPoint(pdfPt, page, zoom);
      expect(back.x).toBeCloseTo(canvasPt.x, 6);
      expect(back.y).toBeCloseTo(canvasPt.y, 6);
    },
  );

  it.each([0, 90, 180, 270] as const)(
    'round-trips rectangles cleanly at rotation %i and zoom 1.25',
    (rotation) => {
      const page: PdfPageGeometry = { ...basePage, rotation };
      const zoom = 1.25;
      const canvasRect = { x: 125, y: 250, width: 200, height: 100 };
      const pdfRect = canvasRectToPdfRect(canvasRect, page, zoom);
      const back = pdfRectToCanvasRect(pdfRect, page, zoom);

      expect(back.x).toBeCloseTo(canvasRect.x, 6);
      expect(back.y).toBeCloseTo(canvasRect.y, 6);
      expect(back.width).toBeCloseTo(canvasRect.width, 6);
      expect(back.height).toBeCloseTo(canvasRect.height, 6);
    },
  );

  it('maps 90-degree rotated top-left viewport origin to raw PDF (0, 0)', () => {
    const page90: PdfPageGeometry = { ...basePage, rotation: 90 };
    expect(viewportPointToPdfPoint({ x: 0, y: 0 }, page90)).toEqual({ x: 0, y: 0 });
    expect(viewportPointToPdfPoint({ x: 800, y: 0 }, page90)).toEqual({ x: 0, y: 800 });
  });
});
