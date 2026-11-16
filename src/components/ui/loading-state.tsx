import logo from "../../assets/logo.svg";

/** Shared feedback for session checks, ledger hydration, and lazy routes. */
export function LoadingState({
  label = "Loading…",
  fullScreen = false,
}: {
  label?: string;
  fullScreen?: boolean;
}) {
  const content = (
    <div role="status" aria-live="polite" className="flex flex-col items-center gap-5 text-center">
      {fullScreen && <img src={logo} alt="" className="size-12 rounded-xl" />}
      <div aria-hidden="true" className="loading-track h-1 w-32 overflow-hidden rounded-full bg-sand-4">
        <div className="loading-track-bar h-full w-1/2 rounded-full bg-teal-9" />
      </div>
      <p className="text-sm font-medium text-sand-11">{label}</p>
    </div>
  );
  return fullScreen ? (
    <main className="flex min-h-screen items-center justify-center bg-sand-1 p-8 text-sand-12">
      {content}
    </main>
  ) : (
    content
  );
}

export function PageLoadingState() {
  return (
    <div className="min-h-[480px]" aria-busy="true">
      <div aria-hidden="true" className="space-y-8">
        <div className="space-y-3">
          <div className="h-7 w-48 rounded bg-sand-4" />
          <div className="h-4 w-72 rounded bg-sand-3" />
        </div>
        <div className="rounded-xl border border-sand-5 p-6">
          {["w-3/4", "w-full", "w-5/6", "w-2/3"].map((width, index) => (
            <div key={index} className="flex h-14 items-center border-b border-sand-4 last:border-0">
              <div className={`h-3 rounded bg-sand-3 ${width}`} />
            </div>
          ))}
        </div>
      </div>
      <div className="pt-10">
        <LoadingState label="Loading page…" />
      </div>
    </div>
  );
}
