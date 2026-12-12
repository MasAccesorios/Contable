// js/modules/inventario/ajustes.js
// Módulo de Ajustes de Inventario 360° (Orquestador Principal y Formulario Transaccional)

import { escapeHtml, parseCurrencyValue, applyCurrencyFormatting } from '../../shared/formatters.js';
import { AjustesData } from './ajustes.data.js';
import { AjustesTemplates } from './ajustes.templates.js';
import { AjustesEvents } from './ajustes.events.js';

function getLocalDate(d = new Date()) {
    const pad = n => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const AjustesInventarioModule = {
    data: AjustesData,
    templates: AjustesTemplates,
    events: AjustesEvents,

    state: {
        todosAjustes: [],
        currentTab: 'todas',
        searchQuery: '',
        currentPage: 1,
        itemsPerPage: 15,
        kpis: {
            totalAjustes: 0,
            unidadesIncrementadas: 0,
            unidadesDisminuidas: 0,
            balanceNeto: 0,
            totalItems: 0,
            tabCounts: {
                todas: 0,
                incrementos: 0,
                disminuciones: 0,
                checkpoints: 0
            }
        },
        isDrawerOpen: false,
        isLoading: false
    },

    async init(element) {
        if (!element) return;
        this.element = element;

        const hash = (typeof window !== 'undefined' && window.location?.hash) ? window.location.hash : '';
        const hashParts = hash.split('/');
        const action = hashParts[3];
        const id = hashParts[4];

        if (action === 'nuevo') {
            await this.renderForm(element);
        } else if (action === 'ver') {
            await this.renderForm(element, id, true);
        } else {
            await this.renderList(element);
        }

        return () => {
            this.events.cleanup();
        };
    },

    async renderList(element) {
        // Reset state
        this.state.currentPage = 1;
        this.state.searchQuery = '';
        this.state.currentTab = 'todas';
        this.state.isDrawerOpen = false;

        // Render Base Layout
        element.innerHTML = this.templates.renderLayout(this.state);

        // Bind Static Events
        this.events.bindEvents(this);

        // Load Data
        await this.cargarDatos();
    },

    async cargarDatos() {
        if (!this.element) return;
        this.state.isLoading = true;

        const overlay = this.element.querySelector('#grid-loading-overlay');
        if (overlay) overlay.style.display = 'flex';

        try {
            const ajustes = await this.data.cargarAjustes();
            this.state.todosAjustes = ajustes || [];

            // Calcular KPIs ejecutivos
            this.state.kpis = this.data.calcularKpis(this.state.todosAjustes);

            // Actualizar tarjetas de KPI en DOM
            this.actualizarKpisEnDOM();

            // Actualizar tabla y paginador
            this.actualizarGrilla();
        } catch (err) {
            console.error('[AjustesInventarioModule] Error cargando ajustes:', err);
            const wrapper = this.element.querySelector('#ajustes-table-wrapper');
            if (wrapper) {
                wrapper.innerHTML = `
                    <div class="card border-0 shadow-xs p-4 text-center text-danger" style="border-radius: 10px; background: #fff;">
                        <i class="bi bi-exclamation-triangle fs-3 mb-2"></i>
                        <h6 class="fw-bold mb-1">Error al cargar ajustes de inventario</h6>
                        <p class="text-muted mb-3" style="font-size: 13px;">${escapeHtml(err.message || 'Error de conexión con la base de datos.')}</p>
                        <button class="btn btn-sm btn-light border mx-auto px-3" onclick="window.location.reload()">
                            Reintentar
                        </button>
                    </div>
                `;
            }
        } finally {
            this.state.isLoading = false;
            if (overlay) overlay.style.display = 'none';
        }
    },

    actualizarKpisEnDOM() {
        if (!this.element) return;
        const kpis = this.state.kpis || {};
        const elTotal = this.element.querySelector('#kpi-total-ajustes');
        const elInc = this.element.querySelector('#kpi-unidades-incrementadas');
        const elDis = this.element.querySelector('#kpi-unidades-disminuidas');
        const elBal = this.element.querySelector('#kpi-balance-neto');

        if (elTotal) elTotal.textContent = this.templates.formatNumero(kpis.totalAjustes);
        if (elInc) elInc.textContent = `+${this.templates.formatNumero(kpis.unidadesIncrementadas)}`;
        if (elDis) elDis.textContent = `-${this.templates.formatNumero(kpis.unidadesDisminuidas)}`;
        if (elBal) {
            elBal.textContent = `${kpis.balanceNeto > 0 ? '+' : ''}${this.templates.formatNumero(kpis.balanceNeto)}`;
            elBal.className = `payment-kpi-value fw-bold ${kpis.balanceNeto >= 0 ? 'text-primary' : 'text-danger'} tnum`;
        }

        // Actualizar contadores de tabs
        const counts = kpis.tabCounts || {};
        const updateBadge = (id, val) => {
            const btn = this.element.querySelector(id);
            const badge = btn?.querySelector('.payment-tab-badge, .badge');
            if (badge) badge.textContent = val || 0;
        };

        updateBadge('#tab-todas', counts.todas);
        updateBadge('#tab-incrementos', counts.incrementos);
        updateBadge('#tab-disminuciones', counts.disminuciones);
        updateBadge('#tab-checkpoints', counts.checkpoints);
    },

    actualizarGrilla() {
        if (!this.element) return;

        // 1. Filtrar ajustes según pestaña y buscador
        const filtrados = this.data.filtrarAjustes(this.state.todosAjustes, {
            tab: this.state.currentTab,
            query: this.state.searchQuery
        });

        // 2. Paginar lista resultante
        const paginado = this.data.paginar(filtrados, this.state.currentPage, this.state.itemsPerPage);
        this.state.currentPage = paginado.currentPage;

        // 3. Renderizar tabla
        const tableWrapper = this.element.querySelector('#ajustes-table-wrapper');
        if (tableWrapper) {
            tableWrapper.innerHTML = this.templates.renderGrid(paginado.items, this.state);
        }

        // 4. Renderizar paginador
        const paginationContainer = this.element.querySelector('#ajustes-pagination-container');
        if (paginationContainer) {
            paginationContainer.innerHTML = this.templates.renderPagination(paginado.totalItems, paginado.currentPage, paginado.pageSize);
        }

        // 5. Vincular eventos dinámicos de filas y paginación
        this.events.bindGridEvents(this);
    },

    // =========================================================================
    // FORMULARIO TRANSACCIONAL (NUEVO / VER AJUSTE) - PRESERVADO Y ROBUSTO
    // =========================================================================
    async renderForm(element, id = null, isViewOnly = false) {
        element.innerHTML = `
            <div class="d-flex justify-content-center align-items-center" style="min-height: 400px;">
                <div class="spinner-border" style="color: var(--primary);" role="status"></div>
            </div>
        `;

        try {
            const [supabase, DB, { CoreActions }, { ItemEngine }] = await Promise.all([
                this.data.getSupabase(),
                this.data.getDB(),
                import('../../shared/crud.js'),
                import('../../shared/itemEngine.js')
            ]);

            let ajuste = { fecha: getLocalDate(), observaciones: '', detalles: [] };

            if (id) {
                const { data, error } = await supabase.from('ajustes_inventario').select('*').eq('id', id).single();
                if (error) throw error;
                ajuste = data;
                if (typeof ajuste.detalles === 'string') {
                    try {
                        ajuste.detalles = JSON.parse(ajuste.detalles);
                    } catch (e) {
                        ajuste.detalles = [];
                    }
                }
            } else {
                const { data: numData } = await supabase.rpc('get_next_sequence_value', { seq_name: 'ajustes_inventario_seq' });
                ajuste.numero = numData || 'Auto';
            }

            const productos = await DB.getAll('productos');
            const detallesRender = (ajuste.detalles && ajuste.detalles.length > 0) ? ajuste.detalles : [{}];

            const headerHtml = CoreActions.renderDocumentHeader('inventario/ajustes', 'Volver a Ajustes de Inventario');
            const tipoBadgeComprobante = isViewOnly
                ? `<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill px-3 py-1 fw-semibold" style="font-size: 11px;"><i class="bi bi-eye me-1"></i>Solo lectura</span>`
                : `<span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill px-3 py-1 fw-semibold" style="font-size: 11px;"><i class="bi bi-boxes me-1"></i>Control FIFO</span>`;

            element.innerHTML = `
                <div class="dash-layout p-4" style="max-width: 1200px; margin: 0 auto; font-family: 'Inter', system-ui, sans-serif;">
                    <!-- BREADCRUMB & TOP HEADER -->
                    <div class="d-flex justify-content-between align-items-center mb-2">
                        ${headerHtml}
                        <div class="d-flex align-items-center gap-2">
                            ${tipoBadgeComprobante}
                            <span class="badge bg-light text-dark border px-3 py-2 fw-semibold tnum shadow-xs" style="font-size: 12px; border-radius: 999px;">
                                <i class="bi bi-hash me-1 text-primary"></i>No. ${escapeHtml(ajuste.numero)}
                            </span>
                        </div>
                    </div>

                    <div class="d-flex flex-column flex-md-row justify-content-between align-items-start align-items-md-center gap-3 mb-4">
                        <div>
                            <h2 class="h3 fw-bold mb-1" style="color: var(--text-main); letter-spacing: -0.5px;">
                                ${id ? (isViewOnly ? 'Ver Ajuste de Inventario' : 'Editar Ajuste de Inventario') : 'Nuevo Ajuste de Inventario'}
                            </h2>
                            <p class="text-muted mb-0" style="font-size: 13px;">
                                Registra incrementos por sobrantes o disminuciones por mermas con afectación automática de lotes FIFO.
                            </p>
                        </div>
                        ${!isViewOnly ? `
                        <div class="d-flex align-items-center gap-2">
                            <button type="button" class="btn btn-light bg-white border text-secondary px-3 shadow-xs" onclick="window.location.hash='#/inventario/ajustes'" style="border-radius: 8px; font-weight: 500;">
                                Cancelar
                            </button>
                            <button type="button" class="btn btn-primary-action px-4 shadow-sm" id="btn-guardar-ajuste-top">
                                <i class="bi bi-save me-2"></i>Guardar Ajuste
                            </button>
                        </div>
                        ` : (id ? `
                        <div class="d-flex align-items-center gap-2">
                            <button type="button" class="btn btn-outline-danger px-3 shadow-xs" id="btn-eliminar-ajuste-form" style="border-radius: 8px; font-weight: 500;">
                                <i class="bi bi-trash me-2"></i>Anular / Eliminar
                            </button>
                        </div>
                        ` : '')}
                    </div>

                    <!-- KPI CARDS DE IMPACTO EN TIEMPO REAL (ESTILO CUENTAS DE COBRO) -->
                    <div class="row g-3 mb-4">
                        <div class="col-6 col-lg-3">
                            <div class="payment-kpi-card" style="border-left: 3px solid #2563eb; min-height: 112px;">
                                <div class="d-flex justify-content-between align-items-start mb-1">
                                    <span class="text-uppercase fw-semibold text-muted" style="font-size: 11px; letter-spacing: 0.5px;">Ítems en Ajuste</span>
                                    <div class="payment-kpi-icon blue-bg" style="width: 34px; height: 34px; font-size: 16px;">
                                        <i class="bi bi-boxes"></i>
                                    </div>
                                </div>
                                <div id="resumen-kpi-items" class="kpi-value text-dark fw-bold tnum" style="font-size: 20px;">0</div>
                                <div class="text-muted" style="font-size: 11px;">Referencias seleccionadas</div>
                            </div>
                        </div>
                        <div class="col-6 col-lg-3">
                            <div class="payment-kpi-card" style="border-left: 3px solid #059669; min-height: 112px;">
                                <div class="d-flex justify-content-between align-items-start mb-1">
                                    <span class="text-uppercase fw-semibold text-muted" style="font-size: 11px; letter-spacing: 0.5px;">Entradas (+)</span>
                                    <div class="payment-kpi-icon in-bg" style="width: 34px; height: 34px; font-size: 16px;">
                                        <i class="bi bi-arrow-up-circle"></i>
                                    </div>
                                </div>
                                <div id="resumen-kpi-entradas" class="kpi-value text-success fw-bold tnum" style="font-size: 20px;">+0 uds</div>
                                <div id="resumen-kpi-entradas-valor" class="text-muted tnum" style="font-size: 11px;">$ 0 valorizado</div>
                            </div>
                        </div>
                        <div class="col-6 col-lg-3">
                            <div class="payment-kpi-card" style="border-left: 3px solid #dc2626; min-height: 112px;">
                                <div class="d-flex justify-content-between align-items-start mb-1">
                                    <span class="text-uppercase fw-semibold text-muted" style="font-size: 11px; letter-spacing: 0.5px;">Salidas / Mermas (-)</span>
                                    <div class="payment-kpi-icon out-bg" style="width: 34px; height: 34px; font-size: 16px;">
                                        <i class="bi bi-arrow-down-circle"></i>
                                    </div>
                                </div>
                                <div id="resumen-kpi-salidas" class="kpi-value text-danger fw-bold tnum" style="font-size: 20px;">-0 uds</div>
                                <div class="text-muted" style="font-size: 11px;">Descuento automático FIFO</div>
                            </div>
                        </div>
                        <div class="col-6 col-lg-3">
                            <div class="payment-kpi-card" style="border-left: 3px solid #d97706; min-height: 112px;">
                                <div class="d-flex justify-content-between align-items-start mb-1">
                                    <span class="text-uppercase fw-semibold text-muted" style="font-size: 11px; letter-spacing: 0.5px;">Balance Neto</span>
                                    <div class="payment-kpi-icon pending-bg" style="width: 34px; height: 34px; font-size: 16px;">
                                        <i class="bi bi-sliders"></i>
                                    </div>
                                </div>
                                <div id="resumen-kpi-neto" class="kpi-value text-dark fw-bold tnum" style="font-size: 20px;">0 uds</div>
                                <div class="text-muted" style="font-size: 11px;">Variación neta de stock</div>
                            </div>
                        </div>
                    </div>

                    <!-- DETALLES DEL COMPROBANTE -->
                    <div class="card border-0 shadow-sm mb-4" style="border-radius: 12px; overflow: visible;">
                        <div class="card-header bg-white border-bottom p-3 d-flex justify-content-between align-items-center" style="border-radius: 12px 12px 0 0;">
                            <div class="d-flex align-items-center gap-2">
                                <span class="badge bg-primary-subtle text-primary rounded-circle d-inline-flex align-items-center justify-content-center" style="width: 26px; height: 26px;">
                                    <i class="bi bi-file-earmark-text"></i>
                                </span>
                                <h6 class="mb-0 fw-bold" style="color: var(--text-main);">Detalles del comprobante</h6>
                            </div>
                            <span class="text-muted" style="font-size: 12px;">Campos con * son obligatorios</span>
                        </div>
                        <div class="card-body p-4">
                            <div class="row g-3">
                                <div class="col-md-4">
                                    <label class="form-label text-muted small fw-medium">
                                        <i class="bi bi-calendar3 me-1 text-primary"></i>Fecha del Ajuste *
                                    </label>
                                    <input type="date" class="form-control" id="ajuste-fecha" value="${escapeHtml(ajuste.fecha)}" ${isViewOnly ? 'disabled' : ''}>
                                </div>
                                <div class="col-md-8">
                                    <label class="form-label text-muted small fw-medium">
                                        <i class="bi bi-chat-left-text me-1 text-primary"></i>Motivo / Observaciones
                                    </label>
                                    <textarea class="form-control" id="ajuste-observaciones" rows="1" placeholder="Ej. Inventario dañado por filtración, garantía de cliente, sobrante físico..." ${isViewOnly ? 'disabled' : ''}>${escapeHtml(ajuste.observaciones)}</textarea>
                                    ${!isViewOnly ? `
                                    <div class="d-flex flex-wrap align-items-center gap-1 mt-2">
                                        <span class="text-muted me-1" style="font-size: 11px;">Motivos rápidos:</span>
                                        <button type="button" class="btn btn-sm btn-light border rounded-pill py-0 px-2 btn-motivo-rapido" data-motivo="Sobrante detectado en conteo físico" style="font-size: 11px;">+ Sobrante físico</button>
                                        <button type="button" class="btn btn-sm btn-light border rounded-pill py-0 px-2 btn-motivo-rapido" data-motivo="Mercancía dañada o averiada" style="font-size: 11px;">Mercancía dañada</button>
                                        <button type="button" class="btn btn-sm btn-light border rounded-pill py-0 px-2 btn-motivo-rapido" data-motivo="Ingreso por garantía de cliente" style="font-size: 11px;">Garantía cliente</button>
                                        <button type="button" class="btn btn-sm btn-light border rounded-pill py-0 px-2 btn-motivo-rapido" data-motivo="Merma o faltante en inventario" style="font-size: 11px;">Merma / Faltante</button>
                                    </div>
                                    ` : ''}
                                </div>
                            </div>
                        </div>
                    </div>

                    <!-- ÍTEMS A AJUSTAR -->
                    <div class="card border-0 shadow-sm mb-4" style="border-radius: 12px; overflow: visible;">
                        <div class="card-header bg-white border-bottom p-3 d-flex justify-content-between align-items-center" style="border-radius: 12px 12px 0 0;">
                            <div class="d-flex align-items-center gap-2">
                                <span class="badge bg-primary-subtle text-primary rounded-circle d-inline-flex align-items-center justify-content-center" style="width: 26px; height: 26px;">
                                    <i class="bi bi-list-check"></i>
                                </span>
                                <h6 class="mb-0 fw-bold" style="color: var(--text-main);">Ítems a ajustar</h6>
                            </div>
                            <span class="text-muted" style="font-size: 12px;">
                                <i class="bi bi-info-circle me-1"></i>El saldo resultante se calcula en vivo
                            </span>
                        </div>
                        <div class="card-body p-0">
                            <div class="table-responsive" style="overflow: visible;">
                                <table class="table table-hover align-middle mb-0" id="ajustes-table" style="min-width: 820px;">
                                    <thead style="background-color: var(--bg-main, #f8fafc);">
                                        <tr style="border-bottom: 2px solid var(--border-color, #e2e8f0); color: var(--text-muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px;">
                                            <th class="ps-4 py-3" style="width: 32%; font-weight: 600;">Ítem / Referencia</th>
                                            <th class="py-3 text-center" style="width: 18%; font-weight: 600;">Stock → Saldo</th>
                                            <th class="py-3 text-center" style="width: 19%; font-weight: 600;">Tipo de Ajuste</th>
                                            <th class="py-3 text-end" style="width: 11%; font-weight: 600;">Cantidad</th>
                                            <th class="py-3 text-end" style="width: 15%; font-weight: 600;">Costo Unitario</th>
                                            ${!isViewOnly ? '<th class="pe-4 py-3 text-center" style="width: 5%;"></th>' : ''}
                                        </tr>
                                    </thead>
                                    <tbody id="ajustes-body">
                                        <!-- Renderizado dinámico -->
                                    </tbody>
                                </table>
                            </div>
                        </div>
                        ${!isViewOnly ? `
                        <div class="p-3 border-top bg-light d-flex justify-content-between align-items-center" style="border-radius: 0 0 12px 12px;">
                            <button type="button" class="btn btn-sm btn-outline-primary fw-medium" id="btn-add-line" style="border-radius: 6px;">
                                <i class="bi bi-plus-lg me-1"></i>Agregar línea
                            </button>
                            <span class="text-muted" style="font-size: 12px;">
                                Selecciona <strong>Entrada (+)</strong> para sumar unidades o <strong>Salida (-)</strong> para descontar por FIFO.
                            </span>
                        </div>
                        ` : ''}
                    </div>

                    <!-- RESUMEN FINAL Y ACCIONES -->
                    <div class="row justify-content-end">
                        <div class="col-md-6 col-lg-5">
                            <div class="card border-0 shadow-sm" style="border-radius: 12px;">
                                <div class="card-body p-4">
                                    <div class="d-flex justify-content-between mb-2">
                                        <span class="text-muted fw-medium" style="font-size: 13px;">Total Entradas (+):</span>
                                        <span class="fw-bold text-success tnum" id="resumen-card-entradas" style="font-size: 13px;">+0 uds</span>
                                    </div>
                                    <div class="d-flex justify-content-between mb-2">
                                        <span class="text-muted fw-medium" style="font-size: 13px;">Total Salidas (-):</span>
                                        <span class="fw-bold text-danger tnum" id="resumen-card-salidas" style="font-size: 13px;">-0 uds</span>
                                    </div>
                                    <div class="d-flex justify-content-between mb-3 pb-3 border-bottom">
                                        <span class="text-muted fw-medium" style="font-size: 13px;">Valorizado Entradas:</span>
                                        <span class="fw-bold text-dark tnum" id="resumen-card-valor" style="font-size: 13px;">$ 0</span>
                                    </div>
                                    <div class="d-flex justify-content-between align-items-center mb-3">
                                        <span class="text-muted fw-bold" style="font-size: 15px;">Variación Neta:</span>
                                        <span class="fw-bold fs-5 tnum" id="resumen-card-neto" style="color: var(--primary);">0 uds</span>
                                    </div>
                                    ${!isViewOnly ? `
                                    <div class="d-flex justify-content-end gap-2 pt-2">
                                        <button type="button" class="btn btn-light border px-4" onclick="window.location.hash='#/inventario/ajustes'" style="border-radius: 8px; font-weight: 500;">
                                            Cancelar
                                        </button>
                                        <button type="button" class="btn btn-primary-action px-4 shadow-sm" id="btn-guardar-ajuste">
                                            <i class="bi bi-save me-2"></i>Guardar Ajuste
                                        </button>
                                    </div>
                                    ` : ''}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            `;

            const tbody = element.querySelector('#ajustes-body');

            const formatUds = (n) => Number(n || 0).toLocaleString('es-CO', { maximumFractionDigits: 2 });
            const formatCop = (n) => '$ ' + Number(n || 0).toLocaleString('es-CO', { maximumFractionDigits: 0 });

            const updateResumen = () => {
                const rows = tbody.querySelectorAll('.item-row');
                let totalItems = 0;
                let totalEntradas = 0;
                let totalSalidas = 0;
                let valorEntradas = 0;

                rows.forEach(r => {
                    const pid = r.querySelector('.input-prod-id')?.value;
                    const tipo = r.querySelector('.select-tipo-ajuste')?.value;
                    const qty = parseFloat(r.querySelector('.input-cantidad')?.value) || 0;
                    const costo = parseCurrencyValue(r.querySelector('.input-costo')?.value);

                    if (pid || qty > 0) totalItems += 1;
                    if (tipo === 'incremento' && qty > 0) {
                        totalEntradas += qty;
                        valorEntradas += qty * costo;
                    } else if (tipo === 'disminucion' && qty > 0) {
                        totalSalidas += qty;
                    }
                });

                const neto = totalEntradas - totalSalidas;
                const netoText = `${neto > 0 ? '+' : ''}${formatUds(neto)} uds`;
                const netoColorClass = neto > 0 ? 'text-success' : (neto < 0 ? 'text-danger' : 'text-dark');

                const setTxt = (sel, txt) => {
                    const el = element.querySelector(sel);
                    if (el) el.textContent = txt;
                };

                setTxt('#resumen-kpi-items', formatUds(totalItems));
                setTxt('#resumen-kpi-entradas', `+${formatUds(totalEntradas)} uds`);
                setTxt('#resumen-kpi-entradas-valor', `${formatCop(valorEntradas)} valorizado`);
                setTxt('#resumen-kpi-salidas', `-${formatUds(totalSalidas)} uds`);
                setTxt('#resumen-card-entradas', `+${formatUds(totalEntradas)} uds`);
                setTxt('#resumen-card-salidas', `-${formatUds(totalSalidas)} uds`);
                setTxt('#resumen-card-valor', formatCop(valorEntradas));

                const kpiNeto = element.querySelector('#resumen-kpi-neto');
                if (kpiNeto) {
                    kpiNeto.textContent = netoText;
                    kpiNeto.className = `kpi-value fw-bold tnum ${netoColorClass}`;
                }
                const cardNeto = element.querySelector('#resumen-card-neto');
                if (cardNeto) {
                    cardNeto.textContent = netoText;
                    cardNeto.className = `fw-bold fs-5 tnum ${netoColorClass}`;
                }
            };

            const renderLine = (detalle = {}) => {
                const tr = document.createElement('tr');
                tr.className = 'item-row';
                tr.style.cssText = 'border-bottom: 1px solid var(--border-color); transition: background-color 0.15s ease;';

                const isIncremento = detalle.tipo === 'incremento';
                const isDisminucion = detalle.tipo === 'disminucion';
                if (isIncremento) tr.style.borderLeft = '3px solid #059669';
                else if (isDisminucion) tr.style.borderLeft = '3px solid #dc2626';

                tr.innerHTML = `
                    <td class="ps-4 py-3">
                        ${ItemEngine.renderProductSearchBox(detalle, productos, isViewOnly)}
                    </td>
                    <td class="py-3 text-center">
                        <div class="d-inline-flex align-items-center justify-content-center gap-1">
                            <span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill px-2 py-1 stock-actual-lbl tnum" style="font-size: 11px;">--</span>
                            <i class="bi bi-arrow-right text-muted" style="font-size: 11px;"></i>
                            <span class="badge bg-info-subtle text-info-emphasis border border-info-subtle rounded-pill px-2 py-1 saldo-resultante-lbl tnum" style="font-size: 11px;">--</span>
                        </div>
                        <div class="stock-warning-msg text-danger fw-medium mt-1" style="font-size: 10px; display: none;">Stock insuficiente</div>
                    </td>
                    <td class="py-3 text-center">
                        <select class="form-select form-select-sm select-tipo-ajuste d-none" ${isViewOnly ? 'disabled' : ''}>
                            <option value="">Seleccione...</option>
                            <option value="incremento" ${isIncremento ? 'selected' : ''}>Incremento (+)</option>
                            <option value="disminucion" ${isDisminucion ? 'selected' : ''}>Disminución (-)</option>
                        </select>
                        <div class="btn-group btn-group-sm w-100" role="group" aria-label="Tipo de ajuste">
                            <button type="button" class="btn btn-tipo-toggle ${isIncremento ? 'btn-success text-white fw-semibold' : 'btn-outline-secondary bg-white text-muted'}" data-tipo="incremento" ${isViewOnly ? 'disabled' : ''} style="border-radius: 6px 0 0 6px; font-size: 11px;">
                                <i class="bi bi-plus-circle me-1"></i>Entrada
                            </button>
                            <button type="button" class="btn btn-tipo-toggle ${isDisminucion ? 'btn-danger text-white fw-semibold' : 'btn-outline-secondary bg-white text-muted'}" data-tipo="disminucion" ${isViewOnly ? 'disabled' : ''} style="border-radius: 0 6px 6px 0; font-size: 11px;">
                                <i class="bi bi-dash-circle me-1"></i>Salida
                            </button>
                        </div>
                    </td>
                    <td class="py-3">
                        <input type="number" class="form-control form-control-sm text-end input-cantidad tnum" value="${detalle.cantidad || ''}" min="1" placeholder="0" ${isViewOnly ? 'disabled' : ''}>
                    </td>
                    <td class="py-3">
                        <input type="text" class="form-control form-control-sm text-end input-costo tnum" value="${detalle.costo_unitario !== null && detalle.costo_unitario !== undefined && detalle.costo_unitario !== '' ? String(detalle.costo_unitario).replace('.', ',') : ''}" placeholder="${isDisminucion ? 'Cálculo FIFO' : '$ 0'}" ${isViewOnly || !isIncremento ? 'disabled' : ''} ${isDisminucion ? 'title="Calculado automáticamente por el motor FIFO"' : ''}>
                    </td>
                    ${!isViewOnly ? `
                    <td class="pe-4 py-3 text-center">
                        <button type="button" class="btn btn-sm btn-outline-danger btn-remove-line shadow-xs" title="Eliminar línea"><i class="bi bi-trash"></i></button>
                    </td>
                    ` : ''}
                `;
                tbody.appendChild(tr);

                if (!isViewOnly) {
                    const descInput = tr.querySelector('.input-prod-desc');
                    if (descInput) descInput.style.display = 'none';

                    const inputProdId = tr.querySelector('.input-prod-id');
                    const searchInput = tr.querySelector('.input-prod-search');
                    const tipoSelect = tr.querySelector('.select-tipo-ajuste');
                    const costoInput = tr.querySelector('.input-costo');
                    const stockLbl = tr.querySelector('.stock-actual-lbl');
                    const toggleBtns = tr.querySelectorAll('.btn-tipo-toggle');

                    const syncTipoUI = (val) => {
                        tipoSelect.value = val;
                        toggleBtns.forEach(btn => {
                            const btnTipo = btn.dataset.tipo;
                            const isActive = btnTipo === val;
                            if (btnTipo === 'incremento') {
                                btn.className = `btn btn-tipo-toggle ${isActive ? 'btn-success text-white fw-semibold' : 'btn-outline-secondary bg-white text-muted'}`;
                            } else {
                                btn.className = `btn btn-tipo-toggle ${isActive ? 'btn-danger text-white fw-semibold' : 'btn-outline-secondary bg-white text-muted'}`;
                            }
                        });
                        tr.style.borderLeft = val === 'incremento' ? '3px solid #059669' : (val === 'disminucion' ? '3px solid #dc2626' : '');
                        tipoSelect.dispatchEvent(new Event('change'));
                    };

                    toggleBtns.forEach(btn => {
                        btn.addEventListener('click', () => {
                            syncTipoUI(btn.dataset.tipo);
                        });
                    });

                    import('../../shared/combobox.js').then(({ UI }) => {
                        UI.createAsyncCombobox({
                            inputEl: searchInput,
                            hiddenIdEl: inputProdId,
                            fetchItems: (query) => UI.fetchProductosCombobox(query),
                            displayProp: 'nombre',
                            renderItem: (p) => {
                                return `<strong style="color: var(--text-main);">[${escapeHtml(p.sku || p.reference || 'S/N')}]</strong> - ${escapeHtml(p.nombre || p.name)}`;
                            },
                            allowCreate: false,
                            onSelect: async (p) => {
                                searchInput.value = `[${p.sku || p.reference || 'S/N'}] - ${p.nombre || p.name}`;

                                stockLbl.innerHTML = `<span class="spinner-border spinner-border-sm" role="status"></span>`;
                                try {
                                    const { data } = await supabase.from('lotes_fifo').select('cantidad_actual, costo_unitario').eq('producto_id', p.id);
                                    let stockTotal = 0;
                                    let costoLotes = 0;
                                    let stockPositivo = 0;
                                    if (data) {
                                        data.forEach(l => {
                                            stockTotal += (l.cantidad_actual || 0);
                                            if (l.cantidad_actual > 0) {
                                                stockPositivo += l.cantidad_actual;
                                                costoLotes += (l.cantidad_actual * Number(l.costo_unitario || 0));
                                            }
                                        });
                                    }
                                    stockLbl.textContent = stockTotal;
                                    const costoPromedio = stockPositivo > 0 ? (costoLotes / stockPositivo) : (p.costo_base || p.costoBase || p.precio_compra || p.precioCompra || 0);
                                    tr.dataset.costoPromedio = costoPromedio;
                                } catch (e) {
                                    stockLbl.textContent = '?';
                                }

                                if (tipoSelect.value === 'incremento') {
                                    const precioSugerido = tr.dataset.costoPromedio;
                                    if (precioSugerido && !costoInput.value) {
                                        costoInput.value = Number(precioSugerido).toLocaleString('es-CO', { maximumFractionDigits: 2 });
                                        applyCurrencyFormatting(costoInput);
                                    }
                                }

                                const inpCantidad = tr.querySelector('.input-cantidad');
                                if (inpCantidad) inpCantidad.dispatchEvent(new Event('input'));
                                updateResumen();
                            }
                        });
                    });

                    if (inputProdId.value && inputProdId.value !== '') {
                        stockLbl.innerHTML = `<span class="spinner-border spinner-border-sm" role="status"></span>`;
                        supabase.from('lotes_fifo').select('cantidad_actual, costo_unitario').eq('producto_id', inputProdId.value).then(({ data }) => {
                            let stockTotal = 0;
                            let costoLotes = 0;
                            let stockPositivo = 0;
                            if (data) {
                                data.forEach(l => {
                                    stockTotal += (l.cantidad_actual || 0);
                                    if (l.cantidad_actual > 0) {
                                        stockPositivo += l.cantidad_actual;
                                        costoLotes += (l.cantidad_actual * Number(l.costo_unitario || 0));
                                    }
                                });
                            }
                            stockLbl.textContent = stockTotal;
                            const prod = productos.find(p => String(p.id) === String(inputProdId.value));
                            const costoPromedio = stockPositivo > 0 ? (costoLotes / stockPositivo) : (prod ? (prod.costo_base || prod.costoBase || prod.precio_compra || prod.precioCompra || 0) : 0);
                            tr.dataset.costoPromedio = costoPromedio;
                            const inpCantidad = tr.querySelector('.input-cantidad');
                            if (inpCantidad) inpCantidad.dispatchEvent(new Event('input'));
                        });
                    }

                    const calcSaldo = () => {
                        const stockActual = parseFloat(stockLbl.textContent);
                        const qty = parseFloat(tr.querySelector('.input-cantidad').value) || 0;
                        const tipo = tipoSelect.value;
                        const saldoLbl = tr.querySelector('.saldo-resultante-lbl');
                        const warnMsg = tr.querySelector('.stock-warning-msg');

                        if (!saldoLbl) return;

                        if (!tipo || isNaN(stockActual)) {
                            saldoLbl.textContent = '--';
                            saldoLbl.className = 'badge bg-info-subtle text-info-emphasis border border-info-subtle rounded-pill px-2 py-1 saldo-resultante-lbl tnum';
                            if (warnMsg) warnMsg.style.display = 'none';
                            updateResumen();
                            return;
                        }

                        let nuevoSaldo = stockActual;
                        if (tipo === 'incremento') nuevoSaldo += qty;
                        else if (tipo === 'disminucion') nuevoSaldo -= qty;

                        saldoLbl.textContent = nuevoSaldo;
                        if (nuevoSaldo < 0) {
                            saldoLbl.className = 'badge bg-danger-subtle text-danger border border-danger-subtle rounded-pill px-2 py-1 saldo-resultante-lbl tnum';
                            if (warnMsg) warnMsg.style.display = 'block';
                        } else if (tipo === 'incremento' && qty > 0) {
                            saldoLbl.className = 'badge bg-success-subtle text-success border border-success-subtle rounded-pill px-2 py-1 saldo-resultante-lbl tnum';
                            if (warnMsg) warnMsg.style.display = 'none';
                        } else {
                            saldoLbl.className = 'badge bg-info-subtle text-info-emphasis border border-info-subtle rounded-pill px-2 py-1 saldo-resultante-lbl tnum';
                            if (warnMsg) warnMsg.style.display = 'none';
                        }
                        updateResumen();
                    };

                    const inpCantidad = tr.querySelector('.input-cantidad');
                    if (inpCantidad) inpCantidad.addEventListener('input', calcSaldo);

                    tipoSelect.addEventListener('change', () => {
                        if (tipoSelect.value === 'incremento') {
                            costoInput.disabled = false;
                            costoInput.placeholder = "Costo Promedio";
                            if (!costoInput.value && tr.dataset.costoPromedio) {
                                costoInput.value = Number(tr.dataset.costoPromedio).toLocaleString('es-CO', { maximumFractionDigits: 2 });
                                applyCurrencyFormatting(costoInput);
                            }
                        } else {
                            costoInput.disabled = true;
                            costoInput.value = '';
                            costoInput.placeholder = "Cálculo FIFO";
                        }
                        calcSaldo();
                    });

                    applyCurrencyFormatting(costoInput);
                    costoInput.addEventListener('input', updateResumen);

                    tr.querySelector('.btn-remove-line').addEventListener('click', () => {
                        tr.remove();
                        updateResumen();
                    });
                } else {
                    tr.querySelector('.stock-actual-lbl').textContent = 'N/A';
                    const saldoLbl = tr.querySelector('.saldo-resultante-lbl');
                    if (saldoLbl && detalle.a !== undefined && detalle.a !== null) {
                        saldoLbl.textContent = detalle.a;
                    }
                    const costoInput = tr.querySelector('.input-costo');
                    if (costoInput && costoInput.value) {
                        const valNum = parseCurrencyValue(costoInput.value);
                        costoInput.value = `$ ${valNum.toLocaleString('es-CO', { maximumFractionDigits: 2 })}`;
                    }
                }
            };

            if (isViewOnly && detallesRender.length > 100) {
                // Renderizado asíncrono por lotes para prevenir congelamiento de UI en checkpoints gigantescos
                const BATCH_SIZE = 50;
                let currentIndex = 0;
                const renderNextBatch = () => {
                    const chunk = detallesRender.slice(currentIndex, currentIndex + BATCH_SIZE);
                    chunk.forEach(d => renderLine(d));
                    currentIndex += BATCH_SIZE;
                    if (currentIndex < detallesRender.length) {
                        setTimeout(renderNextBatch, 0);
                    } else {
                        updateResumen();
                    }
                };
                renderNextBatch();
            } else {
                detallesRender.forEach(d => renderLine(d));
                updateResumen();
            }

            if (!isViewOnly) {
                element.querySelector('#btn-add-line').addEventListener('click', () => {
                    renderLine();
                    updateResumen();
                });

                element.querySelectorAll('.btn-motivo-rapido').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const obsEl = element.querySelector('#ajuste-observaciones');
                        if (!obsEl) return;
                        const motivo = btn.dataset.motivo || '';
                        obsEl.value = motivo;
                        obsEl.focus();
                    });
                });

                const btnGuardarBottom = element.querySelector('#btn-guardar-ajuste');
                const btnGuardarTop = element.querySelector('#btn-guardar-ajuste-top');
                if (btnGuardarTop && btnGuardarBottom) {
                    btnGuardarTop.addEventListener('click', () => btnGuardarBottom.click());
                }

                btnGuardarBottom.addEventListener('click', async () => {
                    const fecha = element.querySelector('#ajuste-fecha').value;
                    const obs = element.querySelector('#ajuste-observaciones').value;

                    if (!fecha) return CoreActions.showWarningModal("La fecha es obligatoria");
                    const rows = tbody.querySelectorAll('.item-row');
                    const itemsAjuste = [];
                    let hasErrors = false;

                    rows.forEach(r => {
                        const pid = r.querySelector('.input-prod-id').value;
                        const pName = r.querySelector('.input-prod-search').value;
                        const tipo = r.querySelector('.select-tipo-ajuste').value;
                        const qty = parseFloat(r.querySelector('.input-cantidad').value);
                        const costoRawVal = r.querySelector('.input-costo').value;
                        const costo = costoRawVal.trim() === '' ? NaN : parseCurrencyValue(costoRawVal);
                        if (!pid) return;

                        if (!tipo) {
                            CoreActions.showWarningModal(`Selecciona el tipo de ajuste para ${pName}`);
                            hasErrors = true;
                            return;
                        }
                        if (isNaN(qty) || qty <= 0) {
                            CoreActions.showWarningModal(`Cantidad inválida en ${pName}`);
                            hasErrors = true;
                            return;
                        }

                        if (tipo === 'incremento' && (isNaN(costo) || costo < 0)) {
                            CoreActions.showWarningModal(`Ingresa el costo unitario para el incremento de ${pName}`);
                            hasErrors = true;
                            return;
                        }
                        const stockActualTxt = r.querySelector('.stock-actual-lbl').textContent;
                        const stockActual = parseFloat(stockActualTxt) || 0;
                        let stockResultante = stockActual;
                        if (tipo === 'incremento') stockResultante += qty;
                        else if (tipo === 'disminucion') stockResultante -= qty;

                        itemsAjuste.push({
                            productoId: parseInt(pid, 10),
                            producto_id: parseInt(pid, 10),
                            nombre: String(pName || '').trim(),
                            tipo: tipo,
                            cantidad: qty,
                            costo_unitario: tipo === 'incremento' ? costo : null,
                            a: stockResultante
                        });
                    });

                    if (hasErrors) return;
                    if (itemsAjuste.length === 0) return CoreActions.showWarningModal("Agrega al menos un ítem al ajuste");

                    const setSavingState = (saving) => {
                        [btnGuardarBottom, btnGuardarTop].forEach(b => {
                            if (!b) return;
                            b.disabled = saving;
                            b.innerHTML = saving
                                ? `<span class="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>Guardando...`
                                : `<i class="bi bi-save me-2"></i>Guardar Ajuste`;
                        });
                    };

                    setSavingState(true);

                    try {
                        let nextNumero = parseInt(ajuste.numero, 10);
                        if (isNaN(nextNumero) || ajuste.numero === 'Auto') {
                            const { data: numData } = await supabase.rpc('get_next_sequence_value', { seq_name: 'ajustes_inventario_seq' });
                            nextNumero = parseInt(numData, 10) || Date.now();
                        }

                        const itemsIncremento = itemsAjuste
                            .filter(i => i.tipo === 'incremento')
                            .map(i => ({ producto_id: parseInt(i.producto_id, 10), cantidad: i.cantidad, costo_unitario: i.costo_unitario }));
                        const itemsDisminucion = itemsAjuste
                            .filter(i => i.tipo === 'disminucion')
                            .map(i => ({ producto_id: parseInt(i.producto_id, 10), cantidad: i.cantidad }));

                        const { error: rpcErr } = await supabase.rpc('guardar_ajuste_inventario', {
                            p_numero: parseInt(nextNumero, 10) || Date.now(),
                            p_fecha: String(fecha).trim(),
                            p_observaciones: String(obs || '').trim(),
                            p_detalles: itemsAjuste,
                            p_items_incremento: itemsIncremento,
                            p_items_disminucion: itemsDisminucion
                        });

                        if (rpcErr) throw new Error("Fallo al guardar el ajuste de inventario: " + rpcErr.message);

                        CoreActions.showSuccessModal("Ajuste de inventario guardado correctamente.");
                        window.location.hash = '#/inventario/ajustes';
                    } catch (err) {
                        console.error("[AjustesInventarioModule] Error guardando ajuste:", err);
                        CoreActions.showErrorModal(err.message);
                        setSavingState(false);
                    }
                });
            } else if (id) {
                const btnEliminarForm = element.querySelector('#btn-eliminar-ajuste-form');
                if (btnEliminarForm) {
                    btnEliminarForm.addEventListener('click', async () => {
                        const labelNum = ajuste.numero ? `#${ajuste.numero}` : '';
                        const confirmed = typeof confirm === 'function'
                            ? confirm(`¿Está seguro de anular y eliminar el Ajuste ${labelNum}?\n\nEsta acción revertirá los movimientos de inventario y lotes FIFO asociados.`)
                            : true;
                        if (!confirmed) return;

                        btnEliminarForm.disabled = true;
                        btnEliminarForm.innerHTML = `<span class="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>Eliminando...`;
                        try {
                            await this.data.eliminarAjuste(id);
                            CoreActions.showSuccessModal(`Ajuste ${labelNum} anulado y eliminado correctamente.`);
                            window.location.hash = '#/inventario/ajustes';
                        } catch (err) {
                            console.error("[AjustesInventarioModule] Error eliminando ajuste:", err);
                            CoreActions.showErrorModal(err.message || "No se pudo eliminar el ajuste.");
                            btnEliminarForm.disabled = false;
                            btnEliminarForm.innerHTML = `<i class="bi bi-trash me-2"></i>Anular / Eliminar`;
                        }
                    });
                }
            }

        } catch (e) {
            console.error("[AjustesInventarioModule] Error en formulario de ajustes:", e);
            element.innerHTML = `<div class="p-4 text-danger">Error: ${escapeHtml(e.message)}</div>`;
        }
    }
};
