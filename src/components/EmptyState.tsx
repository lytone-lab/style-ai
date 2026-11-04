import Link from "next/link";

export default function EmptyState({
  title,
  body,
  actionHref,
  actionLabel,
}: {
  title: string;
  body: string;
  actionHref: string;
  actionLabel: string;
}) {
  return (
    <div className="flex flex-1 items-center justify-center p-8 text-center">
      <div className="flex max-w-[260px] flex-col items-center gap-3">
        <div className="flex h-16 w-16 items-center justify-center rounded-full border border-line bg-card text-muted">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </div>
        <h2 className="font-serif text-[24px] leading-tight">{title}</h2>
        <p className="text-[13px] text-muted">{body}</p>
        <Link
          href={actionHref}
          className="mt-2 inline-flex h-12 items-center justify-center rounded-full bg-ink px-6 text-[12px] font-black uppercase tracking-widest text-canvas active:scale-95"
        >
          {actionLabel}
        </Link>
      </div>
    </div>
  );
}
