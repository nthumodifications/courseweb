import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@courseweb/ui";
import useDictionary from "@/dictionaries/useDictionary";

export default function ClampedSyllabusDescription({
  children,
}: {
  children: ReactNode;
}) {
  const dict = useDictionary();
  const id = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const box = boxRef.current;
    const content = textRef.current;
    if (!box || !content) return;

    const measure = () => {
      const lineHeight = parseFloat(getComputedStyle(content).lineHeight);
      const overflowing = expanded
        ? content.scrollHeight > 14 * lineHeight
        : box.scrollHeight > box.clientHeight;
      setOverflows(overflowing);
      if (!overflowing && expanded) setExpanded(false);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(content);
    return () => observer.disconnect();
  }, [expanded]);

  return (
    <div>
      <div
        id={id}
        ref={boxRef}
        className={cn(
          "relative",
          !expanded && "max-h-[17.5rem] overflow-hidden",
        )}
      >
        <div
          ref={textRef}
          className="whitespace-pre-line break-words text-sm leading-5"
        >
          {children}
        </div>
        {overflows && !expanded && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-background to-transparent"
          />
        )}
      </div>
      {overflows && (
        <button
          type="button"
          className="mt-2 inline-flex items-center gap-1 text-sm font-medium hover:underline"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? dict.course.details.collapse_syllabus
            : dict.course.details.expand_syllabus}
          <ChevronDown
            aria-hidden="true"
            className={cn("size-4", expanded && "rotate-180")}
          />
        </button>
      )}
    </div>
  );
}
