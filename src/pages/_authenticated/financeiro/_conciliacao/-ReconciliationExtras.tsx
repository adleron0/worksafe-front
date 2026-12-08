import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import Dialog from "@/components/general-components/Dialog";
import Icon from "@/components/general-components/Icon";
import Input from "@/components/general-components/Input";
import StatusBadge from "@/components/general-components/StatusBadge";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/general-interfaces/api.interface";
import { cn } from "@/lib/utils";
import { formatMoney } from "../-shared/financial";
import { formatDate } from "../_receber/-components/options";

interface Row { id: number; description: string; who: string; value: number; dueDate?: string | null; paidAt?: string | null }
interface Closing {
  balance: { system: number; statement: number | null; difference: number | null };
  overdue: { payables: Row[]; receivables: Row[] };
  notInStatement: { payables: Row[]; receivables: Row[] };
}

/**
 * Fechamento do período: o saldo bate? O que venceu e não apareceu no extrato?
 * O que está baixado nesta conta mas não veio do banco (baixa à mão)?
 */
export function ClosingPanel({ url, params }: { url: string; params?: Record<string, unknown> }) {
  const { data, isLoading } = useQuery<Closing>({
    queryKey: ["financialClosing", url, params],
    queryFn: async () => (await api.get<Closing>(url, { params })).data,
  });
  if (isLoading || !data) return <div className="rounded-card border bg-card p-4 mb-3 text-sm text-muted-foreground">Montando o fechamento...</div>;
  const diff = data.balance.difference;
  const ok = diff !== null && Math.abs(diff) < 0.005;
  const empty = !data.overdue.payables.length && !data.overdue.receivables.length && !data.notInStatement.payables.length && !data.notInStatement.receivables.length;
  return (
    <div className="rounded-card border bg-card p-4 mb-3 text-sm flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="font-medium">Fechamento do período</p>
        <span className="text-muted-foreground">Sistema: <span className="tabular-nums text-foreground">{formatMoney(data.balance.system)}</span></span>
        <span className="text-muted-foreground">Extrato: <span className="tabular-nums text-foreground">{data.balance.statement === null ? "—" : formatMoney(data.balance.statement)}</span></span>
        {diff !== null && (
          <span className={cn("flex items-center gap-1 font-medium", ok ? "text-green-600 dark:text-green-400" : "text-amber-700 dark:text-amber-300")}>
            <Icon name={ok ? "circle-check" : "triangle-alert"} className="w-4 h-4" />{ok ? "Saldo bate" : `Diferença de ${formatMoney(diff)}`}
          </span>
        )}
      </div>
      {empty && <p className="text-muted-foreground">Nada vencido em aberto e nenhuma baixa fora do extrato neste período.</p>}
      <ClosingList title="Contas a pagar vencidas que não apareceram no extrato" rows={data.overdue.payables} date="dueDate" />
      <ClosingList title="Contas a receber vencidas sem entrada no extrato" rows={data.overdue.receivables} date="dueDate" />
      <ClosingList title="Pagas nesta conta, mas não vieram do extrato (baixa à mão: confira)" rows={data.notInStatement.payables} date="paidAt" />
      <ClosingList title="Recebidas nesta conta, mas não vieram do extrato (baixa à mão: confira)" rows={data.notInStatement.receivables} date="paidAt" />
    </div>
  );
}

function ClosingList({ title, rows, date }: { title: string; rows: Row[]; date: "dueDate" | "paidAt" }) {
  const [open, setOpen] = useState(false);
  if (!rows.length) return null;
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  const shown = open ? rows : rows.slice(0, 5);
  return (
    <div>
      <p className="font-medium">{title} <span className="text-muted-foreground font-normal">· {rows.length} · {formatMoney(total)}</span></p>
      <div className="flex flex-col mt-1">
        {shown.map((r) => (
          <div key={r.id} className="flex flex-wrap gap-x-3 px-2 py-1 rounded hover:bg-muted/50">
            <span className="text-muted-foreground w-20 shrink-0">{r[date] ? formatDate(r[date]!) : "—"}</span>
            <span className="flex-1 min-w-0 break-words">{r.description}{r.who ? ` · ${r.who}` : ""}</span>
            <span className="tabular-nums">{formatMoney(r.value)}</span>
          </div>
        ))}
      </div>
      {rows.length > 5 && <Button variant="link" size="sm" className="px-2" onClick={() => setOpen((v) => !v)}>{open ? "Mostrar menos" : `Mostrar todas (${rows.length})`}</Button>}
    </div>
  );
}

