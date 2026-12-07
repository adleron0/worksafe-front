import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import Icon from "@/components/general-components/Icon";
import Input from "@/components/general-components/Input";
import Select from "@/components/general-components/Select";
import PageHeader from "@/components/general-components/PageHeader";
import StatusBadge, { StatusTone } from "@/components/general-components/StatusBadge";
import TagBadge from "@/components/general-components/TagBadge";
import DataTable, { DataColumn, EmptyState } from "@/components/general-components/DataTable";
import { FormSection } from "@/components/general-components/FormPage";
import { CompanyEntity, EntityFilter, useEntities } from "@/components/general-components/EntitySelect";
import { Button } from "@/components/ui/button";
import { errorMessage } from "../../comercial/-shared/commercial";
import { useBots } from "../../bots/-shared/bots";
import { useBotChat } from "../../bots/-shared/bot-chat";

export const Route = createFileRoute("/_authenticated/financeiro/_fiscal/fiscal_/impostos")({
  component: TaxesPage,
});

interface MonthRow {
  month: string;
  value: number | null;
  issWithheldValue: number;
  source: "extrato" | "digitado" | "notas" | "falta";
  origins: string[];
  saved: { value: number; issWithheldValue: number | null; source: string; notes: string | null } | null;
  invoices: { count: number; value: number; issWithheldValue: number };
  elsewhere: { count: number; value: number; issWithheldValue: number };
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
interface SimplesPeriod { id: number; entityId: number; period: string; ibsCbsRegime: "das" | "regular"; notes: string | null }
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
/** "1.234,56" → 1234.56; vazio → null; inválido → NaN. */
const parseBr = (text: string): number | null => {
  const clean = text.replace(/[R$\s]/g, "");
  if (!clean) return null;
  return Number(clean.includes(",") ? clean.replace(/\./g, "").replace(",", ".") : clean);
};
const brToday = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 7);
const shiftMonth = (m: string, delta: number) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + delta, 1)).toISOString().slice(0, 7);
const semesterOf = (m: string) => `${m.slice(0, 4)}-${Number(m.slice(5, 7)) <= 6 ? 1 : 2}`;
const semesterLabel = (p: string) => `${p.endsWith("1") ? "1º" : "2º"} semestre de ${p.slice(0, 4)}`;
const REGIMES = [{ id: "das", name: "Dentro do DAS" }, { id: "regular", name: "Fora do DAS (regime regular)" }];

/** Origem do mês em palavras curtas (a lista "de onde veio"). */
function OriginTags({ row }: { row: MonthRow }) {
  if (row.source === "falta") return <StatusBadge tone="warning" pulse={false}>Falta</StatusBadge>;
  if (row.source === "extrato") return <TagBadge icon="file-text">extrato do PGDAS-D</TagBadge>;
  if (row.source === "digitado") return <TagBadge icon="pencil">digitado</TagBadge>;
  return (
    <span className="flex flex-wrap gap-1">
      {row.invoices.count > 0 && <TagBadge icon="file-badge">{row.invoices.count} {row.invoices.count === 1 ? "nota do sistema" : "notas do sistema"}</TagBadge>}
      {row.elsewhere.count > 0 && <TagBadge icon="globe">{row.elsewhere.count} emitida{row.elsewhere.count === 1 ? "" : "s"} fora</TagBadge>}
    </span>
  );
}

/**
 * Impostos e guias: uma linha por CNPJ com o faturamento dos 12 meses (base do
 * Simples), montado por trás dos panos (notas do sistema, notas emitidas fora
 * lidas do ambiente nacional e o extrato do PGDAS-D). O que faltar, a Helena
 * pergunta. Embaixo, as guias que ela conferiu.
 */
