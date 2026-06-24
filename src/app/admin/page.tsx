import type { Metadata } from "next";
import AdminPanel from "@/components/AdminPanel";

// unlinked authoring tool; keep it out of search indexes.
export const metadata: Metadata = {
  title: "InventoRy · admin",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <AdminPanel />;
}
