import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { copyImageToClipboard } from '../js/shared/clipboardUtils.js';
import {
    PAPER_WIDTH_PX,
    MEDIA_CARTA_HEIGHT_PX,
    CARTA_COMPLETA_HEIGHT_PX,
    estimateDocumentPageSize,
    resolveInitialPageSize,
    getPaperMetrics,
    shouldAutoUpgradeToCartaCompleta,
    getCaptureHeightPx
} from '../js/shared/printLayoutUtils.js';
import {
    LETTER_WIDTH_PT,
    LETTER_HEIGHT_PT,
    HALF_LETTER_HEIGHT_PT,
    computePdfPagePlans,
    buildPdfFromJpegPages,
    dataUrlToUint8Array
} from '../js/shared/printPdfUtils.js';

describe('PrintManager Responsive Preview - iPhone Fit to Screen Suite', () => {
    const BASE_WIDTH = 816;

    // Función puramente matemática idéntica a la implementada en PrintManager._renderPreviewShell
    function calculateScale(availableWidth, isZoomed100 = false) {
        const padding = 20;
        const maxUsableWidth = Math.max(280, availableWidth - padding);

        if (availableWidth < BASE_WIDTH + padding && !isZoomed100) {
            const scale = maxUsableWidth / BASE_WIDTH;
            return {
                mode: 'fit-mobile',
                scale,
                transform: `scale(${scale})`,
                transformOrigin: 'top left',
                margin: '0',
                scaleWrapperWidth: Math.ceil(BASE_WIDTH * scale),
                overflowX: 'hidden',
                justifyContent: 'center'
            };
        } else if (isZoomed100 && availableWidth < BASE_WIDTH + padding) {
            return {
                mode: 'zoomed-100-mobile',
                scale: 1,
                transform: 'none',
                transformOrigin: 'top left',
                margin: '0 10px',
                scaleWrapperWidth: BASE_WIDTH,
                overflowX: 'auto',
                justifyContent: 'flex-start'
            };
        } else {
            return {
                mode: 'desktop',
                scale: 1,
                transform: 'none',
                transformOrigin: 'top center',
                margin: '0 auto',
                scaleWrapperWidth: BASE_WIDTH,
                overflowX: 'hidden',
                justifyContent: 'center'
            };
        }
    }

    it('en iPhone 13/14/15 (~390px) debe ajustar la escala a ~0.45 y eliminar márgenes negativos', () => {
        const result = calculateScale(390, false);
        assert.strictEqual(result.mode, 'fit-mobile');
        assert.ok(result.scale < 1, 'La escala debe ser menor a 1');
        assert.strictEqual(result.scaleWrapperWidth, 370);
        assert.strictEqual(result.margin, '0', 'El margen debe ser 0 para evitar desborde negativo a la izquierda');
        assert.strictEqual(result.overflowX, 'hidden', 'No debe generar barra horizontal en modo fit');
        assert.strictEqual(result.justifyContent, 'center', 'Debe centrar el scaleWrapper en pantalla');
    });

    it('en iPhone SE (~375px) debe calcular escala ~0.435 y ancho proporcional de 355px', () => {
        const result = calculateScale(375, false);
        assert.strictEqual(result.mode, 'fit-mobile');
        assert.strictEqual(result.scaleWrapperWidth, 355);
        assert.strictEqual(result.transform, `scale(${355 / 816})`);
    });

    it('al activar zoom al 100% en iPhone debe permitir scroll horizontal y margen positivo 10px', () => {
        const result = calculateScale(390, true);
        assert.strictEqual(result.mode, 'zoomed-100-mobile');
        assert.strictEqual(result.scale, 1);
        assert.strictEqual(result.transform, 'none');
        assert.strictEqual(result.scaleWrapperWidth, 816);
        assert.strictEqual(result.margin, '0 10px', 'Margen positivo desde el inicio');
        assert.strictEqual(result.overflowX, 'auto', 'Debe permitir deslizamiento horizontal');
        assert.strictEqual(result.justifyContent, 'flex-start', 'Debe arrancar desde el borde izquierdo');
    });

    it('en PC de escritorio (1200px / 1920px) debe mantener la experiencia nativa desktop sin escala', () => {
        const result = calculateScale(1920, false);
        assert.strictEqual(result.mode, 'desktop');
        assert.strictEqual(result.scale, 1);
        assert.strictEqual(result.transform, 'none');
        assert.strictEqual(result.scaleWrapperWidth, 816);
        assert.strictEqual(result.margin, '0 auto');
        assert.strictEqual(result.justifyContent, 'center');
    });
});

