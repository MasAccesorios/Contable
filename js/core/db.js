// js/core/db.js
// Capa de abstracción de base de datos para MAS Accesorios (Adaptador Supabase)

import { supabase } from './supabase.js';

let _sessionCache = {};

// Utilidad global de zona horaria para prevenir saltos de día por el UTC en Colombia
export const getLocalDate = (d = new Date()) => {
    const pad = n => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export function mapPagoATransaccion(item) {
    return {
        ...item,
        tipo: item.tipo === 'in' ? 'ingreso' : 'egreso',
        monto: Number(item.monto),
        referenciaId: item.factura_id ? String(item.factura_id) : null,
        cuentaId: item.cuenta_id ? String(item.cuenta_id) : null
    };
}

const DB = {
    // Helper interno para mapear nombres de columnas de Supabase a las propiedades esperadas por la UI
    _mapToFrontend(storeName, item) {
        if (!item) return null;
        const adapted = { ...item, id: String(item.id) };

        // Mapeos generales de llaves foráneas a camelCase (UI compatibility)
        if (adapted.contacto_id) adapted.clienteId = String(adapted.contacto_id);
        if (adapted.cuenta_id) adapted.cuentaId = String(adapted.cuenta_id);

        // contactos: identificacion (Postgres) → nit (UI)
        if (storeName === 'contactos') {
            if (adapted.identificacion !== undefined) {
                adapted.nit = adapted.identificacion;
                delete adapted.identificacion;
            }
            if (adapted.cupo_credito !== undefined) {
                adapted.cupoCredito = Number(adapted.cupo_credito);
                delete adapted.cupo_credito;
            }
            if (adapted.plazos_pago !== undefined) {
                adapted.plazosPago = Number(adapted.plazos_pago);
                delete adapted.plazos_pago;
            }
        }

        // cuentas_bancarias: numero_cuenta (Postgres) → numero (UI)
        if (storeName === 'cuentas_bancarias') {
            if (adapted.numero_cuenta !== undefined) {
                adapted.numero = adapted.numero_cuenta;
                delete adapted.numero_cuenta;
            }
        }

        if (storeName === 'lotes_fifo') {
            if (adapted.producto_id) adapted.productoId = String(adapted.producto_id);
            if (adapted.fecha_ingreso) adapted.fechaIngreso = adapted.fecha_ingreso;
            if (adapted.cantidad_inicial !== undefined) adapted.cantidadInicial = Number(adapted.cantidad_inicial);
            if (adapted.cantidad_actual !== undefined) adapted.cantidadActual = Number(adapted.cantidad_actual);
            if (adapted.costo_unitario !== undefined) adapted.costoUnitario = Number(adapted.costo_unitario);
            
            delete adapted.producto_id;
            delete adapted.fecha_ingreso;
            delete adapted.cantidad_inicial;
            delete adapted.cantidad_actual;
            delete adapted.costo_unitario;
        }

        if (storeName === 'productos') {
            if (adapted.precio_venta !== undefined) { adapted.precioVenta = Number(adapted.precio_venta); delete adapted.precio_venta; }
            if (adapted.costo_base !== undefined) { adapted.costoBase = Number(adapted.costo_base); delete adapted.costo_base; }
            if (adapted.stock_minimo !== undefined) { adapted.stockMinimo = Number(adapted.stock_minimo); delete adapted.stock_minimo; }
            
            // Inyectar alias múltiples para que el frontend lea el stock sin importar qué nombre busque
            if (adapted.stock !== undefined) { 
                const val = Number(adapted.stock);
                adapted.stock = val;
                adapted.cantidad = val;
                adapted.stockActual = val;
                adapted.existencias = val;
            }
        }

        // Facturas y Cotizaciones: Extraemos los detalles (JOIN) a un array 'detalles'
        if (storeName === 'facturas' || storeName === 'cotizaciones') {
            // Mapear observaciones → notas para compatibilidad con el template HTML
            adapted.notas = adapted.observaciones || '';
            // terminosCondiciones no existe en Postgres — garantizar string vacío en vez de undefined
            adapted.terminosCondiciones = adapted.terminosCondiciones || '';

            adapted.detalles = (item.items || []).map(detail => ({
                id: String(detail.id),
                productoId: String(detail.producto_id),
                cantidad: detail.cantidad,
                precio: detail.precio_unitario,
                descuento: detail.descuento_porcentaje,
                subtotal: detail.subtotal,
                impuesto: 0, // Si a futuro hay impuestos a nivel de línea
                descripcion_personalizada: detail.descripcion_personalizada || ''
            }));
            delete adapted.items; // Borramos la respuesta cruda de Postgres
        }
        
        return adapted;
    },

    // Helper interno para mapear propiedades de la UI a las columnas reales de Postgres
    _mapToSupabase(storeName, data) {
        const payload = { ...data };
        delete payload.id; // Nunca forzar ID en inserts/updates

        // ── 1. Mapeos universales (aplican a cualquier storeName) ──────────
        
        // clienteId → contacto_id
        if (payload.clienteId !== undefined) {
            if (payload.clienteId !== '') {
                const parsedId = parseInt(payload.clienteId, 10);
                if (!isNaN(parsedId)) payload.contacto_id = parsedId;
            }
            delete payload.clienteId;
        }

        // cuentaId → cuenta_id
        if (payload.cuentaId !== undefined) {
            if (payload.cuentaId !== '') {
                const parsedCuenta = parseInt(payload.cuentaId, 10);
                if (!isNaN(parsedCuenta)) payload.cuenta_id = parsedCuenta;
            }
            delete payload.cuentaId;
        }

        // Fechas vacías → null (Postgres DATE rechaza strings vacíos)
        if (payload.vencimiento === '') payload.vencimiento = null;
        if (payload.fecha === '') payload.fecha = null;

        // notas → observaciones (el esquema Postgres usa 'observaciones')
        if (payload.notas !== undefined) {
            payload.observaciones = payload.notas;
            delete payload.notas;
        }

        // ── 2. Mapeos específicos por storeName ────────────────────────────

        // contactos: nit (UI) → identificacion (Postgres)
        //            cupoCredito → cupo_credito, plazosPago → plazos_pago
        if (storeName === 'contactos') {
            if (payload.nit !== undefined) {
                payload.identificacion = payload.nit;
                delete payload.nit;
            }
            if (payload.cupoCredito !== undefined) {
                payload.cupo_credito = payload.cupoCredito;
                delete payload.cupoCredito;
            }
            if (payload.plazosPago !== undefined) {
                payload.plazos_pago = payload.plazosPago;
                delete payload.plazosPago;
            }
            // Eliminar campos que no existen en el esquema (residuos o calculados)
            const CONTACTO_BASURA = ['created_at'];
            CONTACTO_BASURA.forEach(c => delete payload[c]);
        }

        // cuentas_bancarias: numero (UI) → numero_cuenta (Postgres)
        if (storeName === 'cuentas_bancarias') {
            if (payload.numero !== undefined) {
                payload.numero_cuenta = payload.numero;
                delete payload.numero;
            }
        }

        // transacciones / pagos → pagos_ingresos
        if (storeName === 'transacciones' || storeName === 'pagos') {
            if (payload.referenciaId) {
                payload.factura_id = parseInt(payload.referenciaId, 10);
                delete payload.referenciaId;
            }
            if (payload.tipo === 'ingreso') payload.tipo = 'in';
            else if (payload.tipo === 'egreso') payload.tipo = 'out';
            
            // Permitimos que 'observaciones' pase, ya que la tabla sí lo soporta
            // y permitimos 'categoria' (nueva columna).
        }

        // lotes_fifo → traducir camelCase a snake_case
        if (storeName === 'lotes_fifo') {
            if (payload.productoId) {
                payload.producto_id = parseInt(payload.productoId, 10);
                delete payload.productoId;
            }
            if (payload.fechaIngreso !== undefined) { payload.fecha_ingreso = payload.fechaIngreso; delete payload.fechaIngreso; }
            if (payload.cantidadInicial !== undefined) { payload.cantidad_inicial = payload.cantidadInicial; delete payload.cantidadInicial; }
            if (payload.cantidadActual !== undefined) { payload.cantidad_actual = payload.cantidadActual; delete payload.cantidadActual; }
            if (payload.costoUnitario !== undefined) { payload.costo_unitario = payload.costoUnitario; delete payload.costoUnitario; }
        }

        // productos → traducir camelCase a snake_case
        if (storeName === 'productos') {
            if (payload.precioVenta !== undefined) { payload.precio_venta = payload.precioVenta; delete payload.precioVenta; }
            if (payload.costoBase !== undefined) { payload.costo_base = payload.costoBase; delete payload.costoBase; }
            if (payload.stockMinimo !== undefined) { payload.stock_minimo = payload.stockMinimo; delete payload.stockMinimo; }
            const PRODUCTO_BASURA = ['created_at'];
            PRODUCTO_BASURA.forEach(c => delete payload[c]);
        }

        // facturas / cotizaciones → estado por defecto + limpieza de campos basura
        if (storeName === 'facturas' || storeName === 'cotizaciones') {
            if (!payload.estado) {
                payload.estado = storeName === 'facturas' ? 'por_pagar' : 'draft';
            }
            // Eliminar campos que no existen en el esquema Postgres
            // (calculados en JS, residuos de Firebase, o de otras capas)
            const CAMPOS_BASURA = [
                'detalles', 'terminosCondiciones', 'convertidoAFactura',
                'utilidad', 'saldoPendiente',
                'contacto_id_text', 'created_at'
            ];
            CAMPOS_BASURA.forEach(campo => delete payload[campo]);
        }

        return payload;
    },


    /**
     * Invalida el caché local en memoria para un store específico y sus alias relacionados.
     */
    _invalidateStoreCache(storeName) {
        if (!storeName) return;
        delete _sessionCache[storeName];
        const table = (storeName === 'pagos' || storeName === 'transacciones') ? 'pagos_ingresos' : storeName;
        delete _sessionCache[table];

        // Manejar los alias de transacciones y pagos
        if (storeName === 'transacciones' || storeName === 'pagos' || storeName === 'pagos_ingresos') {
            delete _sessionCache['transacciones'];
            delete _sessionCache['pagos'];
            delete _sessionCache['pagos_ingresos'];
            delete _sessionCache['_transacciones_mapped'];
        }
    },

    /**
     * Obtiene todos los registros de una tabla. Utiliza cache en memoria.
     */
    async getAll(storeName) {
        // Mapeo virtual: 'transacciones' y 'pagos' usan la misma tabla 'pagos_ingresos'
        const table = (storeName === 'pagos' || storeName === 'transacciones') ? 'pagos_ingresos' : storeName;
        // Caché unificada: todos los alias ('transacciones', 'pagos', 'pagos_ingresos') apuntan
        // a la misma entrada para evitar descargas duplicadas de 22.000 filas
        const cacheKey = table;

        try {
            if (_sessionCache[cacheKey]) {
                // Adaptador al vuelo si el caller pide el formato 'transacciones'
                if (storeName === 'transacciones') {
                    if (!_sessionCache['_transacciones_mapped']) {
                        _sessionCache['_transacciones_mapped'] = _sessionCache[cacheKey].map(mapPagoATransaccion);
                    }
                    return _sessionCache['_transacciones_mapped'];
                }
                return _sessionCache[cacheKey];
            }

            let allData = [];
            const step = 1000;
            
            // Función auxiliar para construir el query base
            const createQuery = (withCount = false) => {
                let cols = '*';
                
                // Etapa 1 - Optimización de listados (eliminar columnas pesadas o uniones en getAll)
                if (table === 'facturas') {
                    cols = 'id, numero, fecha, vencimiento, contacto_id, total, total_costo, tipo, estado, observaciones, saldo_original, created_at';
                } else if (table === 'cotizaciones') {
                    cols = 'id, numero, fecha, vencimiento, contacto_id, total, estado, observaciones, created_at';
                }

                let q = supabase.from(table).select(cols, withCount ? { count: 'exact' } : undefined);
                if (table === 'lotes_fifo' || table === 'pagos_ingresos' || table === 'facturas' || table === 'cotizaciones' || table === 'conciliaciones') {
                    q = q.order('id', { ascending: false });
                }
                return q;
            };

            // 1. Petición inicial con count para saber el techo
            const { data: firstPage, error, count } = await createQuery(true).range(0, step - 1);
            if (error) throw error;
            allData = allData.concat(firstPage);

            // 2. Si hay más páginas, calcular cuántas faltan y pedirlas en paralelo
            if (count > step) {
                const totalPages = Math.ceil(count / step);
                const promises = [];
                
                // Empezamos desde la página 1 (ya pedimos la 0)
                for (let i = 1; i < totalPages; i++) {
                    const from = i * step;
                    const to = from + step - 1;
                    promises.push(
                        createQuery(false).range(from, to).then(res => {
                            if (res.error) throw res.error;
                            return res.data;
                        })
                    );
                }
                
                // 3. Disparar en paralelo (HTTP/2 multiplexing)
                const remainingPagesData = await Promise.all(promises);
                
                // 4. Unir los resultados asegurando el mismo orden secuencial
                for (const pageData of remainingPagesData) {
                    allData = allData.concat(pageData);
                }
            }

            let adaptedData = allData.map(item => this._mapToFrontend(table, item));
            
            if (storeName === 'productos') {
                try {
                    const { data: lotes } = await supabase.from('lotes_fifo').select('producto_id, cantidad_actual');
                    if (lotes) {
                        const lotesMap = {};
                        lotes.forEach(l => {
                            lotesMap[l.producto_id] = (lotesMap[l.producto_id] || 0) + (parseFloat(l.cantidad_actual) || 0);
                        });
                        adaptedData.forEach(p => {
                            p.stockActual = lotesMap[p.id] || 0;
                        });
                    }
                } catch(e) {
                    console.error("Error loading inventory for products", e);
                }
            }

            // Guardar en caché usando la tabla real como clave unificada
            _sessionCache[cacheKey] = adaptedData;

            // Adaptador al vuelo si el caller pide el formato 'transacciones'
            if (storeName === 'transacciones') {
                if (!_sessionCache['_transacciones_mapped']) {
                    _sessionCache['_transacciones_mapped'] = adaptedData.map(mapPagoATransaccion);
                }
                return _sessionCache['_transacciones_mapped'];
            }

            return adaptedData;
        } catch (error) {
            console.error(`[DB Error] getAll en '${storeName}':`, error);
            throw error;
        }
    },

    /**
     * Fuerza una lectura directa desde la BD y actualiza la caché
     */
    async refreshCache(storeName) {
        this._invalidateStoreCache(storeName);
        return await this.getAll(storeName);
    },

    /**
     * Obtiene una página de registros directamente desde Supabase (Paginación Real)
     * Delegando filtros y ordenamientos al servidor.
     */
    async getPage(storeName, page = 1, limit = 50, sortColumn = 'numero', sortDirection = 'desc', searchQuery = '', filterCriteria = 'todos') {
        const table = storeName === 'pagos' ? 'pagos_ingresos' : storeName;
        try {
            if (table === 'productos') {
                const { data: rpcData, error: rpcError } = await supabase.rpc('get_productos_page', {
                    p_page: page,
                    p_limit: limit,
                    p_sort_column: sortColumn,
                    p_sort_direction: sortDirection,
                    p_search_query: searchQuery || '',
                    p_filter_criteria: filterCriteria || 'todos'
                });
                if (rpcError) throw rpcError;
                return {
                    data: (rpcData?.[0]?.data || []).map(item => this._mapToFrontend(storeName, item)),
                    count: parseInt(rpcData?.[0]?.total_count) || 0
                };
            }

            let cols = '*';
            if (table === 'facturas') {
                cols = 'id, numero, fecha, vencimiento, contacto_id, total, total_costo, tipo, estado, observaciones, saldo_original, created_at';
            } else if (table === 'cotizaciones') {
                cols = 'id, numero, fecha, vencimiento, contacto_id, total, estado, observaciones, created_at';
            }

            let query = supabase.from(table).select(cols, { count: 'exact' });

            // 1. Filtros (Search)
            if (searchQuery) {
                const sq = `%${searchQuery}%`;
                
                if (filterCriteria === 'numero') {
                    const num = parseInt(searchQuery.replace(/\D/g, ''), 10);
                    if (!isNaN(num)) query = query.eq('numero', num);
                } else if (filterCriteria === 'fecha') {
                    // Supabase no soporta ilike en campos DATE. Parseamos el input:
                    if (/^\d{4}-\d{2}-\d{2}$/.test(searchQuery)) {
                        query = query.eq('fecha', searchQuery);
                    } else if (/^\d{4}-\d{2}$/.test(searchQuery)) {
                        query = query.gte('fecha', `${searchQuery}-01`).lte('fecha', `${searchQuery}-31`);
                    } else if (/^\d{4}$/.test(searchQuery)) {
                        query = query.gte('fecha', `${searchQuery}-01-01`).lte('fecha', `${searchQuery}-12-31`);
                    } else {
                        query = query.eq('id', -1); // Falla segura si no es un formato de fecha válido
                    }
                } else if (filterCriteria === 'estado') {
                    query = query.ilike('estado', sq);
                } else if (filterCriteria === 'cliente' || filterCriteria === 'todos') {
                    // Para buscar por cliente, primero obtenemos los IDs que hacen match
                    const { data: contactsData } = await supabase.from('contactos').select('id').ilike('nombre', sq);
                    const matchingContactIds = contactsData && contactsData.length > 0 ? contactsData.map(c => c.id) : [];

                    if (filterCriteria === 'todos') {
                        let orConditions = [];
                        orConditions.push(`estado.ilike.${sq}`);
                        
                        // Validar si el texto es una fecha exacta para poder incluirla en el OR
                        if (/^\d{4}-\d{2}-\d{2}$/.test(searchQuery)) {
                            orConditions.push(`fecha.eq.${searchQuery}`);
                        }
                        
                        const num = parseInt(searchQuery.replace(/\D/g, ''), 10);
                        if (!isNaN(num)) orConditions.push(`numero.eq.${num}`);
                        
                        if (matchingContactIds.length > 0) {
                            orConditions.push(`contacto_id.in.(${matchingContactIds.join(',')})`);
                        }
                        
                        query = query.or(orConditions.join(','));
                    } else {
                        // Solo por cliente
                        if (matchingContactIds.length > 0) {
                            query = query.in('contacto_id', matchingContactIds);
                        } else {
                            query = query.in('contacto_id', [-1]); // Fuerza resultado vacío
                        }
                    }
                }
            }

            // 2. Ordenamiento
            const dbSortCol = sortColumn === 'cliente' ? 'contacto_id' : sortColumn;
            query = query.order(dbSortCol, { ascending: sortDirection === 'asc' });
            // Siempre añadir un orden secundario por ID para desempate seguro
            query = query.order('id', { ascending: sortDirection === 'asc' });

            // 3. Paginación
            const from = (page - 1) * limit;
            const to = from + limit - 1;
            query = query.range(from, to);

            const { data, count, error } = await query;
            if (error) throw error;

            return {
                data: data.map(item => this._mapToFrontend(storeName, item)),
                count
            };
        } catch (error) {
            console.error(`[DB Error] getPage en '${storeName}':`, error);
            throw error;
        }
    },

    /**
     * Obtiene un registro por su ID único.
     */
    async get(storeName, id) {
        if (id === undefined || id === null || id === '') return null;
        const parsedId = parseInt(id, 10);
        if (isNaN(parsedId) || parsedId <= 0) return null;

        const table = storeName === 'pagos' ? 'pagos_ingresos' : storeName;
        try {
            let query = supabase.from(table).select('*');
            
            if (table === 'facturas') query = supabase.from(table).select('*, items:factura_detalles(*)');
            if (table === 'cotizaciones') query = supabase.from(table).select('*, items:cotizacion_detalles(*)');
            
            const { data, error } = await query.eq('id', parsedId).single();
            
            if (error) {
                if (error.code === 'PGRST116') return null; // Not found
                throw error;
            }
            
            return this._mapToFrontend(storeName, data);
        } catch (error) {
            console.error(`[DB Error] get en '${storeName}':`, error);
            throw error;
        }
    },

    /**
     * Obtiene productos por IDs enriquecidos con su stock real agregado desde lotes_fifo.
     * Previene que los formularios muestren Disp: 0 cuando la tabla productos no almacena stock.
     */
    async getProductosConStockByIds(ids) {
        const cleanIds = [...new Set(
            (ids || [])
                .map(id => parseInt(id, 10))
                .filter(id => !isNaN(id) && id > 0)
        )];
        if (cleanIds.length === 0) return [];

        try {
            const [prodsRes, lotesRes] = await Promise.all([
                supabase.from('productos').select('*').in('id', cleanIds),
                supabase.from('lotes_fifo').select('producto_id, cantidad_actual').in('producto_id', cleanIds)
            ]);

            if (prodsRes.error) {
                console.error('[DB Error] getProductosConStockByIds productos:', prodsRes.error);
                return [];
            }

            const lotesMap = {};
            if (!lotesRes.error && Array.isArray(lotesRes.data)) {
                lotesRes.data.forEach(l => {
                    const pid = String(l.producto_id);
                    lotesMap[pid] = (lotesMap[pid] || 0) + (parseFloat(l.cantidad_actual) || 0);
                });
            }

            return (prodsRes.data || []).map(p => this._mapToFrontend('productos', {
                ...p,
                stock: lotesMap[String(p.id)] || 0
            }));
        } catch (error) {
            console.error('[DB Error] getProductosConStockByIds:', error);
            return [];
        }
    },

    /**
     * Elimina un registro por ID. Resuelve eliminaciones en cascada.
     */
    async delete(storeName, id) {
        const table = storeName === 'pagos' ? 'pagos_ingresos' : storeName;
        try {
            // El esquema en Postgres usa ON DELETE CASCADE para factura_detalles y cotizacion_detalles,
            // por lo que al borrar el padre, los hijos se borran automáticamente en BD.
            const { error } = await supabase.from(table).delete().eq('id', parseInt(id, 10));
            if (error) throw error;
            
            this._invalidateStoreCache(storeName);
            return true;
        } catch (error) {
            console.error(`[DB Error] delete en '${storeName}':`, error);
            throw error;
        }
    },

    /**
     * Guarda o actualiza un registro.
     */
    async save(storeName, data, forceInsert = false) {
        const table = (storeName === 'pagos' || storeName === 'transacciones') ? 'pagos_ingresos' : storeName;
        // Invalidar caché de todos los alias para evitar datos stale
        this._invalidateStoreCache(storeName);

        try {
            const payload = this._mapToSupabase(storeName, data);
            
            // Determinar si es Update real. En Firebase los IDs nacían en JS (ej. 'cot_1234'). 
            // En Postgres son números puros. Si no es un número válido, es un Insert.
            const isUpdateReal = data.id && !isNaN(Number(data.id)) && !forceInsert;
            
            // Si es update, Postgres necesita el id dentro del payload
            if (isUpdateReal) {
                payload.id = parseInt(data.id, 10);
            }

            // Si es un guardado de cabecera con detalles, delegamos a Postgres para garantizar Atomicidad
            if (table === 'facturas' || table === 'cotizaciones') {
                const detalles = (data.detalles || []).map(d => ({
                    producto_id: parseInt(d.productoId, 10),
                    cantidad: parseFloat(d.cantidad) || 0,
                    precio_unitario: parseFloat(d.precio) || 0,
                    descuento_porcentaje: parseFloat(d.descuento) || 0,
                    subtotal: parseFloat(d.subtotal) || 0,
                    descripcion_personalizada: d.descripcion_personalizada || d.descripcionPersonalizada || ''
                }));

                const { data: result, error } = await supabase.rpc('save_document_with_details', {
                    p_table: table,
                    p_header: payload,
                    p_details: detalles,
                    p_is_update: isUpdateReal
                });
                
                if (error) throw error;
                if (!result) throw new Error("La base de datos no devolvió el documento guardado (Null Result). Revisa que p_is_update haya sido enviado correctamente.");
                
                return this._mapToFrontend(storeName, result);
            } else {
                // Entidades simples (Contactos, Productos, Pagos)
                if (isUpdateReal) {
                    const { data: updated, error } = await supabase
                        .from(table).update(payload).eq('id', payload.id).select().single();
                    if (error) throw error;
                    return this._mapToFrontend(storeName, updated);
                } else {
                    const { data: inserted, error } = await supabase
                        .from(table).insert([payload]).select().single();
                    if (error) throw error;
                    return this._mapToFrontend(storeName, inserted);
                }
            }
        } catch (error) {
            console.error(`[DB Error] save en '${storeName}':`, error);
            if (error && typeof error === 'object') {
                console.error("Detalles del Error Supabase/PostgREST:", {
                    message: error.message || 'N/A',
                    code: error.code || 'N/A',
                    details: error.details || 'N/A',
                    hint: error.hint || 'N/A'
                });
            }
            throw error;
        }
    },

    /**
     * Reemplaza el complejo sistema de Firestore de asignación de IDs y números.
     * En Supabase, esto simplemente invoca el RPC que se encarga de todo de forma atómica.
     */
    async saveWithNextNumero(storeName, data) {
        return await this.save(storeName, data, true); // forceInsert = true
    },

    /**
     * Invalida el caché local en memoria para un store específico, forzando 
     * a que la próxima lectura (getAll) pida los datos de nuevo a la base de datos.
     */
    invalidateCache(storeName) {
        this._invalidateStoreCache(storeName);
    }
};

export default DB;
