// js/modules/mercadolibre/mercadolibre.events.js
// Manejo de eventos e interacción para el módulo Mercado Libre

import { escapeHtml } from '../../shared/formatters.js';
import { MercadoLibreData } from './mercadolibre.data.js';

export const MercadoLibreEvents = {
    bind(module) {
        const root = module.element;
        if (!root) return;

        // Botón refrescar
        root.querySelector('#btn-ml-refresh')?.addEventListener('click', () => module.recargar());

        // Botón sincronizar con Mercado Libre (vía Edge Function segura)
        const btnSync = root.querySelector('#btn-ml-sync');
        if (btnSync) {
            btnSync.addEventListener('click', async () => {
                btnSync.disabled = true;
                const prevHtml = btnSync.innerHTML;
                btnSync.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Sincronizando...';
                try {
                    const res = await MercadoLibreData.sincronizarPublicaciones();
                    alert(`Sincronización completa: ${res.synced} publicaciones actualizadas.`);
                    await module.recargar();
                } catch (err) {
                    alert(`No se pudo sincronizar: ${err.message}`);
                } finally {
                    btnSync.disabled = false;
                    btnSync.innerHTML = prevHtml;
                }
            });
        }

        // Tabs
        root.querySelectorAll('#ml-tabs button[data-tab]').forEach(btn => {
            btn.addEventListener('click', () => {
                const tab = btn.dataset.tab;
                module.state.currentTab = tab;
                root.querySelectorAll('#ml-tabs button[data-tab]').forEach(b => {
                    b.classList.toggle('active', b.dataset.tab === tab);
                    b.classList.toggle('fw-bold', b.dataset.tab === tab);
                });
                module.renderTab();
            });
        });

        // Buscador
        const searchInput = root.querySelector('#ml-search');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                module.state.searchQuery = e.target.value;
                module.renderTab();
            });
        }

        // Filtro estado
        const filterEstado = root.querySelector('#ml-filter-estado');
        if (filterEstado) {
            filterEstado.addEventListener('change', (e) => {
                module.state.filtroEstado = e.target.value;
                module.renderTab();
            });
        }

        // Delegación para botón Editar
        root.querySelector('#ml-tab-content')?.addEventListener('click', (e) => {
            const btn = e.target.closest('.btn-ml-edit');
            if (!btn) return;
            const id = btn.dataset.id;
            const item = module.state.publicaciones.find(p => p.ml_item_id === id);
            if (!item) return;
            this.abrirModalEdicion(item, module);
        });
    },

    abrirModalEdicion(item, module) {
        const existing = document.getElementById('ml-edit-modal');
        if (existing) existing.remove();

        const prodsOptions = (module.state.productos || [])
            .map(pr => {
                const sel = item.productoVinculado && Number(item.productoVinculado.id) === Number(pr.id) ? 'selected' : '';
                return `<option value="${pr.id}" ${sel}>${escapeHtml(pr.sku || 'S/SKU')} — ${escapeHtml(pr.nombre)}</option>`;
            })
            .join('');

        const wrapper = document.createElement('div');
        wrapper.innerHTML = `
            <div class="modal fade" id="ml-edit-modal" tabindex="-1" aria-hidden="true">
                <div class="modal-dialog modal-dialog-centered">
                    <div class="modal-content border-0 shadow" style="border-radius: 14px;">
                        <div class="modal-header">
                            <h5 class="modal-title fw-bold">Editar ${escapeHtml(item.ml_item_id)}</h5>
                            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                        </div>
                        <div class="modal-body">
                            <div class="mb-3">
                                <label class="form-label fw-semibold" style="font-size: 12.5px;">Título (máx. 60 caracteres)</label>
                                <input type="text" id="ml-ed-title" class="form-control" maxlength="60" value="${escapeHtml(item.titulo)}">
                                <div class="form-text"><span id="ml-ed-title-count">${item.titulo.length}</span>/60</div>
                            </div>
                            <div class="row g-2 mb-3">
                                <div class="col-4">
                                    <label class="form-label fw-semibold" style="font-size: 12.5px;">Precio COP</label>
                                    <input type="number" id="ml-ed-price" class="form-control" min="1" step="1" value="${Math.round(Number(item.precio))}">
                                </div>
                                <div class="col-4">
                                    <label class="form-label fw-semibold" style="font-size: 12.5px;">Stock ML</label>
                                    <input type="number" id="ml-ed-stock" class="form-control" min="0" step="1" value="${Number(item.stock_ml)}">
                                </div>
                                <div class="col-4">
                                    <label class="form-label fw-semibold" style="font-size: 12.5px;">Estado</label>
                                    <select id="ml-ed-status" class="form-select">
                                        <option value="active" ${item.estado === 'active' ? 'selected' : ''}>Activa</option>
                                        <option value="paused" ${item.estado === 'paused' ? 'selected' : ''}>Pausada</option>
                                    </select>
                                </div>
                            </div>
                            <div class="mb-1">
                                <label class="form-label fw-semibold" style="font-size: 12.5px;">Producto Contable (FIFO)</label>
                                <select id="ml-ed-producto" class="form-select">
                                    <option value="">— Sin vincular —</option>
                                    ${prodsOptions}
                                </select>
                                <div class="form-text">Este vínculo se guarda en Contable para calcular tu margen real.</div>
                            </div>
                        </div>
                        <div class="modal-footer">
                            <button type="button" class="btn btn-light border" data-bs-dismiss="modal">Cancelar</button>
                            <button type="button" class="btn btn-primary" id="ml-ed-save">Guardar cambios</button>
                        </div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(wrapper.firstElementChild);

        const modalEl = document.getElementById('ml-edit-modal');
        const titleInput = modalEl.querySelector('#ml-ed-title');
        const countEl = modalEl.querySelector('#ml-ed-title-count');
        titleInput.addEventListener('input', () => {
            countEl.textContent = String(titleInput.value.length);
        });

        const modal = new bootstrap.Modal(modalEl);
        modal.show();

        modalEl.addEventListener('hidden.bs.modal', () => modalEl.remove());

        modalEl.querySelector('#ml-ed-save').addEventListener('click', async (ev) => {
            const saveBtn = ev.currentTarget;
            saveBtn.disabled = true;
            saveBtn.textContent = 'Guardando...';
            try {
                const newTitle = titleInput.value.trim();
                const newPrice = Number(modalEl.querySelector('#ml-ed-price').value);
                const newStock = Number(modalEl.querySelector('#ml-ed-stock').value);
                const newStatus = modalEl.querySelector('#ml-ed-status').value;
                const newProdId = modalEl.querySelector('#ml-ed-producto').value;

                // 1. Guardar vínculo local en Supabase (si cambió)
                const oldProdId = item.productoVinculado ? String(item.productoVinculado.id) : '';
                if (newProdId !== oldProdId) {
                    await MercadoLibreData.vincularProducto(item.ml_item_id, newProdId || null);
                }

                // 2. Enviar cambios a Mercado Libre solo si cambió algún campo ML
                const patch = {};
                if (newTitle !== item.titulo) patch.title = newTitle;
                if (Math.round(newPrice) !== Math.round(Number(item.precio))) patch.price = newPrice;
                if (Math.floor(newStock) !== Number(item.stock_ml)) patch.available_quantity = newStock;
                if (newStatus !== item.estado) patch.status = newStatus;

                if (Object.keys(patch).length > 0) {
                    await MercadoLibreData.actualizarPublicacion({
                        ml_item_id: item.ml_item_id,
                        ...patch
                    });
                }

                modal.hide();
                await module.recargar();
            } catch (err) {
                alert(`Error guardando cambios: ${err.message}`);
            } finally {
                saveBtn.disabled = false;
                saveBtn.textContent = 'Guardar cambios';
            }
        });
    }
};
