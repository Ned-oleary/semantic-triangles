import { TuppleGame } from "@/components/TuppleGame";
import { description, pageMetadata } from "@/lib/site";

export const metadata = pageMetadata("/", "Tupple – Daily Word Association Game", description);

export default function Home() {
  return <TuppleGame />;
}
