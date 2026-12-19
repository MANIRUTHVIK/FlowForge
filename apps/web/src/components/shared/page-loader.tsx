export function PageLoader({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex h-full min-h-[300px] w-full flex-col items-center justify-center gap-3 p-8">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-neutral-950 border-t-transparent" />
      <p className="text-xs font-medium text-neutral-500">{label}</p>
    </div>
  );
}
