import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import useVerify from "@/hooks/use-verify";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Select from "@/components/general-components/Select";
import PageHeader from "@/components/general-components/PageHeader";
import ListCard from "@/components/general-components/ListCard";
import ListFooter from "@/components/general-components/ListFooter";
import DataTable, { DataColumn, EmptyState } from "@/components/general-components/DataTable";
import { errorMessage } from "../../comercial/-shared/commercial";
import { STATUS_LABEL, UsageByBot, UsageSummary, aiApi, brl, dateTimeBr, fxNote } from "../-shared/bots";

interface AuditRow { id: number; createdAt: string; user: string; origin: string; bot: string | null; tool: string; title: string; status: string; input: unknown; outputSummary: string | null; durationMs: number; autoApproved?: boolean }

export const Route = createFileRoute("/_authenticated/bots/_admin/auditoria")({
  component: AuditPage,
});

const ORIGIN: Record<string, string> = { bots: "Área de Bots", mcp: "App de IA (MCP)", schedule: "Agendamento" };
const STATUS_CLASS: Record<string, string> = {
  ok: "text-emerald-700 dark:text-emerald-400", pending: "text-amber-700 dark:text-amber-400", refused: "text-muted-foreground",
  denied: "text-rose-700 dark:text-rose-400", error: "text-rose-700 dark:text-rose-400",
};

