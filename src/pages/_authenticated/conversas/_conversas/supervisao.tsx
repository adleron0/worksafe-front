import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import DataTable, { DataColumn } from "@/components/general-components/DataTable";
import Icon from "@/components/general-components/Icon";
import ListCard from "@/components/general-components/ListCard";
import PageHeader from "@/components/general-components/PageHeader";
import StatusBadge from "@/components/general-components/StatusBadge";
import { cn } from "@/lib/utils";
import { errorMessage } from "../../comercial/-shared/commercial";
import { CHAT_KEY, ContactAvatar, PAGES, chatApi, duration, useLiveInterval } from "../-shared/chat";

export const Route = createFileRoute("/_authenticated/conversas/_conversas/supervisao")({
  component: SupervisionPage,
});

interface TeamMember { userId: number; name: string; imageUrl: string | null; role: string; open: number; online: boolean; available: boolean }
interface PanelSector { id: number; name: string; color: string | null; distribution: string; maxPerAgent: number | null; waitGoalMin: number | null; closed: boolean; waiting: number; oldestMin: number | null; over: number; available: number; team: TeamMember[] }
interface Panel { sectors: PanelSector[]; alerts: { conversationId: number; name: string; sector: string; minutes: number }[]; trail: number }
interface SectorMetric { id: number; name: string; color: string | null; total: number; perDay: number; waitMedian: number | null; replyMedian: number | null; waitOverGoal: number | null; replyOverGoal: number | null; resolved: number; transferred: number; distributed: number; waitGoalMin: number | null; replyGoalMin: number | null }
interface PersonMetric { userId: number; name: string; total: number; replyMedian: number | null }
interface TrailMetric { id: number; name: string; total: number; ended: number; alone: number; alonePct: number | null; toPerson: number; noAnswer: number; byAi: number; medianSeconds: number | null; choices: { label: string; count: number }[]; dropped: { where: string; count: number }[] }
interface Metrics { days: number; sectors: SectorMetric[]; people: PersonMetric[]; trail: TrailMetric[] | null }

const mins = (value: number | null | undefined) => (value === null || value === undefined ? "—" : duration(value * 60));