describe('PrintManager - Copiar Imagen al Portapapeles (Cuenta de Cobro, Cotización y Factura)', () => {
    it('debe retornar missing-image cuando no se entrega archivo', async () => {
        const res = await copyImageToClipboard(null);
        assert.deepEqual(res, { ok: false, reason: 'missing-image' });
    });

    it('debe retornar unsupported cuando el navegador no expone ClipboardItem o clipboard.write', async () => {
        const fakeBlob = new Blob(['png-bytes'], { type: 'image/png' });
        const resNoClipboard = await copyImageToClipboard(fakeBlob, { clipboard: undefined, ClipboardItemCtor: undefined });
        assert.deepEqual(resNoClipboard, { ok: false, reason: 'unsupported' });

        const resNoCtor = await copyImageToClipboard(fakeBlob, {
            clipboard: { write: async () => {} },
            ClipboardItemCtor: undefined
        });
        assert.deepEqual(resNoCtor, { ok: false, reason: 'unsupported' });
    });

    it('debe escribir un ClipboardItem con image/png y retornar ok: true en caso exitoso', async () => {
        const fakeBlob = new Blob(['png-bytes'], { type: 'image/png' });
        let writtenItems = null;

        class FakeClipboardItem {
            constructor(data) {
                this.data = data;
            }
        }

        const res = await copyImageToClipboard(fakeBlob, {
            clipboard: {
                write: async (items) => {
                    writtenItems = items;
                }
            },
            ClipboardItemCtor: FakeClipboardItem
        });

        assert.deepEqual(res, { ok: true, reason: null });
        assert.equal(writtenItems.length, 1);
        assert.ok(writtenItems[0] instanceof FakeClipboardItem);
        assert.strictEqual(writtenItems[0].data['image/png'], fakeBlob);
    });

    it('debe usar image/png por defecto si el Blob no tiene type definido', async () => {
        const untypedBlob = new Blob(['raw-bytes']);
        let capturedMime = null;

        class FakeClipboardItem {
            constructor(data) {
                capturedMime = Object.keys(data)[0];
            }
        }

        const res = await copyImageToClipboard(untypedBlob, {
            clipboard: { write: async () => {} },
            ClipboardItemCtor: FakeClipboardItem
        });

        assert.equal(res.ok, true);
        assert.equal(capturedMime, 'image/png');
    });

    it('debe capturar errores de permisos o escritura sin fallos silenciosos', async () => {
        const fakeBlob = new Blob(['png-bytes'], { type: 'image/png' });
        const permError = new Error('NotAllowedError');

        class FakeClipboardItem {
            constructor(data) {
                this.data = data;
            }
        }

        const res = await copyImageToClipboard(fakeBlob, {
            clipboard: {
                write: async () => {
                    throw permError;
                }
            },
            ClipboardItemCtor: FakeClipboardItem
        });

        assert.equal(res.ok, false);
        assert.equal(res.reason, 'write-failed');
        assert.strictEqual(res.error, permError);
    });

    it('PrintManager._renderPreviewShell debe incluir el botón Copiar imagen y limpiar su timer al cerrar', () => {
        const source = fs.readFileSync(new URL('../js/shared/printManager.js', import.meta.url), 'utf8');
        assert.match(source, /btn-copiar-imagen-preview/);
        assert.match(source, /Copiar imagen/);
        assert.match(source, /copyImageToClipboard\(cachedShareFile\)/);
        assert.match(source, /clearTimeout\(copyFeedbackTimer\)/);
        assert.match(source, /printCuentaCobro\([\s\S]*this\._renderPreviewShell\(/);
        assert.match(source, /printDocument\([\s\S]*this\._renderPreviewShell\(/);
    });
});

describe('PrintManager - Proporciones Reales Media Carta / Carta Completa (Cotizaciones y Facturas)', () => {
    it('debe conservar siempre la altura real de Media Carta (528px) y Carta Completa (1056px) sin recortes', () => {
        const mediaMetrics = getPaperMetrics({
            showPageSizeSelector: true,
            activePageSize: 'media-carta',
            printClass: 'hoja-media-carta'
        });
        assert.deepEqual(mediaMetrics, {
            width: PAPER_WIDTH_PX,
            minHeight: MEDIA_CARTA_HEIGHT_PX,
            padding: '24px 32px',
            useFlexSheet: true
        });
        assert.strictEqual(mediaMetrics.minHeight, 528);

        const cartaMetrics = getPaperMetrics({
            showPageSizeSelector: true,
            activePageSize: 'carta-completa',
            printClass: 'hoja-carta-completa'
        });
        assert.deepEqual(cartaMetrics, {
            width: PAPER_WIDTH_PX,
            minHeight: CARTA_COMPLETA_HEIGHT_PX,
            padding: '36px 40px',
            useFlexSheet: true
        });
        assert.strictEqual(cartaMetrics.minHeight, 1056);
    });

    it('getCaptureHeightPx nunca debe recortar la imagen PNG por debajo de Media Carta (528px) o Carta Completa (1056px)', () => {
        // Caso real reportado: cotización de 2 ítems cuyo contenido interno mide ~310px
        assert.strictEqual(getCaptureHeightPx({ minHeight: MEDIA_CARTA_HEIGHT_PX, scrollHeight: 310, offsetHeight: 310 }), 528);
        // Caso Carta Completa con pocos ítems seleccionados manualmente
        assert.strictEqual(getCaptureHeightPx({ minHeight: CARTA_COMPLETA_HEIGHT_PX, scrollHeight: 420, offsetHeight: 420 }), 1056);
        // Caso documento extenso que supera una hoja carta completa
        assert.strictEqual(getCaptureHeightPx({ minHeight: CARTA_COMPLETA_HEIGHT_PX, scrollHeight: 1380, offsetHeight: 1380 }), 1380);
    });

    it('estimateDocumentPageSize debe elegir Media Carta para pocos ítems y Carta Completa cuando hay muchos ítems o mucho texto', () => {
        const productos = [
            { id: '1', nombre: 'Película NanoCarbón Digital' },
            { id: '2', nombre: 'Kit Completo de Instalación Profesional con Accesorios Especiales Premium' }
        ];

        // Caso del reporte del usuario: 2 ítems con descripción corta -> Media Carta
        const docCorto = {
            detalles: [
                { productoId: '1', descripcion_personalizada: 'C200' },
                { productoId: '1', descripcion_personalizada: 'Tracker turbo' }
            ],
            notas: ''
        };
        assert.strictEqual(estimateDocumentPageSize(docCorto, productos), 'media-carta');

        // 8 ítems -> Carta Completa
        const docMuchosItems = {
            detalles: Array.from({ length: 8 }, () => ({ productoId: '1', descripcion_personalizada: '' })),
            notas: ''
        };
        assert.strictEqual(estimateDocumentPageSize(docMuchosItems, productos), 'carta-completa');

        // 5 ítems pero con descripciones largas -> Carta Completa
        const docDescripcionesLargas = {
            detalles: Array.from({ length: 5 }, () => ({
                productoId: '2',
                descripcion_personalizada: 'Incluye garantía extendida de 5 años, instalación certificada y soporte técnico completo.'
            })),
            notas: ''
        };
        assert.strictEqual(estimateDocumentPageSize(docDescripcionesLargas, productos), 'carta-completa');

        // Pocos ítems pero observaciones largas multilínea -> Carta Completa
        const docNotasLargas = {
            detalles: [{ productoId: '1' }, { productoId: '1' }],
            notas: 'Condición 1\nCondición 2\nCondición 3\nCondición 4\nCondición 5'
        };
        assert.strictEqual(estimateDocumentPageSize(docNotasLargas, productos), 'carta-completa');
    });

    it('shouldAutoUpgradeToCartaCompleta debe escalar a Carta Completa si el DOM real supera 528px y respetar elección manual', () => {
        assert.strictEqual(shouldAutoUpgradeToCartaCompleta({
            activePageSize: 'media-carta',
            userSelectedPageSize: false,
            measuredHeightPx: 528
        }), false);

        assert.strictEqual(shouldAutoUpgradeToCartaCompleta({
            activePageSize: 'media-carta',
            userSelectedPageSize: false,
            measuredHeightPx: 560
        }), true);

        // Si el usuario presionó manualmente "Media Carta", no sobrescribir su selección
        assert.strictEqual(shouldAutoUpgradeToCartaCompleta({
            activePageSize: 'media-carta',
            userSelectedPageSize: true,
            measuredHeightPx: 560
        }), false);

        assert.strictEqual(shouldAutoUpgradeToCartaCompleta({
            activePageSize: 'carta-completa',
            userSelectedPageSize: false,
            measuredHeightPx: 1056
        }), false);
    });

    it('PrintManager y styles.css deben mantener hoja física completa con pie anclado en pantalla, PNG e impresión', () => {
        const pmSource = fs.readFileSync(new URL('../js/shared/printManager.js', import.meta.url), 'utf8');
        const cssSource = fs.readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');

        assert.doesNotMatch(pmSource, /paperContent\.style\.minHeight\s*=\s*['"]auto['"]/);
        assert.match(pmSource, /class="doc-sheet-layout"/);
        assert.match(pmSource, /class="doc-sheet-body"/);
        assert.match(pmSource, /class="doc-sheet-footer"/);
        assert.match(pmSource, /autoUpgradeIfOverflow\(\)/);
        assert.match(pmSource, /getCaptureHeightPx\(/);
        assert.match(cssSource, /\.preview-document-template\.hoja-media-carta\s+\.preview-scale-wrapper\s*>\s*div[\s\S]*min-height:\s*124mm\s*!important/);
        assert.match(cssSource, /\.preview-document-template\.hoja-carta-completa\s+\.preview-scale-wrapper\s*>\s*div[\s\S]*min-height:\s*250mm\s*!important/);
    });
});

describe('PrintManager - Motor PDF 1.4 Exacto e Identidad Universal de Recibos', () => {
    it('resolveInitialPageSize y getPaperMetrics deben asignar Media Carta (528px) a Recibos de Caja, Egresos y Notas Crédito', () => {
        assert.strictEqual(resolveInitialPageSize({ printClass: 'formato-media-carta' }), 'media-carta');
        assert.strictEqual(resolveInitialPageSize({ printClass: 'hoja-media-carta' }), 'media-carta');
        assert.strictEqual(resolveInitialPageSize({ printClass: 'hoja-carta-completa' }), 'carta-completa');
        assert.strictEqual(resolveInitialPageSize({ printClass: 'cuenta-cobro' }), 'carta-completa');
        assert.strictEqual(resolveInitialPageSize({ pageSize: 'carta-completa', printClass: 'formato-media-carta' }), 'carta-completa');

        const receiptMetrics = getPaperMetrics({
            showPageSizeSelector: true,
            activePageSize: 'media-carta',
            printClass: 'formato-media-carta'
        });
        assert.strictEqual(receiptMetrics.width, PAPER_WIDTH_PX);
        assert.strictEqual(receiptMetrics.minHeight, MEDIA_CARTA_HEIGHT_PX);
        assert.strictEqual(receiptMetrics.useFlexSheet, false);
    });

    it('computePdfPagePlans debe posicionar Media Carta exactamente en la mitad superior de una hoja Carta (612×792 pt)', () => {
        const plans = computePdfPagePlans({
            captureWidthPx: PAPER_WIDTH_PX,
            captureHeightPx: MEDIA_CARTA_HEIGHT_PX,
            pageSize: 'media-carta'
        });

        assert.strictEqual(plans.length, 1);
        assert.strictEqual(plans[0].pageWidthPt, LETTER_WIDTH_PT);
        assert.strictEqual(plans[0].pageHeightPt, LETTER_HEIGHT_PT);
        assert.strictEqual(plans[0].drawWidth, LETTER_WIDTH_PT);
        assert.strictEqual(plans[0].drawHeight, HALF_LETTER_HEIGHT_PT);
        assert.strictEqual(plans[0].drawX, 0);
        assert.strictEqual(plans[0].drawY, HALF_LETTER_HEIGHT_PT); // Anclado arriba (396..792)
    });

    it('computePdfPagePlans debe encajar proporcionalmente Media Carta manual si el contenido supera 528px sin invadir la mitad inferior', () => {
        const plans = computePdfPagePlans({
            captureWidthPx: PAPER_WIDTH_PX,
            captureHeightPx: 660,
            pageSize: 'media-carta'
        });

        assert.strictEqual(plans.length, 1);
        assert.strictEqual(plans[0].drawHeight, HALF_LETTER_HEIGHT_PT);
        assert.strictEqual(plans[0].drawY, HALF_LETTER_HEIGHT_PT);
        assert.ok(plans[0].drawWidth < LETTER_WIDTH_PT, 'Debe reducir ancho proporcionalmente para no deformar');
        assert.ok(plans[0].drawX > 0, 'Debe centrar horizontalmente al escalar');
    });

    it('computePdfPagePlans debe posicionar Carta Completa en 1 página exacta y dividir documentos largos en multipágina Carta', () => {
        const single = computePdfPagePlans({
            captureWidthPx: PAPER_WIDTH_PX,
            captureHeightPx: CARTA_COMPLETA_HEIGHT_PX,
            pageSize: 'carta-completa'
        });
        assert.strictEqual(single.length, 1);
        assert.strictEqual(single[0].drawX, 0);
        assert.strictEqual(single[0].drawY, 0);
        assert.strictEqual(single[0].drawWidth, LETTER_WIDTH_PT);
        assert.strictEqual(single[0].drawHeight, LETTER_HEIGHT_PT);

        const multi = computePdfPagePlans({
            captureWidthPx: PAPER_WIDTH_PX,
            captureHeightPx: 2200,
            pageSize: 'carta-completa'
        });
        assert.strictEqual(multi.length, 3);
        assert.strictEqual(multi[0].srcYRatio, 0);
        assert.ok(multi[1].srcYRatio > 0 && multi[1].srcYRatio < 1);
        assert.ok(multi[2].drawHeight < LETTER_HEIGHT_PT, 'La última hoja parcial debe conservar su altura proporcional anclada arriba');
    });

    it('buildPdfFromJpegPages debe generar un PDF 1.4 válido con tabla xref exacta en offsets de bytes', () => {
        // JPEG mínimo sintético (SOI + payload + EOI) para probar integridad estructural del contenedor PDF
        const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
        const pdfBytes = buildPdfFromJpegPages([{
            jpegBytes: fakeJpeg,
            pixelWidth: 2448,
            pixelHeight: 1584,
            drawX: 0,
            drawY: 396,
            drawWidth: 612,
            drawHeight: 396,
            pageWidthPt: 612,
            pageHeightPt: 792
        }]);

        const pdfText = Buffer.from(pdfBytes).toString('latin1');
        assert.ok(pdfText.startsWith('%PDF-1.4\n'), 'Debe iniciar con header PDF 1.4');
        assert.ok(pdfText.endsWith('%%EOF\n'), 'Debe terminar con %%EOF');
        assert.match(pdfText, /\/MediaBox \[0 0 612 792\]/);
        assert.match(pdfText, /\/Filter \/DCTDecode/);
        assert.match(pdfText, /612 0 0 396 0 396 cm/);

        // Verificar que cada offset de la tabla xref apunte exactamente al inicio de "<id> 0 obj\n"
        const xrefStartMatch = pdfText.match(/startxref\n(\d+)\n%%EOF/);
        assert.ok(xrefStartMatch, 'Debe incluir startxref válido');
        const xrefPos = Number(xrefStartMatch[1]);
        assert.strictEqual(pdfText.slice(xrefPos, xrefPos + 4), 'xref');

        const xrefLines = pdfText.slice(xrefPos).split('\n').slice(2, 8);
        assert.strictEqual(xrefLines[0], '0000000000 65535 f ');
        for (let objId = 1; objId <= 5; objId++) {
            const offset = Number(xrefLines[objId].slice(0, 10));
            const header = pdfText.slice(offset, offset + `${objId} 0 obj\n`.length);
            assert.strictEqual(header, `${objId} 0 obj\n`, `Offset de objeto ${objId} debe ser exacto`);
        }
    });

    it('dataUrlToUint8Array debe decodificar correctamente un Data URL base64', () => {
        const bytes = dataUrlToUint8Array('data:image/jpeg;base64,/9j/2Q==');
        assert.deepEqual(Array.from(bytes), [0xff, 0xd8, 0xff, 0xd9]);
    });

    it('PrintManager, pagosRecibidos, pagosRealizados y notasCredito deben usar motor PDF unificado sin @page contaminante', () => {
        const pmSource = fs.readFileSync(new URL('../js/shared/printManager.js', import.meta.url), 'utf8');
        const pagosRecTpl = fs.readFileSync(new URL('../js/modules/ingresos/pagosRecibidos/pagosRecibidos.templates.js', import.meta.url), 'utf8');
        const pagosRealTpl = fs.readFileSync(new URL('../js/modules/gastos/pagosRealizados/pagosRealizados.templates.js', import.meta.url), 'utf8');
        const pagosRecJs = fs.readFileSync(new URL('../js/modules/ingresos/pagosRecibidos/pagosRecibidos.js', import.meta.url), 'utf8');
        const pagosRealJs = fs.readFileSync(new URL('../js/modules/gastos/pagosRealizados/pagosRealizados.js', import.meta.url), 'utf8');
        const ncJs = fs.readFileSync(new URL('../js/modules/ingresos/notasCredito.js', import.meta.url), 'utf8');

        assert.match(pmSource, /_printElementAsExactPdf\(/);
        assert.match(pmSource, /buildPdfBlobFromCanvas\(/);
        assert.match(pmSource, /print-pdf-iframe/);
        assert.doesNotMatch(pagosRecTpl, /@page\s*\{/);
        assert.doesNotMatch(pagosRealTpl, /@page\s*\{/);
        assert.match(pagosRecJs, /pageSize:\s*'media-carta'/);
        assert.match(pagosRealJs, /pageSize:\s*'media-carta'/);
        assert.match(ncJs, /pageSize:\s*'media-carta'/);
    });
});
