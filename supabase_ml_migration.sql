-- Migración Fase 1: Integración Segura Mercado Libre <-> MAS Accesorios (Contable)
-- Ejecutar en Supabase SQL Editor (Proyecto: oejeqszwxuucgotvdrmk)
-- Diseño: idempotente, RLS estricto, cero secretos expuestos al frontend.

-- 1. Configuración y tokens OAuth (SOLO accesible desde Edge Functions / service_role)
CREATE TABLE IF NOT EXISTS ml_config (
    id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    user_id bigint,
    nickname text,
    site_id text NOT NULL DEFAULT 'MCO',
    access_token text,
    refresh_token text,
    scope text,
    expires_at bigint,
    last_sync_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE ml_config ENABLE ROW LEVEL SECURITY;
-- Sin políticas para anon/authenticated => acceso bloqueado desde el navegador.
-- Las Edge Functions usan SUPABASE_SERVICE_ROLE_KEY que omite RLS de forma segura.

-- 2. Snapshot local de publicaciones de Mercado Libre cruzadas con productos/FIFO
CREATE TABLE IF NOT EXISTS ml_publicaciones (
    ml_item_id text PRIMARY KEY,
    user_product_id text,
    producto_id bigint REFERENCES productos(id) ON DELETE SET NULL,
    seller_sku text,
    titulo text NOT NULL,
    estado text NOT NULL DEFAULT 'active',
    sub_status text[] NOT NULL DEFAULT '{}',
    precio numeric(15,2) NOT NULL DEFAULT 0,
    stock_ml integer NOT NULL DEFAULT 0,
    vendidos integer NOT NULL DEFAULT 0,
    envio_gratis boolean NOT NULL DEFAULT false,
    tipo_publicacion text,
    categoria_id text,
    fotos_count integer NOT NULL DEFAULT 0,
    tiene_video boolean NOT NULL DEFAULT false,
    permalink text,
    costo_fifo_ref numeric(15,2),
    comision_estimada numeric(15,2),
    ml_updated_at timestamptz,
    synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ml_pub_producto ON ml_publicaciones(producto_id);
CREATE INDEX IF NOT EXISTS idx_ml_pub_sku ON ml_publicaciones(seller_sku);
CREATE INDEX IF NOT EXISTS idx_ml_pub_estado ON ml_publicaciones(estado);

ALTER TABLE ml_publicaciones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ml_publicaciones_read_auth" ON ml_publicaciones;
CREATE POLICY "ml_publicaciones_read_auth"
    ON ml_publicaciones
    FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "ml_publicaciones_update_link_auth" ON ml_publicaciones;
CREATE POLICY "ml_publicaciones_update_link_auth"
    ON ml_publicaciones
    FOR UPDATE
    TO authenticated
    USING (true)
    WITH CHECK (true);

-- 3. Tabla preparada para Fase 2: Órdenes / Ventas reales de Mercado Libre (idempotente por ml_order_id)
CREATE TABLE IF NOT EXISTS ml_ordenes (
    ml_order_id bigint PRIMARY KEY,
    pack_id bigint,
    fecha_creacion timestamptz NOT NULL,
    estado text NOT NULL,
    comprador_nickname text,
    total_bruto numeric(15,2) NOT NULL DEFAULT 0,
    comision_ml numeric(15,2) NOT NULL DEFAULT 0,
    costo_envio numeric(15,2) NOT NULL DEFAULT 0,
    neto_recibido numeric(15,2) NOT NULL DEFAULT 0,
    moneda text NOT NULL DEFAULT 'COP',
    items_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    factura_id bigint REFERENCES facturas(id) ON DELETE SET NULL,
    procesado_contable boolean NOT NULL DEFAULT false,
    synced_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ml_ordenes_fecha ON ml_ordenes(fecha_creacion DESC);
CREATE INDEX IF NOT EXISTS idx_ml_ordenes_estado ON ml_ordenes(estado);

ALTER TABLE ml_ordenes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ml_ordenes_read_auth" ON ml_ordenes;
CREATE POLICY "ml_ordenes_read_auth"
    ON ml_ordenes
    FOR SELECT
    TO authenticated
    USING (true);
