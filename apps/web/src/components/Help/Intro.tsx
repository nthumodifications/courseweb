import { Bus, CalendarDays, Search } from "lucide-react";
import useDictionary from "@/dictionaries/useDictionary";
import NTHUModsLogo from "../Branding/NTHUModsLogo";

export default function Intro() {
  const { demo } = useDictionary().help;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-center gap-2 text-lg font-bold">
        <NTHUModsLogo />
        NTHUMods
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[
          { Icon: Search, label: demo.search },
          { Icon: CalendarDays, label: demo.schedule },
          { Icon: Bus, label: demo.bus },
        ].map(({ Icon, label }) => (
          <div
            key={label}
            className="flex flex-col items-center gap-2 rounded-xl border bg-card px-1 py-3 text-center"
          >
            <Icon className="size-5 text-primary" />
            {label}
          </div>
        ))}
      </div>
    </div>
  );
}
