export interface PdfLayoutOptions {
  title?: string;
  notoFontBytes?: Uint8Array;
}

export async function renderPlainLinesToPdf(
  lines: string[],
  options?: PdfLayoutOptions,
): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setProducer('PDF Toolkit');
  doc.setCreator('PDF Toolkit');
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
  if (options?.title) doc.setTitle(options.title);

  let font;
  if (options?.notoFontBytes && options.notoFontBytes.byteLength > 0) {
    const fontkit = (await import('@pdf-lib/fontkit')).default;
    doc.registerFontkit(fontkit);
    font = await doc.embedFont(options.notoFontBytes, { subset: true });
  } else {
    font = await doc.embedFont(StandardFonts.Helvetica);
  }

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 48;
  const fontSize = 11;
  const lineHeight = 15.5;
  const maxWidth = pageWidth - margin * 2;

  const wrapped: string[] = [];
  for (const rawLine of lines) {
    const text = rawLine.replace(/\t/g, '  ');
    if (!text.trim()) {
      wrapped.push('');
      continue;
    }
    const words = text.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      let width = 0;
      try {
        width = font.widthOfTextAtSize(candidate, fontSize);
      } catch {
        width = candidate.length * fontSize * 0.55;
      }
      if (width <= maxWidth || !current) {
        current = candidate;
      } else {
        wrapped.push(current);
        current = word;
      }
    }
    if (current) wrapped.push(current);
  }

  if (wrapped.length === 0) wrapped.push('');

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  for (const line of wrapped) {
    if (y < margin + lineHeight) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
    if (line) {
      try {
        page.drawText(line, { x: margin, y, size: fontSize, font, color: rgb(0.08, 0.1, 0.14) });
      } catch {
        page.drawText(line.replace(/[^\x20-\x7E]/g, '?'), {
          x: margin,
          y,
          size: fontSize,
          font,
          color: rgb(0.08, 0.1, 0.14),
        });
      }
    }
    y -= lineHeight;
  }

  return doc.save({ useObjectStreams: true });
}

export async function renderTableRowsToPdf(
  rows: string[][],
  options?: PdfLayoutOptions,
): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setProducer('PDF Toolkit');
  doc.setCreator('PDF Toolkit');
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));

  let font;
  if (options?.notoFontBytes && options.notoFontBytes.byteLength > 0) {
    const fontkit = (await import('@pdf-lib/fontkit')).default;
    doc.registerFontkit(fontkit);
    font = await doc.embedFont(options.notoFontBytes, { subset: true });
  } else {
    font = await doc.embedFont(StandardFonts.Helvetica);
  }

  const pageWidth = 841.89; // A4 landscape for wider spreadsheets
  const pageHeight = 595.28;
  const margin = 36;
  const rowHeight = 20;
  const fontSize = 9;
  const colCount = Math.max(1, ...rows.map((r) => r.length));
  const colWidth = (pageWidth - margin * 2) / colCount;

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin - rowHeight;

  for (let rIdx = 0; rIdx < rows.length; rIdx += 1) {
    if (y < margin) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin - rowHeight;
    }
    const row = rows[rIdx];
    for (let cIdx = 0; cIdx < colCount; cIdx += 1) {
      const x = margin + cIdx * colWidth;
      page.drawRectangle({
        x,
        y,
        width: colWidth,
        height: rowHeight,
        borderColor: rgb(0.8, 0.84, 0.88),
        borderWidth: 0.5,
        color: rIdx === 0 ? rgb(0.94, 0.96, 0.99) : undefined,
      });

      const cellText = String(row[cIdx] ?? '').slice(0, 28);
      if (cellText) {
        try {
          page.drawText(cellText, {
            x: x + 4,
            y: y + 6,
            size: fontSize,
            font,
            color: rgb(0.1, 0.12, 0.16),
          });
        } catch {
          page.drawText(cellText.replace(/[^\x20-\x7E]/g, '?'), {
            x: x + 4,
            y: y + 6,
            size: fontSize,
            font,
            color: rgb(0.1, 0.12, 0.16),
          });
        }
      }
    }
    y -= rowHeight;
  }

  return doc.save({ useObjectStreams: true });
}
