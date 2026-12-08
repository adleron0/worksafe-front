import { clickableRow } from "@/utils/clickable-row";
import tailwindUtils from "@/utils/tailwind.utils";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import Icon from "@/components/general-components/Icon";
import PageHeader from "@/components/general-components/PageHeader";
import ListCard from "@/components/general-components/ListCard";
import DataTable, { EmptyState } from "@/components/general-components/DataTable";
import { dateBr, errorMessage } from "../../comercial/-shared/commercial";
import { ORDERS_ABILITY, RDO_PERMISSION } from "../-shared/orders";
import { recentReportColumns } from "./-components/recentReportColumns";
import { RECENT_REPORTS_KEY, RecentReports, ReportStatusBadge, WEATHER_OPTIONS, hoursText, reportsApi } from "../-shared/reports";

export const Route = createFileRoute("/_authenticated/servicos/_ordens/diario-de-obra")({
  component: DiaryPage,
});

/** A tela do encarregado: as obras em andamento, com o RDO de hoje a um toque, e os últimos RDOs. */
function DiaryPage() {
  const { can } = useVerify();
  const navigate = useNavigate();
  const { data, isLoading, error } = useQuery({ queryKey: [RECENT_REPORTS_KEY], queryFn: () => reportsApi.get<RecentReports>("service-reports") });
  if (!can(`view_${ORDERS_ABILITY}`)) return null;
  const canEdit = can(RDO_PERMISSION);
  return (
    <>
      <PageHeader title="Diário de obra (RDO)" description="Lance o relatório de cada dia de obra: equipe, horas, o que foi feito e o avanço." />

      {error && <p className="my-4 text-destructive font-medium">Erro: {errorMessage(error)}</p>}
      {isLoading && <Skeleton className="h-24 w-full my-4" />}

      {data && (
        <>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Obras em andamento</h2>
          {data.running.length === 0 && <p className="rounded-card border bg-card p-4 text-sm text-muted-foreground">Nenhuma obra em execução. O RDO é liberado quando a execução da ordem de serviço é iniciada.</p>}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.running.map((order) => {
              const draft = order.todayReports.find((report) => report.status !== "fechado");
              const closed = order.todayReports.length > 0 && !draft;
              return (
                <div key={order.id} {...clickableRow()} className={`rounded-card border bg-card p-4 grid gap-2 hover:bg-card ${tailwindUtils.cardClickable}`}>
                  <div className="min-w-0">
                    <p className="font-medium truncate">{order.customer}</p>
                    <p className="text-sm text-muted-foreground truncate">
                      <Link to="/servicos/ordens-de-servico/$orderId" params={{ orderId: String(order.id) }} className="underline hover:text-foreground tabular-nums">{order.number}</Link> · {order.title}
                    </p>
                    <p className="text-xs text-muted-foreground">Começou em {dateBr(order.startedAt)}{order.plannedEnd ? ` · término previsto ${dateBr(order.plannedEnd)}` : ""}</p>
                    {order.location && <p className="text-xs text-muted-foreground truncate">{order.location}</p>}
                  </div>
                  {draft ? (
                    <Button asChild variant="outline"><Link to="/servicos/ordens-de-servico/$orderId/rdo/$reportId" params={{ orderId: String(order.id), reportId: String(draft.id) }}><Icon name="pencil" className="w-4 h-4 mr-1" /> Continuar o RDO de hoje</Link></Button>
                  ) : closed ? (
                    <p className="text-sm text-green-700 dark:text-green-400 flex items-center gap-1"><Icon name="check" className="w-4 h-4" /> RDO de hoje fechado</p>
                  ) : canEdit ? (
                    <Button asChild><Link to="/servicos/ordens-de-servico/$orderId/rdo/$reportId" params={{ orderId: String(order.id), reportId: "novo" }}><Icon name="plus" className="w-4 h-4 mr-1" /> RDO de hoje</Link></Button>
                  ) : <p className="text-sm text-muted-foreground">Sem RDO de hoje.</p>}
                </div>
              );
            })}
          </div>

          <h2 className="mt-6 mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">Últimos RDOs</h2>
          {/* no celular (abaixo de 600px) a tabela vira cartões: a tabela de 820px estourava a tela */}
          <ListCard className="hidden min-[600px]:flex">
            <DataTable rows={data.rows} columns={recentReportColumns} getRowId={(row) => row.id} ariaLabel="Últimos RDOs" minWidth={820}
              onRowClick={(row) => navigate({ to: "/servicos/ordens-de-servico/$orderId/rdo/$reportId", params: { orderId: String(row.orderId), reportId: String(row.id) } })}
              empty={<EmptyState title="Nenhum RDO lançado ainda." />} />
          </ListCard>
          <div className="grid gap-2 min-[600px]:hidden">
            {data.rows.length === 0 && <p className="rounded-card border bg-card p-4 text-sm text-muted-foreground">Nenhum RDO lançado ainda.</p>}
            {data.rows.map((row) => <RecentReportCard key={row.id} row={row} />)}
          </div>
        </>
      )}
    </>
  );
}

const WEATHER_ICON = Object.fromEntries(WEATHER_OPTIONS.map((option) => [option.id, option.icon]));

/** Um RDO em cartão, para o celular: dia, obra, avanço e situação; o toque abre o RDO. */
function RecentReportCard({ row }: { row: RecentReports["rows"][number] }) {
  const done = row.done ?? null;
  return (
    <Link to="/servicos/ordens-de-servico/$orderId/rdo/$reportId" params={{ orderId: String(row.orderId), reportId: String(row.id) }}
      className={`block rounded-card border bg-card p-3 ${tailwindUtils.cardClickable}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-1.5 font-medium tabular-nums">
          <Icon name={WEATHER_ICON[row.weather] ?? "sun"} className="w-4 h-4 shrink-0 text-muted-foreground" /> {dateBr(row.date)}
          {row.shift !== "integral" && <span className="text-xs font-normal text-muted-foreground">· {row.shiftLabel}</span>}
        </p>
        <ReportStatusBadge status={row.status} returned={!!row.returned} />
      </div>
      {row.order && (
        <p className="mt-1 text-sm truncate"><span className="tabular-nums text-muted-foreground">{row.order.number}</span> · {row.order.customer}</p>
      )}
      {row.order?.title && <p className="text-xs text-muted-foreground truncate">{row.order.title}</p>}
      <div className="mt-2 flex items-center gap-2">
        {done !== null ? (
          <>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Avanço da obra" aria-valuenow={Math.round(done)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, done))}%` }} />
            </div>
            <span className="text-xs tabular-nums text-muted-foreground shrink-0">{String(Math.round(done))}% da obra</span>
          </>
        ) : <span className="flex-1" />}
        <span className="text-xs tabular-nums text-muted-foreground shrink-0">{row.people} {row.people === 1 ? "pessoa" : "pessoas"} · {hoursText(row.hours)}</span>
      </div>
      {row.returned?.note && <p className="mt-1 text-xs text-red-700 dark:text-red-400 line-clamp-2">Corrigir: {row.returned.note}</p>}
    </Link>
  );
}
