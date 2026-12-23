// js/modules/mercadolibre/mercadolibre.templates.js
// Capa de presentación HTML para el módulo Mercado Libre

import { escapeHtml } from '../../shared/formatters.js';
import { formatCOP } from './mercadolibre.data.js';

export const MercadoLibreTemplates = {
    renderLayout(state = {}) {
        const kpis = state.kpis || { total: 0, activas: 0, pausadas: 0, vendidos: 0, vinculadas: 0, conAlertas: 0 };
        const estado = state.estado || {};
        const connected = Boolean(estado.connected);
        const nick = escapeHtml(estado.nickname || 'Sin conectar');
        const hasOrders = Boolean(estado.has_orders_scope);
        const lastSync = estado.last_sync_at
            ? new Date(estado.last_sync_at).toLocaleString('es-CO')
            : 'Nunca';

        return `
            <div class="dash-layout p-4" style="max-width: 1320px; margin: 0 auto; font-family: 'Inter', system-ui, sans-serif;">
                <!-- Header -->
                <div class="d-flex flex-column flex-md-row justify-content-between align-items-md-center mb-4 gap-3">
                    <div>
                        <div class="d-flex align-items-center gap-2 flex-wrap">
                            <h2 class="page-title mb-0" style="font-size: 24px; font-weight: 800; color: #0f172a; letter-spacing: -0.5px;">
                                Mercado Libre
                            </h2>
                            <span class="badge" style="background-color: ${connected ? '#ecfdf5' : '#fef3c7'}; color: ${connected ? '#047857' : '#92400e'}; font-size: 11px; font-weight: 700; border-radius: 9999px; padding: 4px 10px; border: 1px solid ${connected ? '#a7f3d0' : '#fcd34d'};">
                                <i class="bi ${connected ? 'bi-check-circle-fill' : 'bi-clock-history'} me-1"></i>
                                ${connected ? `Conectado · ${nick}` : 'Pendiente de conexión Edge'}
                            </span>
                            <span class="badge bg-light text-secondary border" style="font-size: 11px; font-weight: 600; border-radius: 9999px; padding: 4px 10px;">
                                Ventas API: ${hasOrders ? 'Activa' : 'Pendiente propagación'}
                            </span>
                        </div>
                        <p class="text-muted mb-0" style="font-size: 13px; margin-top: 3px;">
                            Control de publicaciones, precios, stock sincronizado y márgenes reales contra costos FIFO. Última sync: <strong>${escapeHtml(lastSync)}</strong>
                        </p>
                    </div>
                    <div class="d-flex flex-wrap align-items-center gap-2">
                        <button id="btn-ml-sync" class="btn btn-primary d-flex align-items-center gap-1" style="font-weight: 600; font-size: 13px; border-radius: 8px;" ${estado.available ? '' : 'disabled'}>
                            <i class="bi bi-arrow-repeat"></i> Sincronizar con ML
                        </button>
                        <button id="btn-ml-refresh" class="btn btn-light bg-white border text-secondary" style="border-radius: 8px;" title="Recargar vista">
                            <i class="bi bi-arrow-clockwise"></i>
                        </button>
                    </div>
                </div>

                ${state.setupRequired ? this.renderSetupBanner(state) : ''}

                <!-- KPI Cards -->
                <div class="row g-3 mb-4">
                    <div class="col-12 col-sm-6 col-lg-3">
                        <div class="payment-kpi-card">
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="ds-kpi-label">Publicaciones</span>
                                <div class="payment-kpi-icon blue-bg"><i class="bi bi-bag-check"></i></div>
                            </div>
                            <div class="ds-kpi-value" id="ml-kpi-total">${kpis.total}</div>
                            <div class="text-muted" style="font-size: 12px;">${kpis.activas} activas · ${kpis.pausadas} pausadas</div>
                        </div>
                    </div>
                    <div class="col-12 col-sm-6 col-lg-3">
                        <div class="payment-kpi-card">
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="ds-kpi-label">Vendidos Históricos</span>
                                <div class="payment-kpi-icon green-bg"><i class="bi bi-graph-up-arrow"></i></div>
                            </div>
                            <div class="ds-kpi-value" id="ml-kpi-vendidos">${kpis.vendidos}</div>
                            <div class="text-muted" style="font-size: 12px;">Unidades acumuladas</div>
                        </div>
                    </div>
                    <div class="col-12 col-sm-6 col-lg-3">
                        <div class="payment-kpi-card">
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="ds-kpi-label">Vinculadas a FIFO</span>
                                <div class="payment-kpi-icon purple-bg"><i class="bi bi-link-45deg"></i></div>
                            </div>
                            <div class="ds-kpi-value" id="ml-kpi-vinculadas">${kpis.vinculadas} / ${kpis.total}</div>
                            <div class="text-muted" style="font-size: 12px;">Cruce por SKU o manual</div>
                        </div>
                    </div>
                    <div class="col-12 col-sm-6 col-lg-3">
                        <div class="payment-kpi-card">
                            <div class="d-flex justify-content-between align-items-start mb-2">
                                <span class="ds-kpi-label">Alertas Activas</span>
                                <div class="payment-kpi-icon amber-bg"><i class="bi bi-exclamation-triangle"></i></div>
                            </div>
                            <div class="ds-kpi-value" id="ml-kpi-alertas">${kpis.conAlertas}</div>
                            <div class="text-muted" style="font-size: 12px;">Margen, stock o título</div>
                        </div>
                    </div>
                </div>

                <!-- Tabs + Filters -->
                <div class="card border-0 shadow-sm bg-white" style="border-radius: 14px;">
                    <div class="card-header bg-white border-bottom px-3 pt-3 pb-0 d-flex flex-column flex-md-row justify-content-between gap-2" style="border-top-left-radius: 14px; border-top-right-radius: 14px;">
                        <ul class="nav nav-tabs border-0" id="ml-tabs">
                            <li class="nav-item">
                                <button class="nav-link ${state.currentTab === 'publicaciones' ? 'active fw-bold' : ''}" data-tab="publicaciones">
                                    <i class="bi bi-grid me-1"></i> Publicaciones
                                </button>
                            </li>
                            <li class="nav-item">
                                <button class="nav-link ${state.currentTab === 'alertas' ? 'active fw-bold' : ''}" data-tab="alertas">
                                    <i class="bi bi-exclamation-circle me-1"></i> Alertas
                                    ${kpis.conAlertas > 0 ? `<span class="badge bg-warning text-dark ms-1">${kpis.conAlertas}</span>` : ''}
                                </button>
                            </li>
                            <li class="nav-item">
                                <button class="nav-link ${state.currentTab === 'ventas' ? 'active fw-bold' : ''}" data-tab="ventas">
                                    <i class="bi bi-receipt me-1"></i> Ventas (Fase 2)
                                </button>
                            </li>
                        </ul>
                        <div class="d-flex align-items-center gap-2 pb-2">
                            <input type="search" id="ml-search" class="form-control form-control-sm" placeholder="Buscar MCO, título o SKU..." value="${escapeHtml(state.searchQuery || '')}" style="min-width: 220px;">
                            <select id="ml-filter-estado" class="form-select form-select-sm" style="width: auto;">
                                <option value="todas" ${state.filtroEstado === 'todas' ? 'selected' : ''}>Todas</option>
                                <option value="active" ${state.filtroEstado === 'active' ? 'selected' : ''}>Activas</option>
                                <option value="paused" ${state.filtroEstado === 'paused' ? 'selected' : ''}>Pausadas</option>
                            </select>
                        </div>
                    </div>
                    <div class="card-body p-0" id="ml-tab-content">
                        ${this.renderTabContent(state)}
                    </div>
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
                <ol class="mb-0" style="font-size: 12.5px;">
                    <li>Ejecuta <code>supabase_ml_migration.sql</code> en el SQL Editor de Supabase.</li>
                    <li>Configura los secretos <code>ML_APP_ID</code>, <code>ML_CLIENT_SECRET</code> y <code>ML_REDIRECT_URI</code> en <strong>Edge Functions → Secrets</strong>.</li>
                    <li>Despliega <code>supabase/functions/mercadolibre/index.ts</code> y carga el snapshot inicial con <code>sync_ml_to_supabase.py</code>.</li>
                </ol>
                ${state.setupError ? `<div class="mt-2 text-muted" style="font-size: 11px;">Detalle técnico: ${escapeHtml(state.setupError)}</div>` : ''}
            </div>
        `;
    },

    renderTabContent(state) {
        if (state.currentTab === 'ventas') {
            return `
                <div class="p-5 text-center">
                    <i class="bi bi-receipt-cutoff text-primary" style="font-size: 40px;"></i>
                    <h5 class="mt-3 fw-bold">Importación automática de ventas (Fase 2)</h5>
                    <p class="text-muted mx-auto mb-0" style="max-width: 560px; font-size: 13.5px;">
                        La tabla <code>ml_ordenes</code> ya quedó definida en la migración SQL. En cuanto Mercado Libre termine de propagar el permiso <code>orders-shipments</code>, aquí aparecerá el botón para traer cada venta, su comisión exacta, el envío y generar la factura + descuento FIFO automáticamente sin duplicados.
                    </p>
                </div>
            `;
        }

        const rows = state.filtered || [];
        if (rows.length === 0) {
            return `
                <div class="p-5 text-center text-muted">
                    <i class="bi bi-inbox" style="font-size: 36px;"></i>
                    <p class="mt-2 mb-0" style="font-size: 13.5px;">No hay publicaciones para mostrar con los filtros actuales.</p>
                </div>
            `;
        }

        return `
            <div class="table-responsive">
                <table class="table table-hover align-middle mb-0" style="font-size: 12.5px;">
                    <thead class="table-light">
                        <tr>
                            <th>Publicación / Título</th>
                            <th>SKU / Vínculo FIFO</th>
                            <th class="text-end">Precio ML</th>
                            <th class="text-end">Costo FIFO</th>
                            <th class="text-end">Utilidad Est.</th>
                            <th class="text-center">Stock ML / Cont.</th>
                            <th class="text-center">Vend.</th>
                            <th class="text-center">Estado</th>
                            <th class="text-end">Acción</th>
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
        const badgeEstado = p.estado === 'active'
            ? '<span class="badge bg-success-subtle text-success border border-success-subtle">Activa</span>'
            : '<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle">Pausada</span>';

        const utilidadHtml = p.utilidadEst === null
            ? '<span class="text-muted">—</span>'
            : `<span class="fw-semibold ${p.utilidadEst < 0 ? 'text-danger' : 'text-success'}">${formatCOP(p.utilidadEst)}</span>
               <div class="text-muted" style="font-size: 10.5px;">${p.margenPct.toFixed(1)}%</div>`;

        const stockContTxt = p.stockContable === null ? '—' : p.stockContable;
        const stockDiff = p.stockContable !== null && Number(p.stockContable) !== Number(p.stock_ml);

        const alertasHtml = p.alertas
            .filter(a => a.tipo !== 'secondary')
            .map(a => `<span class="badge bg-${a.tipo}-subtle text-${a.tipo} border me-1 mt-1" style="font-size: 10px;">${escapeHtml(a.texto)}</span>`)
            .join('');

        return `
            <tr>
                <td style="max-width: 340px;">
                    <div class="fw-semibold text-dark">${escapeHtml(p.titulo)}</div>
                    <div class="d-flex align-items-center flex-wrap gap-1 mt-1" style="font-size: 11px;">
                        <a href="${escapeHtml(p.permalink || '#')}" target="_blank" rel="noopener noreferrer" class="text-decoration-none font-monospace">${escapeHtml(p.ml_item_id)}</a>
                        ${p.envio_gratis ? '<span class="badge bg-info-subtle text-info border" style="font-size: 9.5px;">Envío gratis</span>' : ''}
                    </div>
                    ${alertasHtml}
                </td>
                <td style="min-width: 150px;">
                    <div class="font-monospace text-muted" style="font-size: 11px;">${escapeHtml(p.seller_sku || 'SIN SKU')}</div>
                    ${p.productoVinculado
                        ? `<div class="text-dark" style="font-size: 11.5px;">${escapeHtml(p.productoVinculado.nombre)}</div>`
                        : `<span class="text-warning" style="font-size: 11px;"><i class="bi bi-link-45deg"></i> Sin vincular</span>`
                    }
                </td>
                <td class="text-end fw-semibold">${formatCOP(p.precio)}</td>
                <td class="text-end">${p.costoReal > 0 ? formatCOP(p.costoReal) : '<span class="text-muted">—</span>'}</td>
                <td class="text-end">${utilidadHtml}</td>
                <td class="text-center">
                    <span class="fw-bold ${stockDiff ? 'text-warning' : ''}">${p.stock_ml}</span>
                    <span class="text-muted">/ ${stockContTxt}</span>
                </td>
                <td class="text-center">${p.vendidos}</td>
                <td class="text-center">${badgeEstado}</td>
                <td class="text-end">
                    <button class="btn btn-sm btn-outline-primary btn-ml-edit" data-id="${escapeHtml(p.ml_item_id)}" style="border-radius: 6px; font-size: 11.5px;" title="Editar publicación">
                        <i class="bi bi-pencil-square"></i>
                    </button>
                </td>
            </tr>
        `;
    }
};
