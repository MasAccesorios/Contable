// js/modules/mercadolibre/mercadolibre.data.js
// Capa de datos y cruce FIFO para el módulo Mercado Libre

import { supabase } from '../../core/supabase.js';

const EDGE_FN = 'mercadolibre';

export const formatCOP = (val) => {
    const num = Number(val || 0);
    return new Intl.NumberFormat('es-CO', {
        style: 'currency',
        currency: 'COP',
        maximumFractionDigits: 0
    }).format(num);
};

export const MercadoLibreData = {
    async obtenerEstadoConexion() {
        try {
            const { data, error } = await supabase.functions.invoke(EDGE_FN, {
                body: { action: 'status' }
            });
            if (error) return { available: false, connected: false, error: error.message };
            return { available: true, ...data };
        } catch (err) {
            return { available: false, connected: false, error: err?.message || 'Edge Function no desplegada' };
        }
    },

    async cargarDatosIniciales() {
        const estado = await this.obtenerEstadoConexion();

        const [pubRes, prodRes, lotesRes] = await Promise.all([
            supabase
                .from('ml_publicaciones')
                .select('*')
                .order('vendidos', { ascending: false }),
            supabase
                .from('productos')
                .select('id, sku, nombre, costo_base, precio_venta, estado'),
            supabase
                .from('lotes_fifo')
                .select('producto_id, cantidad_actual, costo_unitario, fecha_ingreso')
                .gt('cantidad_actual', 0)
                .order('fecha_ingreso', { ascending: true })
        ]);

        if (pubRes.error) {
            return {
                setupRequired: true,
                setupError: pubRes.error.message,
                estado,
                publicaciones: [],
                productos: prodRes.data || []
            };
        }

        const productos = prodRes.data || [];
        const prodById = new Map(productos.map(p => [Number(p.id), p]));
        const prodBySku = new Map(
            productos
                .filter(p => p.sku)
                .map(p => [String(p.sku).trim().toUpperCase(), p])
        );

        // Agrupar lotes FIFO activos por producto_id (costo del lote más antiguo + stock total)
        const fifoMap = new Map();
        for (const l of (lotesRes.data || [])) {
            const pid = Number(l.producto_id);
            const qty = Number(l.cantidad_actual || 0);
            const cost = Number(l.costo_unitario || 0);
            if (!fifoMap.has(pid)) {
                fifoMap.set(pid, { stockTotal: 0, costoFifo: cost });
            }
            const entry = fifoMap.get(pid);
            entry.stockTotal += qty;
        }

        const publicaciones = (pubRes.data || []).map(pub => {
            const linkedProd = pub.producto_id
                ? prodById.get(Number(pub.producto_id))
                : (pub.seller_sku ? prodBySku.get(String(pub.seller_sku).trim().toUpperCase()) : null);

            const fifo = linkedProd ? fifoMap.get(Number(linkedProd.id)) : null;
            const costoReal = fifo
                ? fifo.costoFifo
                : Number(linkedProd?.costo_base || pub.costo_fifo_ref || 0);
            const stockContable = fifo ? fifo.stockTotal : null;
            const precio = Number(pub.precio || 0);
            const comision = Number(pub.comision_estimada ?? Math.round(precio * 0.16));
            const envioEst = pub.envio_gratis ? 15000 : 0;
            const utilidadEst = costoReal > 0 ? (precio - comision - envioEst - costoReal) : null;
            const margenPct = (utilidadEst !== null && precio > 0)
                ? (utilidadEst / precio) * 100
                : null;

            const alertas = [];
            if (pub.estado === 'active' && pub.envio_gratis && precio < 60000) {
                alertas.push({ tipo: 'danger', texto: 'Envío gratis < $60k' });
            }
            if (pub.estado === 'paused' && stockContable !== null && stockContable > 0) {
                alertas.push({ tipo: 'warning', texto: `Pausada con stock (${stockContable})` });
            }
            if (pub.estado === 'active' && Number(pub.stock_ml) <= 2) {
                alertas.push({ tipo: 'warning', texto: `Stock bajo ML (${pub.stock_ml})` });
            }
            if (!linkedProd) {
                alertas.push({ tipo: 'secondary', texto: 'Sin vincular a Contable' });
            }
            if (utilidadEst !== null && utilidadEst < 0) {
                alertas.push({ tipo: 'danger', texto: 'Margen negativo est.' });
            }
            if (/nanocarbon/i.test(pub.titulo) && /ipad/i.test(pub.titulo) && /(samsung|galaxy|xiaomi|redmi|huawei|honor|lenovo)/i.test(pub.titulo)) {
                alertas.push({ tipo: 'danger', texto: 'Error título: dice iPad en otra marca' });
            }

            return {
                ...pub,
                productoVinculado: linkedProd || null,
                costoReal,
                stockContable,
                comisionEst: comision,
                envioEst,
                utilidadEst,
                margenPct,
                alertas
            };
        });

        return {
            setupRequired: false,
            setupError: null,
            estado,
            publicaciones,
            productos
        };
    },

    calcularKpis(publicaciones = []) {
        const total = publicaciones.length;
        const activas = publicaciones.filter(p => p.estado === 'active').length;
        const pausadas = publicaciones.filter(p => p.estado === 'paused').length;
        const vendidos = publicaciones.reduce((acc, p) => acc + Number(p.vendidos || 0), 0);
        const vinculadas = publicaciones.filter(p => Boolean(p.productoVinculado)).length;
        const conAlertas = publicaciones.filter(p => p.alertas.some(a => a.tipo === 'danger' || a.tipo === 'warning')).length;
        return { total, activas, pausadas, vendidos, vinculadas, conAlertas };
    },

    filtrar(publicaciones = [], tab = 'publicaciones', query = '', filtroEstado = 'todas') {
        const q = String(query || '').trim().toLowerCase();
        return publicaciones.filter(p => {
            if (tab === 'alertas' && p.alertas.filter(a => a.tipo !== 'secondary').length === 0) {
                return false;
            }
            if (filtroEstado !== 'todas' && p.estado !== filtroEstado) {
                return false;
            }
            if (!q) return true;
            return (
                String(p.ml_item_id || '').toLowerCase().includes(q) ||
                String(p.titulo || '').toLowerCase().includes(q) ||
                String(p.seller_sku || '').toLowerCase().includes(q) ||
                String(p.productoVinculado?.nombre || '').toLowerCase().includes(q)
            );
        });
    },

    async sincronizarPublicaciones() {
        const { data, error } = await supabase.functions.invoke(EDGE_FN, {
            body: { action: 'sync_items' }
        });
        if (error) throw new Error(error.message);
        if (data?.error) throw new Error(data.error);
        return data;
    },

    async actualizarPublicacion(payload) {
        const { data, error } = await supabase.functions.invoke(EDGE_FN, {
            body: { action: 'update_item', ...payload }
        });
        if (error) throw new Error(error.message);
        if (data?.error) throw new Error(data.error);
        return data;
    },

    async vincularProducto(mlItemId, productoId) {
        const { error } = await supabase
            .from('ml_publicaciones')
            .update({ producto_id: productoId ? Number(productoId) : null })
            .eq('ml_item_id', mlItemId);
        if (error) throw error;
    }
};