const COLUMNS: DataColumn<AuditRow>[] = [
  { id: "when", header: "Quando", cell: (row) => <span className="whitespace-nowrap tabular-nums">{dateTimeBr(row.createdAt)}</span> },
  { id: "user", header: "Quem", cell: (row) => <span className="whitespace-nowrap">{row.user}</span> },
  { id: "origin", header: "Origem", cell: (row) => <span className="whitespace-nowrap text-muted-foreground">{ORIGIN[row.origin] ?? row.origin}</span> },
  { id: "bot", header: "Bot", cell: (row) => row.bot ?? <span className="text-muted-foreground">—</span> },
  { id: "title", header: "O quê", className: "min-w-[220px]", cell: (row) => <p className="truncate max-w-[24rem]">{row.title}</p> },
  {
    id: "status", header: "Resultado", cell: (row) => (
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        <span className={`font-medium ${STATUS_CLASS[row.status] ?? ""}`}>{STATUS_LABEL[row.status] ?? row.status}</span>
        {/* feito sozinho por uma regra de confiança, sem o clique */}
        {row.autoApproved && <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">sozinho</span>}
      </span>
    ),
  },
];

/** Tudo que os bots e os apps de IA fizeram, com quem pediu, e o gasto do mês com IA. */
function AuditPage() {
  const { can } = useVerify();
  const [page, setPage] = useState(0);
  const [origin, setOrigin] = useState("");
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState<AuditRow | null>(null);
  const enabled = can("view_auditoria_bots");
  const usage = useQuery({ queryKey: ["aiUsage"], enabled, queryFn: () => aiApi.get<UsageSummary>("usage") });
  const byBot = useQuery({ queryKey: ["aiUsageByBot"], enabled, queryFn: () => aiApi.get<UsageByBot>("usage/bots") });
  const audit = useQuery({ queryKey: ["aiAudit", page, origin, status], enabled, queryFn: () => aiApi.get<{ total: number; rows: AuditRow[] }>("audit", { page, origin: origin || undefined, status: status || undefined }) });
  if (!enabled) return null;

  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <PageHeader className="mb-0" title="Auditoria e gasto" description="Cada consulta e cada ação feita por um bot, por um app de IA conectado ou por um agendamento, com quem pediu. E quanto a IA custou neste mês." />
      {usage.data && (
        <div className="rounded-card border bg-card p-3 sm:p-4">
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <p className="text-xs text-muted-foreground">Gasto em {usage.data.month}</p>
              <p className="text-2xl font-bold">{brl(usage.data.spent, usage.data.fx)}</p>
            </div>
            <div className="min-w-48 flex-1">
              <p className="text-xs text-muted-foreground">Teto mensal: {brl(usage.data.budget, usage.data.fx)} {usage.data.percent !== null ? `(${usage.data.percent}%)` : ""}</p>
              <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-muted">
                <div className={`h-full ${Number(usage.data.percent) >= 90 ? "bg-destructive" : "bg-primary"}`} style={{ width: `${Math.min(100, usage.data.percent ?? 0)}%` }} />
              </div>
            </div>
          </div>
          {usage.data.rows.length > 0 && (
            <>
            {/* celular: um cartão por modelo, sem tabela larga */}
            <ul className="mt-4 grid gap-2 text-xs sm:hidden">
              {usage.data.rows.map((row) => (
                <li key={`${row.provider}-${row.model}`} className="rounded-lg border p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 break-words font-medium">{row.provider} · {row.model}</p>
                    <p className="shrink-0 font-semibold tabular-nums">{brl(row.costUsd, usage.data.fx)}</p>
                  </div>
                  <p className="mt-1 text-muted-foreground">{row.calls} {row.calls === 1 ? "chamada" : "chamadas"} · tokens {row.inputTokens.toLocaleString("pt-BR")} / {row.outputTokens.toLocaleString("pt-BR")}</p>
                </li>
              ))}
            </ul>
            <table className="mt-4 hidden w-full text-xs sm:table">
              <thead><tr className="text-left text-muted-foreground"><th className="py-1">Modelo</th><th>Chamadas</th><th>Tokens (entrada / saída)</th><th className="text-right">Custo</th></tr></thead>
              <tbody>{usage.data.rows.map((row) => <tr key={`${row.provider}-${row.model}`} className="border-t"><td className="py-1">{row.provider} · {row.model}</td><td>{row.calls}</td><td>{row.inputTokens.toLocaleString("pt-BR")} / {row.outputTokens.toLocaleString("pt-BR")}</td><td className="text-right">{brl(row.costUsd, usage.data.fx)}</td></tr>)}</tbody>
            </table>
            </>
          )}
          {byBot.data && byBot.data.rows.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-medium">Por bot</p>
              {/* celular: um cartão por bot */}
              <ul className="mt-1 grid gap-2 text-xs sm:hidden">
                {byBot.data.rows.map((row) => {
                  const steps = row.kind === "bot" || row.kind === "schedule";
                  return (
                    <li key={`${row.kind}-${row.botId ?? row.label}`} className="rounded-lg border p-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 break-words font-medium">{row.label}</p>
                        <p className="shrink-0 font-semibold tabular-nums">{brl(row.costUsd, byBot.data.fx)}</p>
                      </div>
                      {(row.kind === "bot" && row.economyMode) || row.budgetUsd ? (
                        <p className="mt-0.5 break-words text-muted-foreground">
                          {row.kind === "bot" && row.economyMode ? `econômico: ${row.economyModel}` : null}
                          {row.kind === "bot" && row.economyMode && row.budgetUsd ? " · " : null}
                          {row.budgetUsd ? `teto ${brl(row.budgetUsd, byBot.data.fx)}` : null}
                        </p>
                      ) : null}
                      <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
                        <div><dt className="text-muted-foreground">Respostas</dt><dd className="tabular-nums">{row.kind === "mcp" ? `${row.runs} ações` : row.kind === "other" ? "—" : row.runs}</dd></div>
                        <div><dt className="text-muted-foreground">Idas (principal / econ.)</dt><dd className="tabular-nums">{steps ? `${row.primarySteps} / ${row.economySteps}` : "—"}</dd></div>
                        <div><dt className="text-muted-foreground">Escaladas</dt><dd className="tabular-nums">{steps ? row.escalations : "—"}</dd></div>
                        <div><dt className="text-muted-foreground">No econômico</dt><dd className="tabular-nums">{row.economyCostUsd ? brl(row.economyCostUsd, byBot.data.fx) : "—"}</dd></div>
                      </dl>
                    </li>
                  );
                })}
              </ul>
              <div className="hidden overflow-x-auto sm:block">
              <table className="mt-1 w-full min-w-[640px] text-xs">
                <thead><tr className="text-left text-muted-foreground"><th className="py-1">Bot</th><th>Respostas</th><th>Idas ao modelo (principal / econômico)</th><th>Escaladas</th><th className="text-right">No econômico</th><th className="text-right">Custo</th></tr></thead>
                <tbody>{byBot.data.rows.map((row) => (
                  <tr key={`${row.kind}-${row.botId ?? row.label}`} className="border-t">
                    <td className="py-1">{row.label}{row.kind === "bot" && row.economyMode ? <span className="text-muted-foreground"> · econômico: {row.economyModel}</span> : null}{row.budgetUsd ? <span className="text-muted-foreground"> · teto {brl(row.budgetUsd, byBot.data.fx)}</span> : null}</td>
                    <td>{row.kind === "mcp" ? `${row.runs} ações` : row.kind === "other" ? "—" : row.runs}</td>
                    <td>{row.kind === "bot" || row.kind === "schedule" ? `${row.primarySteps} / ${row.economySteps}` : "—"}</td>
                    <td>{row.kind === "bot" || row.kind === "schedule" ? row.escalations : "—"}</td>
                    <td className="text-right">{row.economyCostUsd ? brl(row.economyCostUsd, byBot.data.fx) : "—"}</td>
                    <td className="text-right">{brl(row.costUsd, byBot.data.fx)}</td>
                  </tr>
                ))}</tbody>
              </table>
              </div>
            </div>
          )}
          <p className="mt-3 break-words text-[11px] text-muted-foreground">Estimativa pela tabela de preços do sistema (em dólar), convertida para reais: {fxNote(usage.data.fx)}; dá para fixar outra cotação em Configurar bots → Economia. O teto, o aviso e o que acontece ao estourar (parar ou passar para o econômico) ficam em Configurar bots → Economia; a variável AI_MONTHLY_BUDGET_USD do servidor, se existir, é o limite superior. "Escaladas" são passos que o econômico quis gravar e o principal refez.</p>
        </div>
      )}
      <ListCard>
        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
          <div className="w-full sm:w-56"><Select name="auditOrigin" clearable options={Object.entries(ORIGIN).map(([id, name]) => ({ id, name }))} state={origin} onChange={(_, value) => { setOrigin(String(value ?? "")); setPage(0); }} placeholder="Todas as origens" /></div>
          <div className="w-full sm:w-56"><Select name="auditStatus" clearable options={Object.entries(STATUS_LABEL).filter(([id]) => id !== "running").map(([id, name]) => ({ id, name }))} state={status} onChange={(_, value) => { setStatus(String(value ?? "")); setPage(0); }} placeholder="Todos os resultados" /></div>
        </div>
        <DataTable rows={audit.data?.rows} columns={COLUMNS} getRowId={(row) => row.id} ariaLabel="Auditoria" minWidth={820}
          loading={audit.isLoading} error={audit.error ? errorMessage(audit.error) : null} onRetry={() => audit.refetch()}
          onRowClick={setOpen} empty={<EmptyState title="Nada registrado." />} />
        <ListFooter total={audit.data?.total ?? 0} page={page} limit={50} limits={[50]} onPageChange={setPage} />
      </ListCard>

      {open && (
        <Dialog open onOpenChange={(isOpen) => { if (!isOpen) setOpen(null); }}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{open.title}</DialogTitle>
              <DialogDescription>{dateTimeBr(open.createdAt)} · {open.user} · {ORIGIN[open.origin] ?? open.origin}{open.bot ? ` · ${open.bot}` : ""}</DialogDescription>
            </DialogHeader>
            <div className="text-xs">
              <p className="font-medium">Ferramenta: {open.tool} · {open.durationMs} ms</p>
              <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-muted/40 p-2">{JSON.stringify(open.input, null, 2)}</pre>
              {open.outputSummary && <p className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap text-muted-foreground">{open.outputSummary}</p>}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
