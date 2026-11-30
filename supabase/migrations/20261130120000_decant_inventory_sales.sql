-- Decant inventory and daily sales (Entrega 1 for perfume shops like Ville's Essence).
--
-- A perfume shop fills decants (5 ml, 10 ml…) from open bottles when a customer orders.
-- So a product can now be measured in ml: stock_actual holds the ml left, decant_prices
-- holds the price per size, and cost_per_ml lets the panel show the margin per decant.
-- Sales are recorded in batches at the end of the day; each decant sale moves the ml
-- through the same movement log (product_movements) as manual adjustments.
--
-- Additive only: existing unit products keep working exactly as before.

-- =====================================================================
-- 1) Products measured in ml
-- =====================================================================

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'unidad',
  ADD COLUMN IF NOT EXISTS bottle_ml integer,
  ADD COLUMN IF NOT EXISTS cost_per_ml numeric(12, 4),
  ADD COLUMN IF NOT EXISTS decant_prices jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_unit_allowed,
  DROP CONSTRAINT IF EXISTS products_bottle_ml_range,
  DROP CONSTRAINT IF EXISTS products_ml_needs_bottle,
  DROP CONSTRAINT IF EXISTS products_cost_per_ml_range,
  DROP CONSTRAINT IF EXISTS products_decant_prices_object;

ALTER TABLE public.products
  ADD CONSTRAINT products_unit_allowed CHECK (unit IN ('unidad', 'ml')),
  ADD CONSTRAINT products_bottle_ml_range CHECK (bottle_ml IS NULL OR bottle_ml BETWEEN 1 AND 5000),
  ADD CONSTRAINT products_ml_needs_bottle CHECK (unit <> 'ml' OR bottle_ml IS NOT NULL),
  ADD CONSTRAINT products_cost_per_ml_range CHECK (cost_per_ml IS NULL OR cost_per_ml BETWEEN 0 AND 100000),
  ADD CONSTRAINT products_decant_prices_object CHECK (jsonb_typeof(decant_prices) = 'object');

COMMENT ON COLUMN public.products.unit IS
  'unidad: stock_actual counts pieces. ml: stock_actual counts the ml left in the open bottle(s).';
COMMENT ON COLUMN public.products.bottle_ml IS 'Size of one full bottle in ml (ml products).';
COMMENT ON COLUMN public.products.cost_per_ml IS 'What one ml cost the shop: bottle cost / bottle_ml.';
COMMENT ON COLUMN public.products.decant_prices IS
  'Price per decant size, {"5": 325, "10": 640}. Keys are ml, values are lempiras.';

GRANT INSERT (unit, bottle_ml, cost_per_ml, decant_prices) ON public.products TO authenticated;
GRANT UPDATE (unit, bottle_ml, cost_per_ml, decant_prices) ON public.products TO authenticated;

-- =====================================================================
-- 2) Shop settings: packaging cost per size, hide sold-out products
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.inventory_settings (
  site_id uuid PRIMARY KEY REFERENCES public.sites(id) ON DELETE CASCADE,
  packaging_cost jsonb NOT NULL DEFAULT '{}'::jsonb,
  hide_sold_out boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_settings_packaging_object CHECK (jsonb_typeof(packaging_cost) = 'object')
);

COMMENT ON TABLE public.inventory_settings IS
  'Per-site inventory settings. packaging_cost: atomizer/bottle cost per decant size, {"5": 15}.';

DROP TRIGGER IF EXISTS inventory_settings_set_updated_at ON public.inventory_settings;
CREATE TRIGGER inventory_settings_set_updated_at
  BEFORE UPDATE ON public.inventory_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.inventory_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inventory_settings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.inventory_settings TO authenticated;

DROP POLICY IF EXISTS inventory_settings_owner_all ON public.inventory_settings;
CREATE POLICY inventory_settings_owner_all
  ON public.inventory_settings
  FOR ALL TO authenticated
  USING (site_id IN (SELECT s.id FROM public.sites s WHERE s.lead_id = public.current_lead_id()))
  WITH CHECK (site_id IN (SELECT s.id FROM public.sites s WHERE s.lead_id = public.current_lead_id()));

-- =====================================================================
-- 3) Sales
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id uuid NOT NULL REFERENCES public.sites(id) ON DELETE CASCADE,
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  kind text NOT NULL,
  item_name text NOT NULL,
  ml integer,
  quantity integer NOT NULL,
  unit_price numeric(12, 2) NOT NULL,
  unit_cost numeric(12, 2),
  payment_method text NOT NULL,
  sold_on date NOT NULL,
  note text,
  voided_at timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sales_kind_allowed CHECK (kind IN ('decant', 'frasco', 'unidad')),
  CONSTRAINT sales_payment_allowed CHECK (payment_method IN ('efectivo', 'transferencia')),
  CONSTRAINT sales_quantity_range CHECK (quantity BETWEEN 1 AND 999),
  CONSTRAINT sales_unit_price_range CHECK (unit_price BETWEEN 0 AND 99999999),
  CONSTRAINT sales_unit_cost_range CHECK (unit_cost IS NULL OR unit_cost BETWEEN 0 AND 99999999),
  CONSTRAINT sales_item_name_len CHECK (length(trim(item_name)) BETWEEN 1 AND 160),
  CONSTRAINT sales_note_len CHECK (note IS NULL OR length(note) <= 300),
  CONSTRAINT sales_decant_shape CHECK (kind <> 'decant' OR (product_id IS NOT NULL AND ml BETWEEN 1 AND 500)),
  CONSTRAINT sales_unidad_shape CHECK (kind <> 'unidad' OR product_id IS NOT NULL)
);

