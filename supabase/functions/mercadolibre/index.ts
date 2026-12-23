// Supabase Edge Function: mercadolibre
// Proxy seguro entre MAS Accesorios (GitHub Pages) y la API oficial de Mercado Libre.
// Secretos requeridos en Supabase (Settings -> Edge Functions -> Secrets):
//   ML_APP_ID, ML_CLIENT_SECRET, ML_REDIRECT_URI
//   (SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY vienen automáticos)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ML_API = 'https://api.mercadolibre.com';
const REFRESH_BUFFER_SEC = 120;
const ITEM_ID_RE = /^MCO\d+$/;

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
}

function getEnv(name: string): string {
    const val = Deno.env.get(name)?.trim() || '';
    if (!val) throw new Error(`Falta variable de entorno segura: ${name}`);
    return val;
}

async function getValidAccessToken(admin: ReturnType<typeof createClient>): Promise<{ token: string; userId: number }> {
    const { data: cfg, error } = await admin
        .from('ml_config')
        .select('*')
        .eq('id', 1)
        .single();

    if (error || !cfg || !cfg.access_token || !cfg.user_id) {
        throw new Error('ml_config no inicializada. Carga los tokens iniciales primero.');
    }

    const now = Math.floor(Date.now() / 1000);
    if (cfg.expires_at && Number(cfg.expires_at) - REFRESH_BUFFER_SEC > now) {
        return { token: cfg.access_token, userId: Number(cfg.user_id) };
    }

    if (!cfg.refresh_token) {
        throw new Error('Token expirado y no hay refresh_token disponible en ml_config.');
    }

    const form = new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: getEnv('ML_APP_ID'),
        client_secret: getEnv('ML_CLIENT_SECRET'),
        refresh_token: cfg.refresh_token,
    });

    const resp = await fetch(`${ML_API}/oauth/token`, {
        method: 'POST',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
    });

    if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`Error renovando token ML (${resp.status}): ${errText}`);
    }

    const refreshed = await resp.json();
    const newExpiresAt = now + Number(refreshed.expires_in || 21600);

    await admin
        .from('ml_config')
        .update({
            access_token: refreshed.access_token,
            refresh_token: refreshed.refresh_token || cfg.refresh_token,
            scope: refreshed.scope || cfg.scope,
            expires_at: newExpiresAt,
            updated_at: new Date().toISOString(),
        })
        .eq('id', 1);

    return { token: refreshed.access_token, userId: Number(refreshed.user_id || cfg.user_id) };
}

async function mlFetch(token: string, path: string, init: RequestInit = {}): Promise<any> {
    const resp = await fetch(`${ML_API}${path}`, {
        ...init,
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            ...(init.headers || {}),
        },
    });
    if (!resp.ok) {
        const text = await resp.text();
        throw new Error(`Error API ML ${resp.status}: ${text}`);
    }
    return resp.json();
}

function getAttr(item: any, attrId: string): string | null {
    for (const a of item.attributes || []) {
        if (a?.id === attrId) return a.value_name || null;
    }
    return null;
}

