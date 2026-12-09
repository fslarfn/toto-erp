"use client";

import EditAbsensiPage from "@/app/dashboard/absensi/edit/page";
import { KaryawanProvider } from "@/lib/karyawan-store";

// Form, validasi, tabel, dan aksi edit memakai implementasi Toto Pusat.
export default function SidoarjoEditAbsensiPage() {
    return (
        <KaryawanProvider operatingUnit="toto_sidoarjo">
            <EditAbsensiPage operatingUnit="toto_sidoarjo" />
        </KaryawanProvider>
    );
}
