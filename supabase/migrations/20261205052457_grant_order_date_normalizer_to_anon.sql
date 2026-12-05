-- The order-date normalizer is a deterministic, data-free helper used by a
-- BEFORE trigger on pesanan_rows. PWA sessions use the anon database role.
GRANT EXECUTE ON FUNCTION public.normalize_order_date(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_order_date_format() TO anon, authenticated;
