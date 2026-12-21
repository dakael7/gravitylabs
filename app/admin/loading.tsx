export default function AdminLoading() {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
      <div className="relative h-12 w-12">
        <div className="absolute inset-0 animate-spin rounded-full border-2 border-space-border border-t-indigo-primary" />
        <div className="absolute inset-2 animate-spin rounded-full border-2 border-transparent border-t-cyan-accent [animation-duration:1.5s] [animation-direction:reverse]" />
      </div>
      <p className="overline">Gravity Labs</p>
      <p className="text-sm text-muted">Cargando…</p>
    </div>
  );
}
