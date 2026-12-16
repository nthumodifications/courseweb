import useDictionary from "@/dictionaries/useDictionary";

export default function Timetable() {
  const { demo } = useDictionary().help;
  return (
    <div className="grid grid-cols-[auto_repeat(3,minmax(0,1fr))] items-stretch gap-1 rounded-xl border bg-card p-3 text-center">
      <span />
      {demo.days.map((day) => (
        <span key={day} className="py-1 text-muted-foreground">
          {day}
        </span>
      ))}
      {["09:00", "10:00", "11:00"].map((time, i) => (
        <span
          key={time}
          style={{ gridRow: i + 2 }}
          className="col-start-1 py-2 pr-1 text-muted-foreground"
        >
          {time}
        </span>
      ))}
      <div className="col-start-2 row-start-2 row-span-2 rounded-md bg-primary/15 p-1 break-words">
        {demo.course}
        <div className="text-muted-foreground">CS 1355</div>
      </div>
      <div className="col-start-3 row-start-3 row-span-2 rounded-md bg-secondary p-1 break-words">
        {demo.math}
      </div>
      <div className="col-start-4 row-start-4 rounded-md bg-primary p-2 text-primary-foreground">
        {demo.club}
      </div>
    </div>
  );
}
