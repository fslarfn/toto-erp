-- Surat jalan bahan baku memakai UI pusat, tetapi dokumen dan stoknya
-- wajib tersimpan pada unit operasional yang membuatnya.

ALTER TABLE public.sj_bahan
  ADD COLUMN IF NOT EXISTS operating_unit text NOT NULL DEFAULT 'toto_pusat'
  REFERENCES public.operating_units(code);

CREATE INDEX IF NOT EXISTS idx_sj_bahan_operating_unit_tanggal
  ON public.sj_bahan (operating_unit, tanggal DESC);

ALTER TABLE public.sj_bahan ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sj_bahan_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS operating_unit_membership_gate ON public.sj_bahan;
CREATE POLICY operating_unit_membership_gate
  ON public.sj_bahan AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.can_access_operating_unit(operating_unit))
  WITH CHECK (public.can_access_operating_unit(operating_unit));

DROP POLICY IF EXISTS sj_bahan_items_parent_unit_gate ON public.sj_bahan_items;
CREATE POLICY sj_bahan_items_parent_unit_gate
  ON public.sj_bahan_items AS RESTRICTIVE FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.sj_bahan header
      WHERE header.id = sj_bahan_items.sj_bahan_id
        AND public.can_access_operating_unit(header.operating_unit)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.sj_bahan header
      WHERE header.id = sj_bahan_items.sj_bahan_id
        AND public.can_access_operating_unit(header.operating_unit)
    )
  );
