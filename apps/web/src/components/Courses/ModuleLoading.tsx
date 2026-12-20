export const ModuleLoading = () => (
  <div className="@container min-w-0 animate-pulse">
    <div className="grid min-w-0 gap-4 pb-6 @4xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-2 pb-2">
          <div className="h-4 w-36 rounded bg-muted" />
          <div className="h-7 w-2/3 rounded bg-muted" />
          <div className="h-4 w-1/2 rounded bg-muted" />
        </div>
        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <div className="h-5 w-24 rounded bg-muted" />
          <div className="h-4 w-full rounded bg-muted" />
          <div className="h-4 w-5/6 rounded bg-muted" />
        </div>
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <div className="h-5 w-28 rounded bg-muted" />
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="h-9 rounded bg-muted/60" />
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-col divide-y divide-border">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="flex gap-3 py-2">
            <div className="h-4 w-16 rounded bg-muted" />
            <div className="h-4 flex-1 rounded bg-muted" />
          </div>
        ))}
      </div>
    </div>
  </div>
);
