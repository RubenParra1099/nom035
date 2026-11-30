import Help from "@/components/ui/Help";
import Link from "next/link";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { createUser, toggleUser, updateUser } from "../actions";
import { textMatch } from "@/lib/text";

export const dynamic = "force-dynamic";

const ROLE_LABEL = { SUPERADMIN: "Administrador", CONSULTOR: "Consultor", CLIENTE: "Cliente (solo lectura)", CLIENTE_PRUEBA: "Cliente de prueba (sin descargas)" } as const;
const fmt = (d: Date) => d.toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const ROLE_HELP = "Administrador: todo, incluidos usuarios y eliminaciones. Consultor: clientes, evaluaciones, análisis y seguimiento; no administra usuarios. Cliente: solo consulta los resultados agregados de su empresa. Cliente de prueba: igual que Cliente, pero sin imprimir ni descargar PDF, Excel, Word o CSV.";

/** Solo administradores: el consultor no ve esta página ni puede dar de alta o editar usuarios. */
export default async function UsersPage({ searchParams }: { searchParams: Promise<{ edit?: string; error?: string; ok?: string; q?: string }> }) {
  const s = await requireUser(["SUPERADMIN"]);
  const q = await searchParams;
  const users = await db.query.users.findMany({ with: { company: true }, orderBy: [asc(schema.users.name)] });
  // Las empresas demo nunca se asignan a usuarios
  const companies = await db.query.companies.findMany({ where: eq(schema.companies.demo, false), orderBy: [asc(schema.companies.name)] });
  const text = (q.q ?? "").trim().slice(0, 100);
  const shown = users.filter((u) => textMatch(text, u.name, u.email, u.company?.name, ROLE_LABEL[u.role]));
  const editing = q.edit ? users.find((u) => u.id === q.edit) : undefined;
  // Cada inicio de sesión queda en la bitácora (action = "login")
  const logins = await db.select({ uid: schema.auditLogs.userId, n: sql<number>`count(*)::int`, last: sql<Date>`max(${schema.auditLogs.createdAt})` })
    .from(schema.auditLogs).where(eq(schema.auditLogs.action, "login")).groupBy(schema.auditLogs.userId);
  const loginOf = (id: string) => logins.find((l) => l.uid === id);
  const recent = editing
    ? await db.select({ at: schema.auditLogs.createdAt }).from(schema.auditLogs)
        .where(and(eq(schema.auditLogs.action, "login"), eq(schema.auditLogs.userId, editing.id)))
        .orderBy(desc(schema.auditLogs.createdAt)).limit(10)
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">Usuarios<Help id="usuarios" /></h1>
        <p className="text-sm text-gray-500">Solo los administradores pueden dar de alta, editar o desactivar usuarios.</p>
      </div>
      {q.error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{q.error}</div>}
      {q.ok && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800">Cambios guardados.</div>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card overflow-x-auto lg:col-span-2">
          <form action="/admin/usuarios" role="search" className="flex flex-wrap items-center gap-2 border-b border-line p-3">
            <input type="search" name="q" defaultValue={text} placeholder="Buscar por nombre, correo, empresa o rol" aria-label="Buscar usuario" className="input max-w-sm flex-1 py-1.5 text-sm" />
            <button className="btn-secondary py-1.5 text-sm">Buscar</button>
            {text && <Link href="/admin/usuarios" className="text-sm font-medium text-brand-700 hover:underline">Quitar</Link>}
            <span className="ml-auto text-xs text-gray-500">{shown.length} de {users.length} usuarios</span>
          </form>
          <table className="w-full">
            <thead className="border-b border-gray-100"><tr><th className="th">Nombre</th><th className="th">Rol</th><th className="th">Empresa</th><th className="th text-right">Accesos</th><th className="th"></th></tr></thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map((u) => (
                <tr key={u.id} className={`${u.active ? "" : "opacity-50"} ${editing?.id === u.id ? "bg-brand-50" : ""}`}>
                  <td className="td"><div className="font-medium">{u.name}{u.id === s.uid && <span className="ml-1.5 text-xs font-normal text-gray-400">(tú)</span>}</div><div className="text-xs text-gray-500">{u.email}</div></td>
                  <td className="td">{ROLE_LABEL[u.role]}{!u.active && <div className="text-xs text-gray-500">Inactivo</div>}</td>
                  <td className="td">{u.company?.name ?? "—"}</td>
                  <td className="td text-right">{(() => {
                    const l = loginOf(u.id);
                    return l ? <><div className="font-semibold tabular-nums">{l.n.toLocaleString("es-MX")}</div><div className="whitespace-nowrap text-xs text-gray-500">Último: {fmt(new Date(l.last))}</div></>
                      : <span className="text-xs text-gray-400">Nunca ha entrado</span>;
                  })()}</td>
                  <td className="td">
                    <div className="flex items-center justify-end gap-3">
                      <Link href={`/admin/usuarios?edit=${u.id}${text ? `&q=${encodeURIComponent(text)}` : ""}`} className="text-sm font-medium text-brand-700 hover:underline">Editar</Link>
                      {u.id !== s.uid && (
                        <form action={toggleUser}><input type="hidden" name="id" value={u.id} />
                          <button className="text-sm text-gray-600 hover:underline">{u.active ? "Desactivar" : "Activar"}</button></form>)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {editing ? (
          <form action={updateUser} className="card space-y-3 border-brand-600 p-5" key={editing.id}>
            <div className="flex items-center justify-between"><h2 className="font-semibold">Editar usuario</h2><Link href="/admin/usuarios" className="text-sm text-gray-500 hover:underline">Cancelar</Link></div>
            <input type="hidden" name="id" value={editing.id} />
            <div><label className="label">Nombre</label><input name="name" className="input" defaultValue={editing.name} required minLength={2} /></div>
            <div><label className="label">Correo</label><input name="email" type="email" className="input" defaultValue={editing.email} required /></div>
            <div><label className="label">Nueva contraseña</label><input name="password" type="password" minLength={8} className="input" placeholder="Dejar vacío para no cambiarla" autoComplete="new-password" /></div>
            <div><label className="label">Rol</label>
              <select name="role" className="input" defaultValue={editing.role} disabled={editing.id === s.uid}>
                <option value="CONSULTOR">Consultor</option><option value="CLIENTE">Cliente (solo lectura)</option><option value="CLIENTE_PRUEBA">Cliente de prueba (sin descargas)</option><option value="SUPERADMIN">Administrador</option>
              </select>
              {editing.id === s.uid && <><input type="hidden" name="role" value="SUPERADMIN" /><p className="mt-1 text-xs text-gray-500">No puedes cambiar tu propio rol.</p></>}
            </div>
            <div><label className="label">Empresa (solo para Cliente y Cliente de prueba)</label>
              <select name="companyId" className="input" defaultValue={editing.companyId ?? ""}>
                <option value="">—</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></div>
            <p className="text-xs text-gray-500">{ROLE_HELP}</p>
            <button className="btn-primary w-full">Guardar cambios</button>
            <div className="border-t border-line pt-3">
              <h3 className="text-sm font-semibold">Accesos al sistema <span className="font-normal tabular-nums text-gray-500">{loginOf(editing.id)?.n ?? 0}</span></h3>
              {recent.length ? (
                <ul className="mt-1 space-y-0.5 text-xs text-gray-600">{recent.map((r, i) => <li key={i}>{fmt(r.at)}</li>)}</ul>
              ) : <p className="mt-1 text-xs text-gray-500">Este usuario aún no ha iniciado sesión.</p>}
              {recent.length === 10 && <p className="mt-1 text-[11px] text-gray-400">Se muestran los 10 más recientes.</p>}
            </div>
          </form>
        ) : (
          <form action={createUser} className="card space-y-3 p-5">
            <h2 className="font-semibold">Nuevo usuario</h2>
            <div><label className="label">Nombre</label><input name="name" className="input" required /></div>
            <div><label className="label">Correo</label><input name="email" type="email" className="input" required /></div>
            <div><label className="label">Contraseña inicial</label><input name="password" type="password" minLength={8} className="input" required autoComplete="new-password" /></div>
            <div><label className="label">Rol</label>
              <select name="role" className="input" defaultValue="CONSULTOR">
                <option value="CONSULTOR">Consultor</option><option value="CLIENTE">Cliente (solo lectura)</option><option value="CLIENTE_PRUEBA">Cliente de prueba (sin descargas)</option><option value="SUPERADMIN">Administrador</option>
              </select></div>
            <div><label className="label">Empresa (solo para Cliente y Cliente de prueba)</label>
              <select name="companyId" className="input" defaultValue="">
                <option value="">—</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></div>
            <p className="text-xs text-gray-500">{ROLE_HELP}</p>
            <button className="btn-primary w-full">Crear usuario</button>
          </form>
        )}
      </div>
    </div>
  );
}
