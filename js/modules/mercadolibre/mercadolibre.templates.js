// js/modules/mercadolibre/mercadolibre.templates.js
// Capa de presentación HTML alineada al sistema de diseño de Pagos Recibidos / Pagos Realizados

import { escapeHtml } from '../../shared/formatters.js';
import { formatCOP, formatCompactCOP, formatFechaCorta } from './mercadolibre.data.js';

function getItemAvatar(text = '') {
    const clean = String(text || 'ML').trim();
    const words = clean.split(/\s+/).filter(Boolean);
    let initials = (words[0]?.[0] || 'M') + (words[1]?.[0] || '');
    initials = initials.toUpperCase().slice(0, 2);

    const palette = [
        { bg: '#eff6ff', color: '#1d4ed8' },
        { bg: '#ecfdf5', color: '#059669' },
        { bg: '#fef3c7', color: '#d97706' },
        { bg: '#f3e8ff', color: '#7e22ce' },
        { bg: '#e0f2fe', color: '#0369a1' },
        { bg: '#ccfbf1', color: '#0f766e' },
        { bg: '#fef2f2', color: '#dc2626' }
    ];
    let hash = 0;
    for (let i = 0; i < clean.length; i++) {
        hash = clean.charCodeAt(i) + ((hash << 5) - hash);
    }
    return { initials, ...palette[Math.abs(hash) % palette.length] };
}

function renderBodegajeBadge(p) {
    if (p.unidadesReporte <= 0) {
        return `<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill" style="font-size: 11px;">Sin stock</span>`;
    }
    if (p.esFull && !p.fullFechaIngreso) {
        return `<span class="badge bg-light text-secondary border rounded-pill" style="font-size: 11px;">Sin ingreso Full >180d</span>`;
    }
    const nb = p.nivelBodegaje || { key: 'sin_fecha', label: 'Sin fecha', color: 'secondary' };
    const iconMap = {
        critico: 'bi-exclamation-octagon-fill',
        alerta: 'bi-clock-history',
        atencion: 'bi-hourglass-split',
        sano: 'bi-check-circle-fill',
        sin_fecha: 'bi-question-circle'
    };
    const styleMap = {
        critico: 'background-color: #fef2f2; color: #dc2626; border: 1px solid #fecaca;',
        alerta: 'background-color: #fffbeb; color: #b45309; border: 1px solid #fde68a;',
        atencion: 'background-color: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe;',
        sano: 'background-color: #ecfdf5; color: #059669; border: 1px solid #a7f3d0;',
        sin_fecha: 'background-color: #f1f5f9; color: #64748b; border: 1px solid #e2e8f0;'
    };
    const icon = iconMap[nb.key] || 'bi-clock';
    const css = styleMap[nb.key] || styleMap.sin_fecha;
    return `
        <span class="d-inline-flex align-items-center gap-1 rounded-pill px-2 py-1 fw-semibold" style="font-size: 11px; ${css}">
            <i class="bi ${icon}"></i> ${escapeHtml(nb.label)}
        </span>
    `;
}

