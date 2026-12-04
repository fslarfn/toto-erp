-- Kalender Toto Sidoarjo menggunakan halaman yang sama dengan pusat, tetapi
-- agenda perusahaan harus dipisahkan agar perubahan cabang tidak ikut muncul di Toto Pusat.

ALTER TABLE public.company_calendar_events
  DROP CONSTRAINT IF EXISTS company_calendar_events_workspace_check;

ALTER TABLE public.company_calendar_events
  ADD CONSTRAINT company_calendar_events_workspace_check
  CHECK (workspace IN ('toto', 'sidoarjo'));

DROP POLICY IF EXISTS "calendar select authenticated" ON public.company_calendar_events;
DROP POLICY IF EXISTS "calendar insert faisal" ON public.company_calendar_events;
DROP POLICY IF EXISTS "calendar update faisal" ON public.company_calendar_events;
DROP POLICY IF EXISTS "calendar delete faisal" ON public.company_calendar_events;

CREATE POLICY "calendar select workspace member"
  ON public.company_calendar_events FOR SELECT TO authenticated
  USING (
    (workspace = 'toto' AND public.can_access_operating_unit('toto_pusat'))
    OR (workspace = 'sidoarjo' AND public.can_access_operating_unit('toto_sidoarjo'))
  );

CREATE POLICY "calendar owner write"
  ON public.company_calendar_events FOR INSERT TO authenticated
  WITH CHECK (
    lower(auth.jwt() ->> 'username') = 'faisal'
    AND (
      (workspace = 'toto' AND public.can_access_operating_unit('toto_pusat'))
      OR (workspace = 'sidoarjo' AND public.can_access_operating_unit('toto_sidoarjo'))
    )
  );

CREATE POLICY "calendar owner update"
  ON public.company_calendar_events FOR UPDATE TO authenticated
  USING (lower(auth.jwt() ->> 'username') = 'faisal')
  WITH CHECK (lower(auth.jwt() ->> 'username') = 'faisal');

CREATE POLICY "calendar owner delete"
  ON public.company_calendar_events FOR DELETE TO authenticated
  USING (lower(auth.jwt() ->> 'username') = 'faisal');
