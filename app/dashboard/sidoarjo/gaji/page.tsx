import { redirect } from "next/navigation";

// Gaji & Slip adalah tab di menu Karyawan, sama seperti Toto Pusat.
export default function SidoarjoGajiPage() {
    redirect("/dashboard/sidoarjo/karyawan?tab=gaji");
}