COMMENT ON TABLE public.sales IS
  'One row per sold line. unit_cost is a snapshot at sale time so past margins never change. '
  'Writes only through sales_record_batch() and sales_void().';

CREATE INDEX IF NOT EXISTS idx_sales_site_sold_on ON public.sales (site_id, sold_on DESC);
CREATE INDEX IF NOT EXISTS idx_sales_product ON public.sales (product_id);

ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales FROM anon, authenticated;
GRANT SELECT ON public.sales TO authenticated;

DROP POLICY IF EXISTS sales_owner_select ON public.sales;
CREATE POLICY sales_owner_select
  ON public.sales
  FOR SELECT TO authenticated
  USING (site_id IN (SELECT s.id FROM public.sites s WHERE s.lead_id = public.current_lead_id()));

-- =====================================================================
-- 4) Movement log knows why stock moved
-- =====================================================================

ALTER TABLE public.product_movements
  ADD COLUMN IF NOT EXISTS reason text NOT NULL DEFAULT 'ajuste',
  ADD COLUMN IF NOT EXISTS sale_id uuid REFERENCES public.sales(id) ON DELETE SET NULL;

ALTER TABLE public.product_movements DROP CONSTRAINT IF EXISTS product_movements_reason_allowed;
ALTER TABLE public.product_movements
  ADD CONSTRAINT product_movements_reason_allowed
  CHECK (reason IN ('ajuste', 'venta', 'anulacion', 'compra'));