Deno.serve(async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
    if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

    try {
        const authHeader = req.headers.get('Authorization') || '';
        if (!authHeader.startsWith('Bearer ')) {
            return json({ error: 'Autenticación requerida' }, 401);
        }

        const supabaseUrl = getEnv('SUPABASE_URL');
        const anonKey = getEnv('SUPABASE_ANON_KEY');
        const serviceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');

        // Validar JWT del usuario de Contable
        const userClient = createClient(supabaseUrl, anonKey, {
            global: { headers: { Authorization: authHeader } },
        });
        const { data: userData, error: userErr } = await userClient.auth.getUser();
        if (userErr || !userData?.user) {
            return json({ error: 'Sesión inválida o expirada' }, 401);
        }

        const admin = createClient(supabaseUrl, serviceKey);
        const body = await req.json().catch(() => ({}));
        const action = String(body?.action || 'status');

        if (action === 'status') {
            const { data: cfg } = await admin
                .from('ml_config')
                .select('user_id, nickname, site_id, scope, expires_at, last_sync_at')
                .eq('id', 1)
                .maybeSingle();

            return json({
                connected: Boolean(cfg?.user_id),
                user_id: cfg?.user_id || null,
                nickname: cfg?.nickname || null,
                site_id: cfg?.site_id || 'MCO',
                has_orders_scope: Boolean(cfg?.scope?.includes('orders-shipments')),
                has_ads_scope: Boolean(cfg?.scope?.includes('mktp:ads')),
                has_questions_scope: Boolean(cfg?.scope?.includes('comunication')),
                last_sync_at: cfg?.last_sync_at || null,
            });
        }

        const { token, userId } = await getValidAccessToken(admin);

        if (action === 'sync_items') {
            const allIds: string[] = [];
            let offset = 0;
            const limit = 50;
            while (true) {
                const page = await mlFetch(token, `/users/${userId}/items/search?offset=${offset}&limit=${limit}`);
                const batch: string[] = page.results || [];
                if (batch.length === 0) break;
                allIds.push(...batch);
                const total = Number(page.paging?.total || allIds.length);
                offset += limit;
                if (offset >= total) break;
            }

            // Conservar vínculos manuales ya guardados en ml_publicaciones
            const { data: existingPubs } = await admin.from('ml_publicaciones').select('ml_item_id, producto_id');
            const existingProdMap = new Map<string, number>();
            for (const row of existingPubs || []) {
                if (row.ml_item_id && row.producto_id != null) {
                    existingProdMap.set(String(row.ml_item_id), Number(row.producto_id));
                }
            }

            // Mapa de SKU -> producto_id existente en Contable (paginado > 1000 filas)
            const prods: any[] = [];
            for (let from = 0; ; from += 1000) {
                const { data: batch, error: pErr } = await admin
                    .from('productos')
                    .select('id, sku')
                    .order('id', { ascending: true })
                    .range(from, from + 999);
                if (pErr) throw pErr;
                if (!batch || batch.length === 0) break;
                prods.push(...batch);
                if (batch.length < 1000) break;
            }
            const skuMap = new Map<string, number>();
            const skuNormMap = new Map<string, number>();
            const dupNorm = new Set<string>();
            const normSku = (s: string) => s.trim().toUpperCase().replace(/^MAS[-_ ]?/, '');
            for (const p of prods || []) {
                if (!p.sku) continue;
                const exact = String(p.sku).trim().toUpperCase();
                skuMap.set(exact, Number(p.id));
                const n = normSku(exact);
                if (!n) continue;
                if (skuNormMap.has(n)) {
                    dupNorm.add(n);
                } else {
                    skuNormMap.set(n, Number(p.id));
                }
            }
            for (const d of dupNorm) skuNormMap.delete(d);

            const attrs = [
                'id', 'user_product_id', 'inventory_id', 'title', 'price', 'available_quantity',
                'sold_quantity', 'status', 'sub_status', 'listing_type_id',
                'category_id', 'permalink', 'seller_custom_field', 'shipping',
                'pictures', 'video_id', 'attributes', 'date_created', 'last_updated',
            ].join(',');

            const rows: any[] = [];
            const nowIso = new Date().toISOString();

            // Helper seguro para consultar fecha de ingreso real a bodega Full (últimos 180 días en ventanas de 59 días)
            const formatYmd = (dt: Date) => dt.toISOString().slice(0, 10);
            const nowDate = new Date();
            const fullDateWindows: Array<{ from: string; to: string }> = [];
            for (let w = 0; w < 3; w++) {
                const toDt = new Date(nowDate.getTime() - w * 59 * 86400000);
                const fromDt = new Date(toDt.getTime() - 58 * 86400000);
                fullDateWindows.push({ from: formatYmd(fromDt), to: formatYmd(toDt) });
            }

            async function fetchFullInboundDate(invId: string): Promise<string | null> {
                let earliest: string | null = null;
                for (const win of fullDateWindows) {
                    try {
                        const qs = `seller_id=${userId}&inventory_id=${encodeURIComponent(invId)}&type=INBOUND_RECEPTION&date_from=${win.from}&date_to=${win.to}`;
                        const res = await mlFetch(token, `/stock/fulfillment/operations/search?${qs}`);
                        const ops: any[] = Array.isArray(res?.results) ? res.results : [];
                        for (const op of ops) {
                            const dt = op?.date_created || op?.created_at || null;
                            if (dt && (!earliest || dt < earliest)) earliest = dt;
                        }
                        // Si ya encontramos un ingreso en la ventana reciente, igual seguimos hacia atrás para saber el más antiguo con stock
                    } catch {
                        // Si la ventana falla (ej. límite o sin permiso), continuar con la siguiente
                    }
                }
                return earliest;
            }

            for (let i = 0; i < allIds.length; i += 8) {
                const chunk = allIds.slice(i, i + 8);
                const details = await Promise.all(
                    chunk.map((iid) => mlFetch(token, `/items/${iid}?attributes=${attrs}`).catch(() => null))
                );
                for (const it of details) {
                    if (!it?.id) continue;
                    const rawSku = getAttr(it, 'SELLER_SKU') || it.seller_custom_field || null;
                    const skuKey = rawSku ? String(rawSku).trim().toUpperCase() : '';
                    const skuNorm = skuKey ? normSku(skuKey) : '';
                    const matchedProdId = skuKey
                        ? (skuMap.get(skuKey) ?? (skuNorm ? skuNormMap.get(skuNorm) : undefined) ?? null)
                        : null;
                    const finalProdId = matchedProdId ?? existingProdMap.get(String(it.id)) ?? null;
                    const precio = Number(it.price || 0);
                    const logisticType = it.shipping?.logistic_type || null;
                    const inventoryId = it.inventory_id || null;
                    rows.push({
                        ml_item_id: it.id,
                        user_product_id: it.user_product_id || null,
                        inventory_id: inventoryId,
                        logistic_type: logisticType,
                        stock_full: 0,
                        full_no_disponible: 0,
                        full_fecha_ingreso: null,
                        producto_id: finalProdId,
                        seller_sku: rawSku ? String(rawSku).trim() : null,
                        titulo: String(it.title || ''),
                        estado: String(it.status || 'active'),
                        sub_status: Array.isArray(it.sub_status) ? it.sub_status : [],
                        precio,
                        stock_ml: Number(it.available_quantity || 0),
                        vendidos: Number(it.sold_quantity || 0),
                        envio_gratis: Boolean(it.shipping?.free_shipping),
                        tipo_publicacion: it.listing_type_id || null,
                        categoria_id: it.category_id || null,
                        fotos_count: Array.isArray(it.pictures) ? it.pictures.length : 0,
                        tiene_video: Boolean(it.video_id),
                        permalink: it.permalink || null,
                        comision_estimada: Math.round(precio * 0.16),
                        ml_created_at: it.date_created || null,
                        ml_updated_at: it.last_updated || null,
                        synced_at: nowIso,
                    });
                }
            }

            // Enriquecer con stock real de bodega Full y fecha de ingreso a Full (deduplicado por inventory_id)
            const fullInvIds = Array.from(new Set(
                rows
                    .filter((r) => r.logistic_type === 'fulfillment' && r.inventory_id)
                    .map((r) => String(r.inventory_id))
            ));
            const fullStockMap = new Map<string, { avail: number; notAvail: number; inbound: string | null }>();
            for (let i = 0; i < fullInvIds.length; i += 6) {
                const batch = fullInvIds.slice(i, i + 6);
                await Promise.all(batch.map(async (invId) => {
                    try {
                        const st = await mlFetch(token, `/inventories/${encodeURIComponent(invId)}/stock/fulfillment`);
                        const avail = Number(st?.available_quantity ?? 0);
                        const notAvail = Number(st?.not_available_quantity ?? Math.max(0, Number(st?.total ?? 0) - avail));
                        const inbound = avail > 0 ? await fetchFullInboundDate(invId) : null;
                        fullStockMap.set(invId, { avail, notAvail, inbound });
                    } catch {
                        // Mantener defaults si el endpoint falla para ese inventario
                    }
                }));
            }
            for (const r of rows) {
                if (r.logistic_type === 'fulfillment' && r.inventory_id) {
                    const info = fullStockMap.get(String(r.inventory_id));
                    if (info) {
                        r.stock_full = info.avail;
                        r.full_no_disponible = info.notAvail;
                        r.full_fecha_ingreso = info.inbound;
                    } else {
                        // Si la API de inventories no devolvió dato, usar stock_ml como referencia temporal
                        r.stock_full = r.stock_ml;
                    }
                }
            }

            if (rows.length > 0) {
                const { error: upsertErr } = await admin
                    .from('ml_publicaciones')
                    .upsert(rows, { onConflict: 'ml_item_id' });
                if (upsertErr) throw upsertErr;
            }

            await admin.from('ml_config').update({ last_sync_at: nowIso, updated_at: nowIso }).eq('id', 1);

            const fullCount = rows.filter((r) => r.logistic_type === 'fulfillment' && r.stock_full > 0).length;
            return json({ ok: true, synced: rows.length, full_items: fullCount, full_inventories: fullInvIds.length, last_sync_at: nowIso });
        }

        if (action === 'sync_orders') {
            const limit = Math.min(Math.max(Number(body?.limit || 50), 1), 50);
            const ordersPage = await mlFetch(
                token,
                `/orders/search?seller=${userId}&sort=date_desc&limit=${limit}`
            );
            const rawOrders: any[] = Array.isArray(ordersPage?.results) ? ordersPage.results : [];
            const nowIso = new Date().toISOString();

            const orderRows = rawOrders.map((o) => {
                const itemsJson = (o.order_items || []).map((oi: any) => {
                    const it = oi?.item || {};
                    return {
                        ml_item_id: it.id || null,
                        titulo: it.title || null,
                        seller_sku: it.seller_sku || it.seller_custom_field || null,
                        cantidad: Number(oi?.quantity || 0),
                        precio_unitario: Number(oi?.unit_price || 0),
                        sale_fee: Number(oi?.sale_fee || 0),
                    };
                });
                const totalBruto = Number(o.total_amount || 0);
                const comisionMl = itemsJson.reduce(
                    (acc: number, it: any) => acc + Number(it.sale_fee || 0) * Number(it.cantidad || 0),
                    0
                );
                const costoEnvio = (o.payments || []).reduce(
                    (acc: number, p: any) => acc + Number(p?.shipping_cost || 0),
                    0
                );
                return {
                    ml_order_id: Number(o.id),
                    pack_id: o.pack_id ? Number(o.pack_id) : null,
                    fecha_creacion: o.date_created || nowIso,
                    estado: String(o.status || 'unknown'),
                    comprador_nickname: o.buyer?.nickname || null,
                    total_bruto: totalBruto,
                    comision_ml: comisionMl,
                    costo_envio: costoEnvio,
                    neto_recibido: totalBruto - comisionMl,
                    moneda: String(o.currency_id || 'COP'),
                    items_json: itemsJson,
                    synced_at: nowIso,
                };
            });

            if (orderRows.length > 0) {
                const { error: ordErr } = await admin
                    .from('ml_ordenes')
                    .upsert(orderRows, { onConflict: 'ml_order_id' });
                if (ordErr) throw ordErr;
            }

            return json({ ok: true, synced: orderRows.length, synced_at: nowIso });
        }

        if (action === 'update_item') {
            const itemId = String(body?.ml_item_id || '').trim().toUpperCase();
            if (!ITEM_ID_RE.test(itemId)) {
                return json({ error: 'ml_item_id inválido (formato MCO...)' }, 400);
            }

            const mlPayload: Record<string, unknown> = {};
            const dbPatch: Record<string, unknown> = { synced_at: new Date().toISOString() };

            if (body.title !== undefined) {
                const title = String(body.title).trim();
                if (!title || title.length > 60) {
                    return json({ error: 'El título debe tener entre 1 y 60 caracteres' }, 400);
                }
                mlPayload.title = title;
                dbPatch.titulo = title;
            }

            if (body.price !== undefined) {
                const price = Number(body.price);
                if (!Number.isFinite(price) || price <= 0) {
                    return json({ error: 'El precio debe ser mayor a 0' }, 400);
                }
                mlPayload.price = Math.round(price);
                dbPatch.precio = Math.round(price);
                dbPatch.comision_estimada = Math.round(price * 0.16);
            }

            if (body.available_quantity !== undefined) {
                const qty = Math.floor(Number(body.available_quantity));
                if (!Number.isFinite(qty) || qty < 0) {
                    return json({ error: 'El stock no puede ser negativo' }, 400);
                }
                mlPayload.available_quantity = qty;
                dbPatch.stock_ml = qty;
            }

            if (body.status !== undefined) {
                const st = String(body.status);
                if (st !== 'active' && st !== 'paused') {
                    return json({ error: 'Estado inválido (use active o paused)' }, 400);
                }
                mlPayload.status = st;
                dbPatch.estado = st;
            }

            if (Object.keys(mlPayload).length === 0) {
                return json({ error: 'No se enviaron campos válidos para actualizar' }, 400);
            }

            await mlFetch(token, `/items/${itemId}`, {
                method: 'PUT',
                body: JSON.stringify(mlPayload),
            });

            await admin.from('ml_publicaciones').update(dbPatch).eq('ml_item_id', itemId);

            return json({ ok: true, ml_item_id: itemId, updated: mlPayload });
        }

        return json({ error: `Acción no soportada: ${action}` }, 400);
    } catch (err) {
        console.error('Edge Function mercadolibre error:', err);
        return json({ error: err instanceof Error ? err.message : 'Error interno' }, 500);
    }
});
