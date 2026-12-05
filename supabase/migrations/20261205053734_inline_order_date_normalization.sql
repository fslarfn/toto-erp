-- Keep the date parser inside the write trigger so PWA inserts do not depend
-- on a separately granted helper function.
CREATE OR REPLACE FUNCTION public.enforce_order_date_format()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  cleaned text;
  parts text[];
  parsed date;
  canonical text;
BEGIN
  -- Leave unresolvable historical values untouched on unrelated edits.
  IF TG_OP = 'UPDATE' AND NEW.tanggal IS NOT DISTINCT FROM OLD.tanggal THEN
    RETURN NEW;
  END IF;

  IF NEW.tanggal IS NULL THEN
    RETURN NEW;
  END IF;

  cleaned := btrim(NEW.tanggal, E' \\t\\r\\n');
  IF cleaned = '' THEN
    NEW.tanggal := '';
    RETURN NEW;
  END IF;

  parts := regexp_match(cleaned, '^(\\d{4})[-/](\\d{1,2})[-/](\\d{1,2})$');
  IF parts IS NOT NULL THEN
    parsed := make_date(parts[1]::integer, parts[2]::integer, parts[3]::integer);
  ELSE
    parts := regexp_match(cleaned, '^(\\d{1,2})[-/](\\d{1,2})[-/](\\d{4})$');
    IF parts IS NULL THEN
      RAISE EXCEPTION 'Tanggal pesanan tidak valid. Gunakan YYYY-MM-DD atau DD-MM-YYYY (hari-bulan-tahun).';
    END IF;
    parsed := make_date(parts[3]::integer, parts[2]::integer, parts[1]::integer);
  END IF;

  IF extract(year FROM parsed) NOT BETWEEN 1 AND 9999 THEN
    RAISE EXCEPTION 'Tanggal pesanan tidak valid. Gunakan YYYY-MM-DD atau DD-MM-YYYY (hari-bulan-tahun).';
  END IF;

  canonical := to_char(parsed, 'YYYY-MM-DD');
  NEW.tanggal := canonical;
  RETURN NEW;
EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format OR numeric_value_out_of_range THEN
  RAISE EXCEPTION 'Tanggal pesanan tidak valid. Gunakan YYYY-MM-DD atau DD-MM-YYYY (hari-bulan-tahun).';
END $function$;

GRANT EXECUTE ON FUNCTION public.enforce_order_date_format() TO anon, authenticated;
