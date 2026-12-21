import QRCode from 'qrcode';

export type SettlementCardFieldKey =
  | 'name'
  | 'factory'
  | 'workerId'
  | 'role'
  | 'joinDate'
  | 'separationDate'
  | 'gender'
  | 'bloodGroup'
  | 'lifetimePresent'
  | 'lifetimeOtHours'
  | 'lifetimeNights'
  | 'lifetimeOtPay'
  | 'netSettlement'
  | 'breakdown';

export type HiddenSettlementFields = Partial<Record<SettlementCardFieldKey, boolean>>;

/**
 * Masks any field toggled hidden by the user with clean "---" placeholder
 * so label remains visible while sensitive value is concealed on screen & in exports.
 */
export function maskCardValue(value: string, isHidden?: boolean): string {
  if (isHidden) return '---';
  return value;
}

/**
 * Resolves the canonical BetonHisab web/PWA URL encoded inside the shareable card QR code.
 */
export function resolveSettlementShareAppUrl(origin?: string): string {
  const cleanOrigin = (origin ?? '').trim().replace(/\/+$/, '');
  if (!cleanOrigin) return 'https://betonhisab.app/?source=settlement-card';
  return `${cleanOrigin}/?source=settlement-card`;
}

/**
 * Builds a real ISO-18004 QR matrix SVG path synchronously using QRCode.create
 * so exported card renders razor-sharp vector QR modules without async image decoding delays.
 */
export function buildSettlementQrSvgData(url: string): {
  size: number;
  pathData: string;
  matrix: boolean[][];
} {
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const segments: string[] = [];
  const matrix: boolean[][] = [];

  for (let row = 0; row < size; row++) {
    const rowCells: boolean[] = [];
    for (let col = 0; col < size; col++) {
      const dark = Boolean(qr.modules.get(row, col));
      rowCells.push(dark);
      if (dark) {
        segments.push(`M${col} ${row}h1v1h-1z`);
      }
    }
    matrix.push(rowCells);
  }

  return {
    size,
    pathData: segments.join(''),
    matrix,
  };
}

/**
 * Generates a high-resolution scannable QR code data URL for the BetonHisab app link.
 */
export async function generateSettlementQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 512,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#090D0A',
      light: '#FFFFFF',
    },
  });
}

type CanvasIconKind =
  | 'shield'
  | 'barchart'
  | 'scale'
  | 'present'
  | 'leave'
  | 'ot'
  | 'night'
  | 'wallet'
  | 'award'
  | 'danger'
  | 'globe';

const EXPORT_FONT_FAMILY = '"Plus Jakarta Sans", "Hind Siliguri", Arial, sans-serif';

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawLucideVectorIcon(
  ctx: CanvasRenderingContext2D,
  kind: CanvasIconKind,
  x: number,
  y: number,
  size: number,
  strokeColor: string,
  strokeWidth = 2.2
): void {
  if (typeof Path2D === 'undefined') return;
  const scale = size / 24;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const strokePaths = (paths: string[]) => {
    for (const d of paths) {
      ctx.stroke(new Path2D(d));
    }
  };

  switch (kind) {
    case 'shield':
      strokePaths([
        'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
        'm9 12 2 2 4-4',
      ]);
      break;
    case 'barchart':
      strokePaths(['M3 3v16a2 2 0 0 0 2 2h16', 'M18 17V9', 'M13 17V5', 'M8 17v-3']);
      break;
    case 'scale':
      strokePaths([
        'm16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z',
        'm2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z',
        'M7 21h10',
        'M12 3v18',
        'M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2',
      ]);
      break;
    case 'present':
    case 'leave':
      strokePaths([
        'M8 2v4',
        'M16 2v4',
        'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
        'M3 10h18',
        'm9 16 2 2 4-4',
      ]);
      break;
    case 'ot':
      strokePaths([
        'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z',
      ]);
      break;
    case 'night':
      strokePaths(['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z']);
      break;
    case 'wallet':
      strokePaths([
        'M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1',
        'M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4',
      ]);
      break;
    case 'award':
      strokePaths([
        'm15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526',
      ]);
      ctx.beginPath();
      ctx.arc(12, 8, 6, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'danger':
      strokePaths([
        'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z',
        'M12 9v4',
        'M12 17h.01',
      ]);
      break;
    case 'globe':
      ctx.beginPath();
      ctx.arc(12, 12, 10, 0, Math.PI * 2);
      ctx.stroke();
      strokePaths(['M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20', 'M2 12h20']);
      break;
  }

  ctx.restore();
}

function fitTextWithEllipsis(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (maxWidth <= 0 || ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

interface CanvasIconHeaderSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  icon: CanvasIconKind;
  color: string;
  size: number;
  fontSize: number;
  text: string;
}

interface CanvasStatLabelSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  icon: CanvasIconKind;
  color: string;
  text: string;
}

interface CanvasLedgerRowSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  padX: number;
  icon: CanvasIconKind;
  iconColor: string;
  iconSize: number;
  label: string;
  labelColor: string;
  labelSize: number;
  labelWeight: number;
  value: string;
  valueColor: string;
  valueSize: number;
  valueWeight: number;
}