function TaxesPage() {
  const { can } = useVerify();
  const { entities, multi, isLoading } = useEntities();
  const [checksEntity, setChecksEntity] = useState<number | null>(null);
  const { data: bots } = useBots(can("usar_bots"));
  const helena = bots?.find((b) => b.key === "fiscal");

  const checks = useQuery({
    queryKey: ["fiscalGuideChecks", checksEntity],
    queryFn: async () => (await api.get<GuideCheck[]>("fiscal/guide-checks", { params: { entityId: checksEntity ?? undefined, limit: 50 } })).data,
  });

  if (!can("view_nfse")) return null;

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

  return (
    <>
      <PageHeader
        title="Impostos e guias"
        description="O faturamento dos 12 meses (base do Simples Nacional) se monta sozinho; o que faltar, a Helena pergunta. Embaixo, as guias que ela conferiu antes de pagar."
        actions={helena ? <Button asChild variant="outline"><Link to="/bots/conversas" search={{ bot: helena.id }}><Icon name="stamp" className="w-4 h-4" /> Conferir uma guia com a {helena.persona ?? "Helena"}</Link></Button> : undefined}
      />

      <div className="flex flex-col gap-4">
        <section className="rounded-card border bg-card divide-y" aria-label="Faturamento dos 12 meses">
          {isLoading && <p className="p-4 text-sm text-muted-foreground">Carregando…</p>}
          {!isLoading && !entities.length && <p className="p-4 text-sm text-muted-foreground">Cadastre os CNPJs do grupo em Empresa.</p>}
          {entities.map((entity) => <RevenueLine key={entity.id} entity={entity} showName={multi} helenaId={helena?.id ?? null} helenaName={helena?.persona ?? "Helena"} />)}
        </section>

        <FormSection title="Guias conferidas" description="Cada guia que a Helena conferiu: o que a guia cobra, o que deveria cobrar e o resultado. O Financeiro olha aqui antes de pagar. Para conferir uma guia nova, anexe o PDF na conversa com a Helena.">
          {multi && <EntityFilter value={checksEntity} onChange={setChecksEntity} className="max-w-xs" />}
          <DataTable rows={checks.data} columns={checkColumns} getRowId={(c) => c.id} ariaLabel="Guias conferidas" minWidth={820} loading={checks.isLoading}
            empty={<EmptyState title="Nenhuma guia conferida ainda." description="Mande o PDF do DAS (ou da guia de ISS/INSS) para a Helena: ela confere com as notas e as retenções do mês." />} />
        </FormSection>
      </div>
    </>
  );
}