export const MercadoLibreTemplates = {
    renderLayout(state = {}) {
        const kpis = state.kpis || {};
        const estado = state.estado || {};
        const connected = Boolean(estado.connected);
        const nick = escapeHtml(estado.nickname || 'Sin conectar');
        const hasOrders = Boolean(estado.has_orders_scope);
        const lastSync = estado.last_sync_at
            ? new Date(estado.last_sync_at).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
            : 'Nunca';
        const isGrafico = state.currentView === 'grafico';

        return `
            <div class="dash-layout p-3 p-md-4" id="ml-view-container" style="max-width: 1320px; margin: 0 auto; font-family: 'Inter', system-ui, sans-serif;">

                <!-- TOP BAR DE ALTO IMPACTO (Estilo Pagos Recibidos / Pagos Realizados) -->
                <div class="d-flex flex-column flex-lg-row justify-content-between align-items-lg-center mb-4 gap-3">
                    <div style="min-width: 0;">
                        <div class="d-flex align-items-center gap-2 flex-wrap">
                            <h2 class="page-title mb-0" style="font-size: 24px; font-weight: 800; color: #0f172a; letter-spacing: -0.5px;">
                                Mercado Libre · Full
                            </h2>
                            <span class="badge" style="background-color: ${connected ? '#ecfdf5' : '#fef3c7'}; color: ${connected ? '#059669' : '#92400e'}; font-size: 11px; font-weight: 700; border-radius: 9999px; padding: 4px 10px; border: 1px solid ${connected ? '#a7f3d0' : '#fcd34d'};">
                                <i class="bi ${connected ? 'bi-check-circle-fill' : 'bi-clock-history'} me-1"></i>
                                ${connected ? `Conectado · ${nick}` : 'Pendiente de conexión Edge'}
                            </span>
                            <span class="badge bg-light text-secondary border" style="font-size: 11px; font-weight: 600; border-radius: 9999px; padding: 4px 10px;">
                                Ventas API: ${hasOrders ? 'Activa' : 'Pendiente'}
                            </span>
                        </div>
                        <p class="text-muted mb-0" style="font-size: 13px; margin-top: 3px;">
                            Inventario real en <strong>Bodega Full</strong>, costo FIFO, fecha de ingreso a Full y margen estimado. Última sync: <strong>${escapeHtml(lastSync)}</strong>
                        </p>
                    </div>

                    <div class="d-flex align-items-center gap-2 flex-nowrap flex-shrink-0" style="overflow-x: auto;">
                        <!-- Toggle Lista vs Analítica -->
                        <div class="btn-group p-1 bg-light border rounded-3 flex-shrink-0" role="group">
                            <button type="button" class="btn btn-sm text-nowrap ${!isGrafico ? 'btn-white bg-white shadow-xs fw-bold' : 'btn-light border-0 text-muted'}" id="btn-ml-view-lista" style="font-size: 12px; border-radius: 6px;">
                                <i class="bi bi-table me-1"></i> Lista
                            </button>
                            <button type="button" class="btn btn-sm text-nowrap ${isGrafico ? 'btn-white bg-white shadow-xs fw-bold text-primary' : 'btn-light border-0 text-muted'}" id="btn-ml-view-grafico" style="font-size: 12px; border-radius: 6px;">
                                <i class="bi bi-bar-chart me-1"></i> Analítica
                            </button>
                        </div>

                        <!-- Exportar Excel/CSV -->
                        <button id="btn-ml-export" class="btn btn-light bg-white border text-secondary shadow-xs text-nowrap flex-shrink-0" style="font-weight: 600; font-size: 13px; border-radius: 8px;" title="Descargar reporte CSV/Excel">
                            <i class="bi bi-file-earmark-excel text-success me-1"></i> Exportar
                        </button>

                        <!-- Refrescar -->
                        <button id="btn-ml-refresh" class="btn btn-light bg-white border text-secondary shadow-xs flex-shrink-0" style="border-radius: 8px;" title="Actualizar datos">
                            <i class="bi bi-arrow-clockwise"></i>
                        </button>

                        <!-- Sincronizar ML -->
                        <button id="btn-ml-sync" class="btn btn-primary-action shadow-xs d-flex align-items-center gap-2 text-nowrap flex-shrink-0" style="font-weight: 600; font-size: 13px; border-radius: 8px;" ${estado.available ? '' : 'disabled'}>
                            <i class="bi bi-arrow-repeat"></i> Sincronizar ML
                        </button>
                    </div>
                </div>

                ${state.setupRequired ? this.renderSetupBanner(state) : ''}
                ${!state.setupRequired && !kpis.fullSynced ? `
                    <div class="alert alert-primary border-0 shadow-sm mb-4 d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2" style="border-radius: 12px; font-size: 13px;">
                        <div>
                            <i class="bi bi-cloud-arrow-down-fill me-1"></i>
                            <strong>Actualización lista para Bodega Full:</strong> Pulsa <strong>Sincronizar ML</strong> una vez para traer el stock exacto dentro de Full (<code>meli_facility</code>) y las fechas reales de ingreso.
                        </div>
                    </div>
                ` : ''}

                <!-- 4 KPI CARDS DINÁMICAS (Bodega Full) -->
                <div class="row g-3 mb-4">
                    <!-- KPI 1: Unidades en Bodega Full -->
                    <div class="col-12 col-sm-6 col-lg-3">
                        <div class="payment-kpi-card">
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="ds-kpi-label">${kpis.fullSynced ? 'Unidades en Full' : 'Unidades en ML'}</span>
                                <div class="payment-kpi-icon blue-bg">
                                    <i class="bi bi-box-seam"></i>
                                </div>
                            </div>
                            <div class="payment-kpi-value fw-bold text-dark tnum" style="font-size: 22px;">
                                ${(kpis.unidadesML || 0).toLocaleString('es-CO')} uds
                            </div>
                            <div class="mt-2 d-flex align-items-center gap-2 flex-wrap">
                                <span class="payment-kpi-trend positive">
                                    <i class="bi bi-check2-circle"></i> ${kpis.pubConStock || 0} pub. Full
                                </span>
                                ${kpis.unidadesNoDispFull > 0
                                    ? `<span class="text-muted" style="font-size: 11px;">(${kpis.unidadesNoDispFull} no disp.)</span>`
                                    : `<span class="text-muted" style="font-size: 11px;">(${kpis.pubSinStock || 0} en cero)</span>`
                                }
                            </div>
                        </div>
                    </div>

                    <!-- KPI 2: Valor Inventario (Costo FIFO) -->
                    <div class="col-12 col-sm-6 col-lg-3">
                        <div class="payment-kpi-card">
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="ds-kpi-label">Costo en ${kpis.fullSynced ? 'Full' : 'ML'} (FIFO)</span>
                                <div class="payment-kpi-icon in-bg">
                                    <i class="bi bi-cash-stack"></i>
                                </div>
                            </div>
                            <div class="payment-kpi-value fw-bold text-success tnum" style="font-size: 22px;">
                                ${formatCOP(kpis.valorCostoML || 0)}
                            </div>
                            <div class="mt-2 d-flex align-items-center gap-2 flex-wrap">
                                <span class="payment-kpi-trend neutral">
                                    Venta: ${formatCompactCOP(kpis.valorVentaML || 0)}
                                </span>
                                <span class="text-muted" style="font-size: 11px;" title="Capital único deduplicando inventory_id">
                                    Único: ${formatCompactCOP(kpis.valorCostoUnicoFifo || 0)}
                                </span>
                            </div>
                        </div>
                    </div>

                    <!-- KPI 3: Riesgo de Bodegaje (>= 60 días en Full) -->
                    <div class="col-12 col-sm-6 col-lg-3">
                        <div class="payment-kpi-card" style="border-left: 3px solid #d97706;">
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="ds-kpi-label">Riesgo Bodegaje (≥60d)</span>
                                <div class="payment-kpi-icon pending-bg">
                                    <i class="bi bi-clock-history"></i>
                                </div>
                            </div>
                            <div class="payment-kpi-value fw-bold text-warning-emphasis tnum" style="font-size: 22px;">
                                ${formatCOP(kpis.riesgoBodegajeValor || 0)}
                            </div>
                            <div class="mt-2 text-muted" style="font-size: 11px;">
                                <strong>${kpis.riesgoBodegajeCount || 0}</strong> pub. · <strong>${(kpis.riesgoBodegajeUnidades || 0).toLocaleString('es-CO')}</strong> uds
                                ${kpis.criticosCount > 0 ? `<span class="text-danger fw-semibold">(${kpis.criticosCount} +90d)</span>` : ''}
                            </div>
                        </div>
                    </div>

                    <!-- KPI 4: Margen Estimado & Ventas Recientes -->
                    <div class="col-12 col-sm-6 col-lg-3">
                        <div class="payment-kpi-card">
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="ds-kpi-label">Utilidad Potencial Est.</span>
                                <div class="payment-kpi-icon ${(kpis.utilidadPotencialML || 0) >= 0 ? 'in-bg' : 'out-bg'}">
                                    <i class="bi bi-graph-up-arrow"></i>
                                </div>
                            </div>
                            <div class="payment-kpi-value fw-bold ${(kpis.utilidadPotencialML || 0) >= 0 ? 'text-dark' : 'text-danger'} tnum" style="font-size: 22px;">
                                ${formatCOP(kpis.utilidadPotencialML || 0)}
                            </div>
                            <div class="mt-2 d-flex align-items-center gap-2 flex-wrap">
                                <span class="payment-kpi-trend ${(kpis.margenPromedioPct || 0) >= 15 ? 'positive' : 'negative'}">
                                    ${(kpis.margenPromedioPct || 0).toFixed(1)}% prom.
                                </span>
                                <span class="text-muted" style="font-size: 11px;">${kpis.ordenesRecientesCount || 0} órdenes rec.</span>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- CONTENEDOR DE ANALÍTICA GRÁFICA -->
                <div id="ml-analytics-container" style="display: ${isGrafico ? 'block' : 'none'};">
                    ${isGrafico ? this.renderAnalytics(state) : ''}
                </div>

                <!-- CONTENEDOR DE TABLA DE DATOS (Estilo Pagos Recibidos / Pagos Realizados) -->
                <div id="ml-table-container" style="display: ${!isGrafico ? 'block' : 'none'};">
                    <div class="dash-table-container mb-4 shadow-xs" style="border-radius: 12px; border: 1px solid var(--border-color); background: #ffffff;">

                        <!-- FILA 1: SEGMENTED CONTROL TABS (una sola línea limpia) -->
                        <div class="px-3 pt-3 pb-2 border-bottom bg-white d-flex flex-column gap-2">
                            <div class="payment-tabs-bar" id="ml-tabs" style="flex-wrap: nowrap; overflow-x: auto; max-width: 100%; width: fit-content;">
                                <button type="button" class="payment-tab-btn text-nowrap ${state.currentTab === 'full' ? 'active' : ''}" data-tab="full">
                                    <i class="bi bi-lightning-charge-fill text-success"></i> Bodega Full
                                    <span class="payment-tab-badge">${kpis.pubFull || 0}</span>
                                </button>
                                <button type="button" class="payment-tab-btn tab-warning text-nowrap ${state.currentTab === 'bodegaje' ? 'active' : ''}" data-tab="bodegaje">
                                    <i class="bi bi-clock-history text-warning"></i> Riesgo Bodegaje
                                    ${kpis.riesgoBodegajeCount > 0 ? `<span class="payment-tab-badge">${kpis.riesgoBodegajeCount}</span>` : ''}
                                </button>
                                <button type="button" class="payment-tab-btn text-nowrap ${state.currentTab === 'otros' ? 'active' : ''}" data-tab="otros">
                                    <i class="bi bi-truck text-primary"></i> Otros envíos
                                    <span class="payment-tab-badge">${kpis.pubOtros || 0}</span>
                                </button>
                                <button type="button" class="payment-tab-btn text-nowrap ${state.currentTab === 'alertas' ? 'active' : ''}" data-tab="alertas">
                                    <i class="bi bi-exclamation-triangle text-danger"></i> Alertas
                                    ${kpis.conAlertas > 0 ? `<span class="payment-tab-badge">${kpis.conAlertas}</span>` : ''}
                                </button>
                                <button type="button" class="payment-tab-btn text-nowrap ${state.currentTab === 'ventas' ? 'active' : ''}" data-tab="ventas">
                                    <i class="bi bi-receipt text-success"></i> Ventas
                                    ${(state.ordenes || []).length > 0 ? `<span class="payment-tab-badge">${state.ordenes.length}</span>` : ''}
                                </button>
                                <button type="button" class="payment-tab-btn text-nowrap ${state.currentTab === 'sin_stock' ? 'active' : ''}" data-tab="sin_stock" title="Publicaciones pausadas o en 0 unidades">
                                    <i class="bi bi-eye-slash"></i> En cero (${kpis.pubSinStock || 0})
                                </button>
                            </div>

                            <!-- FILA 2: Buscador + Orden + Estado (sin superposición de texto/flecha) -->
                            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-1">
                                <div class="ds-search-container" style="min-width: 240px; flex: 1 1 280px; max-width: 440px;">
                                    <i class="bi bi-search ds-search-icon"></i>
                                    <input type="search" class="ds-search-input" id="ml-search" autocomplete="off" placeholder="Buscar MCO, título, SKU o inventory ID..." value="${escapeHtml(state.searchQuery || '')}">
                                </div>

                                <div class="d-flex align-items-center gap-2 flex-wrap">
                                    <select id="ml-sort" class="form-select form-select-sm" style="min-width: 195px; padding-right: 34px; font-size: 12.5px; height: 38px; border-radius: 8px;" title="Ordenar publicaciones">
                                        <option value="antiguedad_desc" ${state.sortBy === 'antiguedad_desc' ? 'selected' : ''}>Antigüedad (más viejos)</option>
                                        <option value="valor_desc" ${state.sortBy === 'valor_desc' ? 'selected' : ''}>Mayor costo en bodega</option>
                                        <option value="stock_desc" ${state.sortBy === 'stock_desc' ? 'selected' : ''}>Mayor stock Full</option>
                                        <option value="utilidad_desc" ${state.sortBy === 'utilidad_desc' ? 'selected' : ''}>Mayor utilidad unit.</option>
                                        <option value="vendidos_desc" ${state.sortBy === 'vendidos_desc' ? 'selected' : ''}>Más vendidos hist.</option>
                                    </select>

                                    <select id="ml-filter-estado" class="form-select form-select-sm" style="min-width: 155px; padding-right: 34px; font-size: 12.5px; height: 38px; border-radius: 8px;">
                                        <option value="todas" ${state.filtroEstado === 'todas' ? 'selected' : ''}>Estado: Todos</option>
                                        <option value="active" ${state.filtroEstado === 'active' ? 'selected' : ''}>Activas</option>
                                        <option value="paused" ${state.filtroEstado === 'paused' ? 'selected' : ''}>Pausadas</option>
                                    </select>
                                </div>
                            </div>
                        </div>

                        <!-- GRILLA / TABLA -->
                        <div id="ml-tab-content" class="position-relative">
                            ${this.renderTabContent(state)}
                        </div>
                    </div>
                </div>
            </div>

            <!-- SLIDE-OVER DRAWER (Panel Lateral Derecho idéntico a Pagos Recibidos / Realizados) -->
            <div class="payment-drawer-backdrop" id="ml-drawer-backdrop"></div>
            <div class="payment-drawer" id="ml-drawer">
                <div class="payment-drawer-header">
                    <div class="d-flex align-items-center gap-2">
                        <i class="bi bi-bag-check-fill text-primary fs-5"></i>
                        <h5 class="fw-bold mb-0" style="color: #0f172a; font-size: 16px;">Detalle de Publicación</h5>
                    </div>
                    <div class="d-flex align-items-center gap-1">
                        <a href="#" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-light border" id="btn-ml-drawer-open" title="Abrir en Mercado Libre">
                            <i class="bi bi-box-arrow-up-right me-1"></i> Ver en ML
                        </a>
                        <button type="button" class="btn btn-sm btn-light border-0 ms-2 text-muted" id="btn-ml-drawer-close" title="Cerrar panel">
                            <i class="bi bi-x-lg fs-6"></i>
                        </button>
                    </div>
                </div>
                <div class="payment-drawer-body" id="ml-drawer-body">
                    <!-- Inyectado dinámicamente -->
                </div>
                <div class="payment-drawer-footer">
                    <button type="button" class="btn btn-light border btn-sm px-3 fw-medium" id="btn-ml-drawer-close-bottom">
                        Cerrar
                    </button>
                    <button type="button" class="btn btn-primary btn-sm px-3 fw-medium" id="btn-ml-drawer-edit">
                        <i class="bi bi-pencil-square me-1"></i> Editar publicación
                    </button>
                </div>
            </div>
        `;
    },

    renderSetupBanner(state) {
        return `
            <div class="alert alert-warning border-0 shadow-sm mb-4" style="border-radius: 12px;">
                <h6 class="fw-bold mb-1"><i class="bi bi-tools me-1"></i> Falta activar el backend en Supabase (una sola vez)</h6>
                <p class="mb-2" style="font-size: 13px;">
                    La interfaz ya está lista, pero todavía no se ha ejecutado <code>supabase_ml_migration.sql</code> ni desplegado la Edge Function <code>mercadolibre</code>.
                </p>
                ${state.setupError ? `<div class="mt-2 text-muted" style="font-size: 11px;">Detalle técnico: ${escapeHtml(state.setupError)}</div>` : ''}
            </div>
        `;
    },

    renderTabContent(state) {
        if (state.currentTab === 'ventas') {
            return this.renderVentasTab(state);
        }

        const rows = state.filtered || [];
        if (rows.length === 0) {
            const msg = state.currentTab === 'full' && !state.kpis?.fullSynced
                ? 'Aún no se ha sincronizado el inventario de <strong>Bodega Full</strong>. Pulsa <strong>Sincronizar ML</strong> arriba a la derecha.'
                : 'No hay publicaciones para mostrar con los filtros actuales.';
            return `
                <div class="p-5 text-center text-muted">
                    <i class="bi bi-inbox" style="font-size: 36px;"></i>
                    <p class="mt-2 mb-0" style="font-size: 13.5px;">${msg}</p>
                </div>
            `;
        }

        const subtotalUnidades = rows.reduce((acc, p) => acc + p.unidadesReporte, 0);
        const subtotalCosto = rows.reduce((acc, p) => acc + p.valorInventarioCosto, 0);
        const subtotalVenta = rows.reduce((acc, p) => acc + p.valorInventarioVenta, 0);

        const bannerResumen = state.currentTab === 'sin_stock'
            ? `<div class="px-3 py-2 border-bottom bg-light-subtle text-muted d-flex align-items-center justify-content-between flex-wrap gap-2" style="font-size: 12px;">
                   <span><i class="bi bi-info-circle text-primary me-1"></i> Mostrando <strong>${rows.length}</strong> publicaciones en <strong>0 unidades</strong> (ocultas en la vista principal).</span>
               </div>`
            : `<div class="px-3 py-2 border-bottom bg-light-subtle text-muted d-flex align-items-center justify-content-between flex-wrap gap-2" style="font-size: 12px;">
                   <span>Mostrando <strong>${rows.length}</strong> publicaciones · <strong>${subtotalUnidades.toLocaleString('es-CO')} uds</strong> ${state.currentTab === 'full' ? 'en Bodega Full' : ''}</span>
                   <span>Costo total en vista: <strong class="text-dark tnum">${formatCOP(subtotalCosto)}</strong> · Venta pot.: <strong class="text-success tnum">${formatCOP(subtotalVenta)}</strong></span>
               </div>`;

        return `
            ${bannerResumen}
            <div class="table-responsive">
                <table class="table table-hover table-borderless align-middle mb-0 w-100" style="font-size: 12.5px;">
                    <thead style="background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">
                        <tr>
                            <th class="py-3 ps-3 text-uppercase text-muted fw-bold" style="font-size: 11px; letter-spacing: 0.5px; min-width: 125px;">Publicación</th>
                            <th class="py-3 text-uppercase text-muted fw-bold" style="font-size: 11px; letter-spacing: 0.5px; min-width: 260px;">Producto / SKU FIFO</th>
                            <th class="py-3 text-end text-uppercase text-muted fw-bold" style="font-size: 11px; letter-spacing: 0.5px; min-width: 135px;">Unidades / Costo</th>
                            <th class="py-3 text-center text-uppercase text-muted fw-bold" style="font-size: 11px; letter-spacing: 0.5px; min-width: 155px;">Tiempo en Full</th>
                            <th class="py-3 text-end text-uppercase text-muted fw-bold" style="font-size: 11px; letter-spacing: 0.5px; min-width: 125px;">Precio / Margen</th>
                            <th class="py-3 text-center text-uppercase text-muted fw-bold" style="font-size: 11px; letter-spacing: 0.5px; min-width: 110px;">Estado</th>
                            <th class="py-3 pe-3 text-end text-uppercase text-muted fw-bold" style="width: 70px;"></th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows.map(p => this.renderRow(p)).join('')}
                    </tbody>
                </table>
            </div>
        `;
    },

    renderRow(p) {
        const avatar = getItemAvatar(p.productoVinculado?.nombre || p.titulo);
        const badgeEstado = p.estado === 'active'
            ? '<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill" style="font-size: 11px;">Activa</span>'
            : '<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill" style="font-size: 11px;">Pausada</span>';

        const utilidadHtml = p.utilidadEst === null
            ? '<span class="text-muted" style="font-size: 11px;">Sin costo</span>'
            : `<span class="fw-semibold ${p.utilidadEst < 0 ? 'text-danger' : 'text-success'} tnum" style="font-size: 11.5px;">${formatCOP(p.utilidadEst)} (${p.margenPct.toFixed(0)}%)</span>`;

        const stockContTxt = p.stockContable === null ? '—' : p.stockContable;
        const stockDiff = p.stockContable !== null && Number(p.stockContable) !== p.stockML;
        const alertasCriticas = (p.alertas || []).filter(a => a.tipo !== 'secondary').slice(0, 2);

        return `
            <tr class="payment-row ml-item-row" data-id="${escapeHtml(p.ml_item_id)}" style="cursor: pointer;">
                <!-- Columna 1: Código MCO & Fecha -->
                <td class="py-3 ps-3" style="white-space: nowrap;">
                    <div class="payment-code-badge mb-1">${escapeHtml(p.ml_item_id)}</div>
                    <div class="text-muted" style="font-size: 10.5px;">
                        <i class="bi bi-calendar3 me-1"></i>${p.fechaBase ? formatFechaCorta(p.fechaBase) : '—'}
                        ${p.fuenteFecha ? `<span class="ms-1 opacity-75">(${p.fuenteFecha})</span>` : ''}
                    </div>
                </td>

                <!-- Columna 2: Producto con Avatar + SKU + Alertas -->
                <td class="py-3" style="max-width: 340px;">
                    <div class="d-flex align-items-start gap-2">
                        <div class="payment-avatar flex-shrink-0 mt-1" style="background-color: ${avatar.bg}; color: ${avatar.color};">
                            ${escapeHtml(avatar.initials)}
                        </div>
                        <div style="min-width: 0;">
                            <div class="fw-semibold text-dark" style="font-size: 12.5px; line-height: 1.3;">
                                ${escapeHtml(p.titulo)}
                            </div>
                            <div class="d-flex align-items-center flex-wrap gap-1 mt-1" style="font-size: 11px;">
                                <span class="font-monospace text-muted">${escapeHtml(p.seller_sku || 'SIN SKU')}</span>
                                ${p.productoVinculado
                                    ? `<span class="text-muted">· ${escapeHtml(p.productoVinculado.nombre)}</span>`
                                    : `<span class="text-warning"><i class="bi bi-link-45deg"></i> Sin vincular</span>`
                                }
                                ${p.esSkuCompartido ? `<span class="badge bg-info-subtle text-info border" style="font-size: 9.5px;" title="Comparte el mismo producto FIFO con ${p.publicacionesCompartidas} publicaciones">SKU compartido (${p.publicacionesCompartidas})</span>` : ''}
                            </div>
                            ${alertasCriticas.length > 0 ? `
                                <div class="d-flex flex-wrap gap-1 mt-1">
                                    ${alertasCriticas.map(a => `<span class="badge bg-${a.tipo}-subtle text-${a.tipo} border" style="font-size: 9.5px;">${escapeHtml(a.texto)}</span>`).join('')}
                                </div>
                            ` : ''}
                        </div>
                    </div>
                </td>

                <!-- Columna 3: Unidades en Full/ML & Valor Costo -->
                <td class="py-3 text-end" style="white-space: nowrap;">
                    <div class="fw-bold text-dark tnum" style="font-size: 13px;">
                        ${p.unidadesReporte.toLocaleString('es-CO')} <span class="fw-normal text-muted" style="font-size: 11px;">uds${p.esFull ? ' Full' : ''}</span>
                    </div>
                    <div class="text-success fw-semibold tnum" style="font-size: 11.5px;">
                        ${p.costoReal > 0 ? formatCOP(p.valorInventarioCosto) : '<span class="text-muted">—</span>'}
                    </div>
                    <div class="text-muted" style="font-size: 10.5px;">
                        ${p.esFull && p.fullNoDisponible > 0
                            ? `<span class="text-warning-emphasis">${p.fullNoDisponible} no disp.</span>`
                            : `Unit: ${p.costoReal > 0 ? formatCOP(p.costoReal) : '—'}`
                        }
                    </div>
                </td>

                <!-- Columna 4: Antigüedad / Riesgo Bodegaje -->
                <td class="py-3 text-center" style="white-space: nowrap;">
                    <div>${renderBodegajeBadge(p)}</div>
                    <div class="text-muted mt-1" style="font-size: 10.5px;">
                        ${p.ventasRecientesUds > 0
                            ? `<span class="text-success fw-semibold"><i class="bi bi-lightning-charge-fill"></i> ${p.ventasRecientesUds} vend. rec.</span>`
                            : `Hist: ${p.vendidos || 0} uds`
                        }
                    </div>
                </td>

                <!-- Columna 5: Precio ML & Margen Est. -->
                <td class="py-3 text-end" style="white-space: nowrap;">
                    <div class="fw-bold text-dark tnum" style="font-size: 13px;">${formatCOP(p.precio)}</div>
                    <div>${utilidadHtml}</div>
                    ${p.envio_gratis ? `<div class="text-info" style="font-size: 10px;"><i class="bi bi-truck"></i> Envío gratis</div>` : ''}
                </td>

                <!-- Columna 6: Estado -->
                <td class="py-3 text-center">
                    ${badgeEstado}
                </td>

                <!-- Columna 7: Acción rápida -->
                <td class="py-3 pe-3 text-end">
                    <button type="button" class="btn btn-sm btn-light border btn-ml-edit" data-id="${escapeHtml(p.ml_item_id)}" style="border-radius: 6px; font-size: 12px;" title="Editar publicación">
                        <i class="bi bi-pencil-square text-primary"></i>
                    </button>
                </td>
            </tr>
        `;
    },

    renderDrawerContent(p) {
        const avatar = getItemAvatar(p.productoVinculado?.nombre || p.titulo);
        const isCritico = p.diasEnInventario !== null && p.diasEnInventario >= 90;
        const isAlerta = p.diasEnInventario !== null && p.diasEnInventario >= 60;
        const timelineDotClass = isCritico ? 'danger' : (isAlerta ? 'warning' : 'success');

        const alertas = p.alertas || [];
        const valorBannerBg = p.stockML > 0
            ? 'background: linear-gradient(135deg, #ecfdf5, #f0fdf4); border: 1px solid #a7f3d0;'
            : 'background: linear-gradient(135deg, #f8fafc, #f1f5f9); border: 1px solid #cbd5e1;';

        return `
            <!-- Header del Item -->
            <div class="d-flex align-items-start gap-3 mb-4 pb-3 border-bottom">
                <div class="payment-avatar flex-shrink-0" style="background-color: ${avatar.bg}; color: ${avatar.color}; width: 44px; height: 44px; font-size: 15px;">
                    ${escapeHtml(avatar.initials)}
                </div>
                <div style="min-width: 0;">
                    <div class="d-flex align-items-center gap-2 flex-wrap">
                        <span class="payment-code-badge">${escapeHtml(p.ml_item_id)}</span>
                        ${p.estado === 'active'
                            ? '<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill">Activa</span>'
                            : '<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill">Pausada</span>'
                        }
                        ${p.envio_gratis ? '<span class="badge bg-info-subtle text-info border rounded-pill">Envío gratis</span>' : ''}
                    </div>
                    <h4 class="fw-bold mb-0 mt-1" style="font-size: 15px; color: #0f172a; line-height: 1.35;">${escapeHtml(p.titulo)}</h4>
                    <div class="text-muted mt-1" style="font-size: 12px;">
                        SKU ML: <span class="font-monospace">${escapeHtml(p.seller_sku || 'Sin SKU')}</span>
                        ${p.productoVinculado ? ` · Contable: <strong>${escapeHtml(p.productoVinculado.nombre)}</strong>` : ''}
                    </div>
                </div>
            </div>

            <!-- Banner de Valor en Inventario -->
            <div class="p-3 rounded-3 mb-4 d-flex justify-content-between align-items-center flex-wrap gap-2" style="${valorBannerBg}">
                <div>
                    <span class="text-uppercase fw-semibold text-muted" style="font-size: 10.5px; letter-spacing: 0.5px;">Valor Inventario en ML (Costo FIFO)</span>
                    <h2 class="fw-bold ${p.stockML > 0 ? 'text-success' : 'text-secondary'} mb-0 tnum" style="letter-spacing: -0.5px; font-size: 24px;">
                        ${formatCOP(p.valorInventarioCosto)}
                    </h2>
                    <div class="text-muted" style="font-size: 11.5px;">
                        ${p.stockML.toLocaleString('es-CO')} uds × ${formatCOP(p.costoReal)} unit.
                    </div>
                </div>
                <div class="text-end">
                    <div>${renderBodegajeBadge(p)}</div>
                    <div class="text-muted mt-1" style="font-size: 11px;">
                        Venta pot.: <strong class="text-dark">${formatCOP(p.valorInventarioVenta)}</strong>
                    </div>
                </div>
            </div>

            <!-- Línea de Tiempo de Trazabilidad & Bodegaje -->
            <div class="mb-4">
                <h6 class="fw-bold text-uppercase text-muted mb-3" style="font-size: 11px; letter-spacing: 0.5px;">
                    <i class="bi bi-signpost-split me-1 text-primary"></i> Trazabilidad e Inventario
                </h6>
                <div class="ps-2">
                    <!-- Hito 1: Ingreso FIFO / Antigüedad -->
                    <div class="payment-timeline-item">
                        <div class="payment-timeline-dot ${timelineDotClass}">
                            <i class="bi bi-calendar-event" style="font-size: 9px; color: ${isCritico ? '#dc2626' : (isAlerta ? '#d97706' : '#059669')};"></i>
                        </div>
                        <div class="fw-semibold text-dark" style="font-size: 13px;">Antigüedad de Inventario</div>
                        <div class="text-muted" style="font-size: 12px; margin-top: 2px;">
                            ${p.fechaIngresoFifo
                                ? `Lote FIFO más antiguo ingresado el <strong>${formatFechaCorta(p.fechaIngresoFifo)}</strong> (<strong>${p.diasEnInventario} días</strong> en bodega · ${p.lotesCount} lote${p.lotesCount === 1 ? '' : 's'}).`
                                : (p.ml_updated_at
                                    ? `Última actualización ML: <strong>${formatFechaCorta(p.ml_updated_at)}</strong> (${p.diasEnInventario} días). Sin lote FIFO vinculado.`
                                    : 'Sin fecha de ingreso registrada.')
                            }
                        </div>
                    </div>

                    <!-- Hito 2: Sincronización de Stock -->
                    <div class="payment-timeline-item">
                        <div class="payment-timeline-dot">
                            <i class="bi bi-box-seam" style="font-size: 9px; color: #2563eb;"></i>
                        </div>
                        <div class="fw-semibold text-dark" style="font-size: 13px;">Stock ML vs Contable FIFO</div>
                        <div class="text-muted" style="font-size: 12px; margin-top: 2px;">
                            Mercado Libre: <strong>${p.stockML} uds</strong> · Contable FIFO: <strong>${p.stockContable ?? 'N/A'} uds</strong>
                            ${p.esSkuCompartido ? `<div class="text-info mt-1"><i class="bi bi-info-circle me-1"></i> Este SKU se comparte entre <strong>${p.publicacionesCompartidas}</strong> publicaciones activas.</div>` : ''}
                        </div>
                    </div>

                    <!-- Hito 3: Rotación y Ventas -->
                    <div class="payment-timeline-item">
                        <div class="payment-timeline-dot ${p.ventasRecientesUds > 0 ? 'success' : 'warning'}">
                            <i class="bi bi-graph-up" style="font-size: 9px; color: ${p.ventasRecientesUds > 0 ? '#059669' : '#d97706'};"></i>
                        </div>
                        <div class="fw-semibold text-dark" style="font-size: 13px;">Rotación y Riesgo de Bodegaje</div>
                        <div class="text-muted" style="font-size: 12px; margin-top: 2px;">
                            Vendidos históricos: <strong>${p.vendidos || 0} uds</strong> · Recientes (órdenes sync): <strong>${p.ventasRecientesUds || 0} uds</strong>
                            ${p.ultimaVentaFecha ? `<br>Última venta registrada: <strong>${formatFechaCorta(p.ultimaVentaFecha)}</strong>.` : ''}
                            ${isAlerta && p.ventasRecientesUds === 0 ? `<div class="text-danger mt-1 fw-medium"><i class="bi bi-exclamation-triangle me-1"></i> Recomendación: evaluar descuento, campaña o retiro para evitar cobro de bodegaje.</div>` : ''}
                        </div>
                    </div>
                </div>
            </div>

            <!-- Desglose Económico -->
            <div class="mb-4">
                <h6 class="fw-bold text-uppercase text-muted mb-2" style="font-size: 11px; letter-spacing: 0.5px;">
                    Desglose Unitario Estimado
                </h6>
                <div class="rounded-3 border overflow-hidden">
                    <table class="table table-sm mb-0" style="font-size: 12.5px;">
                        <tbody>
                            <tr>
                                <td class="ps-3 py-2 text-muted">Precio publicación ML</td>
                                <td class="pe-3 py-2 text-end fw-semibold tnum">${formatCOP(p.precio)}</td>
                            </tr>
                            <tr>
                                <td class="ps-3 py-2 text-muted">Comisión ML estimada (16%)</td>
                                <td class="pe-3 py-2 text-end text-danger tnum">-${formatCOP(p.comisionEst)}</td>
                            </tr>
                            <tr>
                                <td class="ps-3 py-2 text-muted">Envío gratis estimado</td>
                                <td class="pe-3 py-2 text-end text-danger tnum">${p.envioEst > 0 ? `-${formatCOP(p.envioEst)}` : '$0'}</td>
                            </tr>
                            <tr>
                                <td class="ps-3 py-2 text-muted">Costo FIFO unitario</td>
                                <td class="pe-3 py-2 text-end text-danger tnum">${p.costoReal > 0 ? `-${formatCOP(p.costoReal)}` : 'Sin costo'}</td>
                            </tr>
                            <tr class="bg-light">
                                <td class="ps-3 py-2 fw-bold text-dark">Utilidad neta unitaria</td>
                                <td class="pe-3 py-2 text-end fw-bold tnum ${p.utilidadEst !== null && p.utilidadEst < 0 ? 'text-danger' : 'text-success'}">
                                    ${p.utilidadEst !== null ? `${formatCOP(p.utilidadEst)} (${p.margenPct.toFixed(1)}%)` : '—'}
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- Alertas Accionables -->
            ${alertas.length > 0 ? `
                <div class="mb-2">
                    <h6 class="fw-bold text-uppercase text-muted mb-2" style="font-size: 11px; letter-spacing: 0.5px;">Alertas Detectadas</h6>
                    <div class="d-flex flex-column gap-2">
                        ${alertas.map(a => `
                            <div class="p-2 px-3 rounded-3 border bg-${a.tipo}-subtle text-${a.tipo}" style="font-size: 12px;">
                                <i class="bi bi-exclamation-circle me-1"></i> ${escapeHtml(a.texto)}
                            </div>
                        `).join('')}
                    </div>
                </div>
            ` : ''}
        `;
    },

    renderAnalytics(state = {}) {
        const a = state.analytics || { buckets: [], topCapital: [], topAntiguosSinVenta: [], skusCompartidos: [], resumenOrdenes: {} };
        const ord = a.resumenOrdenes || {};
        const maxCap = a.topCapital.length > 0 ? Math.max(...a.topCapital.map(p => p.valorInventarioCosto), 1) : 1;

        return `
            <div class="row g-3 mb-4">
                <!-- Antigüedad del Inventario (Prevención de Bodegaje) -->
                <div class="col-12 col-lg-7">
                    <div class="card border-0 shadow-sm h-100" style="border-radius: 14px;">
                        <div class="card-body p-4">
                            <div class="d-flex justify-content-between align-items-center mb-3">
                                <div>
                                    <h5 class="fw-bold mb-0" style="font-size: 15px; color: #0f172a;">
                                        <i class="bi bi-hourglass-split text-warning me-1"></i> Antigüedad del Inventario en ML
                                    </h5>
                                    <div class="text-muted" style="font-size: 12px;">Distribución del capital según tiempo desde ingreso FIFO (evitar pagos de bodegaje)</div>
                                </div>
                            </div>

                            <div class="d-flex flex-column gap-3">
                                ${a.buckets.map(b => `
                                    <div>
                                        <div class="d-flex justify-content-between align-items-center mb-1" style="font-size: 12.5px;">
                                            <div class="d-flex align-items-center gap-2">
                                                <span class="badge rounded-pill" style="background: ${b.bg}; color: ${b.color}; border: 1px solid ${b.color}33; font-size: 11px;">${escapeHtml(b.label)}</span>
                                                <span class="text-muted" style="font-size: 11.5px;">${escapeHtml(b.desc)}</span>
                                            </div>
                                            <div class="text-end tnum">
                                                <strong class="text-dark">${formatCOP(b.valorCosto)}</strong>
                                                <span class="text-muted ms-1" style="font-size: 11px;">(${b.unidades.toLocaleString('es-CO')} uds · ${b.pct}%)</span>
                                            </div>
                                        </div>
                                        <div class="progress" style="height: 10px; border-radius: 999px; background: #f1f5f9;">
                                            <div class="progress-bar" style="width: ${Math.max(b.pct, b.count > 0 ? 2 : 0)}%; background-color: ${b.color}; border-radius: 999px;"></div>
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Resumen de Órdenes Recientes -->
                <div class="col-12 col-lg-5">
                    <div class="card border-0 shadow-sm h-100" style="border-radius: 14px;">
                        <div class="card-body p-4 d-flex flex-column justify-content-between">
                            <div>
                                <h5 class="fw-bold mb-1" style="font-size: 15px; color: #0f172a;">
                                    <i class="bi bi-receipt-cutoff text-success me-1"></i> Desempeño de Órdenes Recientes
                                </h5>
                                <div class="text-muted mb-3" style="font-size: 12px;">Basado en <strong>${ord.cantidad || 0}</strong> ventas sincronizadas de ML</div>

                                <div class="d-flex flex-column gap-2" style="font-size: 13px;">
                                    <div class="d-flex justify-content-between py-2 border-bottom">
                                        <span class="text-muted">Ventas brutas</span>
                                        <strong class="tnum">${formatCOP(ord.totalBruto || 0)}</strong>
                                    </div>
                                    <div class="d-flex justify-content-between py-2 border-bottom">
                                        <span class="text-muted">Comisiones ML (sale_fee)</span>
                                        <strong class="text-danger tnum">-${formatCOP(ord.totalComision || 0)}</strong>
                                    </div>
                                    <div class="d-flex justify-content-between py-2 border-bottom">
                                        <span class="text-muted">Neto recibido est.</span>
                                        <strong class="text-dark tnum">${formatCOP(ord.totalNeto || 0)}</strong>
                                    </div>
                                    <div class="d-flex justify-content-between py-2 border-bottom">
                                        <span class="text-muted">Costo FIFO de ventas</span>
                                        <strong class="text-danger tnum">-${formatCOP(ord.totalCosto || 0)}</strong>
                                    </div>
                                </div>
                            </div>

                            <div class="p-3 rounded-3 mt-3" style="background: #ecfdf5; border: 1px solid #a7f3d0;">
                                <div class="text-uppercase fw-semibold text-success" style="font-size: 10.5px;">Utilidad Real vs FIFO</div>
                                <div class="fw-bold text-dark tnum" style="font-size: 22px;">
                                    ${ord.totalUtilidad !== null && ord.totalUtilidad !== undefined ? formatCOP(ord.totalUtilidad) : '—'}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div class="row g-3 mb-4">
                <!-- Top 10 Mayor Capital Inmovilizado -->
                <div class="col-12 col-lg-6">
                    <div class="card border-0 shadow-sm h-100" style="border-radius: 14px;">
                        <div class="card-body p-4">
                            <h5 class="fw-bold mb-1" style="font-size: 15px; color: #0f172a;">
                                <i class="bi bi-trophy text-primary me-1"></i> Top 10 Capital Inmovilizado en ML
                            </h5>
                            <div class="text-muted mb-3" style="font-size: 12px;">Productos con mayor valor a costo FIFO en stock ML</div>

                            <div class="d-flex flex-column gap-3">
                                ${a.topCapital.map((p, idx) => {
                                    const pct = Math.round((p.valorInventarioCosto / maxCap) * 100);
                                    return `
                                        <div>
                                            <div class="d-flex justify-content-between align-items-center mb-1" style="font-size: 12px;">
                                                <span class="text-truncate pe-2" style="max-width: 65%;">
                                                    <strong class="text-muted me-1">#${idx + 1}</strong> ${escapeHtml(p.titulo)}
                                                </span>
                                                <span class="tnum text-end">
                                                    <strong>${formatCOP(p.valorInventarioCosto)}</strong>
                                                    <span class="text-muted" style="font-size: 10.5px;">(${p.stockML} uds)</span>
                                                </span>
                                            </div>
                                            <div class="progress" style="height: 6px; border-radius: 999px; background: #f1f5f9;">
                                                <div class="progress-bar bg-primary" style="width: ${pct}%; border-radius: 999px;"></div>
                                            </div>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Top 10 Antiguos Sin Ventas Recientes -->
                <div class="col-12 col-lg-6">
                    <div class="card border-0 shadow-sm h-100" style="border-radius: 14px;">
                        <div class="card-body p-4">
                            <h5 class="fw-bold mb-1" style="font-size: 15px; color: #0f172a;">
                                <i class="bi bi-exclamation-octagon text-danger me-1"></i> Prioridad para Rotar / Liquidar
                            </h5>
                            <div class="text-muted mb-3" style="font-size: 12px;">Mayor tiempo en inventario sin ventas recientes</div>

                            <div class="table-responsive">
                                <table class="table table-sm align-middle mb-0" style="font-size: 12px;">
                                    <thead class="table-light">
                                        <tr>
                                            <th>Publicación</th>
                                            <th class="text-center">Días</th>
                                            <th class="text-end">Uds</th>
                                            <th class="text-end">Valor Costo</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        ${a.topAntiguosSinVenta.length > 0 ? a.topAntiguosSinVenta.map(p => `
                                            <tr>
                                                <td class="text-truncate" style="max-width: 220px;" title="${escapeHtml(p.titulo)}">
                                                    <span class="font-monospace text-muted me-1" style="font-size: 10px;">${escapeHtml(p.ml_item_id)}</span>
                                                    ${escapeHtml(p.titulo)}
                                                </td>
                                                <td class="text-center">${renderBodegajeBadge(p)}</td>
                                                <td class="text-end tnum fw-semibold">${p.stockML}</td>
                                                <td class="text-end tnum">${formatCOP(p.valorInventarioCosto)}</td>
                                            </tr>
                                        `).join('') : `<tr><td colspan="4" class="text-center text-muted py-3">Sin publicaciones en riesgo.</td></tr>`}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            ${a.skusCompartidos.length > 0 ? `
                <div class="alert alert-info border-0 shadow-sm mb-4" style="border-radius: 12px; font-size: 12.5px;">
                    <div class="fw-bold mb-1"><i class="bi bi-info-circle-fill me-1"></i> Nota contable: SKUs compartidos entre varias publicaciones ML</div>
                    <div class="text-dark">
                        Los siguientes productos tienen un solo stock FIFO en bodega pero se publican en múltiples variantes de Mercado Libre. Por eso en el KPI superior mostramos tanto el <strong>Valor en ML</strong> (suma por publicación) como el <strong>Valor Único FIFO</strong> (capital real en bodega sin duplicar).
                    </div>
                    <div class="d-flex flex-wrap gap-2 mt-2">
                        ${a.skusCompartidos.map(s => `
                            <span class="badge bg-white text-dark border px-2 py-1" style="font-size: 11px;">
                                <span class="font-monospace">${escapeHtml(s.sku)}</span> · ${s.publicaciones} pub. · ${s.stockContable} uds únicas (${formatCompactCOP(s.valorUnico)})
                            </span>
                        `).join('')}
                    </div>
                </div>
            ` : ''}
        `;
    },

    renderVentasTab(state) {
        const ordenes = state.ordenes || [];
        const hasOrders = Boolean(state.estado?.has_orders_scope);
        const pubById = new Map((state.publicaciones || []).map(p => [String(p.ml_item_id), p]));

        const headerBar = `
            <div class="d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2 p-3 border-bottom bg-light-subtle">
                <div style="font-size: 12.5px;" class="text-muted">
                    Mostrando <strong>${ordenes.length}</strong> órdenes recientes de Mercado Libre. El neto estimado descuenta la comisión exacta (<code>sale_fee</code>) reportada por la API.
                </div>
                <button id="btn-ml-sync-orders" class="btn btn-sm btn-primary d-flex align-items-center gap-1" style="border-radius: 8px;" ${hasOrders ? '' : 'disabled'}>
                    <i class="bi bi-arrow-repeat"></i> Sincronizar ventas
                </button>
            </div>
        `;

        if (ordenes.length === 0) {
            return `${headerBar}
                <div class="p-5 text-center text-muted">
                    <i class="bi bi-receipt-cutoff text-primary" style="font-size: 36px;"></i>
                    <p class="mt-2 mb-0" style="font-size: 13.5px;">No hay órdenes cargadas todavía. Pulsa <strong>Sincronizar ventas</strong> para importarlas.</p>
                </div>`;
        }

        const rowsHtml = ordenes.map(o => {
            const fecha = o.fecha_creacion
                ? new Date(o.fecha_creacion).toLocaleString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                : '—';
            const items = Array.isArray(o.items_json) ? o.items_json : [];
            const itemsTxt = items.map(it => {
                const qty = Number(it.cantidad || 1);
                return `<div><strong>${qty}x</strong> ${escapeHtml(it.titulo || it.ml_item_id || 'Producto')} <span class="text-muted font-monospace" style="font-size:10.5px;">${escapeHtml(it.ml_item_id || '')}</span></div>`;
            }).join('');

            const costoFifoTotal = items.reduce((acc, it) => {
                const pub = pubById.get(String(it.ml_item_id || ''));
                const cu = Number(pub?.costoReal || 0);
                return acc + (cu * Number(it.cantidad || 0));
            }, 0);
            const netoEst = Number(o.neto_recibido || 0);
            const utilEst = costoFifoTotal > 0 ? (netoEst - costoFifoTotal) : null;

            const badge = o.estado === 'paid'
                ? '<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill">Pagada</span>'
                : `<span class="badge bg-secondary-subtle text-secondary border rounded-pill">${escapeHtml(o.estado)}</span>`;

            return `
                <tr class="payment-row">
                    <td class="ps-3" style="white-space: nowrap; font-size: 11.5px;">${escapeHtml(fecha)}</td>
                    <td class="font-monospace" style="font-size: 11.5px;"><span class="payment-code-badge">#${escapeHtml(String(o.ml_order_id))}</span></td>
                    <td style="font-size: 12px;">${escapeHtml(o.comprador_nickname || '—')}</td>
                    <td style="max-width: 300px; font-size: 11.5px;">${itemsTxt || '—'}</td>
                    <td class="text-end fw-semibold tnum">${formatCOP(o.total_bruto)}</td>
                    <td class="text-end text-danger tnum">-${formatCOP(o.comision_ml)}</td>
                    <td class="text-end fw-semibold tnum">${formatCOP(netoEst)}</td>
                    <td class="text-end tnum">${utilEst === null ? '<span class="text-muted">—</span>' : `<span class="fw-semibold ${utilEst < 0 ? 'text-danger' : 'text-success'}">${formatCOP(utilEst)}</span>`}</td>
                    <td class="text-center pe-3">${badge}</td>
                </tr>
            `;
        }).join('');

        return `
            ${headerBar}
            <div class="table-responsive">
                <table class="table table-hover table-borderless align-middle mb-0" style="font-size: 12.5px;">
                    <thead style="background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">
                        <tr>
                            <th class="py-3 ps-3 text-uppercase text-muted fw-bold" style="font-size: 11px;">Fecha</th>
                            <th class="py-3 text-uppercase text-muted fw-bold" style="font-size: 11px;">Orden ML</th>
                            <th class="py-3 text-uppercase text-muted fw-bold" style="font-size: 11px;">Comprador</th>
                            <th class="py-3 text-uppercase text-muted fw-bold" style="font-size: 11px;">Productos</th>
                            <th class="py-3 text-end text-uppercase text-muted fw-bold" style="font-size: 11px;">Bruto</th>
                            <th class="py-3 text-end text-uppercase text-muted fw-bold" style="font-size: 11px;">Comisión ML</th>
                            <th class="py-3 text-end text-uppercase text-muted fw-bold" style="font-size: 11px;">Neto Est.</th>
                            <th class="py-3 text-end text-uppercase text-muted fw-bold" style="font-size: 11px;">Util. vs FIFO</th>
                            <th class="py-3 text-center pe-3 text-uppercase text-muted fw-bold" style="font-size: 11px;">Estado</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
        `;
    }
};
