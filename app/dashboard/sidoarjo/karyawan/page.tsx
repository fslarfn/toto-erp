"use client";

import KaryawanPage from "@/app/dashboard/karyawan/page";
import { KaryawanProvider } from "@/lib/karyawan-store";

/**
 * Cabang memakai halaman Karyawan, Data Gaji, Kasbon, rekap, dan slip yang
 * persis sama dengan Toto Pusat. Provider terdekat hanya mengganti sumber
 * data ke operating unit Sidoarjo; data Bekasi tidak pernah ikut termuat.
 */
export default function SidoarjoKaryawanPage() {
    return (
        <KaryawanProvider operatingUnit="toto_sidoarjo">
            <KaryawanPage />
        </KaryawanProvider>
    );
}