/** Uma linha por CNPJ: total dos 12 meses e se está completo; "ver de onde veio" e "corrigir um mês" ficam escondidos. */
function RevenueLine({ entity, showName, helenaId, helenaName }: { entity: CompanyEntity; showName: boolean; helenaId: number | null; helenaName: string }) {
  const { can } = useVerify();
  const canEdit = can("emitir_nfse");
  const chat = useBotChat();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [fixMonth, setFixMonth] = useState("");
  const [fixValue, setFixValue] = useState("");
  const picker = useRef<HTMLInputElement>(null);

  const revenue = useQuery({
    queryKey: ["fiscalRevenue", entity.id],
    queryFn: async () => (await api.get<RevenueView>("fiscal/revenue", { params: { entityId: entity.id } })).data,
  });
  // escolha de IBS/CBS (2027 em diante): o semestre de agora e, em junho/dezembro, o que vem
  const today = brToday();
  const periods = [...new Set([today, shiftMonth(today, 1)].map(semesterOf))].filter((p) => p >= "2027-1");
  const choices = useQuery({
    queryKey: ["fiscalSimplesPeriods", entity.id],
    enabled: open && periods.length > 0,
    queryFn: async () => (await api.get<SimplesPeriod[]>("fiscal/simples-periods", { params: { entityId: entity.id } })).data,
  });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["fiscalRevenue", entity.id] });
    queryClient.invalidateQueries({ queryKey: ["aiTeam"] });
  };

  const fix = useMutation({
    mutationFn: async () => (await api.put<RevenueView>("fiscal/revenue", { entityId: entity.id, months: [{ month: fixMonth, value: parseBr(fixValue) }] })).data,
    onSuccess: (data) => {
      queryClient.setQueryData(["fiscalRevenue", entity.id], data);
      queryClient.invalidateQueries({ queryKey: ["aiTeam"] });
      toast({ title: parseBr(fixValue) === null ? `${monthLabel(fixMonth)} voltou para a soma das notas` : `${monthLabel(fixMonth)} corrigido`, variant: "success" });
      setFixing(false); setFixMonth(""); setFixValue("");
    },
    onError: (err) => toast({ title: "Não foi possível corrigir", description: errorMessage(err), variant: "destructive" }),
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const data = new FormData();
      data.append("file", file);
      return (await api.post<{ pa: string | null; saved: Array<{ month: string; changed: string }>; rbt12Check: { matches: boolean | null } | null }>("fiscal/revenue/pgdas", data, { params: { entityId: entity.id }, headers: { "Content-Type": "multipart/form-data" } })).data;
    },
    onSuccess: (data) => {
      refresh();
      const changed = data.saved.filter((m) => m.changed === "mudou").length;
      toast({ title: `Extrato lido: ${data.saved.length} meses gravados`, description: `${data.pa ? `Período de apuração ${monthLabel(data.pa)}. ` : ""}${changed ? `${changed} mudaram em relação ao que havia. ` : ""}${data.rbt12Check?.matches === false ? "Atenção: o RBT12 impresso não bate com a soma dos meses." : ""}`, variant: "success" });
    },
    onError: (err) => toast({ title: "Não consegui ler o extrato", description: errorMessage(err), variant: "destructive" }),
  });
  const choose = useMutation({
    mutationFn: async ({ period, regime }: { period: string; regime: string }) => (await api.put("fiscal/simples-periods", { entityId: entity.id, period, ibsCbsRegime: regime || null })).data,
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["fiscalSimplesPeriods", entity.id] }); queryClient.invalidateQueries({ queryKey: ["aiTeam"] }); toast({ title: "Escolha de IBS/CBS salva", variant: "success" }); },
    onError: (err) => toast({ title: "Não foi possível salvar", description: errorMessage(err), variant: "destructive" }),
  });

  const data = revenue.data;
  // os 12 meses do RBT12 (o 13º, mais antigo, só serve para o % do ISS das notas)
  const base = data ? data.months.slice(1) : [];
  const talk = () => { if (helenaId && chat) chat.open(helenaId); };
  const fixValid = fixMonth && (fixValue.trim() === "" || (Number.isFinite(parseBr(fixValue)) && (parseBr(fixValue) ?? 0) >= 0));
  const link = "text-xs text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground cursor-pointer";

  return (
    <div className="p-4">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        {showName && <span className="font-medium">{entity.tradeName}:</span>}
        <span className="text-sm">Faturamento dos 12 meses: <b className="tabular-nums">{data ? money(data.rbt12) : "…"}</b></span>
        {data && (data.complete
          ? <span className="text-sm text-emerald-700 dark:text-emerald-400">· completo</span>
          : <span className="text-sm text-amber-700 dark:text-amber-300">
              · faltam {data.missing.length} {data.missing.length === 1 ? "mês" : "meses"},{" "}
              {helenaId && chat ? <button type="button" className="underline underline-offset-2 cursor-pointer" onClick={talk}>fale com a {helenaName}</button> : <>fale com a {helenaName}</>}
            </span>)}
        <button type="button" className={`${link} ml-1`} onClick={() => setOpen((v) => !v)} aria-expanded={open}>{open ? "esconder" : "ver de onde veio"}</button>
      </div>
      {data?.rates && (
        <p className="text-xs text-muted-foreground mt-1">
          DAS de {monthLabel(data.month)}: alíquota {pctBr(data.rates.aliquotaEfetiva)} ({data.rates.faixa}ª faixa) · ISS nas notas com retenção: {pctBr(data.issNoteRate)}
          {data.rates.issForaDoDas && " · acima do sublimite: ISS fora do DAS (confirme com o contador)"}
        </p>
      )}

      {open && data && (
        <div className="mt-3 rounded-card border">
          <ul className="divide-y text-sm">
            {base.map((row) => (
              <li key={row.month} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                <span className="w-20 tabular-nums text-muted-foreground">{monthLabel(row.month)}</span>
                <span className="flex-1 min-w-0"><OriginTags row={row} /></span>
                <span className="tabular-nums font-medium">{money(row.value)}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-3 py-2">
            {canEdit && <button type="button" className={link} onClick={() => setFixing((v) => !v)}>corrigir um mês</button>}
            {canEdit && (
              <>
                <button type="button" className={link} disabled={upload.isPending} onClick={() => picker.current?.click()}>{upload.isPending ? "lendo o extrato…" : "enviar o extrato do PGDAS-D"}</button>
                <input ref={picker} type="file" accept="application/pdf" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) upload.mutate(file); event.target.value = ""; }} />
              </>
            )}
          </div>
          {fixing && canEdit && (
            <div className="flex flex-wrap items-end gap-2 border-t px-3 py-3">
              <div className="w-40"><Select name="fixMonth" options={base.map((r) => ({ id: r.month, name: monthLabel(r.month) }))} state={fixMonth} onChange={(_, v) => setFixMonth(String(v))} placeholder="Mês" /></div>
              <div className="w-44"><Input name="fixValue" inputMode="decimal" value={fixValue} onValueChange={(_, v) => setFixValue(String(v))} placeholder="1.234,56 (vazio = notas)" className="tabular-nums" /></div>
              <Button type="button" size="sm" disabled={!fixValid || fix.isPending} onClick={() => fix.mutate()}><Icon name="save" className="w-4 h-4" /> Salvar</Button>
              <span className="text-[11px] text-muted-foreground basis-full">O que você corrige vale mais que as notas. Deixe vazio para voltar à soma das notas.</span>
            </div>
          )}
          {periods.length > 0 && (
            <div className="border-t px-3 py-3 flex flex-col gap-2">
              {periods.map((period) => {
                const current = choices.data?.find((c) => c.period === period)?.ibsCbsRegime ?? "";
                return (
                  <div key={period} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">IBS/CBS no {semesterLabel(period)}:</span>
                    <div className="w-64"><Select name={`regime-${period}`} options={REGIMES} state={current} disabled={!canEdit || choose.isPending} clearable onChange={(_, v) => choose.mutate({ period, regime: String(v || "") })} placeholder="Não informado" /></div>
                  </div>
                );
              })}
              <span className="text-[11px] text-muted-foreground">Fora do DAS, a guia do Simples vem sem CBS e IBS (são apurados à parte). O contador sabe a escolha.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
