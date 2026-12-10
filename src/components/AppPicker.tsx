import Link from "next/link";

/** Selector de aplicación (mes) para las páginas de informe y programa; no aparece al imprimir. */
export default function AppPicker({ path, apps, current }: { path: string; apps: [string, number][]; current?: string }) {
  if (apps.length < 2) return null;
  const pill = (active: boolean) => `rounded-full border px-3 py-1 text-sm ${active ? "border-brand-600 bg-brand-50 font-medium text-brand-700" : "border-line text-gray-600 hover:text-gray-900"}`;
  return (
    <nav aria-label="Aplicación" className="flex flex-wrap items-center gap-2 print:hidden">
      <span className="text-sm text-gray-500">Aplicación:</span>
      <Link href={path} className={pill(!current)}>Todas</Link>
      {apps.map(([label, n]) => (
        <Link key={label} href={`${path}?${new URLSearchParams({ app: label })}`} className={pill(current === label)}>{label} <span className="text-xs text-gray-400">({n})</span></Link>
      ))}
    </nav>
  );
}
