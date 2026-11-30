"use client";
import Link from "next/link";
import { Logo } from "./Logo";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import ThemeToggle from "./ThemeToggle";

type Item = { href: string; label: string; icon: React.ReactNode; match: (p: string) => boolean };
const I = {
  building: <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3.5 17V4.5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1V17M12.5 8h3a1 1 0 0 1 1 1v8M2 17h16M6.5 6.5h3M6.5 9.5h3M6.5 12.5h3" strokeLinecap="round" /></svg>,
  chart: <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 17h14M5.5 14V9M10 14V4.5M14.5 14V7.5" strokeLinecap="round" /></svg>,
  bell: <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M5 8a5 5 0 0 1 10 0c0 4 1.5 5.5 1.5 5.5h-13S5 12 5 8ZM8.5 16.5a1.7 1.7 0 0 0 3 0" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  users: <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="7.5" cy="7" r="3" /><path d="M2 17c.6-3 2.8-4.5 5.5-4.5S12.4 14 13 17M13 4.2a3 3 0 0 1 0 5.6M15 12.8c1.6.6 2.6 2 3 4.2" strokeLinecap="round" /></svg>,
  shield: <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M10 2.5 4 4.8v4.6c0 3.7 2.6 6.6 6 8.1 3.4-1.5 6-4.4 6-8.1V4.8l-6-2.3Z" strokeLinejoin="round" /><path d="m7.3 10 1.9 1.9 3.6-3.8" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  book: <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M4 3.5h8.5a2 2 0 0 1 2 2V17H6a2 2 0 0 1-2-2V3.5ZM4 15a2 2 0 0 1 2-2h8.5M7.5 7h4M7.5 9.5h3" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  menu: <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 5h14M3 10h14M3 15h14" strokeLinecap="round" /></svg>,
  search: <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="8.5" cy="8.5" r="5" /><path d="m12.5 12.5 4.5 4.5" strokeLinecap="round" /></svg>,
  close: <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" /></svg>,
};

export default function AppShell({ user, role, isAdmin, alerts, logout, demo, children }: {
  user: string; role: string; isAdmin: boolean; alerts: number; logout: () => Promise<void>;
  /** Solo para usuarios con acceso a demos: estado del modo demo y acción para cambiarlo. */
  demo?: { on: boolean; toggle: () => Promise<void> };
  children: React.ReactNode;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const router = useRouter();
  // Ctrl+K (o ⌘K) enfoca el buscador general; si no está visible (móvil), abre la página de búsqueda
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) return;
      e.preventDefault();
      const box = [...document.querySelectorAll<HTMLInputElement>("input[data-global-search]")].find((el) => el.offsetParent);
      if (box) { box.focus(); box.select(); } else router.push("/admin/buscar");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);
  const items: Item[] = [
    { href: "/admin", label: "Empresas y evaluaciones", icon: I.building, match: (p) => p === "/admin" || p.startsWith("/admin/empresas") || p.startsWith("/admin/evaluaciones") || p.startsWith("/admin/centros") },
    { href: "/admin/alertas", label: "Alertas", icon: I.bell, match: (p: string) => p.startsWith("/admin/alertas") },
    ...(isAdmin ? [{ href: "/admin/cumplimiento", label: "Cumplimiento global", icon: I.shield, match: (p: string) => p.startsWith("/admin/cumplimiento") }] : []),
    { href: "/admin/comparativo", label: "Comparativo", icon: I.chart, match: (p: string) => p.startsWith("/admin/comparativo") },
    { href: "/admin/guias", label: "Guías de referencia", icon: I.book, match: (p: string) => p.startsWith("/admin/guias") },
    ...(isAdmin ? [{ href: "/admin/usuarios", label: "Usuarios", icon: I.users, match: (p: string) => p.startsWith("/admin/usuarios") }] : []),
  ];
  const initials = user.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const side = (
    <div className="flex h-full flex-col gap-6 p-4">
      <Link href="/admin" className="px-1" aria-label="NOM-035 · inicio"><Logo size={38} /></Link>
      <form action="/admin/buscar" role="search" className="relative">
        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400">{I.search}</span>
        <input type="search" name="q" data-global-search key={path} placeholder="Buscar trabajador, empresa…" aria-label="Buscar en la plataforma (Ctrl+K)" title="Ctrl+K"
          className="input py-1.5 pl-8 text-sm" />
      </form>
      <nav className="flex flex-col gap-1" aria-label="Principal">
        {items.map((it) => {
          const on = it.match(path);
          return (
            <Link key={it.href} href={it.href} aria-current={on ? "page" : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${on ? "bg-brand-50 text-brand-700" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"}`}>
              {it.icon}<span className="flex-1">{it.label}</span>
              {it.href === "/admin/alertas" && alerts > 0 && <span className="rounded-full px-1.5 py-0.5 text-[11px] font-bold" style={{ background: "var(--lv-muyalto)", color: "var(--lv-muyalto-ink)" }}>{alerts}</span>}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto space-y-3">
        {demo && (
          <form action={demo.toggle}>
            <button role="switch" aria-checked={demo.on}
              className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-sm font-medium transition ${demo.on ? "border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" : "border-line text-gray-600 hover:bg-gray-100"}`}>
              <span className="flex-1 text-left">Modo demo</span>
              <span className={`relative h-5 w-9 rounded-full transition ${demo.on ? "bg-amber-500" : "bg-gray-300"}`}>
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${demo.on ? "left-[18px]" : "left-0.5"}`} />
              </span>
            </button>
          </form>
        )}
        <ThemeToggle />
        <div className="flex items-center gap-3 rounded-lg border border-line p-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gray-100 text-xs font-semibold text-gray-700">{initials}</span>
          <span className="min-w-0 flex-1 leading-tight"><span className="block truncate text-sm font-medium text-ink">{user}</span><span className="block text-xs text-gray-500">{role}</span></span>
          <form action={logout}><button className="rounded px-1.5 py-1 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-900">Salir</button></form>
        </div>
      </div>
    </div>
  );
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen border-r border-line bg-surface lg:block print:hidden">{side}</aside>
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface px-4 py-2.5 lg:hidden print:hidden">
        <Link href="/admin" aria-label="NOM-035 · inicio"><Logo size={30} sub="" /></Link>
        <Link href="/admin/buscar" aria-label="Buscar" className="ml-auto rounded-lg p-2 text-gray-600 hover:bg-gray-100">{I.search}</Link>
        {alerts > 0 && <Link href="/admin/alertas" className="mr-2 rounded-full px-2 py-0.5 text-xs font-bold" style={{ background: "var(--lv-muyalto)", color: "var(--lv-muyalto-ink)" }}>{alerts} alertas</Link>}
        <button aria-label="Abrir menú" onClick={() => setOpen(true)} className="rounded-lg p-2 text-gray-600 hover:bg-gray-100">{I.menu}</button>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 bg-surface shadow-xl">
            <button aria-label="Cerrar menú" onClick={() => setOpen(false)} className="absolute right-3 top-3 rounded-lg p-2 text-gray-600 hover:bg-gray-100">{I.close}</button>
            {side}
          </div>
        </div>
      )}
      <main className="mx-auto w-full max-w-[1400px] px-4 py-6 lg:px-8">
        {demo?.on && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 print:hidden dark:bg-amber-950/40 dark:text-amber-100">
            <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold tracking-wide text-white">DEMO</span>
            Modo demo: solo se muestran las empresas de demostración. Los clientes reales están ocultos.
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
