import { useSearchParams } from "react-router-dom";
import { useState } from "react";
import Calendar from "@/components/Calendar/Calendar";
import UpcomingEvents from "./UpcomingEvents";
import OthersTimetablePanel, {
  type OverlayEntry,
} from "./OthersTimetablePanel";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Badge,
  Button,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@courseweb/ui";
import { useSavedTimetables } from "@/hooks/useSavedTimetables";
import { Users } from "lucide-react";
import useDictionary from "@/dictionaries/useDictionary";

const CalendarPage = () => {
  const [activeOverlays, setActiveOverlays] = useState<OverlayEntry[]>([]);
  const { totalUnread } = useSavedTimetables();
  const dict = useDictionary();
  const [params] = useSearchParams();
  const list = params.get("view") === "upcoming";

  return (
    <div className="md:pr-8 w-full">
      <div className="flex flex-row-reverse gap-6 h-full">
        <Calendar
          overlays={activeOverlays}
          tools={
            <div className="xl:hidden">
              <Sheet>
                <SheetTrigger asChild>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="gap-1.5"
                    aria-label={dict.calendar.tabs.others_timetables}
                  >
                    <Users className="size-4" />
                    <span className="hidden sm:inline">
                      {dict.calendar.tabs.others}
                    </span>
                    {totalUnread > 0 && (
                      <Badge variant="destructive" className="h-4 text-xs px-1">
                        {totalUnread}
                      </Badge>
                    )}
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-80 p-1 flex flex-col">
                  <SheetHeader className="p-4">
                    <SheetTitle>
                      {dict.calendar.tabs.others_timetables}
                    </SheetTitle>
                  </SheetHeader>
                  <div className="flex-1 overflow-auto p-4 pt-2">
                    <OthersTimetablePanel
                      activeOverlays={activeOverlays}
                      onOverlayChange={setActiveOverlays}
                    />
                  </div>
                </SheetContent>
              </Sheet>
            </div>
          }
        />
        {!list && (
          <div className="hidden xl:flex xl:flex-col xl:w-72 xl:shrink-0 h-[calc(100dvh-10rem)]">
            <Tabs defaultValue="upcoming" className="flex flex-col h-full">
              <TabsList className="w-full mb-4">
                <TabsTrigger value="upcoming" className="flex-1">
                  {dict.calendar.tabs.upcoming}
                </TabsTrigger>
                <TabsTrigger value="others" className="flex-1">
                  {dict.calendar.tabs.others}
                  {totalUnread > 0 && (
                    <Badge
                      variant="destructive"
                      className="ml-1 h-4 text-xs px-1"
                    >
                      {totalUnread}
                    </Badge>
                  )}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="upcoming" className="flex-1 overflow-hidden">
                <UpcomingEvents />
              </TabsContent>
              <TabsContent value="others" className="flex-1 overflow-auto">
                <OthersTimetablePanel
                  activeOverlays={activeOverlays}
                  onOverlayChange={setActiveOverlays}
                />
              </TabsContent>
            </Tabs>
          </div>
        )}
      </div>
    </div>
  );
};

export default CalendarPage;
