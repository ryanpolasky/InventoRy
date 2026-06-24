import { cards, getStats } from "@/lib/cards";
import Gallery from "@/components/Gallery";

export default function Page() {
  const stats = getStats(cards);
  return <Gallery cards={cards} stats={stats} />;
}
