-- ============================================================
-- Warehouse stock driven by order status (per product, per country)
--
--   product_stock.stock = pieces physically in the warehouse.
--   An order's items LEAVE the warehouse when it becomes shipped /
--   shipped_to_agent / delivered / delivered_by_agent / paid_by_agent,
--   and COME BACK when it leaves those statuses (returned, cancelled,
--   back to confirmed...). Confirming an order never touches stock.
--
--   Total quantity (what we still own) = stock + pieces out with the
--   courier / delivery agent. It is computed by product_stock_summary(),
--   so delivered orders drop out of it automatically.
--
-- The trigger catches every status change, from any page, API or script.
-- ============================================================

CREATE OR REPLACE FUNCTION public.stock_status_is_out(s text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT s IN ('shipped', 'shipped_to_agent', 'delivered', 'delivered_by_agent', 'paid_by_agent')
$$;

CREATE OR REPLACE FUNCTION public.apply_order_items_to_stock(p_items jsonb, p_country text, p_sign integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  it  jsonb;
  pid uuid;
  qty integer;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN RETURN; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF (it->>'product_id') IS NULL
       OR (it->>'product_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      CONTINUE;
    END IF;
    pid := (it->>'product_id')::uuid;
    qty := CASE WHEN (it->>'quantity') ~ '^\s*[0-9]+(\.[0-9]+)?\s*$' THEN round((it->>'quantity')::numeric)::integer ELSE 0 END;
    IF qty <= 0 THEN CONTINUE; END IF;

    INSERT INTO product_stock (product_id, country, stock)
    VALUES (pid, COALESCE(p_country, 'KE'), p_sign * qty)
    ON CONFLICT (product_id, country)
    DO UPDATE SET stock = product_stock.stock + p_sign * qty;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.orders_stock_sync()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND stock_status_is_out(OLD.status) = stock_status_is_out(NEW.status)
     AND (NOT stock_status_is_out(NEW.status)
          OR (OLD.items IS NOT DISTINCT FROM NEW.items AND OLD.country IS NOT DISTINCT FROM NEW.country)) THEN
    RETURN NEW;
  END IF;

  -- Put back what the old row had taken out of the warehouse
  IF TG_OP IN ('UPDATE', 'DELETE') AND stock_status_is_out(OLD.status) THEN
    PERFORM apply_order_items_to_stock(OLD.items, OLD.country, 1);
  END IF;
  -- Take out what the new row has out of the warehouse
  IF TG_OP IN ('INSERT', 'UPDATE') AND stock_status_is_out(NEW.status) THEN
    PERFORM apply_order_items_to_stock(NEW.items, NEW.country, -1);
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_stock_sync ON public.orders;
CREATE TRIGGER orders_stock_sync
  AFTER INSERT OR UPDATE OF status, items, country OR DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_stock_sync();

-- Per-product numbers for the stock screens, computed in the database so the
-- pages never download order items (some still carry large images).
--   out_qty      = pieces with the courier / delivery agent (shipped, sent to agent)
--   reserved_qty = pieces in confirmed / prepared orders of the last 30 days
--                  (older confirmed orders are treated as dead)
CREATE OR REPLACE FUNCTION public.product_stock_summary(p_country text)
RETURNS TABLE (product_id uuid, out_qty integer, reserved_qty integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (it->>'product_id')::uuid AS product_id,
         SUM(CASE WHEN o.status IN ('shipped', 'shipped_to_agent')
                  THEN CASE WHEN (it->>'quantity') ~ '^\s*[0-9]+(\.[0-9]+)?\s*$' THEN (it->>'quantity')::numeric ELSE 0 END ELSE 0 END)::integer AS out_qty,
         SUM(CASE WHEN o.status IN ('confirmed', 'prepared')
                   AND COALESCE(o.status_changed_at, o.last_call_at, o.created_at) >= now() - interval '30 days'
                  THEN CASE WHEN (it->>'quantity') ~ '^\s*[0-9]+(\.[0-9]+)?\s*$' THEN (it->>'quantity')::numeric ELSE 0 END ELSE 0 END)::integer AS reserved_qty
  FROM orders o
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(o.items) = 'array' THEN o.items ELSE '[]'::jsonb END) it
  WHERE COALESCE(o.country, 'KE') = p_country
    AND o.status IN ('shipped', 'shipped_to_agent', 'confirmed', 'prepared')
    AND (it->>'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  GROUP BY 1
$$;

GRANT EXECUTE ON FUNCTION public.product_stock_summary(text) TO anon, authenticated;
