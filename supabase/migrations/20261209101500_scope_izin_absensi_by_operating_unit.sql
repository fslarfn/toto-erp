-- Izin/cuti mengikuti unit operasional yang sama dengan data absensi.
-- Data lama tetap milik Toto Pusat agar tidak ada riwayat yang berpindah.

alter table public.izin_absensi
  add column if not exists operating_unit text not null default 'toto_pusat'
  references public.operating_units(code);

create index if not exists izin_absensi_operating_unit_tanggal_idx
  on public.izin_absensi (operating_unit, tanggal desc);

drop policy if exists operating_unit_membership_gate on public.izin_absensi;
create policy operating_unit_membership_gate on public.izin_absensi
  as restrictive for all to authenticated
  using (public.can_access_operating_unit(operating_unit))
  with check (public.can_access_operating_unit(operating_unit));

comment on column public.izin_absensi.operating_unit is
  'Unit operasional pemilik data izin/cuti; data lama Toto Pusat.';
