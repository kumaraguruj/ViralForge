export function Sk({ className }: { className: string }) {
  return <div className={`vf-skeleton ${className}`} aria-hidden />;
}

export function ConsoleSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <Sk className="h-9 w-64" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{Array.from({ length: 5 }, (_, i) => <Sk key={i} className="h-28" />)}</div>
      <div className="glass rounded-2xl p-6">
        <div className="hidden gap-4 lg:flex">{Array.from({ length: 6 }, (_, i) => <Sk key={i} className="h-28 flex-1" />)}</div>
        <div className="space-y-3 lg:hidden">{Array.from({ length: 4 }, (_, i) => <Sk key={i} className="h-16" />)}</div>
        <Sk className="mt-6 h-16" />
      </div>
      <div className="grid gap-6 lg:grid-cols-3"><Sk className="h-80 lg:col-span-2" /><Sk className="h-80" /></div>
    </div>
  );
}
