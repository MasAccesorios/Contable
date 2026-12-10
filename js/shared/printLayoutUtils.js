/**
 * Utilidades puras de dimensionamiento de hojas físicas para PrintManager.
 * Garantiza proporciones reales de Media Carta (8.5 × 5.5 in -> 816 × 528 px @ 96 DPI)
 * y Carta Completa (8.5 × 11 in -> 816 × 1056 px @ 96 DPI), evitando recortes
 * cuando el documento tiene pocos ítems y escalando a Carta Completa si el contenido excede Media Carta.
 */

export const PAPER_WIDTH_PX = 816;
export const MEDIA_CARTA_HEIGHT_PX = 528;
export const CARTA_COMPLETA_HEIGHT_PX = 1056;

const MAX_MEDIA_CARTA_ITEMS = 7;
const MAX_MEDIA_CARTA_VISUAL_UNITS = 6.5;
const MAX_MEDIA_CARTA_NOTE_LINES = 4;

function countWrappedLines(text, charsPerLine) {
    const raw = String(text || '').trim();
    if (!raw) return 0;
    return raw.split(/\r?\n/).reduce((total, line) => {
        const len = line.trim().length;
        return total + Math.max(1, Math.ceil(len / charsPerLine));
    }, 0);
}

/**
 * Estima si un documento (Cotización o Factura) cabe en Media Carta o requiere Carta Completa.
 * Considera cantidad de ítems, nombres largos, descripciones personalizadas y líneas de observaciones.
 */
export function estimateDocumentPageSize(doc = {}, productos = []) {
    const detalles = Array.isArray(doc?.detalles) ? doc.detalles : [];
    const prodList = Array.isArray(productos) ? productos : [];

    if (detalles.length > MAX_MEDIA_CARTA_ITEMS) {
        return 'carta-completa';
    }

    let visualUnits = 0;
    for (const det of detalles) {
        visualUnits += 1;

        const prod = prodList.find(p => String(p.id) === String(det?.productoId)) || {};
        const nombre = String(prod.nombre || det?.nombre || '').trim();
        const nombreLines = Math.max(1, Math.ceil(nombre.length / 38));
        if (nombreLines > 1) {
            visualUnits += (nombreLines - 1) * 0.55;
        }

        const descLines = countWrappedLines(det?.descripcion_personalizada, 45);
        if (descLines > 0) {
            visualUnits += descLines * 0.55;
        }
    }

    const noteLines = countWrappedLines(doc?.notas, 52);
    if (noteLines > MAX_MEDIA_CARTA_NOTE_LINES) {
        return 'carta-completa';
    }
    if (noteLines > 2) {
        visualUnits += (noteLines - 2) * 0.5;
    }

    return visualUnits <= MAX_MEDIA_CARTA_VISUAL_UNITS ? 'media-carta' : 'carta-completa';
}

/**
 * Resuelve el tamaño de hoja inicial a partir del pageSize explícito o de la clase CSS de impresión.
 */
export function resolveInitialPageSize({ pageSize = null, printClass = 'hoja-dinamica' } = {}) {
    if (pageSize === 'media-carta' || pageSize === 'carta-completa') {
        return pageSize;
    }
    if (
        printClass === 'hoja-media-carta' ||
        printClass === 'formato-media-carta' ||
        printClass === 'hoja-dinamica'
    ) {
        return 'media-carta';
    }
    return 'carta-completa';
}

/**
 * Devuelve las métricas físicas del lienzo de vista previa, exportación PNG e impresión PDF.
 * Nunca usa minHeight 'auto' en Media Carta ni Carta Completa para preservar el tamaño real de la hoja.
 */
export function getPaperMetrics({
    showPageSizeSelector = false,
    activePageSize = 'media-carta',
    printClass = 'hoja-dinamica'
} = {}) {
    const isReceiptCard = printClass === 'formato-media-carta';

    if (showPageSizeSelector) {
        if (activePageSize === 'media-carta') {
            return {
                width: PAPER_WIDTH_PX,
                minHeight: MEDIA_CARTA_HEIGHT_PX,
                padding: isReceiptCard ? '20px 24px' : '24px 32px',
                useFlexSheet: !isReceiptCard
            };
        }
        return {
            width: PAPER_WIDTH_PX,
            minHeight: CARTA_COMPLETA_HEIGHT_PX,
            padding: isReceiptCard ? '28px 32px' : '36px 40px',
            useFlexSheet: !isReceiptCard
        };
    }

    if (printClass === 'hoja-media-carta' || isReceiptCard) {
        return {
            width: PAPER_WIDTH_PX,
            minHeight: MEDIA_CARTA_HEIGHT_PX,
            padding: isReceiptCard ? '20px 24px' : '24px 32px',
            useFlexSheet: !isReceiptCard
        };
    }

    if (printClass === 'hoja-dinamica') {
        return {
            width: PAPER_WIDTH_PX,
            minHeight: MEDIA_CARTA_HEIGHT_PX,
            padding: '40px',
            useFlexSheet: false
        };
    }

    return {
        width: PAPER_WIDTH_PX,
        minHeight: CARTA_COMPLETA_HEIGHT_PX,
        padding: '40px',
        useFlexSheet: false
    };
}

/**
 * Determina si una hoja inicialmente en Media Carta debe escalar automáticamente a Carta Completa
 * al superar la altura real de Media Carta (528 px) en el DOM.
 */
export function shouldAutoUpgradeToCartaCompleta({
    activePageSize = 'media-carta',
    userSelectedPageSize = false,
    measuredHeightPx = 0
} = {}) {
    if (userSelectedPageSize) return false;
    if (activePageSize !== 'media-carta') return false;
    return Number(measuredHeightPx) > MEDIA_CARTA_HEIGHT_PX;
}

/**
 * Garantiza que la captura PNG (WhatsApp / Copiar / Descargar) respete siempre
 * como mínimo la altura completa de Media Carta (528 px) o Carta Completa (1056 px).
 */
export function getCaptureHeightPx({ minHeight = MEDIA_CARTA_HEIGHT_PX, scrollHeight = 0, offsetHeight = 0 } = {}) {
    const contentHeight = Math.ceil(Number(scrollHeight) || Number(offsetHeight) || 0);
    return Math.max(Number(minHeight) || MEDIA_CARTA_HEIGHT_PX, contentHeight);
}
