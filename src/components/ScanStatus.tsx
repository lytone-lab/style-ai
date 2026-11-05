"use client";

export default function ScanStatus({
  slow,
  stuck,
  onRetry,
  onCancel,
}: {
  slow: boolean;
  stuck: boolean;
  onRetry: () => void;
  onCancel: () => void;
}) {
  if (!slow && !stuck) return null;
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-md px-6"
      style={{ paddingBottom: "calc(2rem + env(safe-area-inset-bottom))" }}
    >
      <div className="rounded-card border border-night-line bg-night p-4 text-center text-white">
        <p className="text-[12px] font-black uppercase tracking-widest">
          {stuck ? "This is taking too long" : "Still working..."}
        </p>
        {stuck && (
          <div className="mt-3 flex gap-3">
            <button
              onClick={onCancel}
              className="h-12 flex-1 rounded-full border border-night-line text-[12px] font-black uppercase tracking-widest text-white active:scale-95"
            >
              Cancel
            </button>
            <button
              onClick={onRetry}
              className="h-12 flex-1 rounded-full bg-white text-[12px] font-black uppercase tracking-widest text-black active:scale-95"
            >
              Retry
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
