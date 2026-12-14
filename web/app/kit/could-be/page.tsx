import { CouldBe } from "@/components/ui/CouldBe";
import { arcadiaDental } from "../samples";

/* The could-be page as the owner opens it on their own phone: a second niche
   (dental), full screen, no Frontage chrome. */
export default function CouldBeShot() {
  return <CouldBe biz={arcadiaDental} standalone />;
}
