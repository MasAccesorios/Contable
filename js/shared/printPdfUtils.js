/**
 * Generador PDF 1.4 puro (sin dependencias externas) para PrintManager.
 * Empaqueta la hoja exacta capturada (Media Carta o Carta Completa, 1 o varias páginas)
 * en un documento PDF tamaño Carta física (612 × 792 pt = 215.9 × 279.4 mm).
 *
 * Ventajas clave en impresión real (Chrome/Brave/Edge, Lexmark, impresoras térmicas/láser):
 * - Ignora la escala personalizada guardada por el navegador para páginas HTML (ej. 60%).
 * - Ignora la casilla "Gráficos en segundo plano" (fondos, badges y bordes siempre salen fieles).
 * - Ignora "Encabezados y pies de página" (sin URLs ni fechas del navegador en los bordes).
 * - Garantiza identidad píxel a píxel entre Vista Previa, WhatsApp, Copiar imagen e Impresión.
 */

export const LETTER_WIDTH_PT = 612;   // 8.5 in × 72 pt/in = 215.9 mm
export const LETTER_HEIGHT_PT = 792;  // 11.0 in × 72 pt/in = 279.4 mm
export const HALF_LETTER_HEIGHT_PT = 396; // 5.5 in × 72 pt/in = 139.7 mm

const SINGLE_PAGE_OVERFLOW_TOLERANCE = 1.04; // Hasta +4% escala suavemente en 1 hoja sin crear 2ª hoja fantasma

/**
 * Calcula cómo debe dividirse y posicionarse un lienzo capturado dentro de páginas PDF tamaño Carta.
 *
 * @param {object} params
 * @param {number} params.captureWidthPx - Ancho lógico del lienzo (normalmente 816 px).
 * @param {number} params.captureHeightPx - Alto lógico capturado del lienzo en px CSS.
 * @param {'media-carta'|'carta-completa'} params.pageSize - Formato de hoja activo.
 * @param {number} [params.mediaCartaHeightPx=528] - Alto lógico de Media Carta (528 px).
 * @param {number} [params.cartaCompletaHeightPx=1056] - Alto lógico de Carta Completa (1056 px).
 * @returns {Array<{srcYRatio: number, srcHeightRatio: number, drawX: number, drawY: number, drawWidth: number, drawHeight: number, pageWidthPt: number, pageHeightPt: number}>}
 */
export function computePdfPagePlans({
    captureWidthPx = 816,
    captureHeightPx = 528,
    pageSize = 'media-carta',
    mediaCartaHeightPx = 528,
    cartaCompletaHeightPx = 1056
} = {}) {
    const safeW = Math.max(1, Number(captureWidthPx) || 816);
    const safeH = Math.max(1, Number(captureHeightPx) || mediaCartaHeightPx);

    // Media Carta: mitad superior exacta de una hoja Carta (612 × 396 pt, anclada arriba: y = 396..792)
    if (pageSize === 'media-carta') {
        const aspect = safeH / safeW;
        let drawWidth = LETTER_WIDTH_PT;
        let drawHeight = drawWidth * aspect;

        // Si el usuario forzó Media Carta y el contenido excede 5.5 in, encajar proporcionalmente en la mitad superior
        if (drawHeight > HALF_LETTER_HEIGHT_PT) {
            const fitScale = HALF_LETTER_HEIGHT_PT / drawHeight;
            drawHeight = HALF_LETTER_HEIGHT_PT;
            drawWidth = LETTER_WIDTH_PT * fitScale;
        }

        const drawX = (LETTER_WIDTH_PT - drawWidth) / 2;
        const drawY = LETTER_HEIGHT_PT - drawHeight;

        return [{
            srcYRatio: 0,
            srcHeightRatio: 1,
            drawX: roundPt(drawX),
            drawY: roundPt(drawY),
            drawWidth: roundPt(drawWidth),
            drawHeight: roundPt(drawHeight),
            pageWidthPt: LETTER_WIDTH_PT,
            pageHeightPt: LETTER_HEIGHT_PT
        }];
    }

    // Carta Completa (1 página si cabe dentro de 1056 px + 4% de tolerancia)
    if (safeH <= cartaCompletaHeightPx * SINGLE_PAGE_OVERFLOW_TOLERANCE) {
        const aspect = safeH / safeW;
        let drawWidth = LETTER_WIDTH_PT;
        let drawHeight = drawWidth * aspect;

        if (drawHeight > LETTER_HEIGHT_PT) {
            const fitScale = LETTER_HEIGHT_PT / drawHeight;
            drawHeight = LETTER_HEIGHT_PT;
            drawWidth = LETTER_WIDTH_PT * fitScale;
        }

        const drawX = (LETTER_WIDTH_PT - drawWidth) / 2;
        const drawY = LETTER_HEIGHT_PT - drawHeight;

        return [{
            srcYRatio: 0,
            srcHeightRatio: 1,
            drawX: roundPt(drawX),
            drawY: roundPt(drawY),
            drawWidth: roundPt(drawWidth),
            drawHeight: roundPt(drawHeight),
            pageWidthPt: LETTER_WIDTH_PT,
            pageHeightPt: LETTER_HEIGHT_PT
        }];
    }

    // Multipágina Carta Completa: cortar verticalmente en bloques exactos de cartaCompletaHeightPx
    const pages = [];
    let offsetPx = 0;
    while (offsetPx < safeH) {
        const sliceH = Math.min(cartaCompletaHeightPx, safeH - offsetPx);
        const drawWidth = LETTER_WIDTH_PT;
        const drawHeight = (sliceH / safeW) * LETTER_WIDTH_PT;
        const clampedH = Math.min(LETTER_HEIGHT_PT, drawHeight);
        const drawY = LETTER_HEIGHT_PT - clampedH;

        pages.push({
            srcYRatio: offsetPx / safeH,
            srcHeightRatio: sliceH / safeH,
            drawX: 0,
            drawY: roundPt(drawY),
            drawWidth: roundPt(drawWidth),
            drawHeight: roundPt(clampedH),
            pageWidthPt: LETTER_WIDTH_PT,
            pageHeightPt: LETTER_HEIGHT_PT
        });

        offsetPx += cartaCompletaHeightPx;
    }

    return pages;
}

