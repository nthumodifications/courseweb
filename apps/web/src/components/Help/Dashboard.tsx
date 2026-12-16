import { Bus, CloudSun, CalendarDays } from "lucide-react";
import useDictionary from "@/dictionaries/useDictionary";

export default function Dashboard() {
  const { demo } = useDictionary().help;
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="row-span-2 space-y-3 rounded-xl border bg-card p-3">
        <div className="flex items-center gap-2">
          <CalendarDays size={16} />
          {demo.schedule}
        </div>
        {[demo.course, demo.math].map((name, i) => (
          <div key={name} className="border-l-2 border-primary pl-2">
            <div className="text-muted-foreground">{i ? "11:00" : "09:00"}</div>
            {name}
          </div>
        ))}
      </div>
      <div className="rounded-xl border bg-card p-3">
        <div className="flex items-center gap-2">
          <CloudSun size={16} />
          {demo.weather}
        </div>
        <div className="mt-1 text-lg font-bold">26°</div>
      </div>
      <div className="rounded-xl border bg-card p-3">
        <div className="flex items-center gap-2">
          <Bus size={16} />
          {demo.bus}
        </div>
        <div className="mt-1 font-bold">83 · 14:47</div>
      </div>
    </div>
  );
}
