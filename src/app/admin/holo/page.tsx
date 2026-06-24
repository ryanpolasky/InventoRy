import type { Metadata } from "next";
import HoloBoundsEditor from "@/components/HoloBoundsEditor";

// unlinked authoring tool; keep it out of search indexes.
export const metadata: Metadata = {
  title: "InventoRy · holo editor",
  robots: { index: false, follow: false },
};

export default function HoloAdminPage() {
  return <HoloBoundsEditor />;
}
