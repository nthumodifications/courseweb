import {
  PropsWithChildren,
  RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  toast,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@courseweb/ui";
import { CalendarEvent } from "./calendar.types";
import { EventForm } from "./EventForm";
import useDictionary from "@/dictionaries/useDictionary";

export const AddEventButton = ({
  children,
  defaultEvent,
  onEventAdded = () => {},
  openDialog,
  onOpenChange,
  returnFocusRef,
}: PropsWithChildren<{
  defaultEvent?: Partial<CalendarEvent>;
  onEventAdded?: (data: CalendarEvent) => void;
  openDialog?: boolean;
  onOpenChange?: (open: boolean) => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}>) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const fallbackFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);
  const dict = useDictionary();

  // Use either controlled or uncontrolled state
  const open = openDialog !== undefined ? openDialog : internalOpen;

  useEffect(() => {
    if (open && !wasOpenRef.current && !returnFocusRef?.current) {
      const activeElement = document.activeElement;
      fallbackFocusRef.current =
        activeElement instanceof HTMLElement ? activeElement : null;
    }
    wasOpenRef.current = open;
  }, [open, returnFocusRef]);

  const setOpen = (value: boolean) => {
    if (onOpenChange) {
      onOpenChange(value);
    } else {
      setInternalOpen(value);
    }
  };

  // Handle form submission from EventForm
  const handleSubmit = async (eventData: CalendarEvent) => {
    try {
      await onEventAdded(eventData);
      setOpen(false);
    } catch {
      toast({ title: dict.common.error, variant: "destructive" });
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen} modal={true}>
      {children ? <DialogTrigger asChild>{children}</DialogTrigger> : null}
      <DialogContent
        className="flex max-h-[92dvh] overflow-hidden p-1 outline-none max-sm:top-auto max-sm:bottom-0 max-sm:translate-y-0 max-sm:rounded-t-2xl max-sm:w-full"
        onCloseAutoFocus={(event) => {
          if (children) return;
          const focusTarget =
            returnFocusRef?.current ?? fallbackFocusRef.current;
          if (focusTarget) {
            event.preventDefault();
            focusTarget.focus();
          }
        }}
      >
        <div
          className="flex min-h-0 w-full flex-col gap-3 px-4 pt-4 sm:px-6 sm:pt-6 pb-4"
          style={{ paddingBottom: "max(1rem,env(safe-area-inset-bottom))" }}
        >
          <DialogHeader>
            <DialogTitle>
              {defaultEvent?.id
                ? dict.calendar.event.edit
                : dict.calendar.add_event}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {dict.calendar.event.form_description}
            </DialogDescription>
          </DialogHeader>
          <EventForm
            defaultEvent={defaultEvent}
            onSubmit={handleSubmit}
            open={open}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
};
