// js/modules/mercadolibre/mercadolibre.data.js
// Capa de datos, cruce FIFO, antigüedad de bodegaje y analítica para Mercado Libre

import { supabase } from '../../core/supabase.js';

const EDGE_FN = 'mercadolibre';
const PAGE_SIZE = 1000;
const MS_PER_DAY = 86400000;

async function fetchAllRows(buildQuery) {
    const rows = [];
    let from = 0;
    while (true) {
        const { data, error } = await buildQuery().range(from, from + PAGE_SIZE - 1);
        if (error) return { data: null, error };
        const batch = data || [];
        rows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
    }
    return { data: rows, error: null };
}

function daysSince(dateStr) {
    if (!dateStr) return null;
    const raw = String(dateStr);
    const d = raw.length === 10 ? new Date(`${raw}T00:00:00`) : new Date(raw);
    if (Number.isNaN(d.getTime())) return null;
    const now = new Date();
    const diff = Math.floor((now.getTime() - d.getTime()) / MS_PER_DAY);
    return Math.max(0, diff);
}

function getNivelBodegaje(dias) {
    if (dias === null) return { key: 'sin_fecha', label: 'Sin fecha', color: 'secondary', rank: 0 };
    if (dias >= 90) return { key: 'critico', label: `${dias}d · Bodegaje`, color: 'danger', rank: 3 };
    if (dias >= 60) return { key: 'alerta', label: `${dias}d · Rotar`, color: 'warning', rank: 2 };
    if (dias >= 30) return { key: 'atencion', label: `${dias}d · Seguimiento`, color: 'info', rank: 1 };
    return { key: 'sano', label: `${dias}d · Reciente`, color: 'success', rank: 0 };
}

export const formatCOP = (val) => {
    const num = Number(val || 0);
    return new Intl.NumberFormat('es-CO', {
        style: 'currency',
        currency: 'COP',
        maximumFractionDigits: 0
    }).format(num);
};

export const formatCompactCOP = (val) => {
    const num = Number(val || 0);
    if (Math.abs(num) >= 1000000) {
        return `$${(num / 1000000).toFixed(1)}M`;
    }
    if (Math.abs(num) >= 1000) {
        return `$${Math.round(num / 1000)}k`;
    }
    return formatCOP(num);
};

