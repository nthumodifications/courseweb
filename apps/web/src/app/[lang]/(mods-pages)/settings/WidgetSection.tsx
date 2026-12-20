import { WidgetConfig } from "@/types/widget";
import { useDashboardConfig } from "@/hooks/useDashboardConfig";
import { Switch } from "@courseweb/ui";
import {
  DndContext,
  DragEndEvent,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  closestCenter,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { useCallback } from "react";
import useDictionary from "@/dictionaries/useDictionary";
import { trackEvent } from "@/lib/analytics";

const SortableWidgetRow = ({
  widget,
  onToggle,
  disableDrawerDrag,
}: {
  widget: WidgetConfig;
  onToggle: (id: string, val: boolean) => void;
  disableDrawerDrag?: boolean;
}) => {
  const { attributes, listeners, setNodeRef, transform, transition } =
    useSortable({ id: widget.id });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const dict = useDictionary();
  const label =
    dict.settings.calendar.widget_dashboard.widget_options[widget.type].title;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex flex-row items-center gap-4 py-4"
    >
      <button
        {...attributes}
        {...listeners}
        type="button"
        data-vaul-no-drag={disableDrawerDrag ? "" : undefined}
        className="flex min-h-10 min-w-10 cursor-grab items-center justify-center rounded-md text-muted-foreground touch-none active:cursor-grabbing"
        aria-label={dict.settings.move_item}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <div className="flex-1">
        <div className="text-sm font-medium">{label}</div>
      </div>
      <Switch
        aria-label={label}
        checked={widget.enabled}
        onCheckedChange={(val) => onToggle(widget.id, val)}
      />
    </div>
  );
};

export const WidgetSection = ({
  disableDrawerDrag = false,
}: {
  disableDrawerDrag?: boolean;
}) => {
  const dict = useDictionary();
  const [config, setConfig] = useDashboardConfig();

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    }),
  );

  const handleToggle = useCallback(
    (id: string, enabled: boolean) => {
      setConfig((prev) => {
        const target = prev.widgets.find((w) => w.id === id);
        if (target) {
          trackEvent("widget_interaction", {
            widget_id: target.type,
            action: "toggle",
            detail: enabled ? "on" : "off",
          });
        }
        return {
          ...prev,
          widgets: prev.widgets.map((w) =>
            w.id === id ? { ...w, enabled } : w,
          ),
        };
      });
    },
    [setConfig],
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      setConfig((prev) => {
        const oldIndex = prev.widgets.findIndex((w) => w.id === active.id);
        const newIndex = prev.widgets.findIndex((w) => w.id === over.id);
        if (oldIndex === -1 || newIndex === -1) return prev;
        trackEvent("widget_interaction", {
          widget_id: prev.widgets[oldIndex].type,
          action: "reorder",
          detail: `${oldIndex}->${newIndex}`,
        });
        const reordered = arrayMove(prev.widgets, oldIndex, newIndex).map(
          (w, i) => ({ ...w, order: i }),
        );
        return { ...prev, widgets: reordered };
      });
    },
    [setConfig],
  );

  const handleColumnChange = (cols: 1 | 2 | 3) => {
    trackEvent("widget_interaction", {
      widget_id: "dashboard_layout",
      action: "configure",
      detail: `columns_${cols}`,
    });
    setConfig((prev) => ({ ...prev, columns: cols }));
  };

  const sorted = [...config.widgets].sort((a, b) => a.order - b.order);

  return (
    <div className="flex flex-col divide-y divide-border">
      {/* Column layout */}
      <div className="flex flex-col gap-2 py-4">
        <h3 className="text-sm font-bold">
          {dict.settings.calendar.widget_dashboard.columns}
        </h3>
        <div className="flex flex-row gap-2">
          {([1, 2, 3] as const).map((col) => (
            <button
              key={col}
              onClick={() => handleColumnChange(col)}
              type="button"
              className={`rounded-md border px-4 py-2 text-sm transition-colors ${config.columns === col ? "border-primary bg-primary/10 font-medium text-primary" : "border-border hover:border-muted-foreground"}`}
            >
              {col}
            </button>
          ))}
        </div>
      </div>

      {/* Widget list */}
      <div className="py-4">
        <h3 className="mb-2 text-sm font-bold">
          {dict.settings.calendar.widget_dashboard.widgets}
        </h3>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext
            items={sorted.map((w) => w.id)}
            strategy={verticalListSortingStrategy}
          >
            <div
              className="divide-y divide-border"
              data-vaul-no-drag={disableDrawerDrag ? "" : undefined}
            >
              {sorted.map((widget) => (
                <SortableWidgetRow
                  key={widget.id}
                  widget={widget}
                  onToggle={handleToggle}
                  disableDrawerDrag={disableDrawerDrag}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      </div>
    </div>
  );
};
