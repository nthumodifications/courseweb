import { Monitor, RefreshCw, Smartphone } from "lucide-react";
import useDictionary from "@/dictionaries/useDictionary";

export default function Sync() {
  const { demo } = useDictionary().help;
  return (
    <div className="flex items-center justify-center gap-3">
      {[Monitor, Smartphone].map((Icon, i) => (
        <div key={i} className="contents">
          {i === 1 && <RefreshCw className="size-5 shrink-0 text-primary" />}
          <div className="min-w-0 space-y-2 rounded-xl border bg-card p-3">
            <Icon className="mx-auto size-5" />
            <div className="rounded-md bg-primary/15 p-2 break-words">
              09:00<div>{demo.course}</div>
            </div>
            <div className="rounded-md bg-secondary p-2 break-words">
              11:00<div>{demo.math}</div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
