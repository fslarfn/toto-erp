"use client";

import { EditAbsensiContent } from "@/app/dashboard/absensi/edit/page";
import DesktopOnly from "@/components/layout/DesktopOnly";
import { KaryawanProvider } from "@/lib/karyawan-store";

// Form, validasi, tabel, dan aksi edit memakai implementasi Toto Pusat.
export default function SidoarjoEditAbsensiPage() {
    return (
        <KaryawanProvider operatingUnit="toto_sidoarjo">
            <DesktopOnly label="Edit Absen">
                <EditAbsensiContent operatingUnit="toto_sidoarjo" />
            </DesktopOnly>
        </KaryawanProvider>
    );
}
