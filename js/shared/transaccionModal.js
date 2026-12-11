import DB from '../core/db.js';
import { supabase } from '../core/supabase.js';
import { applyCurrencyFormatting, parseCurrencyValue, escapeHtml } from './formatters.js';
import {
    extraerNotaTransferencia,
    resolverParejaTransferencia,
    evaluarConciliacionTransferencia,
    getBankAvatarTransfer,
    formatFechaTransfer
} from './transferenciaUtils.js';

export { extraerNotaTransferencia, resolverParejaTransferencia, evaluarConciliacionTransferencia };

function cleanupExistingDetailUI() {
    const existingEl = document.getElementById('modalDetalleTransaccion');
    if (existingEl) existingEl.remove();
    const existingBackdrop = document.getElementById('transfer-drawer-backdrop');
    if (existingBackdrop) existingBackdrop.remove();
    const existingDrawer = document.getElementById('transfer-drawer');
    if (existingDrawer) existingDrawer.remove();
}

async function mostrarDetalleTransferencia(t, onSuccess, { startInEditMode = false } = {}) {
    // 1. Cargar registro fresco desde pagos_ingresos (incluye transferencia_id y conciliación real)
    let actual = t;
    if (t?.id) {
        const { data: rowActual } = await supabase
            .from('pagos_ingresos')
            .select('*')
            .eq('id', parseInt(t.id, 10))
            .single();
        if (rowActual) actual = rowActual;
    }

    // 2. Buscar candidatas para la contrapartida
    let candidatas = [];
    if (actual.transferencia_id) {
        const { data } = await supabase
            .from('pagos_ingresos')
            .select('*')
            .eq('transferencia_id', actual.transferencia_id)
            .neq('estado', 'anulado');
        candidatas = data || [];
    } else if (actual.grupo_pago_id) {
        const { data } = await supabase
            .from('pagos_ingresos')
            .select('*')
            .eq('grupo_pago_id', actual.grupo_pago_id)
            .neq('estado', 'anulado');
        candidatas = data || [];
    } else if (actual.fecha && actual.monto !== undefined) {
        const { data } = await supabase
            .from('pagos_ingresos')
            .select('*')
            .eq('categoria', 'Transferencia')
            .eq('fecha', actual.fecha)
            .eq('monto', actual.monto)
            .neq('estado', 'anulado');
        candidatas = data || [];
    }

    const { origen, destino, parejaEncontrada } = resolverParejaTransferencia(actual, candidatas);
    const cuentasDB = await DB.getAll('cuentas_bancarias') || [];
    const { estaConciliada, cuentasConciliadas } = evaluarConciliacionTransferencia(origen, destino, cuentasDB);
    const puedeEditar = parejaEncontrada && !estaConciliada && actual.estado !== 'anulado';

    const getCuentaObj = (id) => cuentasDB.find(x => String(x.id) === String(id)) || null;
    const getNombreCuenta = (id) => getCuentaObj(id)?.nombre || (id ? `Cuenta #${id}` : 'Sin identificar');
    const isRowConc = (r) => Boolean(r && ((r.conciliacion_id !== null && r.conciliacion_id !== undefined) || r.conciliado_en));

    const origenIdActual = origen?.cuenta_id ?? null;
    const destinoIdActual = destino?.cuenta_id ?? null;
    const cuentaOrigenObj = getCuentaObj(origenIdActual);
    const cuentaDestinoObj = getCuentaObj(destinoIdActual);
    const avatarOrigen = getBankAvatarTransfer(cuentaOrigenObj || { nombre: getNombreCuenta(origenIdActual) });
    const avatarDestino = getBankAvatarTransfer(cuentaDestinoObj || { nombre: getNombreCuenta(destinoIdActual) });
    const montoActual = Number(actual.monto || 0);
    const fechaActual = actual.fecha || '';
    const notaActual = extraerNotaTransferencia(origen?.observaciones || destino?.observaciones || actual.observaciones);
    const origenConc = isRowConc(origen);
    const destinoConc = isRowConc(destino);

    const cuentasDisponibles = cuentasDB.filter(c =>
        (c.estado !== 'inactivo' && c.estado !== 'inactive') ||
        String(c.id) === String(origenIdActual) ||
        String(c.id) === String(destinoIdActual)
    );

    const renderOpcionesCuenta = (selectedId) => cuentasDisponibles.map(c => {
        const numPart = c.numero && c.numero !== '-' ? ` (${c.numero})` : '';
        const selected = String(c.id) === String(selectedId) ? 'selected' : '';
        return `<option value="${c.id}" ${selected}>${escapeHtml(c.nombre)}${escapeHtml(numPart)}</option>`;
    }).join('');

    cleanupExistingDetailUI();

    const estadoBadge = actual.estado === 'anulado'
        ? '<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle rounded-pill">Anulada</span>'
        : (estaConciliada
            ? '<span class="badge bg-success-subtle text-success border border-success-subtle rounded-pill"><i class="bi bi-patch-check-fill me-1"></i>Conciliada</span>'
            : '<span class="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle rounded-pill"><i class="bi bi-clock me-1"></i>Pendiente</span>');

    const alertaBloqueo = estaConciliada
        ? `<div class="alert alert-secondary py-2 px-3 small mb-3 border rounded-3 bg-white text-muted d-flex align-items-center gap-2 shadow-xs">
               <i class="bi bi-lock-fill text-secondary"></i>
               <span>Conciliada en <strong>${escapeHtml(cuentasConciliadas.join(' y '))}</strong> — elimina esa conciliación para editarla o anularla.</span>
           </div>`
        : (!parejaEncontrada
            ? `<div class="alert alert-warning py-2 px-3 small mb-3 rounded-3 d-flex align-items-center gap-2">
                   <i class="bi bi-exclamation-triangle-fill"></i>
                   <span>No se encontró el movimiento contrapartida en otra cuenta. Por seguridad, no se permite edición parcial.</span>
               </div>`
            : '');

    const html = `
    <div class="payment-drawer-backdrop" id="transfer-drawer-backdrop"></div>
    <div class="payment-drawer" id="transfer-drawer" role="dialog" aria-modal="true" aria-labelledby="transf-drawer-title">
        <!-- HEADER ESTILO RECIBOS DE CAJA / BANCOS 360° -->
        <div class="payment-drawer-header">
            <div class="d-flex align-items-center gap-2">
                <div class="payment-kpi-icon blue-bg" style="width: 34px; height: 34px; font-size: 16px; border-radius: 9px;">
                    <i class="bi bi-arrow-left-right"></i>
                </div>
                <div>
                    <h5 class="fw-bold mb-0" id="transf-drawer-title" style="color: #0f172a; font-size: 16px; letter-spacing: -0.3px;">
                        ${startInEditMode && puedeEditar ? 'Editar Transferencia' : 'Detalle de Transferencia'}
                    </h5>
                    <span class="text-muted" style="font-size: 11.5px;">Traslado interno entre cuentas bancarias y cajas</span>
                </div>
            </div>
            <button type="button" class="btn btn-sm btn-light border-0 text-muted" id="btn-transf-drawer-close" title="Cerrar panel">
                <i class="bi bi-x-lg fs-6"></i>
            </button>
        </div>

        <!-- BODY ESTILO RECIBOS DE CAJA 360° -->
        <div class="payment-drawer-body" style="background-color: #f8fafc;">
            ${alertaBloqueo}

            <!-- Cabecera del Comprobante -->
            <div class="card border rounded-3 p-3 mb-3 bg-white shadow-xs" style="border-color: var(--border-color);">
                <div class="d-flex align-items-center justify-content-between flex-wrap gap-2 mb-3">
                    <div class="d-flex align-items-center gap-2">
                        <span class="payment-code-badge">TRANSF #${escapeHtml(String(actual.id))}</span>
                        ${estadoBadge}
                    </div>
                    <span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill" style="font-size: 11px;">
                        <i class="bi bi-arrow-left-right me-1"></i>Movimiento pareado
                    </span>
                </div>

                <!-- Flujo Visual Origen -> Destino con Avatares Institucionales -->
                <div class="d-flex align-items-center justify-content-between gap-2 p-2 rounded-3" style="background-color: #f8fafc; border: 1px solid #e2e8f0;">
                    <div class="d-flex align-items-center gap-2 text-truncate" style="min-width: 0; flex: 1;">
                        <div class="payment-avatar" id="transf-avatar-origen" style="width: 36px; height: 36px; font-size: 12px; background-color: ${avatarOrigen.bg}; color: ${avatarOrigen.color};">
                            ${escapeHtml(avatarOrigen.initials)}
                        </div>
                        <div class="text-truncate">
                            <div class="text-uppercase fw-semibold text-muted" style="font-size: 9.5px; letter-spacing: 0.4px;">Sale de</div>
                            <div class="fw-bold text-dark text-truncate" id="transf-resumen-origen" style="font-size: 13px;">${escapeHtml(getNombreCuenta(origenIdActual))}</div>
                        </div>
                    </div>

                    <div class="px-2 text-primary flex-shrink-0">
                        <i class="bi bi-arrow-right-circle-fill fs-5"></i>
                    </div>

                    <div class="d-flex align-items-center gap-2 text-truncate justify-content-end" style="min-width: 0; flex: 1;">
                        <div class="text-truncate text-end">
                            <div class="text-uppercase fw-semibold text-muted" style="font-size: 9.5px; letter-spacing: 0.4px;">Entra a</div>
                            <div class="fw-bold text-dark text-truncate" id="transf-resumen-destino" style="font-size: 13px;">${escapeHtml(getNombreCuenta(destinoIdActual))}</div>
                        </div>
                        <div class="payment-avatar" id="transf-avatar-destino" style="width: 36px; height: 36px; font-size: 12px; background-color: ${avatarDestino.bg}; color: ${avatarDestino.color};">
                            ${escapeHtml(avatarDestino.initials)}
                        </div>
                    </div>
                </div>
            </div>

            <!-- Banner de Monto (Homologado con Recibos de Caja) -->
            <div class="p-3 rounded-3 mb-4 d-flex justify-content-between align-items-center" style="background: linear-gradient(135deg, #eff6ff, #f0f9ff); border: 1px solid #bfdbfe;">
                <div>
                    <span class="text-uppercase fw-semibold text-muted" style="font-size: 11px; letter-spacing: 0.5px;">Monto Total Transferido</span>
                    <h2 class="fw-bold text-primary mb-0 tnum" id="display-monto-total" style="letter-spacing: -0.5px;">$ ${montoActual.toLocaleString('es-CO')}</h2>
                </div>
                <div class="text-end">
                    <span class="badge bg-white text-dark border px-3 py-2 rounded-3 shadow-xs" id="transf-resumen-fecha" style="font-size: 12px;">
                        <i class="bi bi-calendar3 me-1 text-primary"></i> ${escapeHtml(formatFechaTransfer(fechaActual))}
                    </span>
                </div>
            </div>

            <!-- MODO LECTURA: TRAZABILIDAD DEL MOVIMIENTO (ESTILO RECIBO DE CAJA) -->
            <div id="transf-view-section">
                <div class="card border rounded-3 p-3 p-sm-4 mb-3 bg-white shadow-xs" style="border-color: var(--border-color);">
                    <h6 class="fw-bold text-uppercase text-muted mb-3" style="font-size: 11px; letter-spacing: 0.5px;">
                        <i class="bi bi-signpost-split me-1 text-primary"></i> Trazabilidad del Movimiento
                    </h6>
                    <div class="ps-2">
                        <div class="payment-timeline-item">
                            <div class="payment-timeline-dot danger">
                                <i class="bi bi-arrow-up-right" style="font-size: 9px; color: #dc2626;"></i>
                            </div>
                            <div class="fw-semibold text-dark" style="font-size: 13px;">Salida de Tesorería (Origen)</div>
                            <div class="text-muted" style="font-size: 12px; margin-top: 2px;">
                                Egreso desde <strong>${escapeHtml(getNombreCuenta(origenIdActual))}</strong>
                                ${cuentaOrigenObj?.numero ? `<span class="payment-code-badge ms-1">${escapeHtml(cuentaOrigenObj.numero)}</span>` : ''}
                                <div class="mt-1">
                                    ${origenConc
                                        ? '<span class="text-success"><i class="bi bi-check-circle me-1"></i>Conciliado en extracto</span>'
                                        : '<span class="text-warning-emphasis"><i class="bi bi-clock-history me-1"></i>Pendiente de conciliar</span>'}
                                </div>
                            </div>
                        </div>

                        <div class="payment-timeline-item">
                            <div class="payment-timeline-dot success">
                                <i class="bi bi-arrow-down-left" style="font-size: 9px; color: #059669;"></i>
                            </div>
                            <div class="fw-semibold text-dark" style="font-size: 13px;">Ingreso en Tesorería (Destino)</div>
                            <div class="text-muted" style="font-size: 12px; margin-top: 2px;">
                                Entrada a <strong>${escapeHtml(getNombreCuenta(destinoIdActual))}</strong>
                                ${cuentaDestinoObj?.numero ? `<span class="payment-code-badge ms-1">${escapeHtml(cuentaDestinoObj.numero)}</span>` : ''}
                                <div class="mt-1">
                                    ${destinoConc
                                        ? '<span class="text-success"><i class="bi bi-check-circle me-1"></i>Conciliado en extracto</span>'
                                        : '<span class="text-warning-emphasis"><i class="bi bi-clock-history me-1"></i>Pendiente de conciliar</span>'}
                                </div>
                            </div>
                        </div>

                        <div class="payment-timeline-item">
                            <div class="payment-timeline-dot ${estaConciliada ? 'success' : 'warning'}">
                                <i class="bi bi-${estaConciliada ? 'check-circle-fill' : 'clock'}" style="font-size: 9px; color: ${estaConciliada ? '#059669' : '#d97706'};"></i>
                            </div>
                            <div class="fw-semibold text-dark" style="font-size: 13px;">Estado Bancario Consolidado</div>
                            <div class="text-muted" style="font-size: 12px; margin-top: 2px;">
                                ${estaConciliada
                                    ? `<span class="text-success"><i class="bi bi-patch-check me-1"></i> Conciliada en ${escapeHtml(cuentasConciliadas.join(' y '))}.</span>`
                                    : '<span class="text-warning-emphasis"><i class="bi bi-clock-history me-1"></i> Pendiente de conciliar en Tesorería &gt; Bancos.</span>'}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Notas y Observaciones -->
                <div class="mb-2">
                    <h6 class="fw-bold text-uppercase text-muted mb-2" style="font-size: 11px; letter-spacing: 0.5px;">Notas y Observaciones</h6>
                    <div class="p-3 bg-white border rounded-3 text-secondary shadow-xs" style="font-size: 12.5px; line-height: 1.5; border-color: var(--border-color);">
                        ${notaActual ? escapeHtml(notaActual) : 'Sin notas u observaciones adicionales registradas.'}
                    </div>
                </div>
            </div>

            <!-- MODO EDICIÓN: FORMULARIO HOMOLOGADO CON RECIBOS DE PAGO -->
            <form id="form-editar-transferencia" class="d-none">
                <div class="card border rounded-3 p-3 p-sm-4 bg-white shadow-xs" style="border-color: var(--border-color);">
                    <h6 class="fw-bold mb-3 d-flex align-items-center gap-2" style="color: var(--text-main); font-size: 14px;">
                        <i class="bi bi-sliders text-primary"></i> Parámetros de la Transferencia
                    </h6>

                    <div class="row g-3 mb-3">
                        <div class="col-12 col-sm-6">
                            <label class="form-label text-muted fw-semibold mb-1" style="font-size: 12px;">Cuenta de Origen (Sale) *</label>
                            <select id="edit-transf-origen" class="form-select" style="border-radius: 8px; font-size: 13px;" required>
                                ${renderOpcionesCuenta(origenIdActual)}
                            </select>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="form-label text-muted fw-semibold mb-1" style="font-size: 12px;">Cuenta de Destino (Entra) *</label>
                            <select id="edit-transf-destino" class="form-select" style="border-radius: 8px; font-size: 13px;" required>
                                ${renderOpcionesCuenta(destinoIdActual)}
                            </select>
                        </div>
                    </div>

                    <div class="row g-3 mb-3">
                        <div class="col-12 col-sm-6">
                            <label class="form-label text-muted fw-semibold mb-1" style="font-size: 12px;">Fecha de Transferencia *</label>
                            <div class="input-group">
                                <span class="input-group-text bg-light border-end-0 text-muted" style="border-radius: 8px 0 0 8px;"><i class="bi bi-calendar3"></i></span>
                                <input type="date" id="edit-transf-fecha" class="form-control border-start-0" value="${escapeHtml(fechaActual)}" style="border-radius: 0 8px 8px 0; font-size: 13px;" required>
                            </div>
                        </div>
                        <div class="col-12 col-sm-6">
                            <label class="form-label text-muted fw-semibold mb-1" style="font-size: 12px;">Valor Transferido *</label>
                            <div class="input-group">
                                <span class="input-group-text bg-light border-end-0 text-muted fw-bold" style="border-radius: 8px 0 0 8px;">$</span>
                                <input type="text" id="edit-transf-monto" class="form-control border-start-0 fw-bold text-primary tnum" value="${montoActual}" style="border-radius: 0 8px 8px 0; font-size: 15px;" autocomplete="off" inputmode="decimal" required>
                            </div>
                        </div>
                    </div>

                    <div class="mb-1">
                        <label class="form-label text-muted fw-semibold mb-1" style="font-size: 12px;">Nota o Referencia (Opcional)</label>
                        <input type="text" id="edit-transf-nota" class="form-control" value="${escapeHtml(notaActual)}" placeholder="Ej. Traslado de efectivo, recarga, pago corresponsal..." style="border-radius: 8px; font-size: 13px;">
                        <div class="form-text text-muted mt-1" style="font-size: 11px;">
                            <i class="bi bi-info-circle me-1 text-primary"></i>Los cambios actualizarán simultáneamente el egreso en origen y el ingreso en destino.
                        </div>
                    </div>
                </div>
            </form>
        </div>

        <!-- FOOTER CON ACCIONES (ESTILO RECIBOS DE CAJA) -->
        <div class="payment-drawer-footer">
            <button type="button" class="btn btn-light border btn-sm px-3 fw-medium" id="btn-transf-drawer-cancel" style="border-radius: 8px; height: 38px;">
                Cerrar
            </button>
            <div class="d-flex gap-2">
                ${puedeEditar ? `
                    <button type="button" id="btn-activar-edicion" class="btn btn-primary-action btn-sm px-4 shadow-xs d-flex align-items-center gap-1" style="border-radius: 8px; height: 38px;">
                        <i class="bi bi-pencil"></i> Editar
                    </button>
                    <button type="submit" form="form-editar-transferencia" id="btn-guardar-transf-edit" class="btn btn-primary-action btn-sm px-4 shadow-xs d-none align-items-center gap-1" style="border-radius: 8px; height: 38px;">
                        <i class="bi bi-check2-circle"></i> Guardar cambios
                    </button>
                ` : ''}
            </div>
        </div>
    </div>`;

    document.body.insertAdjacentHTML('beforeend', html);

    const backdropEl = document.getElementById('transfer-drawer-backdrop');
    const drawerEl = document.getElementById('transfer-drawer');
    const montoInput = document.getElementById('edit-transf-monto');
    const origenSelect = document.getElementById('edit-transf-origen');
    const destinoSelect = document.getElementById('edit-transf-destino');
    const fechaInput = document.getElementById('edit-transf-fecha');
    const viewSection = document.getElementById('transf-view-section');
    const formEditarTransf = document.getElementById('form-editar-transferencia');
    const titleEl = document.getElementById('transf-drawer-title');
    const btnActivarEdicion = document.getElementById('btn-activar-edicion');
    const btnGuardarTransf = document.getElementById('btn-guardar-transf-edit');
    const btnCloseTop = document.getElementById('btn-transf-drawer-close');
    const btnCancelBottom = document.getElementById('btn-transf-drawer-cancel');

    applyCurrencyFormatting(montoInput);

    // Forzar reflow antes de animar la entrada (Pilar 3.6)
    void drawerEl.offsetWidth;
    backdropEl.classList.add('show');
    drawerEl.classList.add('show');

    const cerrarDrawer = (afterClose) => {
        document.removeEventListener('keydown', onKeyDown);
        backdropEl.classList.remove('show');
        drawerEl.classList.remove('show');
        setTimeout(() => {
            backdropEl.remove();
            drawerEl.remove();
            if (typeof afterClose === 'function') afterClose();
        }, 240);
    };

    const onKeyDown = (e) => {
        if (e.key === 'Escape') cerrarDrawer();
    };
    document.addEventListener('keydown', onKeyDown);

    backdropEl.addEventListener('click', () => cerrarDrawer());
    btnCloseTop.addEventListener('click', () => cerrarDrawer());
    btnCancelBottom.addEventListener('click', () => cerrarDrawer());

    const actualizarResumenVivo = () => {
        const cOrig = getCuentaObj(origenSelect.value);
        const cDest = getCuentaObj(destinoSelect.value);
        const avOrig = getBankAvatarTransfer(cOrig || { nombre: getNombreCuenta(origenSelect.value) });
        const avDest = getBankAvatarTransfer(cDest || { nombre: getNombreCuenta(destinoSelect.value) });

        const elOrigNombre = document.getElementById('transf-resumen-origen');
        const elDestNombre = document.getElementById('transf-resumen-destino');
        const elOrigAv = document.getElementById('transf-avatar-origen');
        const elDestAv = document.getElementById('transf-avatar-destino');
        const elMonto = document.getElementById('display-monto-total');
        const elFecha = document.getElementById('transf-resumen-fecha');

        if (elOrigNombre) elOrigNombre.textContent = cOrig?.nombre || getNombreCuenta(origenSelect.value);
        if (elDestNombre) elDestNombre.textContent = cDest?.nombre || getNombreCuenta(destinoSelect.value);
        if (elOrigAv) {
            elOrigAv.textContent = avOrig.initials;
            elOrigAv.style.backgroundColor = avOrig.bg;
            elOrigAv.style.color = avOrig.color;
        }
        if (elDestAv) {
            elDestAv.textContent = avDest.initials;
            elDestAv.style.backgroundColor = avDest.bg;
            elDestAv.style.color = avDest.color;
        }
        if (elMonto) {
            const val = parseCurrencyValue(montoInput.value);
            elMonto.textContent = '$ ' + (Number.isFinite(val) ? val : 0).toLocaleString('es-CO');
        }
        if (elFecha) {
            elFecha.innerHTML = `<i class="bi bi-calendar3 me-1 text-primary"></i> ${escapeHtml(formatFechaTransfer(fechaInput.value))}`;
        }
    };

    origenSelect.addEventListener('change', actualizarResumenVivo);
    destinoSelect.addEventListener('change', actualizarResumenVivo);
    fechaInput.addEventListener('change', actualizarResumenVivo);
    montoInput.addEventListener('input', actualizarResumenVivo);

    const activarModoEdicion = () => {
        if (!puedeEditar) return;
        viewSection.classList.add('d-none');
        formEditarTransf.classList.remove('d-none');
        if (titleEl) titleEl.textContent = 'Editar Transferencia';
        if (btnActivarEdicion) btnActivarEdicion.classList.add('d-none');
        if (btnGuardarTransf) {
            btnGuardarTransf.classList.remove('d-none');
            btnGuardarTransf.classList.add('d-flex');
        }
        if (btnCancelBottom) btnCancelBottom.textContent = 'Cancelar';
    };

    if (btnActivarEdicion && puedeEditar) {
        btnActivarEdicion.addEventListener('click', activarModoEdicion);
        if (startInEditMode) {
            activarModoEdicion();
        }
    }

    if (formEditarTransf) {
        formEditarTransf.addEventListener('submit', async (ev) => {
            ev.preventDefault();

            if (btnGuardarTransf && btnGuardarTransf.disabled) return;

            const nuevoOrigenId = parseInt(origenSelect.value, 10);
            const nuevoDestinoId = parseInt(destinoSelect.value, 10);
            const nuevaFecha = fechaInput.value;
            const nuevoMonto = parseCurrencyValue(montoInput.value);
            const nuevaNota = document.getElementById('edit-transf-nota').value.trim();

            if (!nuevoOrigenId || !nuevoDestinoId || isNaN(nuevoOrigenId) || isNaN(nuevoDestinoId)) {
                alert('Selecciona una cuenta de origen y una cuenta de destino válidas.');
                return;
            }
            if (nuevoOrigenId === nuevoDestinoId) {
                alert('La cuenta de origen y destino no pueden ser la misma.');
                return;
            }
            if (!Number.isFinite(nuevoMonto) || nuevoMonto <= 0) {
                alert('El monto debe ser mayor a cero.');
                return;
            }
            if (!nuevaFecha) {
                alert('La fecha es obligatoria.');
                return;
            }

            if (btnGuardarTransf) {
                btnGuardarTransf.disabled = true;
                btnGuardarTransf.dataset.originalText = btnGuardarTransf.innerHTML;
                btnGuardarTransf.innerHTML = '<span class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span> Guardando...';
            }

            try {
                const { error } = await supabase.rpc('editar_transferencia_pareja', {
                    p_id: parseInt(actual.id, 10),
                    p_cuenta_origen_id: nuevoOrigenId,
                    p_cuenta_destino_id: nuevoDestinoId,
                    p_monto: nuevoMonto,
                    p_fecha: nuevaFecha,
                    p_nota: nuevaNota
                });
                if (error) throw error;

                if (DB.invalidateCache) {
                    DB.invalidateCache('transacciones');
                }

                document.activeElement?.blur();
                cerrarDrawer(() => {
                    if (onSuccess) onSuccess();
                });
            } catch (err) {
                alert('Error al guardar la transferencia: ' + (err?.message || JSON.stringify(err)));
            } finally {
                if (btnGuardarTransf && document.body.contains(btnGuardarTransf)) {
                    btnGuardarTransf.disabled = false;
                    btnGuardarTransf.innerHTML = btnGuardarTransf.dataset.originalText;
                }
            }
        });
    }
}

