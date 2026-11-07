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
      <div className="rounded-card border border-[#E2DDD3] bg-[#FAF8F5]/95 p-4 text-center text-[#1A1714] shadow-[0_12px_40px_rgba(34,22,18,0.12)] backdrop-blur-md">
        <p className="text-sm font-semibold text-[#6B1D2C]">
          {stuck ? "This is taking too long" : "Still working..."}
        </p>
        {stuck && (
          <div className="mt-3 flex gap-3">
            <button
              onClick={onCancel}
              className="h-12 flex-1 rounded-card border border-[#D9D0C5] text-sm font-medium text-[#514A43] active:scale-95"
            >
              Cancel
            </button>
            <button
              onClick={onRetry}
              className="h-12 flex-1 rounded-card bg-[#6B1D2C] text-sm font-semibold text-[#FAF8F5] active:scale-95"
            >
              Retry
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
