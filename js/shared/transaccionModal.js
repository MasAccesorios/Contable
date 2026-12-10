import DB from '../core/db.js';
import { supabase } from '../core/supabase.js';
import { applyCurrencyFormatting, parseCurrencyValue, escapeHtml } from './formatters.js';
import {
    extraerNotaTransferencia,
    resolverParejaTransferencia,
    evaluarConciliacionTransferencia
} from './transferenciaUtils.js';

export { extraerNotaTransferencia, resolverParejaTransferencia, evaluarConciliacionTransferencia };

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

    const getNombreCuenta = (id) => {
        const c = cuentasDB.find(x => String(x.id) === String(id));
        return c?.nombre || (id ? `Cuenta #${id}` : 'Sin identificar');
    };

    const origenIdActual = origen?.cuenta_id ?? null;
    const destinoIdActual = destino?.cuenta_id ?? null;
    const montoActual = Number(actual.monto || 0);
    const fechaActual = actual.fecha || '';
    const notaActual = extraerNotaTransferencia(origen?.observaciones || destino?.observaciones || actual.observaciones);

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

    const existingEl = document.getElementById('modalDetalleTransaccion');
    if (existingEl) existingEl.remove();

    const alertaBloqueo = estaConciliada
        ? `<div class="alert alert-secondary py-2 px-3 small mb-3 border-0 bg-light text-muted d-flex align-items-center gap-2">
               <i class="bi bi-lock text-secondary"></i>
               <span>Transferencia conciliada en <strong>${escapeHtml(cuentasConciliadas.join(' y '))}</strong> — elimina la conciliación para editarla.</span>
           </div>`
        : (!parejaEncontrada
            ? `<div class="alert alert-warning py-2 px-3 small mb-3 d-flex align-items-center gap-2">
                   <i class="bi bi-exclamation-triangle"></i>
                   <span>No se encontró el movimiento contrapartida en otra cuenta. Por seguridad, no se permite edición parcial.</span>
               </div>`
            : '');

    const html = `
    <div class="modal fade" id="modalDetalleTransaccion" tabindex="-1" aria-hidden="true">
        <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content border-0 shadow-lg" style="border-radius: 12px;">
                <div class="modal-header border-0 pb-0 pt-4 px-4">
                    <div>
                        <h5 class="modal-title fw-bold mb-0">
                            <i class="bi bi-arrow-left-right text-primary me-2"></i>Transferencia entre cuentas
                        </h5>
                        <span class="text-muted" style="font-size: 12.5px;">Movimiento #${escapeHtml(String(actual.id))}</span>
                    </div>
                    <div class="d-flex align-items-center gap-2">
                        <button type="button" id="btn-activar-edicion" class="btn btn-sm btn-light border" ${!puedeEditar ? 'style="display:none;"' : ''}>
                            <i class="bi bi-pencil me-1"></i>Editar
                        </button>
                        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Cerrar"></button>
                    </div>
                </div>
                <div class="modal-body pt-3 pb-4 px-4">
                    ${alertaBloqueo}
                    <div class="mb-4 p-3 rounded-3" style="background: #f8fafc; border: 1px solid #e2e8f0;">
                        <div class="d-flex justify-content-between align-items-center mb-1">
                            <span class="text-muted small">Valor transferido</span>
                            <span class="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill" style="font-size: 11px;">Transferencia</span>
                        </div>
                        <div class="h4 fw-bold mb-2 text-dark" id="display-monto-total">$${montoActual.toLocaleString('es-CO')}</div>
                        <div class="small text-muted d-flex align-items-center gap-2 flex-wrap">
                            <span class="fw-semibold text-dark">${escapeHtml(getNombreCuenta(origenIdActual))}</span>
                            <i class="bi bi-arrow-right text-primary"></i>
                            <span class="fw-semibold text-dark">${escapeHtml(getNombreCuenta(destinoIdActual))}</span>
                        </div>
                    </div>

                    <form id="form-editar-transferencia">
                        <div class="row mb-3 g-3">
                            <div class="col-6">
                                <label class="form-label text-muted small">Cuenta de origen (Sale)</label>
                                <select id="edit-transf-origen" class="form-select" disabled required>
                                    ${renderOpcionesCuenta(origenIdActual)}
                                </select>
                            </div>
                            <div class="col-6">
                                <label class="form-label text-muted small">Cuenta de destino (Entra)</label>
                                <select id="edit-transf-destino" class="form-select" disabled required>
                                    ${renderOpcionesCuenta(destinoIdActual)}
                                </select>
                            </div>
                        </div>
                        <div class="row mb-3 g-3">
                            <div class="col-6">
                                <label class="form-label text-muted small">Fecha</label>
                                <input type="date" id="edit-transf-fecha" class="form-control" value="${escapeHtml(fechaActual)}" disabled required>
                            </div>
                            <div class="col-6">
                                <label class="form-label text-muted small">Monto</label>
                                <input type="text" id="edit-transf-monto" class="form-control" value="${montoActual}" disabled required>
                            </div>
                        </div>
                        <div class="mb-3">
                            <label class="form-label text-muted small">Nota / Referencia (opcional)</label>
                            <input type="text" id="edit-transf-nota" class="form-control" value="${escapeHtml(notaActual)}" placeholder="Ej. Traslado de efectivo, recarga..." disabled>
                        </div>
                        <div class="d-grid mt-4 d-none" id="wrap-btn-guardar">
                            <button type="submit" id="btn-guardar-transf-edit" class="btn text-white" style="background-color: #2cbfb7;">
                                Guardar cambios en ambas cuentas
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    </div>`;

    document.body.insertAdjacentHTML('beforeend', html);
    applyCurrencyFormatting(document.getElementById('edit-transf-monto'));

    const uiEl = document.getElementById('modalDetalleTransaccion');
    const uiInstance = new bootstrap.Modal(uiEl);
    uiInstance.show();

    const btnActivarEdicion = document.getElementById('btn-activar-edicion');
    if (btnActivarEdicion && puedeEditar) {
        btnActivarEdicion.addEventListener('click', () => {
            ['edit-transf-origen', 'edit-transf-destino', 'edit-transf-fecha', 'edit-transf-monto', 'edit-transf-nota'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.disabled = false;
            });
            const wrapGuardar = document.getElementById('wrap-btn-guardar');
            if (wrapGuardar) wrapGuardar.classList.remove('d-none');
            btnActivarEdicion.style.display = 'none';
        });

        if (startInEditMode) {
            btnActivarEdicion.click();
        }
    }

    const formEditarTransf = document.getElementById('form-editar-transferencia');
    if (formEditarTransf) {
        formEditarTransf.addEventListener('submit', async (ev) => {
            ev.preventDefault();

            const btnSubmit = document.getElementById('btn-guardar-transf-edit');
            if (btnSubmit && btnSubmit.disabled) return;

            const nuevoOrigenId = parseInt(document.getElementById('edit-transf-origen').value, 10);
            const nuevoDestinoId = parseInt(document.getElementById('edit-transf-destino').value, 10);
            const nuevaFecha = document.getElementById('edit-transf-fecha').value;
            const nuevoMonto = parseCurrencyValue(document.getElementById('edit-transf-monto').value);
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

            if (btnSubmit) {
                btnSubmit.disabled = true;
                btnSubmit.dataset.originalText = btnSubmit.innerHTML;
                btnSubmit.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Guardando...';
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
                uiEl.addEventListener('hidden.bs.modal', () => {
                    if (onSuccess) onSuccess();
                }, { once: true });
                uiInstance.hide();
            } catch (err) {
                alert('Error al guardar la transferencia: ' + (err?.message || JSON.stringify(err)));
            } finally {
                if (btnSubmit) {
                    btnSubmit.disabled = false;
                    btnSubmit.innerHTML = btnSubmit.dataset.originalText;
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
            <label class="form-label text-muted small">N\u00ba Factura Asociada (opcional)</label>
            <input type="number" id="edit-trans-factura-id" class="form-control" value="${numeroVisible}" placeholder="Ej. 6736" disabled>
        </div>`;
    }

    // ── Eliminar instancia previa ────────────────────────────────────────────
    const existingEl = document.getElementById('modalDetalleTransaccion');
    if (existingEl) existingEl.remove();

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
        // ── MODAL normal (pago individual) ────────────────────────────────────
        html = `
        <div class="modal fade" id="modalDetalleTransaccion" tabindex="-1" aria-hidden="true">
            <div class="modal-dialog modal-dialog-centered">
                <div class="modal-content border-0 shadow-lg" style="border-radius: 12px;">
                    <div class="modal-header border-0 pb-0 pt-4 px-4">
                        <h5 class="modal-title fw-bold">Pago recibido <span class="text-muted ms-2" style="font-size: 14px; font-weight: normal;">(N\u00ba trans: ${transIdVisual})</span></h5>
                        <div class="d-flex align-items-center gap-2">
                            <button type="button" id="btn-activar-edicion" class="btn btn-sm btn-light border" ${estaConciliado ? 'style="display:none;"' : ''}>
                                <i class="bi bi-pencil me-1"></i>Editar pago
                            </button>
                            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                        </div>
                    </div>
                    <div class="modal-body pt-3 pb-4 px-4">
                        ${estaConciliado ? `
                            <div class="alert alert-secondary py-2 px-3 small mb-3 border-0 bg-light text-muted d-flex align-items-center gap-2">
                                <i class="bi bi-info-circle text-secondary"></i> Movimiento conciliado — elimina la conciliación para editarlo.
                            </div>
                        ` : ''}
                        <form id="form-editar-trans">
                            <div class="mb-4">
                                <div class="text-muted small">Valor total</div>
                                <div class="h4 fw-bold" id="display-monto-total">$${Number(t.monto).toLocaleString()}</div>
                            </div>
                            ${htmlFacturaAsociada}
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
                                    <label class="form-label text-muted small">Monto total</label>
                                    <input type="text" id="edit-trans-monto" class="form-control" value="${t.monto}" disabled required>
                                </div>
                            </div>
                            <div class="mb-3">
                                <label class="form-label text-muted small">Observaciones</label>
                                <input type="text" id="edit-trans-observaciones" class="form-control"
                                    value="${escapeHtml(t.observaciones || '')}" disabled>
                            </div>
                            <div class="d-grid mt-4" id="wrap-btn-guardar" style="display:none;">
                                <button type="submit" id="btn-guardar-trans-edit" class="btn text-white"
                                    style="background-color: #2cbfb7;">Guardar cambios</button>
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

                document.getElementById('wrap-btn-guardar').style.display = 'block';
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