export async function mostrarDetalleTransaccion(t, onSuccess, { startInEditMode = false } = {}) {
    if (t && t.categoria === 'Transferencia') {
        return mostrarDetalleTransferencia(t, onSuccess, { startInEditMode });
    }

    const { data: categoriasDB } = await supabase.from('categorias_contables').select('nombre').eq('estado', 'activa');
    const categoriasDin = categoriasDB ? categoriasDB.map(c => c.nombre) : [];

    const isGroup = !!t.grupo_pago_id;
    const transIdVisual = t.grupo_pago_id || t.id;

    // ── CASO GRUPO: cargar datos ─────────────────────────────────────────────
    let pagosDelGrupo = [];    // [{ id, factura_id, monto }]
    let facturasDelGrupo = []; // [{ id, numero, total, saldo_original }]
    let montoTotalGrupo = Number(t.monto);

    if (isGroup) {
        const { data: pgData } = await supabase
            .from('pagos_ingresos')
            .select('id, factura_id, monto')
            .eq('grupo_pago_id', t.grupo_pago_id);
        pagosDelGrupo = pgData || [];

        const facturaIds = pagosDelGrupo.map(p => p.factura_id).filter(Boolean);
        if (facturaIds.length > 0) {
            const { data: fgData } = await supabase
                .from('facturas')
                .select('id, numero, total')
                .in('id', facturaIds);
            facturasDelGrupo = fgData || [];
        }

        montoTotalGrupo = pagosDelGrupo.reduce((s, p) => s + Number(p.monto), 0);
    }

    // ── Verificar si está conciliado ─────────────────────────────────────────
    let estaConciliado = false;
    if (isGroup) {
        const { data: concData } = await supabase
            .from('pagos_ingresos')
            .select('id')
            .eq('grupo_pago_id', t.grupo_pago_id)
            .not('conciliacion_id', 'is', null);
        estaConciliado = !!(concData && concData.length > 0);
    } else {
        estaConciliado = t.conciliacion_id !== null && t.conciliacion_id !== undefined;
    }

    // ── CAMPO FACTURA ASOCIADA (solo caso NO grupo) ──────────────────────────
    let htmlFacturaAsociada = '';
    if (!isGroup) {
        let numeroVisible = '';
        if (t.factura_id) {
            const { data: facturaActual } = await supabase.from('facturas').select('numero').eq('id', t.factura_id).single();
            numeroVisible = facturaActual?.numero || '';
        }
        htmlFacturaAsociada = `
        <div class="mb-3">
            <label class="form-label text-muted fw-semibold mb-1" style="font-size: 12px;">N\u00ba Factura Asociada (opcional)</label>
            <div class="input-group">
                <span class="input-group-text bg-light border-end-0 text-muted" style="border-radius: 8px 0 0 8px;"><i class="bi bi-hash"></i></span>
                <input type="number" id="edit-trans-factura-id" class="form-control border-start-0" value="${numeroVisible}" placeholder="Ej. 6736" style="border-radius: 0 8px 8px 0; font-size: 13px;" disabled>
            </div>
        </div>`;
    }

    // ── Eliminar instancia previa ────────────────────────────────────────────
    cleanupExistingDetailUI();

    // ── HTML: OFFCANVAS (grupo) o MODAL (individual) ─────────────────────────
    let html;

    if (isGroup) {
        const tbodyHtml = pagosDelGrupo.map(p => {
            const fac = facturasDelGrupo.find(f => String(f.id) === String(p.factura_id));
            const numFac = fac ? '#' + fac.numero : (p.factura_id ? '#' + p.factura_id : 'Sin factura');
            const totalFac = fac ? '$' + Number(fac.total).toLocaleString('es-CO') : '\u2014';
            const montoAbono = '$' + Number(p.monto).toLocaleString('es-CO');
            return `
            <tr>
                <td class="align-middle fw-medium">${numFac}</td>
                <td class="align-middle text-muted">${totalFac}</td>
                <td class="align-middle text-end fw-semibold">${montoAbono}</td>
            </tr>`;
        }).join('');

        html = `
        <div class="offcanvas offcanvas-end" tabindex="-1" id="modalDetalleTransaccion"
             aria-labelledby="offcanvas-titulo" style="width: 620px;">
            <div class="offcanvas-header border-bottom pb-3">
                <div>
                    <h5 class="offcanvas-title fw-bold mb-0" id="offcanvas-titulo">Pago agrupado</h5>
                    <span class="text-muted" style="font-size: 13px;">N\u00ba grupo: ${transIdVisual}</span>
                </div>
                <div class="d-flex align-items-center gap-2">
                    <button type="button" id="btn-activar-edicion" class="btn btn-sm btn-light border" ${estaConciliado ? 'style="display:none;"' : ''}>
                        <i class="bi bi-pencil me-1"></i>Editar pago
                    </button>
                    <button type="button" class="btn-close" data-bs-dismiss="offcanvas" aria-label="Cerrar"></button>
                </div>
            </div>
            <div class="offcanvas-body">
                <div>
                    ${estaConciliado ? `
                        <div class="alert alert-secondary py-2 px-3 small mb-3 border-0 bg-light text-muted d-flex align-items-center gap-2">
                            <i class="bi bi-info-circle text-secondary"></i> Movimiento conciliado — elimina la conciliación para editarlo.
                        </div>
                    ` : ''}
                    <!-- Resumen monto total -->
                    <div class="mb-4 p-3 rounded-3" style="background: #f8fafc; border: 1px solid #e2e8f0;">
                        <div class="text-muted small mb-1">Total abonado en este pago</div>
                        <div class="h3 fw-bold mb-0" id="display-monto-total" style="color: #0f172a;">
                            $${Number(montoTotalGrupo).toLocaleString('es-CO')}
                        </div>
                    </div>

                    <!-- Campos generales (solo lectura) -->
                    <div class="row mb-3 g-3">
                        <div class="col-6">
                            <label class="form-label text-muted small">Fecha</label>
                            <input type="date" id="edit-trans-fecha" class="form-control" value="${t.fecha}" disabled required>
                        </div>
                        <div class="col-6">
                            <label class="form-label text-muted small">Cuenta bancaria</label>
                            <select id="edit-trans-cuenta" class="form-select" disabled></select>
                        </div>
                    </div>
                    <div class="row mb-3 g-3">
                        <div class="col-6">
                            <label class="form-label text-muted small">Categor\u00eda</label>
                            <select id="edit-trans-categoria" class="form-select" disabled>
                                <option value="">Sin categor\u00eda</option>
                                ${categoriasDin.map(cat => `<option value="${escapeHtml(cat)}" ${t.categoria === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`).join('')}
                            </select>
                        </div>
                        <div class="col-6">
                            <label class="form-label text-muted small">Observaciones</label>
                            <input type="text" id="edit-trans-observaciones" class="form-control"
                                value="${escapeHtml(t.observaciones || '')}" disabled>
                        </div>
                    </div>

                    <!-- Tabla de facturas asociadas -->
                    <div class="mb-3 pt-3 border-top" id="wrap-facturas-grupo">
                        <label class="form-label text-muted small fw-medium mb-2">Facturas asociadas a este pago</label>
                        <div class="table-responsive">
                            <table class="table table-sm align-middle mb-0" id="tabla-facturas-grupo" style="font-size: 13px;">
                                <thead class="table-light">
                                    <tr class="text-muted">
                                        <th>Factura</th>
                                        <th>Total</th>
                                        <th class="text-end">Abonado</th>
                                    </tr>
                                </thead>
                                <tbody>${tbodyHtml}</tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
        </div>`;

    } else {
        // ── MODAL normal (pago individual homologado con Recibos de Caja / AbonoModal) ──
        const esIngresoInd = t.tipo === 'in' || t.tipo === 'ingreso';
        const tituloInd = esIngresoInd ? 'Detalle de Ingreso / Recibo' : 'Detalle de Egreso / Pago';
        const subtituloInd = esIngresoInd ? 'Movimiento de entrada registrado en tesorería.' : 'Movimiento de salida registrado en tesorería.';
        const bannerBg = esIngresoInd ? 'linear-gradient(135deg, #ecfdf5, #f0fdf4)' : 'linear-gradient(135deg, #fef2f2, #fff1f2)';
        const bannerBorder = esIngresoInd ? '#a7f3d0' : '#fecaca';
        const montoClass = esIngresoInd ? 'text-success' : 'text-danger';
        const signoInd = esIngresoInd ? '+' : '-';

        html = `
        <div class="modal fade" id="modalDetalleTransaccion" tabindex="-1" aria-hidden="true">
            <div class="modal-dialog modal-dialog-centered" style="max-width: 560px;">
                <div class="modal-content border-0 shadow-lg" style="border-radius: 16px; overflow: hidden; background: #ffffff;">
                    <!-- HEADER HOMOLOGADO CON RECIBOS DE PAGO -->
                    <div class="modal-header border-bottom px-4 py-3 bg-white d-flex align-items-center justify-content-between">
                        <div class="d-flex align-items-center gap-2">
                            <div class="payment-kpi-icon ${esIngresoInd ? 'in-bg' : 'out-bg'}" style="width: 38px; height: 38px; font-size: 17px; border-radius: 10px;">
                                <i class="bi ${esIngresoInd ? 'bi-arrow-down-left' : 'bi-arrow-up-right'}"></i>
                            </div>
                            <div>
                                <div class="d-flex align-items-center gap-2">
                                    <h5 class="modal-title fw-bold mb-0" style="color: var(--text-main); font-size: 16px;">${tituloInd}</h5>
                                    <span class="payment-code-badge">#${escapeHtml(String(transIdVisual))}</span>
                                </div>
                                <p class="text-muted mb-0" style="font-size: 11.5px;">${subtituloInd}</p>
                            </div>
                        </div>
                        <div class="d-flex align-items-center gap-2">
                            <button type="button" id="btn-activar-edicion" class="btn btn-sm btn-light border fw-medium" style="border-radius: 8px;${estaConciliado ? ' display:none;' : ''}">
                                <i class="bi bi-pencil me-1"></i>Editar
                            </button>
                            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
                        </div>
                    </div>

                    <div class="modal-body p-3 p-sm-4" style="background-color: #f8fafc;">
                        ${estaConciliado ? `
                            <div class="alert alert-secondary py-2 px-3 small mb-3 border rounded-3 bg-white text-muted d-flex align-items-center gap-2 shadow-xs">
                                <i class="bi bi-lock-fill text-secondary"></i> Movimiento conciliado — elimina la conciliación para editarlo.
                            </div>
                        ` : ''}

                        <!-- Banner de Monto (Estilo Recibos de Caja) -->
                        <div class="p-3 rounded-3 mb-3 d-flex justify-content-between align-items-center" style="background: ${bannerBg}; border: 1px solid ${bannerBorder};">
                            <div>
                                <span class="text-uppercase fw-semibold text-muted" style="font-size: 11px; letter-spacing: 0.5px;">${esIngresoInd ? 'Monto Recibido' : 'Monto Pagado'}</span>
                                <div class="h3 fw-bold mb-0 tnum ${montoClass}" id="display-monto-total" style="letter-spacing: -0.5px;">${signoInd}$ ${Number(t.monto).toLocaleString('es-CO')}</div>
                            </div>
                            <div class="text-end">
                                <span class="badge bg-white text-dark border px-3 py-2 rounded-3 shadow-xs" style="font-size: 12px;">
                                    <i class="bi bi-calendar3 me-1 ${esIngresoInd ? 'text-success' : 'text-danger'}"></i> ${escapeHtml(formatFechaTransfer(t.fecha))}
                                </span>
                            </div>
                        </div>

                        <form id="form-editar-trans">
                            <div class="card border rounded-3 p-3 p-sm-4 bg-white shadow-xs" style="border-color: var(--border-color);">
                                ${htmlFacturaAsociada}
                                <div class="row mb-3 g-3">
                                    <div class="col-12 col-sm-6">
                                        <label class="form-label text-muted fw-semibold mb-1" style="font-size: 12px;">Fecha *</label>
                                        <div class="input-group">
                                            <span class="input-group-text bg-light border-end-0 text-muted" style="border-radius: 8px 0 0 8px;"><i class="bi bi-calendar3"></i></span>
                                            <input type="date" id="edit-trans-fecha" class="form-control border-start-0" value="${t.fecha}" style="border-radius: 0 8px 8px 0; font-size: 13px;" disabled required>
                                        </div>
                                    </div>
                                    <div class="col-12 col-sm-6">
                                        <label class="form-label text-muted fw-semibold mb-1" style="font-size: 12px;">Cuenta Bancaria / Caja *</label>
                                        <select id="edit-trans-cuenta" class="form-select" style="border-radius: 8px; font-size: 13px;" disabled></select>
                                    </div>
                                </div>
                                <div class="row mb-3 g-3">
                                    <div class="col-12 col-sm-6">
                                        <label class="form-label text-muted fw-semibold mb-1" style="font-size: 12px;">Categor\u00eda</label>
                                        <select id="edit-trans-categoria" class="form-select" style="border-radius: 8px; font-size: 13px;" disabled>
                                            <option value="">Sin categor\u00eda</option>
                                            ${categoriasDin.map(cat => `<option value="${escapeHtml(cat)}" ${t.categoria === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`).join('')}
                                        </select>
                                    </div>
                                    <div class="col-12 col-sm-6">
                                        <label class="form-label text-muted fw-semibold mb-1" style="font-size: 12px;">Monto Total *</label>
                                        <div class="input-group">
                                            <span class="input-group-text bg-light border-end-0 text-muted fw-bold" style="border-radius: 8px 0 0 8px;">$</span>
                                            <input type="text" id="edit-trans-monto" class="form-control border-start-0 fw-bold tnum ${montoClass}" value="${t.monto}" style="border-radius: 0 8px 8px 0; font-size: 15px;" disabled required>
                                        </div>
                                    </div>
                                </div>
                                <div class="mb-1">
                                    <label class="form-label text-muted fw-semibold mb-1" style="font-size: 12px;">Notas y Observaciones</label>
                                    <input type="text" id="edit-trans-observaciones" class="form-control"
                                        value="${escapeHtml(t.observaciones || '')}" style="border-radius: 8px; font-size: 13px;" disabled>
                                </div>
                            </div>

                            <div class="d-none justify-content-end align-items-center mt-3 pt-3 border-top gap-2" id="wrap-btn-guardar">
                                <button type="button" class="btn btn-light border btn-sm px-3 fw-medium" data-bs-dismiss="modal" style="border-radius: 8px; height: 38px;">
                                    Cancelar
                                </button>
                                <button type="submit" id="btn-guardar-trans-edit" class="btn btn-primary-action btn-sm px-4 shadow-xs" style="border-radius: 8px; height: 38px;">
                                    <i class="bi bi-check2-circle me-1"></i>Guardar cambios
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            </div>
        </div>`;
    }

    document.body.insertAdjacentHTML('beforeend', html);

    // ── Poblar select de cuentas ─────────────────────────────────────────────
    const dbCuentasEdit = await DB.getAll('cuentas_bancarias') || [];
    const selectCuentaEdit = document.getElementById('edit-trans-cuenta');
    selectCuentaEdit.innerHTML = dbCuentasEdit.map(c =>
        `<option value="${c.id}" ${String(c.id) === String(t.cuenta_id) ? 'selected' : ''}>${escapeHtml(c.nombre)}</option>`
    ).join('');

    if (!isGroup) {
        applyCurrencyFormatting(document.getElementById('edit-trans-monto'));
    }

    // ── Abrir instancia Bootstrap ────────────────────────────────────────────
    const uiEl = document.getElementById('modalDetalleTransaccion');
    const uiInstance = isGroup
        ? new bootstrap.Offcanvas(uiEl)
        : new bootstrap.Modal(uiEl);
    uiInstance.show();

    // ── Activar edición ──────────────────────────────────────────────────────
    const btnActivarEdicion = document.getElementById('btn-activar-edicion');
    if (btnActivarEdicion) {
        if (estaConciliado) {
            btnActivarEdicion.style.display = 'none';
        } else {
            btnActivarEdicion.addEventListener('click', () => {
                if (isGroup) {
                    sessionStorage.setItem('clienteId', String(t.contacto_id));
                    window.location.hash = '#/ingresos/pagos/nuevo?clienteId=' + t.contacto_id + '&grupoId=' + encodeURIComponent(t.grupo_pago_id);
                    uiInstance.hide();
                    return;
                }

                ['edit-trans-fecha', 'edit-trans-cuenta', 'edit-trans-categoria', 'edit-trans-observaciones'].forEach(id => {
                    document.getElementById(id).disabled = false;
                });

                document.getElementById('edit-trans-monto').disabled = false;
                const facInput = document.getElementById('edit-trans-factura-id');
                if (facInput) facInput.disabled = false;

                const wrapBtnGuardar = document.getElementById('wrap-btn-guardar');
                if (wrapBtnGuardar) {
                    wrapBtnGuardar.classList.remove('d-none');
                    wrapBtnGuardar.classList.add('d-flex');
                }
                document.getElementById('btn-activar-edicion').style.display = 'none';
            });

            if (startInEditMode) {
                btnActivarEdicion.click();
            }
        }
    }

    // ── Submit handler (solo individual) ─────────────────────────────────────
    const formEditar = document.getElementById('form-editar-trans');
    if (formEditar) {
        formEditar.addEventListener('submit', async (ev) => {
            ev.preventDefault();

            const btnSubmit = document.getElementById('btn-guardar-trans-edit');
            if (btnSubmit && btnSubmit.disabled) return;
            if (btnSubmit) {
                btnSubmit.disabled = true;
                btnSubmit.dataset.originalText = btnSubmit.innerHTML;
                btnSubmit.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Guardando...';
            }

            try {
                const updatePayload = {
                    fecha:        document.getElementById('edit-trans-fecha').value,
                    cuenta_id:    parseInt(document.getElementById('edit-trans-cuenta').value, 10),
                    categoria:    document.getElementById('edit-trans-categoria').value || null,
                    observaciones: document.getElementById('edit-trans-observaciones').value
                };

                let oldFacturaId = t.factura_id;
                let newFacturaId = null;
                let oldMonto = Number(t.monto);
                let newMonto = parseCurrencyValue(document.getElementById('edit-trans-monto').value);
                updatePayload.monto = newMonto;

                const facVal = document.getElementById('edit-trans-factura-id').value;
                newFacturaId = null;
                if (facVal) {
                    const { data: fExist } = await supabase.from('facturas').select('id').eq('numero', parseInt(facVal, 10)).single();
                    if (!fExist) {
                        throw new Error(`No existe ninguna factura con el número ${facVal}.`);
                    }
                    newFacturaId = fExist.id;
                }
                updatePayload.factura_id = newFacturaId;

                let estadosFacturas = [];
                if (oldFacturaId !== newFacturaId || oldMonto !== newMonto) {
                    const facturaIdsAfectadas = [...new Set([oldFacturaId, newFacturaId].filter(Boolean))];
                    if (facturaIdsAfectadas.length > 0) {
                        const { data: transaccionesF } = await supabase.from('pagos_ingresos').select('*').in('factura_id', facturaIdsAfectadas);
                        const { data: facturasF } = await supabase.from('facturas').select('*').in('id', facturaIdsAfectadas);

                        if (facturasF && transaccionesF) {
                            const { calcularEstadoFactura } = await import('./carteraUtils.js');
                            for (let f of facturasF) {
                                f.estado = 'pendiente';
                                const txM = transaccionesF.filter(tx => tx.factura_id === f.id).map(tx => ({
                                    ...tx,
                                    monto: tx.id === t.id ? newMonto : tx.monto,
                                    tipo:  tx.tipo === 'in' ? 'ingreso' : 'egreso'
                                }));
                                const metricas = calcularEstadoFactura(f, txM);
                                estadosFacturas.push({ id: f.id, estado: metricas.estado });
                            }
                        }
                    }
                }

                const { error } = await supabase.rpc('editar_transaccion_y_actualizar_facturas', {
                    p_es_grupo:       false,
                    p_pago_id:        t.id,
                    p_grupo_pago_id:  null,
                    p_update_payload: updatePayload,
                    p_estados_facturas: estadosFacturas
                });
                if (error) throw error;

                document.activeElement?.blur();
                uiEl.addEventListener('hidden.bs.modal', () => {
                    if (onSuccess) onSuccess();
                }, { once: true });
                uiInstance.hide();

            } catch (err) {
                alert('Error al guardar: ' + (err?.message || JSON.stringify(err)));
            } finally {
                if (btnSubmit) {
                    btnSubmit.disabled = false;
                    btnSubmit.innerHTML = btnSubmit.dataset.originalText;
                }
            }
        });
    }
}