interface StatementRule {
  id: number; key: string; direction: "in" | "out"; action: string; example: string | null; description: string | null; source: string; hits: number; lastUsedAt: string | null;
  chartAccount: string | null; costCenter: string | null; supplier: string | null; customer: string | null; employee: string | null; otherBankAccount: string | null;
}
const ACTION: Record<string, string> = { criar: "lança", transferir: "transferência", ignorar: "ignora" };

/** Regras que o sistema aprendeu com os extratos lançados (ou que alguém salvou): histórico → classificação. */
export function RulesDialog({ open, onOpenChange, canEdit }: { open: boolean; onOpenChange: (open: boolean) => void; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const [q, setQ] = useState("");
  const { data, isLoading } = useQuery<StatementRule[]>({
    queryKey: ["financialStatementRules", q],
    queryFn: async () => (await api.get<StatementRule[]>("financial/statement-rules", { params: q ? { q } : {} })).data,
    enabled: open,
  });
  const { mutate: archive, isPending } = useMutation({
    mutationFn: async (id: number) => (await api.patch(`financial/statement-rules/${id}/inactive`)).data,
    onSuccess: () => { toast({ title: "Regra desligada" }); queryClient.invalidateQueries({ queryKey: ["financialStatementRules"] }); },
    onError: (err: ApiError) => toast({ title: "Não foi possível desligar", description: err.response?.data?.message, variant: "destructive" }),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange} showBttn={false} title="Regras aprendidas"
      description="Cada histórico de extrato lançado vira regra: na próxima vez a linha já vem classificada. Uma correção substitui a regra; desligue a que estiver errada."
      classNameContent="max-w-3xl">
      <Input name="q" value={q} placeholder="Buscar pelo histórico" onValueChange={(_, v) => setQ(String(v ?? ""))} />
      <div className="max-h-[60vh] overflow-y-auto flex flex-col mt-2 text-sm">
        {isLoading && <p className="p-4 text-muted-foreground">Carregando...</p>}
        {!isLoading && !data?.length && <p className="p-4 text-muted-foreground text-center">Nenhuma regra ainda. Elas aparecem ao lançar extratos.</p>}
        {data?.map((r) => {
          const who = r.supplier ?? r.customer ?? r.employee;
          const what = r.action === "transferir" ? r.otherBankAccount : [r.chartAccount, who, r.costCenter].filter(Boolean).join(" · ");
          return (
            <div key={r.id} className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1 px-2 py-2 border-b border-border/70 last:border-b-0">
              <div className="flex-1 min-w-0">
                <p className="font-medium break-words">{r.example ?? r.key}</p>
                <p className="text-xs text-muted-foreground break-words">
                  {r.direction === "out" ? "Saída" : "Entrada"} → {ACTION[r.action] ?? r.action}{what ? `: ${what}` : ""}{r.description ? ` · "${r.description}"` : ""}
                </p>
              </div>
              <StatusBadge tone={r.source === "manual" ? "info" : "neutral"} pulse={false}>{r.source === "manual" ? "salva" : "aprendida"}{r.hits ? ` · ${r.hits}×` : ""}</StatusBadge>
              {canEdit && <Button variant="ghost" size="sm" disabled={isPending} onClick={() => archive(r.id)}>Desligar</Button>}
            </div>
          );
        })}
      </div>
    </Dialog>
  );
}