function roundPt(val) {
    return Math.round(val * 100) / 100;
}

function asciiBytes(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
        out[i] = str.charCodeAt(i) & 0xff;
    }
    return out;
}

function concatBytes(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const result = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
        result.set(c, offset);
        offset += c.length;
    }
    return result;
}

/**
 * Decodifica un Data URL base64 (`data:image/jpeg;base64,...`) a Uint8Array sin depender de fetch().
 */
export function dataUrlToUint8Array(dataUrl) {
    const commaIdx = String(dataUrl || '').indexOf(',');
    if (commaIdx === -1) {
        throw new Error('Data URL inválido para generación de PDF');
    }
    const base64 = dataUrl.slice(commaIdx + 1);
    if (typeof Buffer !== 'undefined' && typeof atob !== 'function') {
        return new Uint8Array(Buffer.from(base64, 'base64'));
    }
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

/**
 * Construye un archivo PDF 1.4 válido a partir de una lista de páginas con imágenes JPEG.
 *
 * @param {Array<{jpegBytes: Uint8Array, pixelWidth: number, pixelHeight: number, drawX: number, drawY: number, drawWidth: number, drawHeight: number, pageWidthPt?: number, pageHeightPt?: number}>} pages
 * @returns {Uint8Array}
 */
export function buildPdfFromJpegPages(pages) {
    if (!Array.isArray(pages) || pages.length === 0) {
        throw new Error('Se requiere al menos una página para construir el PDF');
    }

    // Numeración de objetos PDF:
    // 1: Catalog
    // 2: Pages
    // Por cada página i (0..N-1):
    //   pageObjId    = 3 + i * 3
    //   imageObjId   = 4 + i * 3
    //   contentObjId = 5 + i * 3
    const chunks = [];
    let currentOffset = 0;

    const pushBytes = (bytes) => {
        chunks.push(bytes);
        currentOffset += bytes.length;
    };

    const pushAscii = (str) => pushBytes(asciiBytes(str));

    // Header PDF 1.4 con comentario binario recomendado por ISO 32000-1
    pushBytes(new Uint8Array([
        0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, // %PDF-1.4\n
        0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a                    // %\xe2\xe3\xcf\xd3\n
    ]));

    const totalObjects = 2 + pages.length * 3;
    const offsets = new Array(totalObjects + 1).fill(0);

    const startObj = (id) => {
        offsets[id] = currentOffset;
        pushAscii(`${id} 0 obj\n`);
    };

    const endObj = () => {
        pushAscii('endobj\n');
    };

    // 1: Catalog
    startObj(1);
    pushAscii('<< /Type /Catalog /Pages 2 0 R >>\n');
    endObj();

    // 2: Pages
    const kidsRefs = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
    startObj(2);
    pushAscii(`<< /Type /Pages /Count ${pages.length} /Kids [ ${kidsRefs} ] >>\n`);
    endObj();

    // Páginas individuales
    pages.forEach((p, i) => {
        const pageObjId = 3 + i * 3;
        const imageObjId = 4 + i * 3;
        const contentObjId = 5 + i * 3;

        const pageW = p.pageWidthPt || LETTER_WIDTH_PT;
        const pageH = p.pageHeightPt || LETTER_HEIGHT_PT;
        const jpeg = p.jpegBytes instanceof Uint8Array ? p.jpegBytes : new Uint8Array(p.jpegBytes);

        // Page object
        startObj(pageObjId);
        pushAscii(
            `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
            `/Resources << /XObject << /Im0 ${imageObjId} 0 R >> /ProcSet [/PDF /ImageC] >> ` +
            `/Contents ${contentObjId} 0 R >>\n`
        );
        endObj();

        // Image XObject (JPEG nativo via /DCTDecode)
        startObj(imageObjId);
        pushAscii(
            `<< /Type /XObject /Subtype /Image /Width ${Math.round(p.pixelWidth)} /Height ${Math.round(p.pixelHeight)} ` +
            `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`
        );
        pushBytes(jpeg);
        pushAscii('\nendstream\n');
        endObj();

        // Content stream: dibuja la imagen en su posición física exacta
        const contentStream = `q\n${p.drawWidth} 0 0 ${p.drawHeight} ${p.drawX} ${p.drawY} cm\n/Im0 Do\nQ\n`;
        startObj(contentObjId);
        pushAscii(`<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\n`);
        endObj();
    });

    // Tabla xref
    const xrefOffset = currentOffset;
    pushAscii(`xref\n0 ${totalObjects + 1}\n`);
    pushAscii('0000000000 65535 f \n');
    for (let id = 1; id <= totalObjects; id++) {
        const padded = String(offsets[id]).padStart(10, '0');
        pushAscii(`${padded} 00000 n \n`);
    }

    // Trailer
    pushAscii(
        `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\n` +
        `startxref\n${xrefOffset}\n%%EOF\n`
    );

    return concatBytes(chunks);
}

/**
 * Convierte un HTMLCanvasElement capturado por html2canvas en un Blob PDF tamaño Carta
 * con posicionamiento exacto de Media Carta (mitad superior) o Carta Completa (1 o varias páginas).
 */
export function buildPdfBlobFromCanvas(sourceCanvas, {
    captureWidthPx = 816,
    captureHeightPx = 528,
    pageSize = 'media-carta',
    jpegQuality = 0.96
} = {}) {
    const plans = computePdfPagePlans({
        captureWidthPx,
        captureHeightPx,
        pageSize
    });

    const pages = plans.map((plan) => {
        if (plans.length === 1 && plan.srcYRatio === 0 && plan.srcHeightRatio === 1) {
            const jpegUrl = sourceCanvas.toDataURL('image/jpeg', jpegQuality);
            return {
                jpegBytes: dataUrlToUint8Array(jpegUrl),
                pixelWidth: sourceCanvas.width,
                pixelHeight: sourceCanvas.height,
                drawX: plan.drawX,
                drawY: plan.drawY,
                drawWidth: plan.drawWidth,
                drawHeight: plan.drawHeight,
                pageWidthPt: plan.pageWidthPt,
                pageHeightPt: plan.pageHeightPt
            };
        }

        const sy = Math.floor(sourceCanvas.height * plan.srcYRatio);
        const sh = Math.max(1, Math.min(sourceCanvas.height - sy, Math.ceil(sourceCanvas.height * plan.srcHeightRatio)));
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = sourceCanvas.width;
        sliceCanvas.height = sh;
        const ctx = sliceCanvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
        ctx.drawImage(sourceCanvas, 0, sy, sourceCanvas.width, sh, 0, 0, sliceCanvas.width, sh);

        const jpegUrl = sliceCanvas.toDataURL('image/jpeg', jpegQuality);
        return {
            jpegBytes: dataUrlToUint8Array(jpegUrl),
            pixelWidth: sliceCanvas.width,
            pixelHeight: sliceCanvas.height,
            drawX: plan.drawX,
            drawY: plan.drawY,
            drawWidth: plan.drawWidth,
            drawHeight: plan.drawHeight,
            pageWidthPt: plan.pageWidthPt,
            pageHeightPt: plan.pageHeightPt
        };
    });

    const pdfBytes = buildPdfFromJpegPages(pages);
    return new Blob([pdfBytes], { type: 'application/pdf' });
}
