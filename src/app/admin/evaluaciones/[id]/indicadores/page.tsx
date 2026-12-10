import { PrintHeader } from "@/components/Logo";
import { notFound } from "next/navigation";
import { canSeeCompany, requireUser, isClient } from "@/lib/auth";
import { DIMENSIONS, MIN_GROUP, loadDashboard } from "@/lib/results";
import { GUIDES } from "@/lib/nom035/guides";
import Dashboard from "@/components/dashboard/Dashboard";
import PrintButton from "@/components/PrintButton";
import EvalHeader from "@/components/EvalHeader";
import PeriodName from "@/components/PeriodName";

export const dynamic = "force-dynamic";

export default async function IndicatorsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireUser();
  const data = await loadDashboard(id, { folio: !isClient(s) });
  if (!data || !canSeeCompany(s, data.evaluation.companyId)) notFound();
  const ev = data.evaluation;
  return (
    <div className="space-y-4">
      <PrintHeader>NOM-035-STPS-2018 · Tablero de resultados<br />{ev.company} · {ev.workplace}<br />Impreso el {new Date().toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" })}</PrintHeader>
      <EvalHeader ev={{ id: ev.id, name: ev.name, guide: ev.guide, includeGuideI: ev.includeGuideI, workplaceId: ev.workplaceId, workplaceName: ev.workplace, companyId: ev.companyId, companyName: ev.company }}
        active="tablero" canSeeConfidential={!isClient(s)} title={<>Tablero · <PeriodName name={ev.name} /></>} subtitle={`${ev.company} · ${ev.workplace} · ${GUIDES[ev.guide].name}`} right={<PrintButton />} />
      <Dashboard evaluation={ev} records={data.records} previous={data.previous} intervention={data.intervention} areaHeadcount={data.areaHeadcount} dimensions={DIMENSIONS} goals={data.goals}
        minGroup={MIN_GROUP} canSeeConfidential={!isClient(s)} />
    </div>
  );
}