-- Single place that moves stock. Validates the tenant, locks the row, never goes negative,
-- and logs the reason. Not granted to clients: only the SECURITY DEFINER functions call it.
CREATE OR REPLACE FUNCTION public.inventory_move(
  p_product_id uuid,
  p_delta integer,
  p_reason text,
  p_sale_id uuid
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lead_id uuid;
  v_product public.products;
  v_next integer;
BEGIN
  IF p_delta = 0 THEN
    RAISE EXCEPTION 'delta_zero';
  END IF;

  v_lead_id := public.current_lead_id();
  IF v_lead_id IS NULL THEN
    RAISE EXCEPTION 'no_tenant';
  END IF;

  SELECT p.* INTO v_product
  FROM public.products p
  JOIN public.sites s ON s.id = p.site_id
  WHERE p.id = p_product_id
    AND s.lead_id = v_lead_id
  FOR UPDATE OF p;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'product_not_found';
  END IF;

  v_next := v_product.stock_actual + p_delta;
  IF v_next < 0 THEN
    RAISE EXCEPTION 'stock_negative' USING DETAIL = v_product.nombre;
  END IF;

  PERFORM set_config('app.inventory_movement', 'on', true);
  UPDATE public.products SET stock_actual = v_next WHERE id = p_product_id RETURNING * INTO v_product;
  PERFORM set_config('app.inventory_movement', 'off', true);

  INSERT INTO public.product_movements (product_id, site_id, delta, stock_after, created_by, reason, sale_id)
  VALUES (p_product_id, v_product.site_id, p_delta, v_next, auth.uid(), p_reason, p_sale_id);

  RETURN v_product;
END;
$$;

-- Supabase grants EXECUTE on new public functions to anon/authenticated by default: revoke both.
REVOKE ALL ON FUNCTION public.inventory_move(uuid, integer, text, uuid) FROM PUBLIC, anon, authenticated;

-- Same contract as before (manual + and −), now through inventory_move.
CREATE OR REPLACE FUNCTION public.inventory_apply_movement(
  p_product_id uuid,
  p_delta integer
)
RETURNS public.products
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.inventory_move(p_product_id, p_delta, 'ajuste', NULL);
$$;

-- Same grants as p0_ops_hardening left in place.
REVOKE ALL ON FUNCTION public.inventory_apply_movement(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inventory_apply_movement(uuid, integer) TO authenticated, service_role;

-- =====================================================================
-- 5) Record the day's sales in one go (all lines or none)
-- =====================================================================
--
-- p_lines: [{ "kind": "decant", "product_id": "…", "ml": 5, "quantity": 2,
--             "unit_price": 325, "payment_method": "efectivo", "note": "…" },
--           { "kind": "frasco", "item_name": "Creed Aventus 100 ml", "quantity": 1,
--             "unit_price": 9500, "unit_cost": 7800, "payment_method": "transferencia" }]

CREATE OR REPLACE FUNCTION public.sales_record_batch(
  p_sold_on date,
  p_lines jsonb
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lead_id uuid;
  v_site_id uuid;
  v_today date := (now() AT TIME ZONE 'America/Tegucigalpa')::date;
  v_line jsonb;
  v_kind text;
  v_qty integer;
  v_ml integer;
  v_price numeric(12, 2);
  v_cost numeric(12, 2);
  v_pay text;
  v_product public.products;
  v_packaging numeric(12, 2);
  v_sale_id uuid;
  v_count integer := 0;
BEGIN
  v_lead_id := public.current_lead_id();
  IF v_lead_id IS NULL THEN
    RAISE EXCEPTION 'no_tenant';
  END IF;

  SELECT s.id INTO v_site_id FROM public.sites s WHERE s.lead_id = v_lead_id LIMIT 1;
  IF v_site_id IS NULL THEN
    RAISE EXCEPTION 'no_site';
  END IF;

  IF p_sold_on IS NULL OR p_sold_on > v_today OR p_sold_on < v_today - 366 THEN
    RAISE EXCEPTION 'sold_on_out_of_range';
  END IF;

  IF jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 OR jsonb_array_length(p_lines) > 200 THEN
    RAISE EXCEPTION 'lines_invalid';
  END IF;

  FOR v_line IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_kind := v_line->>'kind';
    v_qty := (v_line->>'quantity')::integer;
    v_price := (v_line->>'unit_price')::numeric;
    v_pay := v_line->>'payment_method';
    v_ml := NULL;
    v_cost := NULL;
    v_product := NULL;

    IF v_kind IN ('decant', 'unidad') THEN
      SELECT p.* INTO v_product
      FROM public.products p
      WHERE p.id = (v_line->>'product_id')::uuid AND p.site_id = v_site_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'product_not_found';
      END IF;
    END IF;

    IF v_kind = 'decant' THEN
      IF v_product.unit <> 'ml' THEN
        RAISE EXCEPTION 'product_not_ml' USING DETAIL = v_product.nombre;
      END IF;
      v_ml := (v_line->>'ml')::integer;
      SELECT coalesce((ss.packaging_cost->>(v_ml::text))::numeric, 0) INTO v_packaging
      FROM public.inventory_settings ss WHERE ss.site_id = v_site_id;
      v_cost := CASE
        WHEN v_product.cost_per_ml IS NULL THEN NULL
        ELSE round(v_ml * v_product.cost_per_ml + coalesce(v_packaging, 0), 2)
      END;
    ELSIF v_kind = 'unidad' THEN
      v_cost := NULL;
    ELSIF v_kind = 'frasco' THEN
      v_cost := (v_line->>'unit_cost')::numeric;
    ELSE
      RAISE EXCEPTION 'kind_invalid';
    END IF;

    INSERT INTO public.sales (
      site_id, product_id, kind, item_name, ml, quantity, unit_price, unit_cost,
      payment_method, sold_on, note, created_by
    )
    VALUES (
      v_site_id,
      v_product.id,
      v_kind,
      coalesce(nullif(trim(v_line->>'item_name'), ''), v_product.nombre),
      v_ml,
      v_qty,
      v_price,
      v_cost,
      v_pay,
      p_sold_on,
      nullif(trim(v_line->>'note'), ''),
      auth.uid()
    )
    RETURNING id INTO v_sale_id;

    IF v_kind = 'decant' THEN
      PERFORM public.inventory_move(v_product.id, -(v_ml * v_qty), 'venta', v_sale_id);
    ELSIF v_kind = 'unidad' THEN
      PERFORM public.inventory_move(v_product.id, -v_qty, 'venta', v_sale_id);
    END IF;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.sales_record_batch(date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sales_record_batch(date, jsonb) TO authenticated;

-- =====================================================================
-- 6) Undo a sale: mark it void and give the ml (or pieces) back
-- =====================================================================

CREATE OR REPLACE FUNCTION public.sales_void(p_sale_id uuid)
RETURNS public.sales
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lead_id uuid;
  v_sale public.sales;
  v_moved integer;
BEGIN
  v_lead_id := public.current_lead_id();
  IF v_lead_id IS NULL THEN
    RAISE EXCEPTION 'no_tenant';
  END IF;

  SELECT sa.* INTO v_sale
  FROM public.sales sa
  JOIN public.sites s ON s.id = sa.site_id
  WHERE sa.id = p_sale_id AND s.lead_id = v_lead_id
  FOR UPDATE OF sa;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'sale_not_found';
  END IF;
  IF v_sale.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'sale_already_voided';
  END IF;

  SELECT coalesce(sum(m.delta), 0) INTO v_moved
  FROM public.product_movements m
  WHERE m.sale_id = p_sale_id;

  IF v_moved <> 0 AND v_sale.product_id IS NOT NULL THEN
    PERFORM public.inventory_move(v_sale.product_id, -v_moved, 'anulacion', p_sale_id);
  END IF;

  UPDATE public.sales SET voided_at = now() WHERE id = p_sale_id RETURNING * INTO v_sale;
  RETURN v_sale;
END;
$$;

REVOKE ALL ON FUNCTION public.sales_void(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sales_void(uuid) TO authenticated;
