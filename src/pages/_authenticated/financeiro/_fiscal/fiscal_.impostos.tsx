import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import Icon from "@/components/general-components/Icon";
import Input from "@/components/general-components/Input";
import PageHeader from "@/components/general-components/PageHeader";
import StatusBadge, { StatusTone } from "@/components/general-components/StatusBadge";
import TagBadge from "@/components/general-components/TagBadge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import DataTable, { DataColumn, EmptyState } from "@/components/general-components/DataTable";
import { FormSection } from "@/components/general-components/FormPage";
import { EntityFilter, EntitySelect, useEntities } from "@/components/general-components/EntitySelect";
import { Button } from "@/components/ui/button";
import { errorMessage } from "../../comercial/-shared/commercial";
import { useBots } from "../../bots/-shared/bots";

export const Route = createFileRoute("/_authenticated/financeiro/_fiscal/fiscal_/impostos")({
  component: TaxesPage,
});

interface MonthRow {
  month: string;
  value: number | null;
  issWithheldValue: number;
  source: "salvo" | "notas" | "falta";
  saved: { value: number; issWithheldValue: number | null; source: string; notes: string | null } | null;
  invoices: { count: number; value: number; issWithheldValue: number };
}
interface RevenueView {
  entity: { id: number; tradeName: string; cnpj: string; simples: boolean };
  month: string;
  months: MonthRow[];
  rbt12: number;
  missing: string[];
  complete: boolean;
  rates: { faixa: number; aliquotaNominal: number; aliquotaEfetiva: number; issEfetivo: number; issNoTeto: boolean; issForaDoDas: boolean; foraDoSimples: boolean } | null;
  issNoteRate: number | null;
  issNoteRateMissing: string[];
}
interface GuideCheck {
  id: number; entity: { tradeName: string } | null; kindLabel: string; month: string; guideValue: number; expectedValue: number | null; difference: number | null;
  verdict: string; summary: string; payableId: number | null; createdAt: string; userName: string | null;
}

const money = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const pctBr = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`);
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]}/${m.slice(0, 4)}`;
const VERDICT: Record<string, { label: string; tone: StatusTone }> = {
  ok: { label: "Confere", tone: "success" },
  divergente: { label: "Não confere", tone: "danger" },
  retencao_nao_declarada: { label: "Retenção não declarada", tone: "danger" },
  duplicada: { label: "Cobrado em dobro", tone: "danger" },
  incompleta: { label: "Faltam dados", tone: "warning" },
  informativa: { label: "Só o retido", tone: "info" },
};

/** Valor digitado por mês: faturamento e a parte com ISS retido (texto vazio = apagar). */
type Draft = Record<string, { value: string; withheld: string }>;
const typed = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
/** "1.234,56" → 1234.56; vazio → null; inválido → NaN. */
const parseBr = (text: string): number | null => {
  const clean = text.replace(/[R$\s]/g, "");
  if (!clean) return null;
  return Number(clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean);
};
const draftOf = (rows: MonthRow[]): Draft => Object.fromEntries(rows.map((r) => [r.month, { value: typed(r.saved?.value), withheld: typed(r.saved?.issWithheldValue) }]));

/**
 * Impostos e guias: o faturamento mês a mês de cada CNPJ (base do RBT12 do
 * Simples), a faixa e a alíquota efetiva, o % de ISS que as notas com ISS
 * retido devem informar e o histórico das guias conferidas pela Helena.
 */
