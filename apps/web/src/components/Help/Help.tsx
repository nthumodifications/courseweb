import { ArrowUpRight, HelpCircle } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { localizedRoutePath } from "@/types/locale";
import { ROUTE_PATHS } from "@/routerPaths";
import { COURSE_SEARCH_PREVIEW } from "../Changelog/previews/sampleData";
import Intro from "./Intro";
import Courses, { Details } from "./Courses";
import Timetable from "./Tools";
import Dashboard from "./Dashboard";
import Bus from "./Bus";
import Sync from "./Dev";
import useDictionary from "@/dictionaries/useDictionary";
import { useState, useEffect, ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  useSidebar,
  DialogTrigger,
  Button,
  cn,
} from "@courseweb/ui";

import { useLocalStorage } from "usehooks-ts";
import { rememberPostSigninRedirect } from "@/lib/credentialStorage";

import { useAuth } from "react-oidc-context";
const Help = ({ children }: { children?: ReactNode }) => {
  const { help } = useDictionary();
  const { lang } = useParams();
  const { setOpenMobile } = useSidebar();
  const slides = [
    { ...help.intro, Preview: Intro, path: "apps" },
    { ...help.courses, Preview: Courses, path: ROUTE_PATHS.courses },
    { ...help.timetable, Preview: Timetable, path: ROUTE_PATHS.timetable },
    {
      ...help.details,
      Preview: Details,
      path: `${ROUTE_PATHS.courses}/${encodeURIComponent(COURSE_SEARCH_PREVIEW.raw_id)}`,
    },
    { ...help.dashboard, Preview: Dashboard, path: "today" },
    { ...help.bus, Preview: Bus, path: ROUTE_PATHS.bus },
    { ...help.sync, Preview: Sync },
  ];
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [hasVisitedBefore, setHasVisitedBefore] = useLocalStorage(
    "hasVisitedBefore",
    false,
  );

  useEffect(() => {
    if (!hasVisitedBefore) {
      setOpen(true);
    }
  }, [hasVisitedBefore]);

  useEffect(() => {
    if (open) {
      setPage(0);
    } else {
      // wait for 2 seconds before setting hasVisitedBefore to true
      setTimeout(() => {
        setHasVisitedBefore(true);
      }, 2000);
    }
  }, [open]);

  const { signinRedirect } = useAuth();

  const handleLogin = () => {
    // Remember the current page for the sign-in callback.
    rememberPostSigninRedirect(window.location.pathname);
    signinRedirect();
  };

  const slide = slides[page];
  const last = slides.length - 1;
  const move = (offset: number) =>
    setPage((current) => Math.min(last, Math.max(0, current + offset)));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {children ?? (
          <Button
            aria-label={help.button}
            size="sm"
            variant="outline"
            className="flex gap-1"
            onClick={() => setOpen(true)}
          >
            <HelpCircle size="16" />
            <span className="hidden md:inline-block">{help.button}</span>
          </Button>
        )}
      </DialogTrigger>
      <DialogContent
        className="top-auto bottom-0 outline-none max-h-[calc(100dvh-env(safe-area-inset-top))] max-w-none translate-y-0 overflow-y-auto rounded-t-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] motion-reduce:!animate-none sm:bottom-auto sm:top-1/2 sm:max-h-[90dvh] sm:max-w-lg sm:-translate-y-1/2 sm:rounded-xl sm:p-6"
        onKeyDown={(event) => {
          if (event.altKey || event.metaKey || event.ctrlKey) return;
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            move(event.key === "ArrowRight" ? 1 : -1);
          }
        }}
      >
        <div className="flex items-center gap-2 pr-6 text-xs text-muted-foreground">
          <span className="tabular-nums">
            {page + 1} / {slides.length}
          </span>
          {slides.map((item, i) => (
            <span
              key={item.title}
              aria-hidden
              className={cn(
                "h-2 rounded-full",
                page === i ? "w-6 bg-primary" : "w-2 bg-border",
              )}
            />
          ))}
        </div>
        <div
          aria-hidden="true"
          {...{ inert: "" }}
          className="grid min-h-52 place-items-center rounded-xl bg-muted p-3 text-xs"
        >
          <div className="w-full max-w-sm">
            <slide.Preview />
          </div>
        </div>
        <div aria-live="polite" aria-atomic="true" className="space-y-2">
          <DialogTitle className="text-xl leading-snug">
            {slide.title}
          </DialogTitle>
          <DialogDescription className="leading-relaxed">
            {slide.description}
          </DialogDescription>
        </div>
        {"path" in slide ? (
          <Link
            className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline"
            to={localizedRoutePath(lang, slide.path)}
            onClick={() => {
              setOpen(false);
              setOpenMobile(false);
            }}
          >
            {slide.action}
            <ArrowUpRight size={16} />
          </Link>
        ) : (
          <Button onClick={handleLogin}>{help.login}</Button>
        )}
        <div className="flex items-center gap-2 border-t pt-3">
          {page < last && (
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {help.skip}
            </Button>
          )}
          <div className="ml-auto flex gap-2">
            <Button variant="outline" disabled={!page} onClick={() => move(-1)}>
              {help.prev}
            </Button>
            <Button
              variant={page === last ? "secondary" : "default"}
              onClick={() => (page === last ? setOpen(false) : move(1))}
            >
              {page === last ? help.jump : help.next}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
export default Help;
