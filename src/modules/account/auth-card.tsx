export function AuthCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-border/50 bg-card/80 p-6 shadow-lg">
        <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
        {children}
      </div>
    </div>
  );
}
