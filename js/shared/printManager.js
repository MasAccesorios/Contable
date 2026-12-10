import DB, { getLocalDate } from '../core/db.js';
import { supabase } from '../core/supabase.js';
import { numeroALetras } from './numeroALetras.js';
import { CoreActions } from './crud.js';
import { escapeHtml } from './formatters.js';
import { buildEstadoCuentaWhatsAppText, normalizeWhatsAppPhone } from './cobranzaUtils.js';
import { copyImageToClipboard } from './clipboardUtils.js';
import {
    PAPER_WIDTH_PX,
    estimateDocumentPageSize,
    resolveInitialPageSize,
    getPaperMetrics,
    shouldAutoUpgradeToCartaCompleta,
    getCaptureHeightPx
} from './printLayoutUtils.js';
import { buildPdfBlobFromCanvas } from './printPdfUtils.js';
/**
 * GESTOR DE IMPRESIÓN DINÁMICA (MEDIA HOJA / HOJA COMPLETA)
 * Single Source of Truth: Vista Previa, WhatsApp, Copiar imagen, Descargar e Impresión Física
 * comparten exactamente el mismo lienzo renderizado (816px) y formato físico Carta/Media Carta.
 */


export const PrintManager = {
    _activePdfUrl: null,
    _activePdfCleanupTimer: null,

    _cleanupPdfPrintFrame() {
        if (this._activePdfCleanupTimer) {
            clearTimeout(this._activePdfCleanupTimer);
            this._activePdfCleanupTimer = null;
        }
        const prevFrame = document.getElementById('print-pdf-iframe');
        if (prevFrame) prevFrame.remove();
        if (this._activePdfUrl) {
            try { URL.revokeObjectURL(this._activePdfUrl); } catch (_) {}
            this._activePdfUrl = null;
        }
    },

    async _ensureHtml2Canvas() {
        if (window.html2canvas) return window.html2canvas;
        await new Promise((resolve, reject) => {
            const existing = document.querySelector('script[data-html2canvas-loader="1"]');
            if (existing) {
                existing.addEventListener('load', resolve, { once: true });
                existing.addEventListener('error', () => reject(new Error('No se pudo cargar html2canvas')), { once: true });
                return;
            }
            const script = document.createElement('script');
            script.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
            script.dataset.html2canvasLoader = '1';
            script.onload = resolve;
            script.onerror = () => reject(new Error('No se pudo cargar html2canvas'));
            document.head.appendChild(script);
        });
        if (!window.html2canvas) {
            throw new Error('html2canvas no disponible tras carga');
        }
        return window.html2canvas;
    },

    async _waitForFonts(timeoutMs = 1500) {
        if (!document.fonts || !document.fonts.ready) return;
        await Promise.race([
            document.fonts.ready.catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, timeoutMs))
        ]);
    },

    async _captureElementToCanvas(paperEl, { minHeight, scale = 2 } = {}) {
        const html2canvas = await this._ensureHtml2Canvas();
        await Promise.all([
            this._waitForImages(paperEl),
            this._waitForFonts()
        ]);

        const captureHeight = getCaptureHeightPx({
            minHeight,
            scrollHeight: paperEl.scrollHeight,
            offsetHeight: paperEl.offsetHeight
        });

        const canvas = await html2canvas(paperEl, {
            scale,
            useCORS: true,
            backgroundColor: '#ffffff',
            width: PAPER_WIDTH_PX,
            height: captureHeight,
            windowWidth: PAPER_WIDTH_PX + 40,
            windowHeight: captureHeight + 40
        });

        return { canvas, captureHeight };
    },

    async _printPdfBlob(pdfBlob) {
        this._cleanupPdfPrintFrame();
        const pdfUrl = URL.createObjectURL(pdfBlob);
        this._activePdfUrl = pdfUrl;

        const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
        if (isMobile) {
            const win = window.open(pdfUrl, '_blank');
            if (win) {
                this._activePdfCleanupTimer = setTimeout(() => this._cleanupPdfPrintFrame(), 180000);
                return true;
            }
            this._cleanupPdfPrintFrame();
            return false;
        }

        return new Promise((resolve) => {
            const iframe = document.createElement('iframe');
            iframe.id = 'print-pdf-iframe';
            iframe.title = 'Documento para impresión';
            iframe.style.position = 'fixed';
            iframe.style.left = '-10px';
            iframe.style.top = '-10px';
            iframe.style.width = '1px';
            iframe.style.height = '1px';
            iframe.style.opacity = '0.01';
            iframe.style.border = '0';
            iframe.style.pointerEvents = 'none';

            let settled = false;
            const finish = (ok) => {
                if (settled) return;
                settled = true;
                clearTimeout(loadTimeout);
                if (ok) {
                    // Mantener el Blob URL vivo mientras el usuario interactúa con el diálogo de impresión
                    this._activePdfCleanupTimer = setTimeout(() => this._cleanupPdfPrintFrame(), 180000);
                } else {
                    this._cleanupPdfPrintFrame();
                }
                resolve(ok);
            };

            const loadTimeout = setTimeout(() => finish(false), 6000);

            iframe.onload = () => {
                setTimeout(() => {
                    try {
                        if (!iframe.contentWindow) {
                            finish(false);
                            return;
                        }
                        iframe.contentWindow.focus();
                        iframe.contentWindow.print();
                        finish(true);
                    } catch (err) {
                        console.warn('Error al invocar impresión desde iframe PDF:', err);
                        finish(false);
                    }
                }, 250);
            };

            iframe.onerror = () => finish(false);

            document.body.appendChild(iframe);
            iframe.src = pdfUrl;
        });
    },

    async _printElementAsExactPdf(paperEl, { pageSize, minHeight, userSelectedPageSize = false } = {}) {
        const { canvas, captureHeight } = await this._captureElementToCanvas(paperEl, {
            minHeight,
            scale: 3 // ~288 DPI sobre hoja Carta (8.5 in) para nitidez láser
        });
        const effectivePageSize = (!userSelectedPageSize && pageSize === 'media-carta' && captureHeight > 560)
            ? 'carta-completa'
            : pageSize;
        const pdfBlob = buildPdfBlobFromCanvas(canvas, {
            captureWidthPx: PAPER_WIDTH_PX,
            captureHeightPx: captureHeight,
            pageSize: effectivePageSize,
            jpegQuality: 0.96
        });
        return this._printPdfBlob(pdfBlob);
    },

    _fallbackDirectHtmlPrint(innerHtmlContent, printClass, pageSize) {
        const oldPrintContainer = document.getElementById('print-document-render');
        if (oldPrintContainer) oldPrintContainer.remove();

        const printContainer = document.createElement('div');
        printContainer.id = 'print-document-render';
        printContainer.className = `print-document-template ${printClass}`;
        printContainer.innerHTML = innerHtmlContent;
        document.body.appendChild(printContainer);

        if (pageSize) this._injectPageSizeStyle(pageSize);

        const cleanupPrint = () => {
            if (document.body.contains(printContainer)) printContainer.remove();
            this._removePageSizeStyle();
            window.removeEventListener('afterprint', cleanupPrint);
        };
        window.addEventListener('afterprint', cleanupPrint);

        if (window._crudPrintCleanupFallback) clearTimeout(window._crudPrintCleanupFallback);
        window._crudPrintCleanupFallback = setTimeout(cleanupPrint, 15000);

        this._waitForImages(printContainer).then(() => {
            window.print();
        });
    },

    _injectPageSizeStyle(pageSize) {
        const prev = document.getElementById('print-page-override');
        if (prev) prev.remove();
        if (!pageSize) return;

        const style = document.createElement('style');
        style.id = 'print-page-override';
        style.textContent = pageSize === 'media-carta'
            ? '@media print { @page { size: letter portrait; margin: 7mm 12mm; } }'
            : '@media print { @page { size: letter portrait; margin: 12mm 14mm; } }';
        document.head.appendChild(style);
    },

    _removePageSizeStyle() {
        const prev = document.getElementById('print-page-override');
        if (prev) prev.remove();
    },

    async _waitForImages(rootEl, timeoutMs = 2500) {
        if (!rootEl) return;
        const imgs = Array.from(rootEl.querySelectorAll('img'));
        if (imgs.length === 0) return;

        await Promise.all(imgs.map((img) => {
            if (img.complete && img.naturalWidth > 0) {
                return typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve();
            }
            return new Promise((resolve) => {
                let done = false;
                const finish = () => {
                    if (done) return;
                    done = true;
                    clearTimeout(timer);
                    if (typeof img.decode === 'function' && img.naturalWidth > 0) {
                        img.decode().catch(() => {}).finally(resolve);
                    } else {
                        resolve();
                    }
                };
                const timer = setTimeout(finish, timeoutMs);
                img.addEventListener('load', finish, { once: true });
                img.addEventListener('error', finish, { once: true });
            });
        }));
    },

    _renderPreviewShell(innerHtmlContent, options) {
        const { mode, fileName, title = 'Documento', printClass = 'hoja-dinamica', pageSize = null, showPageSizeSelector = false, shareText = 'Adjunto el documento solicitado.', phone = '' } = options;
        let activePageSize = resolveInitialPageSize({ pageSize, printClass });

        if (mode === 'print') {
            if (typeof window.cleanupFloatingElements === 'function') {
                window.cleanupFloatingElements();
            }

            // Renderizar en lienzo offscreen idéntico al de Vista Previa / WhatsApp para imprimir PDF exacto
            const host = document.createElement('div');
            host.style.position = 'fixed';
            host.style.left = '-10000px';
            host.style.top = '0';
            host.style.width = `${PAPER_WIDTH_PX}px`;
            host.style.pointerEvents = 'none';
            host.style.opacity = '0';
            host.style.zIndex = '-9999';

            const offscreenPaper = document.createElement('div');
            const applyOffscreenMetrics = (size) => {
                const metrics = getPaperMetrics({ showPageSizeSelector, activePageSize: size, printClass });
                offscreenPaper.style.width = `${metrics.width}px`;
                offscreenPaper.style.minHeight = `${metrics.minHeight}px`;
                offscreenPaper.style.padding = metrics.padding;
                offscreenPaper.style.boxSizing = 'border-box';
                offscreenPaper.style.backgroundColor = '#ffffff';
                offscreenPaper.style.fontFamily = "'Inter', sans-serif";
                offscreenPaper.style.color = '#212529';
                offscreenPaper.style.position = 'relative';
                if (metrics.useFlexSheet) {
                    offscreenPaper.style.display = 'flex';
                    offscreenPaper.style.flexDirection = 'column';
                }
                return metrics;
            };

            let currentMetrics = applyOffscreenMetrics(activePageSize);
            offscreenPaper.innerHTML = innerHtmlContent;
            host.appendChild(offscreenPaper);
            document.body.appendChild(host);

            (async () => {
                try {
                    await Promise.all([
                        this._waitForImages(offscreenPaper),
                        this._waitForFonts()
                    ]);

                    const measuredHeight = Math.ceil(offscreenPaper.scrollHeight || offscreenPaper.offsetHeight || 0);
                    if (shouldAutoUpgradeToCartaCompleta({
                        activePageSize,
                        userSelectedPageSize: false,
                        measuredHeightPx: measuredHeight
                    })) {
                        activePageSize = 'carta-completa';
                        currentMetrics = applyOffscreenMetrics(activePageSize);
                    }

                    const printed = await this._printElementAsExactPdf(offscreenPaper, {
                        pageSize: activePageSize,
                        minHeight: currentMetrics.minHeight
                    });
                    if (!printed) {
                        this._fallbackDirectHtmlPrint(innerHtmlContent, printClass, activePageSize);
                    }
                } catch (err) {
                    console.warn('No se pudo generar PDF exacto para impresión directa, usando fallback HTML:', err);
                    this._fallbackDirectHtmlPrint(innerHtmlContent, printClass, activePageSize);
                } finally {
                    if (document.body.contains(host)) host.remove();
                }
            })();
            return;
        }

        const oldContainer = document.querySelector('.print-document-template, #print-view-container');
        if (oldContainer) oldContainer.remove();

        const container = document.createElement('div');
        container.id = 'print-view-container';
        container.className = `preview-document-template ${printClass}`;
        container.innerHTML = innerHtmlContent;

        document.body.appendChild(container);

        if (mode === 'preview') {
            container.style.position = 'fixed';
            container.style.top = '0';
            container.style.left = '0';
            container.style.width = '100vw';
            container.style.height = '100vh';
            container.style.zIndex = '1060';
            container.style.overflowY = 'auto';
            container.style.backgroundColor = '#f8f9fa';
            container.style.padding = '0';
            
            const closeHeader = document.createElement('div');
            closeHeader.className = 'no-print';
            closeHeader.style.position = 'sticky';
            closeHeader.style.top = '0';
            closeHeader.style.zIndex = '1070';
            closeHeader.style.backgroundColor = '#fff';
            closeHeader.style.padding = '15px';
            closeHeader.style.textAlign = 'center';
            closeHeader.style.borderBottom = '1px solid #dee2e6';
            closeHeader.style.boxShadow = '0 2px 4px rgba(0,0,0,0.1)';
            const sizeSelectorHtml = showPageSizeSelector ? `
                    <div class="btn-group btn-group-sm align-self-center me-2" role="group" aria-label="Tamaño de impresión">
                        <button type="button" class="btn ${activePageSize === 'media-carta' ? 'btn-dark' : 'btn-outline-secondary'} btn-size-media-carta" title="Media Carta (215.9 × 139.7 mm)">Media Carta</button>
                        <button type="button" class="btn ${activePageSize === 'carta-completa' ? 'btn-dark' : 'btn-outline-secondary'} btn-size-carta-completa" title="Carta Completa Vertical (215.9 × 279.4 mm)">Carta Completa</button>
                    </div>` : '';
            closeHeader.innerHTML = `
                <div class="d-flex justify-content-center align-items-center gap-2 flex-wrap">
                    ${sizeSelectorHtml}
                    <button class="btn btn-success btn-whatsapp-preview" title="Enviar reporte por WhatsApp"><i class="bi bi-whatsapp me-1"></i>WhatsApp</button>
                    <button class="btn btn-outline-primary btn-copiar-imagen-preview" title="Copiar imagen del documento al portapapeles"><i class="bi bi-clipboard me-1"></i>Copiar imagen</button>
                    <button class="btn btn-primary btn-compartir-preview" title="Compartir o descargar imagen"><i class="bi bi-share me-1"></i>Compartir / Descargar</button>
                    <button class="btn btn-light border btn-imprimir-preview" title="Imprimir documento"><i class="bi bi-printer me-1"></i>Imprimir</button>
                    <button class="btn btn-danger btn-cerrar-preview" title="Cerrar vista"><i class="bi bi-x-circle me-1"></i>Cerrar</button>
                </div>
            `;

            let cachedShareFile = null;
            let paperContent;
            let scaleWrapper;
            let applyResponsiveScale = null;
            let cleanupPreview = null;
            let precacheVersion = 0;
            let userSelectedPageSize = false;

            const btnMedia = showPageSizeSelector ? closeHeader.querySelector('.btn-size-media-carta') : null;
            const btnCarta = showPageSizeSelector ? closeHeader.querySelector('.btn-size-carta-completa') : null;

            const applyPaperDimensions = () => {
                if (!paperContent) return;
                const metrics = getPaperMetrics({ showPageSizeSelector, activePageSize, printClass });
                paperContent.style.width = `${metrics.width}px`;
                paperContent.style.minHeight = `${metrics.minHeight}px`;
                paperContent.style.padding = metrics.padding;
                if (metrics.useFlexSheet) {
                    paperContent.style.display = 'flex';
                    paperContent.style.flexDirection = 'column';
                }
            };

            const syncPageSizeUI = (newSize) => {
                activePageSize = newSize;
                container.classList.remove('hoja-media-carta', 'hoja-carta-completa');
                container.classList.add(newSize === 'media-carta' ? 'hoja-media-carta' : 'hoja-carta-completa');
                if (btnMedia) {
                    btnMedia.className = `btn ${newSize === 'media-carta' ? 'btn-dark' : 'btn-outline-secondary'} btn-size-media-carta`;
                }
                if (btnCarta) {
                    btnCarta.className = `btn ${newSize === 'carta-completa' ? 'btn-dark' : 'btn-outline-secondary'} btn-size-carta-completa`;
                }
                applyPaperDimensions();
            };

            const autoUpgradeIfOverflow = () => {
                if (!showPageSizeSelector || !paperContent) return false;
                if (userSelectedPageSize || activePageSize !== 'media-carta') return false;
                const measuredHeight = Math.ceil(paperContent.scrollHeight || paperContent.offsetHeight || 0);
                if (shouldAutoUpgradeToCartaCompleta({
                    activePageSize,
                    userSelectedPageSize,
                    measuredHeightPx: measuredHeight
                })) {
                    syncPageSizeUI('carta-completa');
                    return true;
                }
                return false;
            };

            if (showPageSizeSelector) {
                const updateSizeUI = (newSize) => {
                    userSelectedPageSize = true;
                    if (activePageSize === newSize) return;
                    syncPageSizeUI(newSize);
                    if (typeof applyResponsiveScale === 'function') applyResponsiveScale();
                    cachedShareFile = null;
                    resetCopyButton();
                    if (btnCopiarImagen) btnCopiarImagen.disabled = true;
                    btnCompartir.disabled = true;
                    btnCompartir.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Preparando...';
                    precacheShareImage();
                };
                btnMedia?.addEventListener('click', () => updateSizeUI('media-carta'));
                btnCarta?.addEventListener('click', () => updateSizeUI('carta-completa'));
            }
            
            closeHeader.querySelector('.btn-cerrar-preview').addEventListener('click', () => {
                if (typeof cleanupPreview === 'function') cleanupPreview();
                this._removePageSizeStyle();
                this._cleanupPdfPrintFrame();
                container.remove();
            });

            const btnImprimir = closeHeader.querySelector('.btn-imprimir-preview');
            const originalImprimirHtml = btnImprimir ? btnImprimir.innerHTML : '';
            let isPrintingPdf = false;
            btnImprimir?.addEventListener('click', async () => {
                if (isPrintingPdf) return;
                isPrintingPdf = true;
                btnImprimir.disabled = true;
                btnImprimir.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Preparando...';

                const oldScrollTop = container.scrollTop;
                const savedTransform = paperContent?.style.transform;
                const savedOrigin = paperContent?.style.transformOrigin;
                let printedViaPdf = false;

                try {
                    container.scrollTop = 0;
                    if (paperContent) {
                        paperContent.style.transform = 'none';
                        paperContent.style.transformOrigin = 'top center';
                    }

                    await Promise.all([
                        this._waitForImages(paperContent),
                        this._waitForFonts()
                    ]);
                    autoUpgradeIfOverflow();

                    const paperMetrics = getPaperMetrics({ showPageSizeSelector, activePageSize, printClass });
                    printedViaPdf = await this._printElementAsExactPdf(paperContent, {
                        pageSize: activePageSize,
                        minHeight: paperMetrics.minHeight,
                        userSelectedPageSize
                    });
                } catch (err) {
                    console.warn('Error generando PDF de impresión exacta, usando fallback HTML:', err);
                    printedViaPdf = false;
                } finally {
                    if (paperContent && savedTransform !== undefined) paperContent.style.transform = savedTransform;
                    if (paperContent && savedOrigin !== undefined) paperContent.style.transformOrigin = savedOrigin;
                    container.scrollTop = oldScrollTop;
                    if (typeof applyResponsiveScale === 'function') applyResponsiveScale();
                    btnImprimir.innerHTML = originalImprimirHtml;
                    btnImprimir.disabled = false;
                    isPrintingPdf = false;
                }

                if (printedViaPdf) return;

                // Fallback HTML en caso de bloqueo offline sin html2canvas
                await this._waitForImages(paperContent);
                closeHeader.classList.add('d-none');
                const prevTransform = paperContent?.style.transform;
                const prevOrigin = paperContent?.style.transformOrigin;
                const prevW = scaleWrapper?.style.width;
                const prevH = scaleWrapper?.style.height;
                if (paperContent) {
                    paperContent.style.transform = 'none';
                    paperContent.style.transformOrigin = 'top center';
                }
                if (scaleWrapper) {
                    scaleWrapper.style.width = '100%';
                    scaleWrapper.style.height = 'auto';
                }
                if (showPageSizeSelector || pageSize) {
                    this._injectPageSizeStyle(activePageSize);
                }
                const restoreAfterPrint = () => {
                    this._removePageSizeStyle();
                    closeHeader.classList.remove('d-none');
                    if (paperContent && prevTransform !== undefined) paperContent.style.transform = prevTransform;
                    if (paperContent && prevOrigin !== undefined) paperContent.style.transformOrigin = prevOrigin;
                    if (scaleWrapper && prevW !== undefined) scaleWrapper.style.width = prevW;
                    if (scaleWrapper && prevH !== undefined) scaleWrapper.style.height = prevH;
                    if (typeof applyResponsiveScale === 'function') applyResponsiveScale();
                    window.removeEventListener('afterprint', restoreAfterPrint);
                };
                window.addEventListener('afterprint', restoreAfterPrint);
                window.print();
            });
            
            const btnCompartir = closeHeader.querySelector('.btn-compartir-preview');
            const originalCompartirHtml = btnCompartir.innerHTML;
            const btnCopiarImagen = closeHeader.querySelector('.btn-copiar-imagen-preview');
            const originalCopiarHtml = btnCopiarImagen ? btnCopiarImagen.innerHTML : '';
            let copyFeedbackTimer = null;
            let isCopyingImage = false;

            const resetCopyButton = () => {
                if (copyFeedbackTimer) {
                    clearTimeout(copyFeedbackTimer);
                    copyFeedbackTimer = null;
                }
                if (!btnCopiarImagen) return;
                btnCopiarImagen.classList.remove('btn-success');
                btnCopiarImagen.classList.add('btn-outline-primary');
                btnCopiarImagen.innerHTML = originalCopiarHtml;
            };
            
            btnCompartir.disabled = true;
            btnCompartir.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Preparando...';
            if (btnCopiarImagen) btnCopiarImagen.disabled = true;
            
            const precacheShareImage = async () => {
                const currentVersion = ++precacheVersion;
                try {
                    await this._ensureHtml2Canvas();
                    await Promise.all([
                        this._waitForImages(paperContent),
                        this._waitForFonts()
                    ]);
                    const oldScrollTop = container.scrollTop;
                    container.scrollTop = 0;
                    
                    // Desactivar temporalmente el escalado visual para capturar en resolución nativa HD (816px)
                    const savedTransform = paperContent.style.transform;
                    const savedOrigin = paperContent.style.transformOrigin;
                    paperContent.style.transform = 'none';
                    paperContent.style.transformOrigin = 'top center';

                    // Si tras cargar imágenes/fuentes el contenido supera Media Carta (528px), escalar a Carta Completa
                    autoUpgradeIfOverflow();

                    const paperMetrics = getPaperMetrics({ showPageSizeSelector, activePageSize, printClass });
                    const captureHeight = getCaptureHeightPx({
                        minHeight: paperMetrics.minHeight,
                        scrollHeight: paperContent.scrollHeight,
                        offsetHeight: paperContent.offsetHeight
                    });

                    let canvas;
                    try {
                        canvas = await window.html2canvas(paperContent, { 
                            scale: 2,
                            useCORS: true,
                            backgroundColor: '#ffffff',
                            width: PAPER_WIDTH_PX,
                            height: captureHeight,
                            windowWidth: PAPER_WIDTH_PX + 40,
                            windowHeight: captureHeight + 40
                        });
                    } finally {
                        paperContent.style.transform = savedTransform;
                        paperContent.style.transformOrigin = savedOrigin;
                        if (typeof applyResponsiveScale === 'function') applyResponsiveScale();
                    }
                    
                    container.scrollTop = oldScrollTop;
                    if (currentVersion !== precacheVersion) return;
                    
                    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
                    if (!blob) throw new Error('Error al generar imagen');
                    
                    cachedShareFile = new File([blob], fileName, { type: 'image/png' });
                    
                    btnCompartir.innerHTML = originalCompartirHtml;
                    btnCompartir.disabled = false;
                    if (btnCopiarImagen) {
                        resetCopyButton();
                        btnCopiarImagen.disabled = false;
                    }
                    
                } catch (err) {
                    if (currentVersion !== precacheVersion) return;
                    console.error('Error precargando imagen de compartir:', err);
                    btnCompartir.innerHTML = '<i class="bi bi-exclamation-triangle me-1"></i>Error al preparar';
                    if (btnCopiarImagen) {
                        resetCopyButton();
                        btnCopiarImagen.disabled = true;
                    }
                    if (window.CoreActions) {
                        window.CoreActions.showWarningModal('No se pudo generar la imagen para compartir. Por favor verifica tu conexión a internet o intenta de nuevo.');
                    } else {
                        alert('No se pudo generar la imagen para compartir. Por favor verifica tu conexión a internet.');
                    }
                }
            };
            
            if (typeof window.cleanupFloatingElements === 'function') {
                window.cleanupFloatingElements();
            }

            setTimeout(precacheShareImage, 100);

            const btnWhatsApp = closeHeader.querySelector('.btn-whatsapp-preview');
            btnWhatsApp?.addEventListener('click', async () => {
                let targetPhone = phone;
                if (!targetPhone) {
                    const promptVal = prompt(`Ingresa el número de WhatsApp para enviar ${title || 'el documento'} (ej: 3001234567):`);
                    if (!promptVal) return;
                    targetPhone = promptVal;
                }
                const cleanPhone = normalizeWhatsAppPhone(targetPhone);
                if (!cleanPhone) {
                    if (window.CoreActions) {
                        window.CoreActions.showWarningModal('El número de teléfono ingresado no es válido.');
                    } else {
                        alert('El número de teléfono ingresado no es válido.');
                    }
                    return;
                }

                // En móvil/tablet con soporte nativo de compartir archivos, enviar la imagen física directo
                if (!cachedShareFile && typeof precacheShareImage === 'function') {
                    try {
                        await precacheShareImage();
                    } catch (e) {
                        console.log('Esperando precacheShareImage...', e);
                    }
                }

                if (cachedShareFile && navigator.canShare && navigator.canShare({ files: [cachedShareFile] })) {
                    try {
                        await navigator.share({
                            title: title,
                            text: shareText,
                            files: [cachedShareFile]
                        });
                        return;
                    } catch (err) {
                        if (err.name === 'AbortError') return;
                    }
                }

                // En PC: copiar la imagen física al portapapeles; si falla, descargarla para adjuntar
                let copiadaAlPortapapeles = false;
                if (cachedShareFile) {
                    const copyRes = await copyImageToClipboard(cachedShareFile);
                    copiadaAlPortapapeles = copyRes.ok;
                    if (!copyRes.ok && copyRes.error) {
                        console.log('Clipboard image write no soportado o denegado', copyRes.error);
                    }
                }

                if (copiadaAlPortapapeles) {
                    if (typeof CoreActions?.showToast === 'function') {
                        CoreActions.showToast('Imagen del documento copiada. Pégala en WhatsApp con Ctrl+V.');
                    }
                } else if (cachedShareFile) {
                    const url = URL.createObjectURL(cachedShareFile);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = fileName;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                    if (typeof CoreActions?.showToast === 'function') {
                        CoreActions.showToast('Imagen descargada para adjuntar en WhatsApp.');
                    }
                }

                const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(shareText || '')}`;
                window.open(waUrl, '_blank', 'noopener,noreferrer');
            });
            
            btnCopiarImagen?.addEventListener('click', async () => {
                if (isCopyingImage) return;
                isCopyingImage = true;
                btnCopiarImagen.disabled = true;

                try {
                    if (!cachedShareFile) {
                        await precacheShareImage();
                    }
                    if (!cachedShareFile) return;

                    const copyRes = await copyImageToClipboard(cachedShareFile);
                    if (copyRes.ok) {
                        if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
                        btnCopiarImagen.classList.remove('btn-outline-primary');
                        btnCopiarImagen.classList.add('btn-success');
                        btnCopiarImagen.innerHTML = '<i class="bi bi-check2 me-1"></i>¡Copiado!';
                        if (typeof CoreActions?.showToast === 'function') {
                            CoreActions.showToast('Imagen del documento copiada. Pégala con Ctrl+V.');
                        }
                        copyFeedbackTimer = setTimeout(() => {
                            resetCopyButton();
                        }, 2200);
                    } else {
                        const msg = copyRes.reason === 'unsupported'
                            ? 'Tu navegador no permite copiar imágenes directamente al portapapeles. Usa "Compartir / Descargar".'
                            : 'No se pudo copiar la imagen al portapapeles. Verifica los permisos del navegador o usa "Compartir / Descargar".';
                        if (copyRes.error) {
                            console.error('Error al copiar imagen al portapapeles:', copyRes.error);
                        }
                        if (window.CoreActions?.showWarningModal) {
                            window.CoreActions.showWarningModal(msg);
                        } else if (typeof CoreActions?.showWarningModal === 'function') {
                            CoreActions.showWarningModal(msg);
                        } else {
                            alert(msg);
                        }
                    }
                } finally {
                    isCopyingImage = false;
                    if (btnCopiarImagen) {
                        btnCopiarImagen.disabled = !cachedShareFile;
                    }
                }
            });

            btnCompartir.addEventListener('click', async () => {
                if (!cachedShareFile) return;
                
                if (navigator.canShare && navigator.canShare({ files: [cachedShareFile] })) {
                    try {
                        await navigator.share({
                            title: title,
                            text: shareText,
                            files: [cachedShareFile]
                        });
                    } catch (e) {
                        console.log('Share canceled or failed', e);
                    }
                } else {
                    const url = URL.createObjectURL(cachedShareFile);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = cachedShareFile.name;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                }
            });
            
            container.prepend(closeHeader);

            paperContent = document.createElement('div');
            applyPaperDimensions();
            paperContent.style.margin = '0 auto';
            paperContent.style.boxSizing = 'border-box';
            paperContent.style.backgroundColor = '#fff';
            paperContent.style.boxShadow = '0 0 10px rgba(0,0,0,0.1)';
            paperContent.style.fontFamily = "'Inter', sans-serif";
            paperContent.style.color = "#212529";
            paperContent.style.position = 'relative';

            while (container.childNodes.length > 1) {
                paperContent.appendChild(container.childNodes[1]);
            }

            const viewportWrapper = document.createElement('div');
            viewportWrapper.className = 'preview-viewport-wrapper';
            viewportWrapper.style.width = '100%';
            viewportWrapper.style.display = 'flex';
            viewportWrapper.style.justifyContent = 'center';
            viewportWrapper.style.padding = '20px 10px 40px 10px';
            viewportWrapper.style.boxSizing = 'border-box';
            viewportWrapper.style.overflowX = 'hidden';

            scaleWrapper = document.createElement('div');
            scaleWrapper.className = 'preview-scale-wrapper';
            scaleWrapper.style.position = 'relative';
            scaleWrapper.style.transition = 'transform 0.15s ease, width 0.15s ease, height 0.15s ease';

            scaleWrapper.appendChild(paperContent);
            viewportWrapper.appendChild(scaleWrapper);
            container.appendChild(viewportWrapper);

            autoUpgradeIfOverflow();

            const BASE_WIDTH = PAPER_WIDTH_PX;
            let isZoomed100 = false;

            applyResponsiveScale = () => {
                if (!document.body.contains(container)) return;
                const availableWidth = container.clientWidth || window.innerWidth;
                const padding = 20; // 10px de margen a cada lado
                const maxUsableWidth = Math.max(280, availableWidth - padding);

                if (availableWidth < BASE_WIDTH + padding && !isZoomed100) {
                    const scale = maxUsableWidth / BASE_WIDTH;
                    paperContent.style.transform = `scale(${scale})`;
                    paperContent.style.transformOrigin = 'top left';
                    paperContent.style.margin = '0';

                    scaleWrapper.style.width = `${Math.ceil(BASE_WIDTH * scale)}px`;
                    const contentHeight = paperContent.scrollHeight || paperContent.offsetHeight || 1056;
                    scaleWrapper.style.height = `${Math.ceil(contentHeight * scale)}px`;
                    viewportWrapper.style.overflowX = 'hidden';
                    viewportWrapper.style.justifyContent = 'center';
                    scaleWrapper.style.cursor = 'zoom-in';
                    scaleWrapper.title = 'Toca para ampliar al 100%';
                } else if (isZoomed100 && availableWidth < BASE_WIDTH + padding) {
                    paperContent.style.transform = 'none';
                    paperContent.style.transformOrigin = 'top left';
                    paperContent.style.margin = '0 10px';
                    scaleWrapper.style.width = `${BASE_WIDTH}px`;
                    scaleWrapper.style.height = 'auto';
                    viewportWrapper.style.overflowX = 'auto';
                    viewportWrapper.style.justifyContent = 'flex-start';
                    scaleWrapper.style.cursor = 'zoom-out';
                    scaleWrapper.title = 'Toca para ajustar a la pantalla';
                } else {
                    paperContent.style.transform = 'none';
                    paperContent.style.transformOrigin = 'top center';
                    paperContent.style.margin = '0 auto';
                    scaleWrapper.style.width = `${BASE_WIDTH}px`;
                    scaleWrapper.style.height = 'auto';
                    viewportWrapper.style.overflowX = 'hidden';
                    viewportWrapper.style.justifyContent = 'center';
                    scaleWrapper.style.cursor = 'default';
                    scaleWrapper.title = '';
                }
            };

            scaleWrapper.addEventListener('click', () => {
                const availableWidth = container.clientWidth || window.innerWidth;
                if (availableWidth < BASE_WIDTH + 20) {
                    isZoomed100 = !isZoomed100;
                    applyResponsiveScale();
                }
            });

            const handleResize = () => applyResponsiveScale();
            window.addEventListener('resize', handleResize);

            let ro = null;
            if (typeof ResizeObserver !== 'undefined') {
                ro = new ResizeObserver(() => applyResponsiveScale());
                ro.observe(paperContent);
            }

            cleanupPreview = () => {
                if (copyFeedbackTimer) {
                    clearTimeout(copyFeedbackTimer);
                    copyFeedbackTimer = null;
                }
                window.removeEventListener('resize', handleResize);
                if (ro) ro.disconnect();
            };

            applyResponsiveScale();
        }
    },

    printCuentaCobro(doc, mode = 'print') {
        const oldContainer = document.querySelector('.print-document-template');
        if (oldContainer) oldContainer.remove();

        const formatMoney = (val) => '$ ' + parseFloat(val || 0).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const numDisplay = doc.numero || parseInt(String(doc.id).replace(/\D/g, ''), 10) || doc.id;
        
        const rowsHtml = (doc.detalles || []).map(det => {
            const subtotal = (det.cantidad || 0) * (det.precio_unitario || 0);
            return `
                <tr style="border-bottom: 1px solid #dee2e6; font-size: 14px; color: #495057;">
                    <td style="padding: 8px 4px;">
                        <div style="font-weight: 600; color: #212529;">${escapeHtml(det.nombre) || 'Ítem sin nombre'}</div>
                        ${det.sku ? `<div style="font-size: 12px; color: #6c757d; margin-top: 3px;">SKU: ${escapeHtml(det.sku)}</div>` : ''}
                        ${det.descripcion_personalizada ? `<div style="font-size: 12px; color: #212529; margin-top: 3px;">${escapeHtml(det.descripcion_personalizada)}</div>` : ''}
                    </td>
                    <td style="padding: 8px 4px; text-align: center;">${det.cantidad}</td>
                    <td style="padding: 8px 4px; text-align: right;">${formatMoney(det.precio_unitario)}</td>
                    <td style="padding: 8px 4px; text-align: right;">${formatMoney(subtotal)}</td>
                </tr>
            `;
        }).join('');

        const htmlContent = `
            <!-- HEADER -->
            <div style="display: flex; justify-content: space-between; align-items: start; border-bottom: 2px solid #e9ecef; padding-bottom: 10px; margin-bottom: 15px;">
                <div style="width: 50%;">
                    <h1 style="color: #1a365d; font-size: 24px; margin: 0 0 10px 0; font-weight: 700;">DIEGO IZQUIERDO</h1>
                    <div style="font-size: 13px; color: #495057; line-height: 1.5;">
                        <strong style="color: #212529;">NIT:</strong> 79981638-4<br>
                        <strong style="color: #212529;">Dirección:</strong> Cra.111A No.148-50 4-1404<br>
                        <strong style="color: #212529;">Teléfono:</strong> +57 3158512091
                    </div>
                    <span style="display: inline-block; background-color: #f8f9fa; border: 1px solid #dee2e6; padding: 2px 6px; font-size: 10px; border-radius: 4px; margin-top: 8px; color: #6c757d;">No responsable de IVA</span>
                </div>
                <div style="width: 45%; text-align: right; background-color: #f8f9fa; border: 1px solid #e9ecef; border-radius: 8px; padding: 15px; box-sizing: border-box;">
                    <h2 style="color: #2b6cb0; font-size: 18px; margin: 0 0 5px 0;">CUENTA DE COBRO</h2>
                    <h3 style="color: #e53e3e; font-size: 20px; margin: 0 0 5px 0;">No. ${numDisplay}</h3>
                    <p style="font-size: 10px; color: #6c757d; margin: 0;">Documento equivalente / Cuenta original</p>
                </div>
            </div>

            <!-- CLIENT AND PAYMENT INFO -->
            <div style="display: flex; justify-content: space-between; margin-bottom: 15px;">
                <div style="width: 48%; border: 1px solid #e9ecef; border-radius: 8px; overflow: hidden;">
                    <div style="background-color: #f8f9fa; padding: 10px 15px; border-bottom: 1px solid #e9ecef;">
                        <strong style="color: #2b6cb0; font-size: 12px; letter-spacing: 0.5px;">DATOS DEL CLIENTE</strong>
                    </div>
                    <div style="padding: 10px; font-size: 14px; color: #495057;">
                        <table style="width: 100%; border-collapse: collapse;">
                            <tr><td style="padding-bottom: 5px; width: 30%; white-space: nowrap;"><strong>Razón Social:</strong></td><td style="padding-bottom: 5px; padding-left: 5px;">${escapeHtml(doc.cliente_razon_social) || ''}</td></tr>
                            <tr><td style="padding-bottom: 5px;"><strong>NIT:</strong></td><td style="padding-bottom: 5px;">${escapeHtml(doc.cliente_nit) || ''}</td></tr>
                            <tr><td style="padding-bottom: 5px;"><strong>Dirección:</strong></td><td style="padding-bottom: 5px;">${escapeHtml(doc.cliente_direccion) || ''}</td></tr>
                            <tr><td style="padding-bottom: 5px;"><strong>Ciudad:</strong></td><td style="padding-bottom: 5px;">${escapeHtml(doc.cliente_ciudad) || ''}</td></tr>
                            <tr><td style="padding-bottom: 5px;"><strong>Teléfono:</strong></td><td style="padding-bottom: 5px;">${escapeHtml(doc.cliente_telefono) || ''}</td></tr>
                            <tr><td><strong>Correo:</strong></td><td>${escapeHtml(doc.cliente_email) || ''}</td></tr>
                        </table>
                    </div>
                </div>
                <div style="width: 48%; border: 1px solid #e9ecef; border-radius: 8px; overflow: hidden;">
                    <div style="background-color: #f8f9fa; padding: 10px 15px; border-bottom: 1px solid #e9ecef;">
                        <strong style="color: #2b6cb0; font-size: 12px; letter-spacing: 0.5px;">DETALLES DEL PAGO</strong>
                    </div>
                    <div style="padding: 10px; font-size: 14px; color: #495057;">
                        <table style="width: 100%; border-collapse: collapse;">
                            <tr><td style="padding-bottom: 5px; width: 45%;"><strong>Fecha Expedición:</strong></td><td style="padding-bottom: 5px;">${doc.fecha}</td></tr>
                            <tr><td style="padding-bottom: 5px; white-space: nowrap;"><strong>Fecha Vencimiento:</strong></td><td style="padding-bottom: 5px;">${doc.fecha_vencimiento || doc.fecha}</td></tr>
                            <tr><td style="padding-bottom: 5px; white-space: nowrap;"><strong>Moneda:</strong></td><td style="padding-bottom: 5px;">COP (Pesos Colombianos)</td></tr>
                            <tr><td style="padding-bottom: 5px;"><strong>Forma de Pago:</strong></td><td style="padding-bottom: 5px;">${escapeHtml(doc.forma_pago || 'Contado')}</td></tr>
                            <tr><td style="white-space: nowrap;"><strong>Medio de Pago:</strong></td><td>${escapeHtml(doc.medio_pago || 'Instrumento no definido')}</td></tr>
                        </table>
                    </div>
                </div>
            </div>

            <!-- TABLA DE PRODUCTOS -->
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 10px;">
                <thead style="background-color: #2b6cb0; color: white;">
                    <tr style="font-size: 12px;">
                        <th style="text-align: left; padding: 6px 8px; font-weight: normal; letter-spacing: 0.5px;">DESCRIPCIÓN DEL PRODUCTO / SERVICIO</th>
                        <th style="text-align: center; padding: 6px 8px; font-weight: normal; letter-spacing: 0.5px; width: 10%;">CANT.</th>
                        <th style="text-align: right; padding: 6px 8px; font-weight: normal; letter-spacing: 0.5px; width: 18%;">PRECIO UNIT.</th>
                        <th style="text-align: right; padding: 6px 8px; font-weight: normal; letter-spacing: 0.5px; width: 18%;">TOTAL</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>

            <!-- FOOTER TOTALES -->
            <div style="display: flex; justify-content: flex-end; margin-bottom: 12px;">
                <div style="width: 40%;">
                    <table style="width: 100%; font-size: 14px; color: #495057;">
                        <tr>
                            <td style="text-align: right; padding: 5px 10px; font-weight: bold;">Subtotal:</td>
                            <td style="text-align: right; padding: 5px 10px; white-space: nowrap;">${formatMoney(doc.subtotal)}</td>
                        </tr>
                        <tr>
                            <td style="text-align: right; padding: 5px 10px; font-weight: bold; white-space: nowrap;">Impuestos (IVA):</td>
                            <td style="text-align: right; padding: 5px 10px; white-space: nowrap;">$ 0</td>
                        </tr>
                        <tr style="background-color: #f1f3f5;">
                            <td style="text-align: right; padding: 10px; font-weight: bold; color: #1a365d; font-size: 17px; white-space: nowrap;">TOTAL A PAGAR:</td>
                            <td style="text-align: right; padding: 10px; font-weight: bold; color: #1a365d; font-size: 17px; white-space: nowrap;">${formatMoney(doc.total)}</td>
                        </tr>
                    </table>
                </div>
            </div>
            
            <div style="background-color: #f8f9fa; border-left: 4px solid #2b6cb0; padding: 8px 12px; margin-bottom: 12px; font-size: 14px; color: #495057;">
                <strong>Valor en letras:</strong> ${numeroALetras(doc.total)}
            </div>

            <!-- TEXTO LEGAL FIJO -->
            <p style="font-size: 11px; color: #6c757d; line-height: 1.4; text-align: justify; margin-bottom: 15px;">
                Esta cuenta de cobro se asimila en todos sus efectos a una letra de cambio de conformidad con el Art. 774 del Código de Comercio. Autorizo que en caso de incumplimiento de esta obligación sea reportado a las centrales de riesgo, y se cobrarán intereses por mora a la tasa máxima legal permitida. Persona natural no responsable de IVA y no obligada a facturar electrónicamente, de conformidad con lo establecido en el artículo 437 y 616-2 del Estatuto Tributario.
            </p>

            <!-- FIRMA -->
            <div style="display: flex; justify-content: space-between; margin-top: 12px; margin-bottom: 5px; padding: 0 20px;">
                <div style="text-align: center; width: 40%;">
                    <div style="border-bottom: 1px solid #ced4da; margin-bottom: 8px;"></div>
                    <strong style="font-size: 11px; color: #212529;">ELABORADO POR</strong><br>
                    <span style="font-size: 10px; color: #6c757d;">DIEGO IZQUIERDO - NIT 79981638-4</span>
                </div>
                <div style="text-align: center; width: 40%;">
                    <div style="border-bottom: 1px solid #ced4da; margin-bottom: 8px;"></div>
                    <strong style="font-size: 11px; color: #212529;">ACEPTADA, FIRMA Y/O SELLO Y FECHA</strong><br>
                    <span style="font-size: 10px; color: #6c757d; text-transform: uppercase;">${escapeHtml(doc.cliente_razon_social) || ''}</span>
                </div>
            </div>
        `;

        const shareText = `Estimado(a) *${doc.cliente_razon_social || 'Cliente'}*, cordial saludo.\n\nQuedamos atentos a cualquier inquietud o a la confirmación de su pago.\n\n¡Muchas gracias por su preferencia!`;
        const phone = doc.cliente_telefono ? String(doc.cliente_telefono).replace(/\D/g, '') : '';

        this._renderPreviewShell(htmlContent, {
            mode,
            printClass: 'cuenta-cobro',
            fileName: `CuentaCobro_${numDisplay}.png`,
            title: 'Cuenta de Cobro',
            phone,
            shareText
        });
    },

    printDocument(doc, tipoDoc, contactos, productos, mode = 'preview') {

        // 1. Limpiar cualquier contenedor de impresión previo si existe
        const oldContainer = document.querySelector('.print-document-template, #print-view-container');
        if (oldContainer) oldContainer.remove();

        // 2. Detectar tamaño óptimo de hoja (Media Carta o Carta Completa según ítems y texto)
        const detalles = Array.isArray(doc.detalles) ? doc.detalles : [];
        const defaultPageSize = estimateDocumentPageSize(doc, productos);
        const printClass = defaultPageSize === 'media-carta' ? 'hoja-media-carta' : 'hoja-carta-completa';

        // 3. Resolutores de Datos y Estilo por Tipo de Documento
        const cliente = (Array.isArray(contactos) ? contactos.find(c => String(c.id) === String(doc.clienteId)) : contactos) || {};
        const formatMoney = (val) => '$ ' + parseFloat(val || 0).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const numDisplay = doc.numero || parseInt(String(doc.id).replace(/\D/g, ''), 10) || doc.id;
        const totalUnidades = detalles.reduce((sum, det) => sum + (Number(det.cantidad) || 0), 0);

        const tipoLower = String(tipoDoc || '').toLowerCase();
        const isCotizacion = tipoLower.includes('cotiz');
        const accentColor = isCotizacion ? '#0f766e' : '#1e3a8a';
        const badgeBg = isCotizacion ? '#f0fdfa' : '#eff6ff';
        const badgeBorder = isCotizacion ? '#99f6e4' : '#bfdbfe';
        const labelVencimiento = isCotizacion ? 'Válida hasta' : 'Fecha de vencimiento';

        // 4. Generar Filas de la Tabla y Totales Exactos
        let subtotalBruto = 0;
        let totalDescuento = 0;
        const rowsHtml = detalles.map(det => {
            const prod = (Array.isArray(productos) ? productos.find(p => String(p.id) === String(det.productoId)) : null) || {};
            const qty = Number(det.cantidad) || 0;
            const price = Number(det.precio) || 0;
            const discPct = Number(det.descuento) || 0;
            const lineBruto = qty * price;
            const lineDisc = lineBruto * (discPct / 100);
            const lineTotal = lineBruto - lineDisc;
            subtotalBruto += lineBruto;
            totalDescuento += lineDisc;

            return `
                <tr style="border-bottom: 1px solid #e2e8f0; font-size: 11px; color: #1e293b;">
                    <td style="padding: 4.5px 6px; word-break: break-word; overflow-wrap: break-word; color: #475569; font-weight: 500;">${escapeHtml(prod.sku) || 'N/A'}</td>
                    <td style="padding: 4.5px 6px; word-break: break-word; overflow-wrap: break-word; white-space: normal;">
                        <div style="font-weight: 600; color: #0f172a; line-height: 1.25;">${escapeHtml(prod.nombre) || 'Ítem sin nombre'}</div>
                        ${det.descripcion_personalizada ? `<div style="font-size: 9.5px; color: #475569; margin-top: 1px; line-height: 1.2;">${escapeHtml(det.descripcion_personalizada)}</div>` : ''}
                    </td>
                    <td style="padding: 4.5px 6px; text-align: right; white-space: nowrap;">${formatMoney(price)}</td>
                    <td style="padding: 4.5px 6px; text-align: center; font-weight: 500;">${qty}</td>
                    <td style="padding: 4.5px 6px; text-align: right;">${discPct}%</td>
                    <td style="padding: 4.5px 6px; text-align: right; white-space: nowrap; font-weight: 700; color: #0f172a;">${formatMoney(lineTotal)}</td>
                </tr>
            `;
        }).join('');

        // 5. Construir HTML (Logo a la derecha para visibilidad con gancho de archivo;
        //    layout de hoja física completa con pie anclado abajo para Media Carta / Carta Completa)
        const htmlContent = `
            <div class="doc-sheet-layout" style="display: flex; flex-direction: column; flex: 1 0 auto;">
                <div class="doc-sheet-body" style="flex: 1 0 auto;">
                    <!-- HEADER IMPRESIÓN -->
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid ${accentColor}; padding-bottom: 7px; margin-bottom: 9px;">
                        <div style="width: 60%;">
                            <div style="display: inline-block; background-color: ${badgeBg}; border: 1px solid ${badgeBorder}; color: ${accentColor}; font-size: 11px; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; padding: 3px 8px; border-radius: 4px; margin-bottom: 5px;">
                                ${escapeHtml(tipoDoc)} No. ${escapeHtml(String(numDisplay))}
                            </div>
                            <div style="font-size: 11px; color: #334155; line-height: 1.4;">
                                <div><strong style="color: #0f172a;">Expedición:</strong> ${escapeHtml(doc.fecha || '')}</div>
                                <div><strong style="color: #0f172a;">${labelVencimiento}:</strong> ${escapeHtml(doc.vencimiento || doc.fecha || '')}</div>
                            </div>
                        </div>
                        <div style="text-align: right; width: 38%;">
                            <img src="LogoMas.png?v=2" style="max-height: 48px; display: block; margin-left: auto; margin-bottom: 3px;" alt="Logo" onerror="this.style.display='none'">
                            <p style="margin: 0; font-size: 11px; color: #334155; font-weight: 600;">Tel: 3158512091</p>
                        </div>
                    </div>

                    <!-- INFO CLIENTE -->
                    <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; padding: 6px 12px; border-radius: 5px; margin-bottom: 9px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px;">
                        <div style="min-width: 50%;">
                            <div style="font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.4px; color: #475569; font-weight: 700; margin-bottom: 1px;">Cliente</div>
                            <div style="font-weight: 700; font-size: 13px; color: #0f172a; line-height: 1.2;">${escapeHtml(cliente.nombre) || 'Sin cliente'}</div>
                        </div>
                        <div style="display: flex; gap: 16px; font-size: 11px; color: #1e293b;">
                            <div><strong style="color: #475569;">CC/NIT:</strong> ${escapeHtml(cliente.identificacion) || 'N/A'}</div>
                            <div><strong style="color: #475569;">Tel:</strong> ${escapeHtml(cliente.telefono) || 'N/A'}</div>
                        </div>
                    </div>

                    <!-- TABLA DE PRODUCTOS -->
                    <table style="width: 100% !important; border-collapse: collapse; margin-bottom: 9px; table-layout: fixed !important; display: table !important; box-sizing: border-box;">
                        <colgroup>
                            <col style="width: 11%;">
                            <col style="width: 41%;">
                            <col style="width: 15%;">
                            <col style="width: 8%;">
                            <col style="width: 8%;">
                            <col style="width: 17%;">
                        </colgroup>
                        <thead style="display: table-header-group !important;">
                            <tr style="background-color: #f1f5f9; border-top: 1px solid #cbd5e1; border-bottom: 2px solid ${accentColor}; color: #0f172a; font-size: 10.5px; font-weight: 700;">
                                <th style="text-align: left; padding: 5px 6px;">Ref.</th>
                                <th style="text-align: left; padding: 5px 6px;">Ítem / Descripción</th>
                                <th style="text-align: right; padding: 5px 6px;">Precio</th>
                                <th style="text-align: center; padding: 5px 6px;">Cant.</th>
                                <th style="text-align: right; padding: 5px 6px;">Dto.</th>
                                <th style="text-align: right; padding: 5px 6px;">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${rowsHtml}
                        </tbody>
                    </table>
                </div>

                <!-- FOOTER TOTALES (ANCLADO AL PIE DE LA HOJA FÍSICA) -->
                <div class="doc-sheet-footer" style="margin-top: auto; padding-top: 12px; page-break-inside: avoid;">
                    <div style="display: flex; justify-content: space-between; align-items: stretch; gap: 12px;">
                        <div style="width: 56%; background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 7px 12px; box-sizing: border-box;">
                            <div style="color: #334155; font-size: 10px; font-weight: 700; margin-bottom: 3px; text-transform: uppercase; letter-spacing: 0.4px;">Observaciones</div>
                            <p style="font-size: 10.5px; color: #334155; margin: 0; line-height: 1.35; white-space: pre-line;">${escapeHtml(doc.notas) || 'Ninguna.'}</p>
                        </div>
                        <div style="width: 42%; background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 5px; padding: 7px 12px; box-sizing: border-box;">
                            <div style="display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 3px; color: #334155;">
                                <span>Subtotal</span><span style="white-space: nowrap;">${formatMoney(subtotalBruto)}</span>
                            </div>
                            ${totalDescuento > 0 ? `
                            <div style="display: flex; justify-content: space-between; font-size: 11px; margin-bottom: 3px; color: #dc2626;">
                                <span>Descuento</span><span style="white-space: nowrap;">- ${formatMoney(totalDescuento)}</span>
                            </div>` : ''}
                            <div style="display: flex; justify-content: space-between; align-items: baseline; font-size: 14px; margin-top: 4px; padding-top: 4px; border-top: 1.5px solid #cbd5e1; color: #0f172a;">
                                <strong>Total</strong><strong style="color: ${accentColor}; white-space: nowrap;">${formatMoney(doc.total)}</strong>
                            </div>
                            <div style="text-align: right; font-size: 10px; color: #475569; margin-top: 3px;">
                                Cantidad de productos: <strong>${totalUnidades}</strong>
                            </div>
                        </div>
                    </div>
                    ${isCotizacion ? `
                    <div style="margin-top: 8px; padding-top: 6px; border-top: 1px dashed #cbd5e1; text-align: center; font-size: 9.5px; color: #475569; page-break-inside: avoid;">
                        Esta cotización está sujeta a disponibilidad de inventario. Precios expresados en pesos colombianos (COP).
                    </div>` : `
                    <div style="display: flex; justify-content: space-between; gap: 40px; margin-top: 14px; margin-bottom: 2px; padding: 0 24px; page-break-inside: avoid;">
                        <div style="flex: 1; text-align: center;">
                            <div style="border-bottom: 1px solid #334155; height: 18px;"></div>
                            <p style="font-size: 10px; color: #334155; margin: 4px 0 0 0; font-weight: 700; letter-spacing: 0.4px;">ELABORADO POR</p>
                        </div>
                        <div style="flex: 1; text-align: center;">
                            <div style="border-bottom: 1px solid #334155; height: 18px;"></div>
                            <p style="font-size: 10px; color: #334155; margin: 4px 0 0 0; font-weight: 700; letter-spacing: 0.4px;">RECIBIDO / CLIENTE</p>
                        </div>
                    </div>`}
                </div>
            </div>
        `;

        const phone = cliente.telefono ? String(cliente.telefono).replace(/\D/g, '') : '';
        const shareText = `Estimado(a) *${cliente.nombre || 'Cliente'}*, cordial saludo.\n\nLe compartimos ${tipoDoc} No. ${numDisplay} en el formato adjunto.\n\nQuedamos atentos ante cualquier inquietud.\n\n¡Muchas gracias por su preferencia!`;

        const fileName = `${tipoDoc.replace(/[^a-zA-Z0-9]/g, '_')}_${numDisplay}.png`;
        this._renderPreviewShell(htmlContent, {
            mode,
            fileName,
            title: tipoDoc,
            printClass,
            pageSize: defaultPageSize,
            showPageSizeSelector: true,
            phone,
            shareText
        });
    },

    async printEstadoCuenta(clienteId) {
        const oldContainer = document.querySelector('.print-document-template');
        if (oldContainer) oldContainer.remove();

        const cliente = await DB.get('contactos', clienteId);
        if (!cliente) {
            CoreActions.showWarningModal('Cliente no encontrado.');
            return;
        }

        const { data: facturas, error } = await supabase.rpc('get_cartera_con_saldos', { 
            p_tipo_cartera: 'cxc', 
            p_contacto_id: String(clienteId) 
        });

        if (error) {
            CoreActions.showWarningModal('Error al consultar cartera: ' + (error.message || 'Error desconocido'));
            return;
        }

        const facturasPendientes = (facturas || []).filter(f => (parseFloat(f?.saldo) || 0) > 0);
        const hoyStr = typeof getLocalDate === 'function' ? getLocalDate() : new Date().toISOString().split('T')[0];

        // Caso Cliente al Día (0 facturas pendientes o saldo $0)
        if (!facturas || facturasPendientes.length === 0) {
            const cleanTextPazYSalvo = buildEstadoCuentaWhatsAppText({
                cliente,
                facturas: [],
                fechaCorte: hoyStr
            });

            const htmlContentPazYSalvo = `
                <!-- HEADER -->
                <div style="display: flex; justify-content: space-between; align-items: start; border-bottom: 2px solid #198754; padding-bottom: 15px; margin-bottom: 25px;">
                    <div style="width: 40%;">
                        <img src="LogoMas.png" style="max-height: 80px; margin-bottom: 5px; object-fit: contain;" alt="MAS Accesorios" onerror="this.style.display='none'">
                    </div>
                    <div style="text-align: right; width: 40%; padding-top: 15px;">
                        <h2 style="color: #198754; margin-top: 0; margin-bottom: 5px; font-size: 22px; font-weight: bold;">ESTADO DE CUENTA</h2>
                        <p style="margin: 0; font-size: 14px; color: #6c757d;">Fecha: ${hoyStr}</p>
                    </div>
                </div>

                <!-- BLOQUE CLIENTE Y TOTAL -->
                <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 30px;">
                    <div style="width: 50%;">
                        <p style="margin: 0 0 5px 0; font-weight: bold; font-size: 20px; color: #212529;">${escapeHtml(cliente.nombre) || 'Sin cliente'}</p>
                        ${cliente.identificacion ? `<p style="margin: 0; font-size: 12px; color: #6c757d;">NIT/CC: ${escapeHtml(cliente.identificacion)}</p>` : ''}
                    </div>
                    <div style="background-color: #d1e7dd; padding: 15px 25px; border-radius: 8px; border-left: 4px solid #198754; text-align: right; min-width: 220px;">
                        <p style="margin: 0 0 5px 0; font-size: 13px; color: #0f5132; font-weight: 600; text-transform: uppercase;">Cuenta al Día</p>
                        <h3 style="margin: 0; font-size: 26px; color: #0f5132; font-weight: bold; font-family: monospace, sans-serif;">$ 0,00</h3>
                    </div>
                </div>

                <div style="padding: 30px; text-align: center; background-color: #f8f9fa; border-radius: 8px; border: 1px solid #dee2e6; margin-bottom: 30px;">
                    <i class="bi bi-check-circle-fill text-success" style="font-size: 48px;"></i>
                    <h4 style="margin-top: 15px; color: #198754; font-weight: bold;">¡El cliente no presenta saldo pendiente!</h4>
                    <p style="color: #6c757d; font-size: 14px; margin-bottom: 0;">Su cartera se encuentra totalmente al día y a paz y salvo.</p>
                </div>

                <!-- PIE DE PAGINA -->
                <div style="margin-top: 30px; padding-top: 20px; border-top: 1px solid #dee2e6; text-align: center; color: #6c757d; font-size: 12px;">
                    <p style="margin: 0 0 5px 0;">Agradecemos su puntualidad y valiosa preferencia comercial.</p>
                    <p style="margin: 0; font-weight: bold;">MAS Accesorios &middot; 3158512091</p>
                </div>
            `;

            this._renderPreviewShell(htmlContentPazYSalvo, {
                mode: 'preview',
                fileName: `PazYSalvo_${cliente.nombre ? cliente.nombre.replace(/[^a-zA-Z0-9]/g, '_') : 'Cliente'}.png`,
                title: 'Estado de Cuenta - Al Día',
                printClass: 'hoja-dinamica',
                phone: cliente.telefono ? String(cliente.telefono).replace(/\D/g, '') : '',
                shareText: cleanTextPazYSalvo
            });
            return;
        }

        const formatMoney = (val) => '$ ' + parseFloat(val || 0).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const totalPorCobrar = facturasPendientes.reduce((sum, f) => sum + (parseFloat(f.saldo) || 0), 0);
        const hoy = new Date();
        hoy.setHours(0, 0, 0, 0);

        let rowsHtml = '';
        facturasPendientes.forEach(f => {
            const fechaCreacion = f.fecha ? String(f.fecha).split('T')[0] : hoyStr;
            const fechaVenc = f.vencimiento ? String(f.vencimiento).split('T')[0] : fechaCreacion;
            const dCreacion = new Date(fechaCreacion + 'T00:00:00');
            const diffDays = Math.floor((hoy - dCreacion) / (1000 * 60 * 60 * 24));
            const diasDespachado = Number.isFinite(diffDays) ? Math.max(0, diffDays) : 0;
            
            let barColor = '#198754';
            if (diasDespachado >= 30 && diasDespachado <= 60) barColor = '#fd7e14';
            else if (diasDespachado > 60) barColor = '#dc3545';
            
            let widthPercent = Math.min(Math.max((diasDespachado / 120) * 100, 2), 100);
            
            rowsHtml += `
                <tr style="border-bottom: 1px solid #dee2e6; font-size: 12px; color: #495057;">
                    <td style="padding: 10px 4px; font-weight: 500;">${escapeHtml(f.numero || f.id)}</td>
                    <td style="padding: 10px 4px;">${fechaCreacion}</td>
                    <td style="padding: 10px 4px;">${fechaVenc}</td>
                    <td style="padding: 10px 4px;">
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <div style="background-color: #e9ecef; flex: 1; height: 6px; border-radius: 3px; overflow: hidden; min-width: 50px; max-width: 80px;">
                                <div style="background-color: ${barColor}; height: 100%; width: ${widthPercent}%;"></div>
                            </div>
                            <span style="font-size: 11px; font-weight: 500; min-width: 45px;">${diasDespachado} días</span>
                        </div>
                    </td>
                    <td style="padding: 10px 4px; text-align: right; white-space: nowrap;">${formatMoney(f.total)}</td>
                    <td style="padding: 10px 4px; text-align: right; font-weight: 600; color: #212529; white-space: nowrap;">${formatMoney(f.saldo)}</td>
                </tr>
            `;
        });

        const htmlContent = `
            <!-- HEADER -->
            <div style="display: flex; justify-content: space-between; align-items: start; border-bottom: 2px solid #6c757d; padding-bottom: 15px; margin-bottom: 25px;">
                <div style="width: 40%;">
                    <img src="LogoMas.png" style="max-height: 80px; margin-bottom: 5px; object-fit: contain;" alt="MAS Accesorios" onerror="this.style.display='none'">
                </div>
                <div style="text-align: right; width: 40%; padding-top: 15px;">
                    <h2 style="color: #495057; margin-top: 0; margin-bottom: 5px; font-size: 22px; font-weight: bold;">ESTADO DE CUENTA</h2>
                    <p style="margin: 0; font-size: 14px; color: #6c757d;">Fecha: ${hoyStr}</p>
                </div>
            </div>

            <!-- BLOQUE CLIENTE Y TOTAL -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 30px;">
                <div style="width: 50%;">
                    <p style="margin: 0 0 5px 0; font-weight: bold; font-size: 20px; color: #212529;">${escapeHtml(cliente.nombre) || 'Sin cliente'}</p>
                    ${cliente.identificacion ? `<p style="margin: 0; font-size: 12px; color: #6c757d;">NIT/CC: ${escapeHtml(cliente.identificacion)}</p>` : ''}
                </div>
                <div style="background-color: #fdf3f2; padding: 15px 25px; border-radius: 8px; border-left: 4px solid #f06548; text-align: right; min-width: 220px;">
                    <p style="margin: 0 0 5px 0; font-size: 13px; color: #e85335; font-weight: 600; text-transform: uppercase;">Total Pendiente</p>
                    <h3 style="margin: 0; font-size: 26px; color: #a42c16; font-weight: bold; font-family: monospace, sans-serif; white-space: nowrap;">${formatMoney(totalPorCobrar)}</h3>
                </div>
            </div>

            <!-- TABLA FACTURAS -->
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 25px;">
                <thead style="display: table-header-group; background-color: #f8f9fa;">
                    <tr style="border-bottom: 2px solid #dee2e6; color: #495057; font-size: 12px; font-weight: bold;">
                        <th style="text-align: left; padding: 10px 4px;">No.</th>
                        <th style="text-align: left; padding: 10px 4px;">Creación</th>
                        <th style="text-align: left; padding: 10px 4px;">Vencimiento</th>
                        <th style="text-align: left; padding: 10px 4px;">Días despachado</th>
                        <th style="text-align: right; padding: 10px 4px;">Total</th>
                        <th style="text-align: right; padding: 10px 4px;">Saldo</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
                <tfoot>
                    <tr style="border-top: 2px solid #dee2e6; font-size: 14px;">
                        <td colspan="5" style="padding: 12px 4px; text-align: right; font-weight: bold; color: #495057;">TOTAL POR COBRAR:</td>
                        <td style="padding: 12px 4px; text-align: right; font-weight: bold; color: #a42c16; font-size: 16px; font-family: monospace, sans-serif; white-space: nowrap;">${formatMoney(totalPorCobrar)}</td>
                    </tr>
                </tfoot>
            </table>

            <!-- MEDIOS DE PAGO AUTORIZADOS -->
            <div style="background-color: #f8f9fa; border: 1px solid #dee2e6; border-radius: 8px; padding: 14px 18px; margin-top: 25px; margin-bottom: 25px;">
                <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e9ecef; padding-bottom: 6px; margin-bottom: 10px;">
                    <strong style="font-size: 11px; color: #495057; text-transform: uppercase; letter-spacing: 0.5px;">Cuentas y Métodos de Pago Autorizados</strong>
                    <span style="font-size: 10px; color: #0d6efd; background-color: #e7f1ff; padding: 2px 8px; border-radius: 4px; font-weight: 600;">Cuentas Oficiales</span>
                </div>
                <div style="display: flex; gap: 12px; font-size: 12px;">
                    <div style="flex: 1; background-color: #ffffff; padding: 10px 12px; border-radius: 6px; border: 1px solid #dee2e6;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                            <strong style="color: #212529; font-size: 11px;">Bancolombia (Ahorros)</strong>
                            <span style="font-size: 9px; color: #198754; background-color: #d1e7dd; padding: 1px 5px; border-radius: 3px; font-weight: 600;">Transferencia</span>
                        </div>
                        <div style="font-size: 13px; font-weight: bold; color: #212529; font-family: monospace, sans-serif;">54700050214</div>
                        <div style="font-size: 10px; color: #6c757d;">Titular: <strong>Diego M Izquierdo</strong></div>
                    </div>
                    <div style="flex: 1; background-color: #ffffff; padding: 10px 12px; border-radius: 6px; border: 1px solid #dee2e6;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                            <strong style="color: #212529; font-size: 11px;">Nequi / DaviPlata</strong>
                            <span style="font-size: 9px; color: #6f42c1; background-color: #e2d9f3; padding: 1px 5px; border-radius: 3px; font-weight: 600;">Billeteras</span>
                        </div>
                        <div style="font-size: 13px; font-weight: bold; color: #212529; font-family: monospace, sans-serif;">3158512091</div>
                        <div style="font-size: 10px; color: #6c757d;">Titular: <strong>Diego M Izquierdo</strong></div>
                    </div>
                    <div style="flex: 1; background-color: #ffffff; padding: 10px 12px; border-radius: 6px; border: 1px solid #dee2e6;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
                            <strong style="color: #212529; font-size: 11px;">Llave Bre-B / Transfiya</strong>
                            <span style="font-size: 9px; color: #0d6efd; background-color: #cfe2ff; padding: 1px 5px; border-radius: 3px; font-weight: 600;">Inmediato</span>
                        </div>
                        <div style="font-size: 13px; font-weight: bold; color: #212529; font-family: monospace, sans-serif;">@izquierdo638</div>
                        <div style="font-size: 10px; color: #6c757d;">Cualquier banco o app</div>
                    </div>
                </div>
                <div style="margin-top: 10px; font-size: 11px; color: #6c757d; display: flex; justify-content: space-between;">
                    <span>Enviar comprobante a WhatsApp: <strong style="color: #212529;">3158512091</strong></span>
                    <span style="color: #6c757d; font-size: 10px;">Favor incluir número de factura al pagar</span>
                </div>
            </div>

            <!-- PIE DE PAGINA -->
            <div style="margin-top: 30px; padding-top: 20px; border-top: 1px solid #dee2e6; text-align: center; color: #6c757d; font-size: 12px;">
                <p style="margin: 0 0 5px 0;">Agradecemos regularizar el saldo pendiente a la mayor brevedad. Para consultas o acuerdos de pago, contáctenos directamente.</p>
                <p style="margin: 0; font-weight: bold;">MAS Accesorios &middot; 3158512091</p>
            </div>
        `;

        const cleanTextMsg = buildEstadoCuentaWhatsAppText({
            cliente,
            facturas: facturasPendientes,
            fechaCorte: hoyStr
        });

        this._renderPreviewShell(htmlContent, {
            mode: 'preview',
            fileName: `EstadoCuenta_${cliente.nombre ? cliente.nombre.replace(/[^a-zA-Z0-9]/g, '_') : 'Cliente'}.png`,
            title: 'Estado de Cuenta',
            printClass: 'hoja-dinamica',
            phone: cliente.telefono ? String(cliente.telefono).replace(/\D/g, '') : '',
            shareText: cleanTextMsg
        });
    }
};