/** Conversas → Supervisão: quem espera em cada setor, quem está disponível, e como as filas e a trilha andam. */
function SupervisionPage() {
  const refetchInterval = useLiveInterval(20000, 60000);
  const [days, setDays] = useState(7);
  const panel = useQuery({ queryKey: [CHAT_KEY, "supervision"], refetchInterval, retry: false, queryFn: () => chatApi.get<Panel>("supervision") });
  const metrics = useQuery({ queryKey: [CHAT_KEY, "supervision", "metrics", days], retry: false, enabled: !panel.error, queryFn: () => chatApi.get<Metrics>("supervision/metrics", { days }) });

  if (panel.error) {
    return (
      <>
        <PageHeader title="Supervisão" />
        <p className="rounded-card border bg-card p-4 text-sm text-muted-foreground">{errorMessage(panel.error)}</p>
      </>
    );
  }
  const data = panel.data;
  return (
    <>
      <PageHeader title="Supervisão" description="Quem está esperando em cada setor e quem pode atender agora. Atualiza sozinha." />

      {data && data.alerts.length > 0 && (
        <section className="mb-4 rounded-card border border-amber-500/40 bg-amber-500/5 p-3">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-amber-800 dark:text-amber-300"><Icon name="clock-alert" className="h-4 w-4" />Esperando além da meta</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {data.alerts.slice(0, 12).map((a) => (
              <Link key={a.conversationId} to={PAGES.inbox} search={{ conversa: a.conversationId } as never}
                className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs hover:bg-muted">
                <span className="font-medium">{a.name}</span><span className="text-muted-foreground">{a.sector} · {mins(a.minutes)}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {panel.isLoading && Array.from({ length: 3 }, (_, i) => <div key={i} className="h-44 animate-pulse rounded-card border bg-card" />)}
        {data?.sectors.map((sector) => <SectorCard key={sector.id} sector={sector} />)}
      </div>
      {data && data.trail > 0 && <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><Icon name="route" className="h-3.5 w-3.5" />{data.trail} {data.trail === 1 ? "conversa está" : "conversas estão"} na trilha de entrada agora.</p>}

      <div className="mt-8 mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Como as filas andaram</h2>
          <p className="text-xs text-muted-foreground">Medianas: metade das conversas foi mais rápida que isso.</p>
        </div>
        <div className="flex rounded-lg border bg-card p-0.5 text-xs font-medium">
          {[7, 30, 90].map((d) => (
            <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}
              className={cn("cursor-pointer rounded-md px-3 py-1 transition-colors", days === d ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{d} dias</button>
          ))}
        </div>
      </div>
      <SectorTable metrics={metrics.data} loading={metrics.isLoading} error={metrics.error ? errorMessage(metrics.error) : null} />
      {metrics.data && metrics.data.people.length > 0 && <PeopleTable people={metrics.data.people} />}
      {metrics.data?.trail && metrics.data.trail.length > 0 && (
        <>
          <h2 className="mt-8 mb-3 text-base font-semibold">Trilhas de entrada</h2>
          <div className="grid gap-3 lg:grid-cols-2">{metrics.data.trail.map((t) => <TrailCard key={t.id} trail={t} />)}</div>
        </>
      )}
    </>
  );
}

function SectorCard({ sector }: { sector: PanelSector }) {
  const late = sector.over > 0;
  return (
    <section className={cn("flex flex-col gap-3 rounded-card border bg-card p-4", late && "border-amber-500/50")}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-2 font-semibold"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: sector.color ?? "#94a3b8" }} /><span className="truncate">{sector.name}</span></span>
        {sector.closed ? <StatusBadge tone="neutral" pulse={false}>Fora do horário</StatusBadge> : sector.available ? <StatusBadge tone="success">{sector.available} {sector.available === 1 ? "disponível" : "disponíveis"}</StatusBadge> : <StatusBadge tone="warning">Ninguém disponível</StatusBadge>}
      </div>
      <div className="flex items-end gap-3">
        <span className="text-3xl font-bold tabular-nums leading-none">{sector.waiting}</span>
        <span className="pb-0.5 text-xs text-muted-foreground">
          {sector.waiting ? <>na fila · a mais antiga há <span className={cn("font-medium", late ? "text-amber-700 dark:text-amber-300" : "text-foreground")}>{mins(sector.oldestMin)}</span></> : "ninguém esperando"}
          {sector.waitGoalMin ? <span className="block">meta {mins(sector.waitGoalMin)}{late ? ` · ${sector.over} acima` : ""}</span> : null}
        </span>
      </div>
      {sector.team.length ? (
        <ul className="flex flex-col gap-1.5 border-t pt-3">
          {sector.team.map((m) => (
            <li key={m.userId} className="flex items-center gap-2 text-sm">
              <span className="relative"><ContactAvatar name={m.name} url={m.imageUrl} size={24} /><span className={cn("absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-card", m.available ? "bg-emerald-500" : m.online ? "bg-amber-400" : "bg-muted-foreground/40")} /></span>
              <span className={cn("min-w-0 flex-1 truncate", !m.online && "text-muted-foreground")}>{m.name}{m.role === "responsavel" && <span className="ml-1 text-[10px] text-muted-foreground">resp.</span>}</span>
              <span className="text-xs tabular-nums text-muted-foreground">{m.available ? "" : m.online ? "ausente · " : "fora · "}{m.open} {m.open === 1 ? "aberta" : "abertas"}{sector.maxPerAgent ? `/${sector.maxPerAgent}` : ""}</span>
            </li>
          ))}
        </ul>
      ) : <p className="border-t pt-3 text-xs text-amber-700 dark:text-amber-300">Ninguém na equipe deste setor.</p>}
    </section>
  );
}

function SectorTable({ metrics, loading, error }: { metrics?: Metrics; loading: boolean; error: string | null }) {
  const over = (pct: number | null) => (pct === null ? null : <span className={cn("text-[11px]", pct > 20 ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}> · {pct}% acima</span>);
  const columns: DataColumn<SectorMetric>[] = [
    { id: "name", header: "Setor", mobile: "title", cell: (s) => <span className="inline-flex items-center gap-2 font-medium"><span className="h-2 w-2 rounded-full" style={{ background: s.color ?? "#94a3b8" }} />{s.name}</span> },
    { id: "total", header: "Atendimentos", align: "right", cell: (s) => <span className="tabular-nums">{s.total}<span className="text-muted-foreground"> · {s.perDay.toLocaleString("pt-BR")}/dia</span></span> },
    { id: "wait", header: "Espera na fila", align: "right", cell: (s) => <span className="tabular-nums">{mins(s.waitMedian)}{over(s.waitOverGoal)}</span> },
    { id: "reply", header: "1ª resposta", align: "right", cell: (s) => <span className="tabular-nums">{mins(s.replyMedian)}{over(s.replyOverGoal)}</span> },
    { id: "done", header: "Resolvidos", align: "right", cell: (s) => <span className="tabular-nums">{s.resolved}{s.transferred ? <span className="text-muted-foreground"> · {s.transferred} transferidos</span> : null}</span> },
  ];
  return (
    <ListCard>
      <DataTable rows={metrics?.sectors} columns={columns} getRowId={(s) => s.id} ariaLabel="Setores no período" minWidth={640} loading={loading} error={error} />
    </ListCard>
  );
}

function PeopleTable({ people }: { people: PersonMetric[] }) {
  const columns: DataColumn<PersonMetric>[] = [
    { id: "name", header: "Pessoa", mobile: "title", cell: (p) => <span className="inline-flex items-center gap-2"><ContactAvatar name={p.name} size={24} />{p.name}</span> },
    { id: "total", header: "Atendimentos", align: "right", cell: (p) => <span className="tabular-nums">{p.total}</span> },
    { id: "reply", header: "1ª resposta depois de assumir", align: "right", cell: (p) => <span className="tabular-nums">{mins(p.replyMedian)}</span> },
  ];
  return (
    <div className="mt-3">
      <ListCard><DataTable rows={people} columns={columns} getRowId={(p) => p.userId} ariaLabel="Pessoas no período" minWidth={480} /></ListCard>
    </div>
  );
}

function TrailCard({ trail }: { trail: TrailMetric }) {
  const max = Math.max(1, ...trail.choices.map((c) => c.count));
  return (
    <section className="flex flex-col gap-3 rounded-card border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">{trail.name}</span>
        <span className="text-xs text-muted-foreground">{trail.total} {trail.total === 1 ? "conversa" : "conversas"}</span>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <Kpi value={trail.alonePct === null ? "—" : `${trail.alonePct}%`} label="resolvidas pelo menu" good />
        <Kpi value={String(trail.toPerson)} label="pediram uma pessoa" />
        <Kpi value={String(trail.noAnswer)} label="pararam de responder" />
      </div>
      {trail.choices.length > 0 && (
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Mais escolhidas</p>
          <ul className="flex flex-col gap-1">
            {trail.choices.map((c) => (
              <li key={c.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-xs">
                <span className="relative overflow-hidden rounded bg-muted/60 px-2 py-1">
                  <span className="absolute inset-y-0 left-0 bg-primary/15" style={{ width: `${(c.count / max) * 100}%` }} />
                  <span className="relative truncate">{c.label}</span>
                </span>
                <span className="w-8 text-right tabular-nums">{c.count}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {trail.dropped.length > 0 && (
        <div>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Onde pararam de responder</p>
          <ul className="flex flex-col gap-0.5 text-xs">{trail.dropped.map((d) => <li key={d.where} className="flex justify-between gap-2"><span className="truncate text-muted-foreground">{d.where}</span><span className="tabular-nums">{d.count}</span></li>)}</ul>
        </div>
      )}
      {trail.byAi > 0 && <p className="text-[11px] text-muted-foreground">{trail.byAi} {trail.byAi === 1 ? "foi encaminhada" : "foram encaminhadas"} pela IA, com a confirmação do cliente.</p>}
    </section>
  );
}
const Kpi = ({ value, label, good }: { value: string; label: string; good?: boolean }) => (
  <div className="rounded-lg bg-muted/50 px-2 py-2">
    <p className={cn("text-lg font-bold tabular-nums leading-tight", good && "text-primary")}>{value}</p>
    <p className="text-[11px] leading-tight text-muted-foreground">{label}</p>
  </div>
);