interface CanvasWebsiteRowSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  prefix: string;
  url: string;
}

/**
 * Captures the inline-styled 1080px export poster node as a crisp high-quality JPG
 * using html2canvas with direct canvas painting for ALL icon+text pairs, badges, and QR modules
 * so vertical alignment stays pixel-identical across Android, iOS, and Desktop browsers.
 */
export async function renderSettlementCardToJpg(
  node: HTMLElement,
  qrData?: { size: number; matrix: boolean[][] }
): Promise<{ blob: Blob; dataUrl: string; width: number; height: number }> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    await document.fonts.ready;
  }

  const { default: html2canvas } = await import('html2canvas');
  const exportWidth = 1080;
  const exportScale = 1;

  const slots: {
    qrRect: { x: number; y: number; w: number; h: number } | null;
    badgeRect: { x: number; y: number; w: number; h: number; text: string } | null;
    blaBadgeRect: { x: number; y: number; w: number; h: number; text: string } | null;
    iconHeaders: CanvasIconHeaderSlot[];
    statLabels: CanvasStatLabelSlot[];
    ledgerRows: CanvasLedgerRowSlot[];
    websiteRow: CanvasWebsiteRowSlot | null;
  } = {
    qrRect: null,
    badgeRect: null,
    blaBadgeRect: null,
    iconHeaders: [],
    statLabels: [],
    ledgerRows: [],
    websiteRow: null,
  };

  const canvas = await html2canvas(node, {
    scale: exportScale,
    width: exportWidth,
    windowWidth: exportWidth + 40,
    windowHeight: Math.max(node.scrollHeight + 40, 1400),
    scrollX: 0,
    scrollY: 0,
    backgroundColor: '#0B0D0E',
    useCORS: true,
    allowTaint: false,
    logging: false,
    onclone: (clonedDoc) => {
      clonedDoc.querySelectorAll('style, link[rel="stylesheet"]').forEach((el) => el.remove());
      const safeStyle = clonedDoc.createElement('style');
      safeStyle.textContent = `*, *::before, *::after { box-sizing: border-box; } body { margin: 0; background: #0B0D0E; color: #FFFFFF; font-family: ${EXPORT_FONT_FAMILY}; -webkit-text-size-adjust: 100%; }`;
      clonedDoc.head.appendChild(safeStyle);

      const clonedCard = clonedDoc.getElementById('settlement-4k-export-sheet');
      if (!clonedCard) return;

      clonedCard.style.position = 'static';
      clonedCard.style.left = '0px';
      clonedCard.style.width = `${exportWidth}px`;
      clonedCard.style.maxWidth = `${exportWidth}px`;
      clonedCard.style.margin = '0';

      const cardRect = clonedCard.getBoundingClientRect();
      const relRect = (el: Element) => {
        const r = el.getBoundingClientRect();
        return {
          x: r.left - cardRect.left,
          y: r.top - cardRect.top,
          w: r.width,
          h: r.height,
        };
      };

      const clonedSlot = clonedDoc.getElementById('settlement-4k-qr-slot');
      if (clonedSlot) {
        const r = relRect(clonedSlot);
        if (r.w > 0 && r.h > 0) slots.qrRect = r;
      }

      const clonedBadge = clonedDoc.getElementById('settlement-verified-badge-slot');
      if (clonedBadge) {
        const r = relRect(clonedBadge);
        const text =
          clonedBadge.getAttribute('data-badge-text') || clonedBadge.textContent?.trim() || '';
        if (r.w > 0 && r.h > 0 && text) {
          slots.badgeRect = { ...r, text };
          clonedBadge.style.opacity = '0';
        }
      }

      const clonedBlaBadge = clonedDoc.getElementById('settlement-bla-badge-slot');
      if (clonedBlaBadge) {
        const r = relRect(clonedBlaBadge);
        const text =
          clonedBlaBadge.getAttribute('data-badge-text') || clonedBlaBadge.textContent?.trim() || '';
        if (r.w > 0 && r.h > 0 && text) {
          slots.blaBadgeRect = { ...r, text };
          clonedBlaBadge.style.opacity = '0';
        }
      }

      clonedCard.querySelectorAll<HTMLElement>('[data-canvas-icon-header]').forEach((el) => {
        const r = relRect(el);
        const icon = (el.getAttribute('data-icon') || 'barchart') as CanvasIconKind;
        const color = el.getAttribute('data-color') || '#B8FF35';
        const size = Number(el.getAttribute('data-size') || '20');
        const fontSize = Number(el.getAttribute('data-font-size') || '20');
        const text = el.getAttribute('data-text') || el.textContent?.trim() || '';
        if (r.w > 0 && r.h > 0 && text) {
          slots.iconHeaders.push({ ...r, icon, color, size, fontSize, text });
          el.style.opacity = '0';
        }
      });

      clonedCard.querySelectorAll<HTMLElement>('[data-canvas-stat-label]').forEach((el) => {
        const r = relRect(el);
        const icon = (el.getAttribute('data-icon') || 'present') as CanvasIconKind;
        const color = el.getAttribute('data-color') || '#B8FF35';
        const text = el.getAttribute('data-text') || el.textContent?.trim() || '';
        if (r.w > 0 && r.h > 0 && text) {
          slots.statLabels.push({ ...r, icon, color, text });
          el.style.opacity = '0';
        }
      });

      clonedCard.querySelectorAll<HTMLElement>('[data-canvas-ledger-row]').forEach((el) => {
        const r = relRect(el);
        if (r.w <= 0 || r.h <= 0) return;
        slots.ledgerRows.push({
          ...r,
          padX: Number(el.getAttribute('data-pad-x') || '22'),
          icon: (el.getAttribute('data-icon') || 'wallet') as CanvasIconKind,
          iconColor: el.getAttribute('data-icon-color') || '#B8FF35',
          iconSize: Number(el.getAttribute('data-icon-size') || '18'),
          label: el.getAttribute('data-label') || '',
          labelColor: el.getAttribute('data-label-color') || '#FFFFFF',
          labelSize: Number(el.getAttribute('data-label-size') || '19'),
          labelWeight: Number(el.getAttribute('data-label-weight') || '600'),
          value: el.getAttribute('data-value') || '',
          valueColor: el.getAttribute('data-value-color') || '#FFFFFF',
          valueSize: Number(el.getAttribute('data-value-size') || '21'),
          valueWeight: Number(el.getAttribute('data-value-weight') || '800'),
        });
        Array.from(el.children).forEach((child) => {
          (child as HTMLElement).style.opacity = '0';
        });
      });

      const clonedWebsite = clonedDoc.getElementById('settlement-website-row');
      if (clonedWebsite) {
        const r = relRect(clonedWebsite);
        const prefix = clonedWebsite.getAttribute('data-prefix') || 'Website:';
        const url = clonedWebsite.getAttribute('data-url') || '';
        if (r.w > 0 && r.h > 0 && url) {
          slots.websiteRow = { ...r, prefix, url };
          clonedWebsite.style.opacity = '0';
        }
      }
    },
  });

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 1. Verified RMG ID pill
    if (slots.badgeRect) {
      const { x, y, w, h, text } = slots.badgeRect;
      const centerY = y + h / 2;
      const iconSize = 18;
      const padLeft = 14;

      drawRoundedRectPath(ctx, x, y, w, h, 12);
      ctx.fillStyle = 'rgba(184, 255, 53, 0.14)';
      ctx.fill();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = 'rgba(184, 255, 53, 0.42)';
      ctx.stroke();

      drawLucideVectorIcon(ctx, 'shield', x + padLeft, centerY - iconSize / 2, iconSize, '#B8FF35');

      ctx.font = `700 16px ${EXPORT_FONT_FAMILY}`;
      ctx.fillStyle = '#B8FF35';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(text, x + padLeft + iconSize + 8, centerY + 0.5);
    }

    // 2. Section headers (Lifetime Career Summary, Labour Act...)
    for (const hdr of slots.iconHeaders) {
      const centerY = hdr.y + hdr.h / 2;
      drawLucideVectorIcon(
        ctx,
        hdr.icon,
        hdr.x,
        centerY - hdr.size / 2,
        hdr.size,
        hdr.color,
        2.3
      );
      ctx.font = `800 ${hdr.fontSize}px ${EXPORT_FONT_FAMILY}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(hdr.text, hdr.x + hdr.size + 10, centerY + 0.5);
    }

    // 3. Lifetime 4 stat labels (Lifetime Present, Lifetime OT, Lifetime Nights, Lifetime OT & Bills)
    for (const stat of slots.statLabels) {
      const centerY = stat.y + stat.h / 2;
      const iconSize = 18;
      drawLucideVectorIcon(ctx, stat.icon, stat.x, centerY - iconSize / 2, iconSize, stat.color);
      ctx.font = `700 15px ${EXPORT_FONT_FAMILY}`;
      ctx.fillStyle = stat.color;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(stat.text, stat.x + iconSize + 8, centerY + 0.5);
    }

    // 4. Unified legal breakdown ledger rows (icon + label + amount share exact row centerY)
    for (const row of slots.ledgerRows) {
      const centerY = row.y + row.h / 2;
      drawLucideVectorIcon(
        ctx,
        row.icon,
        row.x + row.padX,
        centerY - row.iconSize / 2,
        row.iconSize,
        row.iconColor
      );

      ctx.font = `${row.valueWeight} ${row.valueSize}px ${EXPORT_FONT_FAMILY}`;
      ctx.fillStyle = row.valueColor;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      const rightX = row.x + row.w - row.padX;
      ctx.fillText(row.value, rightX, centerY + 0.5);
      const valWidth = ctx.measureText(row.value).width;

      const textStartX = row.x + row.padX + row.iconSize + 12;
      const maxLabelW = rightX - valWidth - textStartX - 20;
      ctx.font = `${row.labelWeight} ${row.labelSize}px ${EXPORT_FONT_FAMILY}`;
      ctx.fillStyle = row.labelColor;
      ctx.textAlign = 'left';
      ctx.fillText(fitTextWithEllipsis(ctx, row.label, maxLabelW), textStartX, centerY + 0.5);
    }

    // 5. BLA legal section pill inside Net Settlement panel
    if (slots.blaBadgeRect) {
      const { x, y, w, h, text } = slots.blaBadgeRect;
      const centerY = y + h / 2;
      drawRoundedRectPath(ctx, x, y, w, h, 10);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.stroke();

      ctx.font = `700 14px ${EXPORT_FONT_FAMILY}`;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.fillText(text, x + w / 2, centerY + 0.5);
    }

    // 6. Website row (Globe icon aligned cleanly with line 1 + safe multi-line wrapping)
    if (slots.websiteRow) {
      const { x, y, w, prefix, url } = slots.websiteRow;
      const lineHeight = 22;
      const iconSize = 17;
      const firstLineCenterY = y + lineHeight / 2;

      drawLucideVectorIcon(
        ctx,
        'globe',
        x,
        firstLineCenterY - iconSize / 2,
        iconSize,
        '#B8FF35',
        2.2
      );

      ctx.font = `700 16px ${EXPORT_FONT_FAMILY}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';

      const textLeftX = x + iconSize + 8;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.fillText(prefix, textLeftX, firstLineCenterY + 0.5);
      const prefixW = ctx.measureText(prefix).width + 6;

      ctx.fillStyle = '#B8FF35';
      const firstLineAvailW = x + w - (textLeftX + prefixW);
      if (ctx.measureText(url).width <= firstLineAvailW) {
        ctx.fillText(url, textLeftX + prefixW, firstLineCenterY + 0.5);
      } else {
        // Wrap cleanly onto line 2 if URL is very long
        let splitIdx = url.length;
        while (splitIdx > 1 && ctx.measureText(url.slice(0, splitIdx)).width > firstLineAvailW) {
          splitIdx--;
        }
        ctx.fillText(url.slice(0, splitIdx), textLeftX + prefixW, firstLineCenterY + 0.5);
        const remainder = url.slice(splitIdx);
        if (remainder) {
          ctx.fillText(
            fitTextWithEllipsis(ctx, remainder, x + w - textLeftX),
            textLeftX,
            firstLineCenterY + lineHeight + 0.5
          );
        }
      }
    }

    // 7. Crisp integer-aligned QR modules directly inside #settlement-4k-qr-slot
    if (qrData && qrData.size > 0) {
      let targetOffset = slots.qrRect;
      if (!targetOffset) {
        const qrSlot = node.querySelector('#settlement-4k-qr-slot');
        if (qrSlot) {
          const nodeRect = node.getBoundingClientRect();
          const slotRect = qrSlot.getBoundingClientRect();
          if (slotRect.width > 0 && slotRect.height > 0) {
            targetOffset = {
              x: slotRect.left - nodeRect.left,
              y: slotRect.top - nodeRect.top,
              w: slotRect.width,
              h: slotRect.height,
            };
          }
        }
      }

      if (targetOffset) {
        const slotX = Math.round(targetOffset.x * exportScale);
        const slotY = Math.round(targetOffset.y * exportScale);
        const slotW = Math.round(targetOffset.w * exportScale);
        const slotH = Math.round(targetOffset.h * exportScale);

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(slotX, slotY, slotW, slotH);

        const cellSize = Math.floor(Math.min(slotW, slotH) / qrData.size);
        const gridSpan = cellSize * qrData.size;
        const originX = slotX + Math.floor((slotW - gridSpan) / 2);
        const originY = slotY + Math.floor((slotH - gridSpan) / 2);

        ctx.fillStyle = '#090D0A';
        for (let r = 0; r < qrData.size; r++) {
          const row = qrData.matrix[r];
          for (let c = 0; c < qrData.size; c++) {
            if (row?.[c]) {
              ctx.fillRect(originX + c * cellSize, originY + r * cellSize, cellSize, cellSize);
            }
          }
        }
      }
    }

    ctx.restore();
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('JPG export failed'));
      },
      'image/jpeg',
      0.95
    );
  });

  return {
    blob,
    dataUrl,
    width: canvas.width,
    height: canvas.height,
  };
}

// Backwards-compatible aliases
export const renderSettlementCardTo4kPng = renderSettlementCardToJpg;

export function triggerImageBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export const triggerPngBlobDownload = triggerImageBlobDownload;