export const formatFechaCorta = (dateStr) => {
    if (!dateStr) return '—';
    const raw = String(dateStr);
    if (raw.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(raw)) {
        const [y, m, d] = raw.slice(0, 10).split('-');
        return `${d}/${m}/${y}`;
    }
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) return '—';
    return dt.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });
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

        const [pubRes, prodRes, lotesRes, ordRes] = await Promise.all([
            fetchAllRows(() =>
                supabase
                    .from('ml_publicaciones')
                    .select('*')
                    .order('vendidos', { ascending: false })
                    .order('ml_item_id', { ascending: true })
            ),
            fetchAllRows(() =>
                supabase
                    .from('productos')
                    .select('id, sku, nombre, costo_base, precio_venta, estado')
                    .order('id', { ascending: true })
            ),
            fetchAllRows(() =>
                supabase
                    .from('lotes_fifo')
                    .select('producto_id, cantidad_actual, costo_unitario, fecha_ingreso, id')
                    .gt('cantidad_actual', 0)
                    .order('fecha_ingreso', { ascending: true })
                    .order('id', { ascending: true })
            ),
            supabase
                .from('ml_ordenes')
                .select('*')
                .order('fecha_creacion', { ascending: false })
                .limit(200)
        ]);

        if (pubRes.error) {
            return {
                setupRequired: true,
                setupError: pubRes.error.message,
                estado,
                publicaciones: [],
                productos: prodRes.data || [],
                ordenes: []
            };
        }

        const productos = prodRes.data || [];
        const ordenes = ordRes.error ? [] : (ordRes.data || []);

        const prodById = new Map(productos.map(p => [Number(p.id), p]));
        const prodBySku = new Map(
            productos
                .filter(p => p.sku)
                .map(p => [String(p.sku).trim().toUpperCase(), p])
        );

        // Agrupar lotes FIFO activos por producto_id (lote más antiguo, costo FIFO y stock total)
        const fifoMap = new Map();
        for (const l of (lotesRes.data || [])) {
            const pid = Number(l.producto_id);
            const qty = Number(l.cantidad_actual || 0);
            const cost = Number(l.costo_unitario || 0);
            const fecha = l.fecha_ingreso || null;
            if (!fifoMap.has(pid)) {
                fifoMap.set(pid, {
                    stockTotal: 0,
                    costoFifo: cost,
                    valorTotalLotes: 0,
                    fechaIngresoAntigua: fecha,
                    lotesCount: 0
                });
            }
            const entry = fifoMap.get(pid);
            entry.stockTotal += qty;
            entry.valorTotalLotes += qty * cost;
            entry.lotesCount += 1;
            if (fecha && (!entry.fechaIngresoAntigua || fecha < entry.fechaIngresoAntigua)) {
                entry.fechaIngresoAntigua = fecha;
            }
        }

        // Indexar ventas recientes por ml_item_id desde ml_ordenes
        const ventasRecientesMap = new Map();
        for (const ord of ordenes) {
            if (ord.estado === 'cancelled') continue;
            const items = Array.isArray(ord.items_json) ? ord.items_json : [];
            for (const it of items) {
                const iid = String(it.ml_item_id || '');
                if (!iid) continue;
                const prev = ventasRecientesMap.get(iid) || { uds: 0, ordenes: 0, ultimaFecha: null, bruto: 0 };
                prev.uds += Number(it.cantidad || 1);
                prev.ordenes += 1;
                prev.bruto += Number(it.precio_unitario || 0) * Number(it.cantidad || 1);
                if (ord.fecha_creacion && (!prev.ultimaFecha || ord.fecha_creacion > prev.ultimaFecha)) {
                    prev.ultimaFecha = ord.fecha_creacion;
                }
                ventasRecientesMap.set(iid, prev);
            }
        }

        // Contar cuántas publicaciones activas ML comparten el mismo producto_id
        const sharedProdCount = new Map();
        for (const pub of (pubRes.data || [])) {
            if (Number(pub.stock_ml || 0) > 0 && pub.producto_id) {
                const pid = Number(pub.producto_id);
                sharedProdCount.set(pid, (sharedProdCount.get(pid) || 0) + 1);
            }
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
            const stockML = Number(pub.stock_ml || 0);
            const esFull = pub.logistic_type === 'fulfillment';
            const stockFull = esFull ? Number(pub.stock_full || 0) : 0;
            const fullNoDisponible = esFull ? Number(pub.full_no_disponible || 0) : 0;
            // Unidades a valorizar: en publicaciones Full usar stock real de Bodega Full
            const unidadesReporte = esFull ? stockFull : stockML;

            const precio = Number(pub.precio || 0);
            const comision = Number(pub.comision_estimada ?? Math.round(precio * 0.16));
            const envioEst = pub.envio_gratis ? 15000 : 0;
            const utilidadEst = costoReal > 0 ? (precio - comision - envioEst - costoReal) : null;
            const margenPct = (utilidadEst !== null && precio > 0)
                ? (utilidadEst / precio) * 100
                : null;

            const valorInventarioCosto = unidadesReporte * costoReal;
            const valorInventarioVenta = unidadesReporte * precio;
            const utilidadPotencialTotal = utilidadEst !== null ? unidadesReporte * utilidadEst : null;

            // Antigüedad REAL en Mercado Libre FULL (NO mezclar con fecha de compra Contable)
            const fullFechaIngreso = pub.full_fecha_ingreso || null;
            const fechaBase = esFull ? fullFechaIngreso : (pub.ml_created_at || null);
            const fuenteFecha = esFull
                ? (fullFechaIngreso ? 'Full' : null)
                : (pub.ml_created_at ? 'Pub. ML' : null);
            const diasEnInventario = fechaBase ? daysSince(fechaBase) : null;
            const nivelBodegaje = getNivelBodegaje(diasEnInventario);

            const ventasRec = ventasRecientesMap.get(String(pub.ml_item_id)) || { uds: 0, ordenes: 0, ultimaFecha: null, bruto: 0 };
            const esSkuCompartido = Boolean(linkedProd && (sharedProdCount.get(Number(linkedProd.id)) || 0) > 1);
            const publicacionesCompartidas = linkedProd ? (sharedProdCount.get(Number(linkedProd.id)) || 0) : 0;

            const alertas = [];
            if (pub.estado === 'active' && pub.envio_gratis && precio < 60000) {
                alertas.push({ tipo: 'danger', texto: 'Envío gratis < $60k' });
            }
            if (utilidadEst !== null && utilidadEst < 0 && unidadesReporte > 0) {
                alertas.push({ tipo: 'danger', texto: 'Margen negativo est.' });
            }
            if (esFull && stockFull > 0 && diasEnInventario !== null && diasEnInventario >= 90 && ventasRec.uds === 0) {
                alertas.push({ tipo: 'danger', texto: `Bodegaje Full ${diasEnInventario}d` });
            } else if (esFull && stockFull > 0 && diasEnInventario !== null && diasEnInventario >= 60 && ventasRec.uds === 0) {
                alertas.push({ tipo: 'warning', texto: `Rotar Full ${diasEnInventario}d` });
            }
            if (pub.estado === 'paused' && stockContable !== null && stockContable > 0) {
                alertas.push({ tipo: 'warning', texto: `Pausada c/ stock (${stockContable})` });
            }
            if (pub.estado === 'active' && unidadesReporte > 0 && unidadesReporte <= 2) {
                alertas.push({ tipo: 'warning', texto: `Stock bajo (${unidadesReporte})` });
            }
            if (!linkedProd) {
                alertas.push({ tipo: 'secondary', texto: 'Sin vincular a Contable' });
            }
            if (/nanocarbon/i.test(pub.titulo) && /ipad/i.test(pub.titulo) && /(samsung|galaxy|xiaomi|redmi|huawei|honor|lenovo)/i.test(pub.titulo)) {
                alertas.push({ tipo: 'danger', texto: 'Error título: dice iPad en otra marca' });
            }

            return {
                ...pub,
                productoVinculado: linkedProd || null,
                costoReal,
                stockContable,
                valorContableUnico: fifo ? fifo.valorTotalLotes : 0,
                lotesCount: fifo ? fifo.lotesCount : 0,
                fechaIngresoFifo: fifo?.fechaIngresoAntigua || null,
                esFull,
                stockFull,
                fullNoDisponible,
                fullFechaIngreso,
                unidadesReporte,
                fechaBase,
                fuenteFecha,
                diasEnInventario,
                nivelBodegaje,
                stockML,
                valorInventarioCosto,
                valorInventarioVenta,
                utilidadPotencialTotal,
                comisionEst: comision,
                envioEst,
                utilidadEst,
                margenPct,
                ventasRecientesUds: ventasRec.uds,
                ventasRecientesOrdenes: ventasRec.ordenes,
                ultimaVentaFecha: ventasRec.ultimaFecha,
                esSkuCompartido,
                publicacionesCompartidas,
                alertas
            };
        });

        return {
            setupRequired: false,
            setupError: null,
            estado,
            publicaciones,
            productos,
            ordenes
        };
    },

    calcularKpis(publicaciones = [], ordenes = []) {
        const fullSynced = publicaciones.some(p => p.logistic_type !== null && p.logistic_type !== undefined);
        const enFull = publicaciones.filter(p => p.esFull && p.stockFull > 0);
        const otrosConStock = publicaciones.filter(p => !p.esFull && p.stockML > 0);
        // Si ya se sincronizó Full, los KPIs principales reflejan EXACTAMENTE Bodega Full; si aún no, los activos con stock
        const base = fullSynced ? enFull : publicaciones.filter(p => p.stockML > 0);
        const sinStock = publicaciones.filter(p => p.stockML <= 0 && p.stockFull <= 0);
        const pausadasConStockContable = sinStock.filter(p => p.stockContable !== null && p.stockContable > 0);

        const pubConStock = base.length;
        const pubActivas = base.filter(p => p.estado === 'active').length;
        const pubPausadas = base.filter(p => p.estado === 'paused').length;

        const unidadesML = base.reduce((acc, p) => acc + p.unidadesReporte, 0);
        const unidadesNoDispFull = enFull.reduce((acc, p) => acc + p.fullNoDisponible, 0);
        const valorCostoML = base.reduce((acc, p) => acc + p.valorInventarioCosto, 0);
        const valorVentaML = base.reduce((acc, p) => acc + p.valorInventarioVenta, 0);
        const utilidadPotencialML = base.reduce(
            (acc, p) => acc + (p.utilidadPotencialTotal !== null ? p.utilidadPotencialTotal : 0),
            0
        );

        // Deduplicar por inventory_id (Full) o producto_id para evitar doble conteo en SKUs compartidos
        const seenProd = new Set();
        let unidadesUnicasFifo = 0;
        let valorCostoUnicoFifo = 0;
        for (const p of base) {
            const key = p.inventory_id ? `inv:${p.inventory_id}` : (p.productoVinculado ? `pid:${p.productoVinculado.id}` : null);
            if (!key || seenProd.has(key)) continue;
            seenProd.add(key);
            unidadesUnicasFifo += Number(p.unidadesReporte || 0);
            valorCostoUnicoFifo += Number(p.valorInventarioCosto || 0);
        }

        const conMargen = base.filter(p => p.margenPct !== null);
        const margenPromedioPct = conMargen.length > 0
            ? conMargen.reduce((acc, p) => acc + p.margenPct, 0) / conMargen.length
            : 0;

        // Riesgo de bodegaje: >= 60 días reales en Bodega Full
        const riesgoItems = base.filter(p => p.diasEnInventario !== null && p.diasEnInventario >= 60);
        const criticosItems = base.filter(p => p.diasEnInventario !== null && p.diasEnInventario >= 90);
        const riesgoBodegajeCount = riesgoItems.length;
        const riesgoBodegajeUnidades = riesgoItems.reduce((acc, p) => acc + p.unidadesReporte, 0);
        const riesgoBodegajeValor = riesgoItems.reduce((acc, p) => acc + p.valorInventarioCosto, 0);
        const criticosCount = criticosItems.length;

        const conAlertas = base.filter(p => p.alertas.some(a => a.tipo === 'danger' || a.tipo === 'warning')).length;
        const vinculadas = base.filter(p => Boolean(p.productoVinculado)).length;
        const vendidosHistoricos = base.reduce((acc, p) => acc + Number(p.vendidos || 0), 0);

        const ordenesValidas = (ordenes || []).filter(o => o.estado !== 'cancelled');
        const ordenesRecientesCount = ordenesValidas.length;
        const netoOrdenesRecientes = ordenesValidas.reduce((acc, o) => acc + Number(o.neto_recibido || 0), 0);

        return {
            fullSynced,
            total: publicaciones.length,
            pubFull: enFull.length,
            pubOtros: otrosConStock.length,
            pubConStock,
            pubActivas,
            pubPausadas,
            pubSinStock: sinStock.length,
            pausadasConStockContable: pausadasConStockContable.length,
            unidadesML,
            unidadesNoDispFull,
            unidadesUnicasFifo,
            valorCostoML,
            valorVentaML,
            valorCostoUnicoFifo,
            utilidadPotencialML,
            margenPromedioPct,
            riesgoBodegajeCount,
            riesgoBodegajeUnidades,
            riesgoBodegajeValor,
            criticosCount,
            conAlertas,
            vinculadas,
            vendidosHistoricos,
            ordenesRecientesCount,
            netoOrdenesRecientes
        };
    },

    calcularAnalitica(publicaciones = [], ordenes = []) {
        const fullSynced = publicaciones.some(p => p.logistic_type !== null && p.logistic_type !== undefined);
        const enInventario = fullSynced
            ? publicaciones.filter(p => p.esFull && p.stockFull > 0)
            : publicaciones.filter(p => p.stockML > 0);
        const totalValorCosto = enInventario.reduce((acc, p) => acc + p.valorInventarioCosto, 0) || 1;

        const buckets = [
            { key: '0_30', label: '0 – 30 días', desc: 'Rotación fresca', color: '#059669', bg: '#ecfdf5', count: 0, unidades: 0, valorCosto: 0, valorVenta: 0 },
            { key: '31_60', label: '31 – 60 días', desc: 'Seguimiento normal', color: '#2563eb', bg: '#eff6ff', count: 0, unidades: 0, valorCosto: 0, valorVenta: 0 },
            { key: '61_90', label: '61 – 90 días', desc: 'Atención: rotar pronto', color: '#d97706', bg: '#fffbeb', count: 0, unidades: 0, valorCosto: 0, valorVenta: 0 },
            { key: '90_plus', label: '+90 días', desc: 'Riesgo pago de bodegaje', color: '#dc2626', bg: '#fef2f2', count: 0, unidades: 0, valorCosto: 0, valorVenta: 0 }
        ];

        for (const p of enInventario) {
            if (p.diasEnInventario === null) continue;
            const d = p.diasEnInventario;
            const idx = d >= 90 ? 3 : d >= 60 ? 2 : d >= 30 ? 1 : 0;
            buckets[idx].count += 1;
            buckets[idx].unidades += p.unidadesReporte;
            buckets[idx].valorCosto += p.valorInventarioCosto;
            buckets[idx].valorVenta += p.valorInventarioVenta;
        }
        buckets.forEach(b => {
            b.pct = Math.round((b.valorCosto / totalValorCosto) * 100);
        });

        const topCapital = [...enInventario]
            .sort((a, b) => b.valorInventarioCosto - a.valorInventarioCosto)
            .slice(0, 10);

        const topAntiguosSinVenta = [...enInventario]
            .filter(p => p.ventasRecientesUds === 0 && p.diasEnInventario !== null)
            .sort((a, b) => (b.diasEnInventario - a.diasEnInventario) || (b.valorInventarioCosto - a.valorInventarioCosto))
            .slice(0, 10);

        const skusCompartidos = [];
        const seenSku = new Set();
        for (const p of enInventario) {
            if (!p.esSkuCompartido || !p.productoVinculado) continue;
            const pid = Number(p.productoVinculado.id);
            if (seenSku.has(pid)) continue;
            seenSku.add(pid);
            skusCompartidos.push({
                sku: p.productoVinculado.sku || p.seller_sku || 'S/SKU',
                nombre: p.productoVinculado.nombre,
                publicaciones: p.publicacionesCompartidas,
                stockContable: p.stockContable || 0,
                valorUnico: p.valorContableUnico || 0
            });
        }

        const ordenesValidas = (ordenes || []).filter(o => o.estado !== 'cancelled');
        const totalBrutoOrd = ordenesValidas.reduce((acc, o) => acc + Number(o.total_bruto || 0), 0);
        const totalComisionOrd = ordenesValidas.reduce((acc, o) => acc + Number(o.comision_ml || 0), 0);
        const totalNetoOrd = ordenesValidas.reduce((acc, o) => acc + Number(o.neto_recibido || 0), 0);
        const pubById = new Map(publicaciones.map(p => [String(p.ml_item_id), p]));
        const totalCostoOrd = ordenesValidas.reduce((acc, o) => {
            const items = Array.isArray(o.items_json) ? o.items_json : [];
            return acc + items.reduce((sum, it) => {
                const pub = pubById.get(String(it.ml_item_id || ''));
                return sum + Number(pub?.costoReal || 0) * Number(it.cantidad || 0);
            }, 0);
        }, 0);
        const totalUtilidadOrd = totalCostoOrd > 0 ? totalNetoOrd - totalCostoOrd : null;

        return {
            buckets,
            topCapital,
            topAntiguosSinVenta,
            skusCompartidos,
            resumenOrdenes: {
                cantidad: ordenesValidas.length,
                totalBruto: totalBrutoOrd,
                totalComision: totalComisionOrd,
                totalNeto: totalNetoOrd,
                totalCosto: totalCostoOrd,
                totalUtilidad: totalUtilidadOrd
            }
        };
    },

    filtrar(publicaciones = [], tab = 'full', query = '', filtroEstado = 'todas', sortBy = 'antiguedad_desc') {
        const q = String(query || '').trim().toLowerCase();

        const filtered = publicaciones.filter(p => {
            if (tab === 'full' && !(p.esFull && p.stockFull > 0)) return false;
            if (tab === 'bodegaje' && !(p.esFull && p.stockFull > 0 && p.diasEnInventario !== null && p.diasEnInventario >= 60)) return false;
            if (tab === 'otros' && !(!p.esFull && p.stockML > 0)) return false;
            if (tab === 'alertas' && !(p.unidadesReporte > 0 && p.alertas.filter(a => a.tipo !== 'secondary').length > 0)) return false;
            if (tab === 'sin_stock' && (p.stockML > 0 || p.stockFull > 0)) return false;

            if (filtroEstado !== 'todas' && p.estado !== filtroEstado) return false;
            if (!q) return true;
            return (
                String(p.ml_item_id || '').toLowerCase().includes(q) ||
                String(p.titulo || '').toLowerCase().includes(q) ||
                String(p.seller_sku || '').toLowerCase().includes(q) ||
                String(p.inventory_id || '').toLowerCase().includes(q) ||
                String(p.productoVinculado?.nombre || '').toLowerCase().includes(q)
            );
        });

        return filtered.sort((a, b) => {
            switch (sortBy) {
                case 'valor_desc':
                    return (b.valorInventarioCosto - a.valorInventarioCosto) || (b.unidadesReporte - a.unidadesReporte);
                case 'stock_desc':
                    return (b.unidadesReporte - a.unidadesReporte) || (b.valorInventarioCosto - a.valorInventarioCosto);
                case 'utilidad_desc':
                    return (Number(b.utilidadEst ?? -Infinity) - Number(a.utilidadEst ?? -Infinity));
                case 'vendidos_desc':
                    return (Number(b.vendidos || 0) - Number(a.vendidos || 0)) || (b.unidadesReporte - a.unidadesReporte);
                case 'antiguedad_desc':
                default:
                    return (Number(b.diasEnInventario ?? -1) - Number(a.diasEnInventario ?? -1)) || (b.valorInventarioCosto - a.valorInventarioCosto);
            }
        });
    },

    exportarCSV(rows = [], tab = 'inventario') {
        if (!rows || rows.length === 0) {
            alert('No hay publicaciones para exportar con el filtro actual.');
            return;
        }
        const safe = (v) => {
            let s = String(v ?? '').replace(/\r?\n/g, ' ');
            if (/^[=+\-@\t\r]/.test(s.trim())) s = `'${s.trim()}`;
            return `"${s.replace(/"/g, '""')}"`;
        };
        const headers = [
            'MCO ID',
            'Inventory ID',
            'Logística',
            'Título',
            'SKU ML',
            'Producto Contable',
            'Estado',
            'Unidades Full',
            'No Disp. Full',
            'Stock ML Total',
            'Stock Contable FIFO',
            'Costo FIFO Unit.',
            'Valor Inv. Costo',
            'Precio ML',
            'Valor Inv. Venta',
            'Utilidad Unit. Est.',
            'Margen %',
            'Fecha Ingreso Full',
            'Días en Full',
            'Nivel Bodegaje',
            'Vendidos Hist.',
            'Ventas Recientes',
            'Envío Gratis',
            'Alertas'
        ];
        const lines = [headers.map(safe).join(';')];
        for (const p of rows) {
            lines.push([
                p.ml_item_id,
                p.inventory_id || '',
                p.esFull ? 'FULL' : (p.logistic_type || 'Otro'),
                p.titulo,
                p.seller_sku || '',
                p.productoVinculado?.nombre || 'Sin vincular',
                p.estado === 'active' ? 'Activa' : 'Pausada',
                p.esFull ? p.stockFull : 0,
                p.esFull ? p.fullNoDisponible : 0,
                p.stockML,
                p.stockContable ?? '',
                Math.round(p.costoReal || 0),
                Math.round(p.valorInventarioCosto || 0),
                Math.round(p.precio || 0),
                Math.round(p.valorInventarioVenta || 0),
                p.utilidadEst !== null ? Math.round(p.utilidadEst) : '',
                p.margenPct !== null ? p.margenPct.toFixed(1) : '',
                p.fullFechaIngreso ? formatFechaCorta(p.fullFechaIngreso) : '',
                p.diasEnInventario ?? '',
                p.nivelBodegaje?.label || '',
                p.vendidos || 0,
                p.ventasRecientesUds || 0,
                p.envio_gratis ? 'Sí' : 'No',
                (p.alertas || []).map(a => a.texto).join(' | ')
            ].map(safe).join(';'));
        }
        const csv = '\uFEFF' + lines.join('\r\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const fecha = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = `MercadoLibre_${tab}_${fecha}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    },

    async sincronizarPublicaciones() {
        const { data, error } = await supabase.functions.invoke(EDGE_FN, {
            body: { action: 'sync_items' }
        });
        if (error) throw new Error(error.message);
        if (data?.error) throw new Error(data.error);
        return data;
    },

    async sincronizarOrdenes() {
        const { data, error } = await supabase.functions.invoke(EDGE_FN, {
            body: { action: 'sync_orders' }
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