function TaxesPage() {
  const { can } = useVerify();
  const queryClient = useQueryClient();
  const { entities, multi, defaultFor } = useEntities();
  const [entityId, setEntityId] = useState<number | null>(null);
  const current = entityId ?? defaultFor()?.id ?? null;
  const canEdit = can("emitir_nfse");
  const [checksEntity, setChecksEntity] = useState<number | null>(null);
  const { data: bots } = useBots(can("usar_bots"));
  const helena = bots?.find((b) => b.key === "fiscal");

  const revenue = useQuery({
    queryKey: ["fiscalRevenue", current],
    enabled: !!current,
    queryFn: async () => (await api.get<RevenueView>("fiscal/revenue", { params: { entityId: current } })).data,
  });
  const checks = useQuery({
    queryKey: ["fiscalGuideChecks", checksEntity],
    queryFn: async () => (await api.get<GuideCheck[]>("fiscal/guide-checks", { params: { entityId: checksEntity ?? undefined, limit: 50 } })).data,
  });

  const [draft, setDraft] = useState<Draft>({});
  useEffect(() => { if (revenue.data) setDraft(draftOf(revenue.data.months)); }, [revenue.data]);
  const original = useMemo(() => (revenue.data ? draftOf(revenue.data.months) : {}), [revenue.data]);
  const changed = Object.keys(draft).filter((m) => original[m] && (draft[m].value !== original[m].value || draft[m].withheld !== original[m].withheld));
  const set = (month: string, field: "value" | "withheld", value: string) => setDraft((prev) => ({ ...prev, [month]: { ...prev[month], [field]: value } }));

  const invalid = changed.filter((m) => { const v = parseBr(draft[m].value); const w = parseBr(draft[m].withheld); return (v !== null && (!Number.isFinite(v) || v < 0)) || (w !== null && (!Number.isFinite(w) || w < 0)); });
  const save = useMutation({
    mutationFn: async () => (await api.put<RevenueView>("fiscal/revenue", {
      entityId: current,
      months: changed.map((m) => ({ month: m, value: parseBr(draft[m].value), issWithheldValue: parseBr(draft[m].value) === null ? null : parseBr(draft[m].withheld) })),
    })).data,
    onSuccess: (data) => {
      queryClient.setQueryData(["fiscalRevenue", current], data);
      toast({ title: "Faturamento salvo", description: data.complete ? "Os 12 meses estão completos." : `Ainda faltam ${data.missing.length} mês(es).`, variant: "success" });
    },
    onError: (err) => toast({ title: "Não foi possível salvar", description: errorMessage(err), variant: "destructive" }),
  });

  if (!can("view_nfse")) return null;
  const data = revenue.data;
  const rows = data?.months ?? [];
  const firstMonth = rows[0]?.month;

  const monthColumns: DataColumn<MonthRow>[] = [
    {
      id: "month", header: "Mês", className: "min-w-[110px]",
      cell: (r) => (
        <div>
          <p className="font-medium tabular-nums">{monthLabel(r.month)}</p>
          {r.month === firstMonth && <p className="text-[11px] text-muted-foreground">só para o % do ISS das notas</p>}
        </div>
      ),
    },
    {
      id: "value", header: "Faturamento", className: "min-w-[170px]",
      cell: (r) => (
        <Input name={`value-${r.month}`} inputMode="decimal" value={draft[r.month]?.value ?? ""} disabled={!canEdit} className="tabular-nums"
          placeholder={r.invoices.count ? `${typed(r.invoices.value)} (notas)` : "informe"} onValueChange={(_, v) => set(r.month, "value", String(v))} />
      ),
    },
    {
      id: "withheld", className: "min-w-[170px]",
      header: (
        <Tooltip>
          <TooltipTrigger asChild><span className="underline decoration-dotted underline-offset-2 cursor-help">Com ISS retido</span></TooltipTrigger>
          <TooltipContent className="max-w-xs">Parte do faturamento em notas com ISS retido pelo cliente. Vazio = a das notas e retenções do sistema.</TooltipContent>
        </Tooltip>
      ),
      cell: (r) => (
        <Input name={`withheld-${r.month}`} inputMode="decimal" value={draft[r.month]?.withheld ?? ""} disabled={!canEdit || !draft[r.month]?.value} className="tabular-nums"
          placeholder={r.issWithheldValue ? `${typed(r.issWithheldValue)} (sistema)` : "0,00"} onValueChange={(_, v) => set(r.month, "withheld", String(v))} />
      ),
    },
    {
      id: "source", header: "Origem",
      cell: (r) => r.source === "salvo" ? <TagBadge icon="pencil">digitado</TagBadge>
        : r.source === "notas" ? <TagBadge icon="file-badge">{r.invoices.count} nota(s)</TagBadge>
          : <StatusBadge tone="warning" pulse={false}>Falta</StatusBadge>,
    },
    { id: "invoices", header: "Notas no sistema", align: "right", cell: (r) => <span className="tabular-nums text-muted-foreground">{r.invoices.count ? money(r.invoices.value) : "—"}</span> },
  ];

  const checkColumns: DataColumn<GuideCheck>[] = [
    {
      id: "guide", header: "Guia", className: "min-w-[280px]",
      cell: (c) => (
        <div className="min-w-0">
          <p className="font-medium">{c.kindLabel} · {monthLabel(c.month)}{multi && c.entity && <span className="text-muted-foreground font-normal"> · {c.entity.tradeName}</span>}</p>
          <p className="text-xs text-muted-foreground line-clamp-2">{c.summary}</p>
        </div>
      ),
    },
    { id: "guideValue", header: "Na guia", align: "right", cell: (c) => <span className="tabular-nums">{money(c.guideValue)}</span> },
    { id: "expected", header: "Esperado", align: "right", cell: (c) => <span className="tabular-nums">{money(c.expectedValue)}</span> },
    { id: "diff", header: "Diferença", align: "right", cell: (c) => <span className={`tabular-nums ${c.difference && Math.abs(c.difference) >= 1 ? "text-red-600 dark:text-red-400 font-medium" : ""}`}>{money(c.difference)}</span> },
    { id: "verdict", header: "Resultado", cell: (c) => { const v = VERDICT[c.verdict] ?? { label: c.verdict, tone: "neutral" as StatusTone }; return <StatusBadge tone={v.tone} pulse={false}>{v.label}</StatusBadge>; } },
    { id: "when", header: "Conferida", cell: (c) => <span className="text-xs text-muted-foreground whitespace-nowrap">{new Date(c.createdAt).toLocaleDateString("pt-BR")}{c.userName ? ` · ${c.userName.split(" ")[0]}` : ""}</span> },
  ];

  const stat = (label: string, value: React.ReactNode, hint?: string) => (
    <div className="rounded-card border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums mt-0.5">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
    </div>
  );

  return (
    <>
      <PageHeader
        title="Impostos e guias"
        description="Faturamento dos últimos 12 meses (base do Simples Nacional), a alíquota do mês, o % de ISS das notas com ISS retido e as guias conferidas pela Helena antes de pagar."
        actions={helena ? <Button asChild><Link to="/bots/conversas" search={{ bot: helena.id }}><Icon name="stamp" className="w-4 h-4" /> Conferir uma guia com a {helena.persona ?? "Helena"}</Link></Button> : undefined}
      />

      <div className="flex flex-col gap-4">
        <FormSection
          title="Faturamento dos últimos 12 meses"
          description="Digite o faturamento dos meses que não estão no sistema (o PGDAS-D ou o contador têm o número). Mês sem valor digitado usa a soma das notas autorizadas; apague o valor para voltar a elas. Conta pelo Anexo III; dúvidas de enquadramento ficam com o contador."
        >
          {multi && <EntitySelect value={current} onChange={(id) => setEntityId(id)} label="Empresa (CNPJ)" className="max-w-md" />}

          {data && (
            <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
              {stat("RBT12 (12 meses)", money(data.rbt12), data.complete ? "completo" : `faltam ${data.missing.length} mês(es)`)}
              {stat("Faixa do Anexo III", data.rates ? `${data.rates.faixa}ª` : "—", data.rates ? `nominal ${pctBr(data.rates.aliquotaNominal)}` : undefined)}
              {stat("Alíquota efetiva do DAS", data.rates ? pctBr(data.rates.aliquotaEfetiva) : "—", data.rates ? `ISS: ${pctBr(data.rates.issEfetivo)}${data.rates.issNoTeto ? " (teto de 5%)" : ""}` : undefined)}
              {stat("ISS nas notas deste mês", pctBr(data.issNoteRate), data.issNoteRate === null ? (data.issNoteRateMissing.length ? `faltam ${data.issNoteRateMissing.map(monthLabel).join(", ")}` : "sem base") : "% a informar quando o cliente retém o ISS")}
            </div>
          )}
          {data && !data.complete && (
            <p className="text-sm rounded-card border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-800 dark:text-amber-200">
              Sem os meses que faltam ({data.missing.map(monthLabel).join(", ")}) a alíquota sai errada e a Helena não confere a guia.
            </p>
          )}
          {data?.rates?.issForaDoDas && <p className="text-sm text-amber-700 dark:text-amber-300">RBT12 acima do sublimite de R$ 3,6 milhões: o ISS sai do DAS. Confirme com o contador.</p>}

          <DataTable rows={rows} columns={monthColumns} getRowId={(r) => r.month} ariaLabel="Faturamento por mês" minWidth={720} loading={revenue.isLoading}
            empty={<EmptyState title="Sem dados." description={entities.length ? "Escolha o CNPJ." : "Cadastre os CNPJs do grupo."} />} />
          {canEdit && (
            <div className="flex items-center gap-3">
              <Button type="button" className="w-fit" disabled={!changed.length || invalid.length > 0 || save.isPending} onClick={() => save.mutate()}><Icon name="save" className="w-4 h-4" /> Salvar faturamento</Button>
              {invalid.length > 0 ? <span className="text-xs text-red-600 dark:text-red-400">Valor inválido em {invalid.map(monthLabel).join(", ")}: use 1.234,56</span>
                : changed.length > 0 && <span className="text-xs text-muted-foreground">{changed.length} mês(es) alterado(s) · apague o valor para voltar à soma das notas</span>}
            </div>
          )}
        </FormSection>

        <FormSection title="Guias conferidas" description="Cada guia que a Helena conferiu: o que a guia cobra, o que deveria cobrar e o resultado. O Financeiro olha aqui antes de pagar. Para conferir uma guia nova, anexe o PDF na conversa com a Helena.">
          {multi && <EntityFilter value={checksEntity} onChange={setChecksEntity} className="max-w-xs" />}
          <DataTable rows={checks.data} columns={checkColumns} getRowId={(c) => c.id} ariaLabel="Guias conferidas" minWidth={820} loading={checks.isLoading}
            empty={<EmptyState title="Nenhuma guia conferida ainda." description="Mande o PDF do DAS (ou da guia de ISS/INSS) para a Helena: ela confere com as notas e as retenções do mês." />} />
        </FormSection>
      </div>
    </>
  );
}
