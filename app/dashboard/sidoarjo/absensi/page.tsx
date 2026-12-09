"use client";

import AbsensiPage from "@/app/dashboard/absensi/page";
import { AbsensiProvider } from "@/lib/absensi-store";
import { KaryawanProvider } from "@/lib/karyawan-store";

// Tampilan dan alur absensi sama dengan Toto Pusat; provider ini hanya
// membatasi seluruh data karyawan dan absensi ke unit Toto Sidoarjo.
export default function SidoarjoAbsensiPage() {
    return (
        <KaryawanProvider operatingUnit="toto_sidoarjo">
            <AbsensiProvider operatingUnit="toto_sidoarjo">
                <AbsensiPage attendancePath="/sidoarjo-absen" />
            </AbsensiProvider>
        </KaryawanProvider>
    );
}
