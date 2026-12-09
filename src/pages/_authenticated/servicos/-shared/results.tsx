import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import Icon from "@/components/general-components/Icon";
import TagBadge from "@/components/general-components/TagBadge";
import { cn } from "@/lib/utils";
import { Tip, decimal, errorMessage, marginZoneOf, money } from "../../comercial/-shared/commercial";
import { ORDER_RESULT_KEY, OrderStatus, ordersApi } from "./orders";

/** Resultado da OS: orçado × realizado × projeção (espelha a API). Só para quem vê custos. */
export interface ResultFigures { revenue: number; cost: number; profit: number; margin: number | null }
export interface ResultLine { key: string; label: string; budget: number; realized: number; committed: number; projected: number; note: string | null }
export interface OrderResult {
  mode?: "money"; status: OrderStatus; frozen: boolean; computedAt: string; closedAt: string | null;
  progress: { done: number | null; planned: number | null };
  revenue: { budget: number; invoiced: number; received: number; toInvoice: number };
  lines: ResultLine[];
  totals: { budget: ResultFigures; realized: ResultFigures; projected: ResultFigures };
  pending: string[];
}
export interface ResultRow {
  id: number; number: string; title: string; status: OrderStatus; customer: string; frozen: boolean; progress: number | null; pending: number;
  budget: ResultFigures; realized: ResultFigures; projected: ResultFigures;
}
export interface ResultList {
  mode?: "money"; rows: ResultRow[];
  totals: { orders: number; budget: ResultFigures; realized: ResultFigures; projected: ResultFigures; below: number };
}
export const RESULTS_KEY = "serviceOrderResults";
/** Custos e resultado das obras em R$. */
export const COSTS_PERMISSION = "view_custos_obras";
/** O resultado das obras só em % (sem nenhum valor). */
export const RESULT_PERMISSION = "view_resultado_obras";

/** Semáforo: no orçado, até 10% acima, estourou. */
export type Tone = "ok" | "atencao" | "estourou";
export interface PercentLine { key: string; label: string; realized: number | null; committed: number | null; projected: number | null; tone: Tone | null; note: string | null }
/** O resultado de uma obra só em % (quem tem view_resultado_obras sem custos). */
export interface PercentResult {
  mode: "percent"; status: OrderStatus; frozen: boolean; computedAt: string; closedAt: string | null;
  progress: { done: number | null; planned: number | null };
  revenue: { invoiced: number | null; received: number | null };
  cost: { realized: number | null; projected: number | null; deviation: number | null; tone: Tone | null };
  margin: { budget: number | null; realized: number | null; projected: number | null };
  lines: PercentLine[];
  pending: string[];
}
export interface PercentRow {
  id: number; number: string; title: string; status: OrderStatus; customer: string; frozen: boolean; progress: number | null; pending: number;
  margin: { budget: number | null; realized: number | null; projected: number | null };
  cost: { realized: number | null; projected: number | null; deviation: number | null; tone: Tone | null };
}
export interface PercentList {
  mode: "percent"; rows: PercentRow[];
  totals: { orders: number; below: number; margin: { budget: number | null; realized: number | null; projected: number | null }; cost: { realized: number | null; projected: number | null } };
}

export const TONE: Record<Tone, { label: string; text: string; bar: string }> = {
  ok: { label: "no orçado", text: "text-green-700 dark:text-green-400", bar: "bg-green-500" },
  atencao: { label: "até 10% acima", text: "text-amber-700 dark:text-amber-400", bar: "bg-amber-500" },
  estourou: { label: "estourou", text: "text-red-600 dark:text-red-400", bar: "bg-red-500" },
};
export const percent = (value: number | null, digits = 0) => (value === null ? "—" : `${decimal(value, digits)}%`);
/** Diferença em pontos percentuais, com sinal. */
export const points = (value: number | null) => (value === null ? "—" : `${value > 0 ? "+" : value < 0 ? "−" : ""}${decimal(Math.abs(value), 1)} p.p.`);

/** Semáforo com a palavra (não depende só da cor). */
export function ToneTag({ tone }: { tone: Tone | null }) {
  if (!tone) return <span className="text-muted-foreground">—</span>;
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap font-medium", TONE[tone].text)}><span className={cn("h-2 w-2 rounded-full", TONE[tone].bar)} aria-hidden />{TONE[tone].label}</span>;
}

/**
 * Barra de uma proporção contra o orçado: a parte cheia é o realizado, o traço é a
 * projeção e a linha vertical marca 100% (o orçado). Escala até 150%.
 */
export function RatioBar({ realized, projected, tone, label }: { realized: number | null; projected: number | null; tone: Tone | null; label: string }) {
  const scale = (value: number) => `${Math.min(100, (Math.max(0, value) / 150) * 100)}%`;
  return (
    <div className="relative h-2.5 w-full rounded-full bg-muted" role="img" aria-label={`${label}: realizado ${percent(realized)} do orçado, projeção ${percent(projected)}`}>
      {realized !== null && <div className={cn("absolute inset-y-0 left-0 rounded-full", tone ? TONE[tone].bar : "bg-primary")} style={{ width: scale(realized) }} />}
      {projected !== null && <div className="absolute -top-0.5 h-3.5 w-0.5 rounded bg-foreground/70" style={{ left: scale(projected) }} />}
      <div className="absolute -top-1 h-[18px] w-px bg-foreground/40" style={{ left: scale(100) }} />
    </div>
  );
}

/** A cor de cada faixa de margem (a mesma da barra da proposta). */
const MARGIN_COLOR: Record<string, string> = { "Risco de prejuízo": "#ef4444", Apertada: "#f59e0b", "Saudável": "#22c55e", Excelente: "#3b82f6" };
const marginText = (margin: number | null) => (margin === null ? "—" : `${decimal(margin, 1)}%`);
/** Margem na escala de cores da proposta, com a palavra junto para não depender só da cor. */
export function MarginTag({ margin, showLabel = true }: { margin: number | null; showLabel?: boolean }) {
  if (margin === null) return <span className="text-muted-foreground">—</span>;
  const zone = marginZoneOf(margin / 100);
  return (
    <TagBadge icon="gauge" color={MARGIN_COLOR[zone.label]} className="tabular-nums">
      <span className="font-semibold">{marginText(margin)}</span>{showLabel && <> · {zone.label.toLowerCase()}</>}
    </TagBadge>
  );
}
/** A obra caminha para fechar acima ou abaixo do que a proposta previu. */
export function Versus({ projected, budget }: { projected: number; budget: number }) {
  const diff = projected - budget;
  if (Math.abs(diff) < 0.005) return <span className="text-muted-foreground">igual ao orçado</span>;
  return <span className={diff < 0 ? "text-red-600 dark:text-red-400" : "text-green-600 dark:text-green-400"}>{money(Math.abs(diff))} {diff < 0 ? "abaixo" : "acima"} do orçado</span>;
}

const CELL = "py-1.5 px-2 text-right tabular-nums whitespace-nowrap";

/** Bloco da OS: cada linha de custo orçada contra o que já foi gasto, e como a obra deve terminar. */
export function ResultPanel({ orderId }: { orderId: number }) {
  const { data: answer, isLoading, error } = useQuery({ queryKey: [ORDER_RESULT_KEY, String(orderId)], queryFn: () => ordersApi.get<OrderResult | PercentResult>(`${orderId}/result`) });
  if (isLoading) return <Skeleton className="h-48 w-full" />;
  if (error || !answer) return <section className="min-w-0 rounded-card border bg-card p-4"><h2 className="font-semibold">Resultado da obra</h2><p className="mt-2 text-sm text-destructive">{errorMessage(error)}</p></section>;
  if ("mode" in answer && answer.mode === "percent") return <PercentPanel data={answer} />;
  const data = answer as OrderResult;
  const { totals, revenue } = data;
  const finished = data.status === "concluida" || data.status === "encerrada" || data.status === "cancelada";
  const lastTitle = finished ? "Resultado" : "Projeção";
  const over = (line: ResultLine) => line.projected > line.budget + 0.005;

  return (
    <section className="min-w-0 rounded-card border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Resultado da obra</h2>
        {data.progress.done !== null && <span className="text-xs text-muted-foreground tabular-nums">{decimal(data.progress.done, 0)}% da obra feita</span>}
      </div>
      <p className="text-xs text-muted-foreground">
        Uso interno. {data.frozen
          ? `Congelado no encerramento${data.closedAt ? ` em ${new Date(data.closedAt).toLocaleDateString("pt-BR")}` : ""}: não muda mais.`
          : finished ? "Obra terminada: o resultado é o que foi gasto e comprometido."
            : "O orçado vem da proposta; o realizado, dos RDOs, das compras e do faturamento. A projeção diz como a obra deve terminar."}
      </p>

      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <div className="rounded-md border p-3">
          <p className="text-xs text-muted-foreground">Lucro orçado</p>
          <p className="text-lg font-semibold tabular-nums">{money(totals.budget.profit)}</p>
          <p className="text-xs"><MarginTag margin={totals.budget.margin} /></p>
        </div>
        <div className="rounded-md border p-3">
          <p className="text-xs text-muted-foreground">{finished ? "Lucro da obra" : "Lucro projetado"}</p>
          <p className={cn("text-lg font-semibold tabular-nums", totals.projected.profit < 0 && "text-red-600 dark:text-red-400")}>{money(totals.projected.profit)}</p>
          <p className="text-xs"><MarginTag margin={totals.projected.margin} /></p>
          <p className="text-xs"><Versus projected={totals.projected.profit} budget={totals.budget.profit} /></p>
        </div>
        <div className="rounded-md border p-3">
          <p className="text-xs text-muted-foreground">Faturado</p>
          <p className="text-lg font-semibold tabular-nums">{money(revenue.invoiced)}</p>
          <p className="text-xs text-muted-foreground tabular-nums">de {money(revenue.budget)} · recebido {money(revenue.received)}</p>
          {revenue.toInvoice > 0 && <p className="text-xs text-muted-foreground tabular-nums">a faturar {money(revenue.toInvoice)}</p>}
        </div>
      </div>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="py-1.5 pr-2 text-left font-medium">Custo</th>
              <th className={cn(CELL, "font-medium")}>Orçado</th>
              <th className={cn(CELL, "font-medium")}>Realizado</th>
              <th className={cn(CELL, "font-medium")}>Comprometido</th>
              <th className={cn(CELL, "font-medium")}>{lastTitle}</th>
            </tr>
          </thead>
          <tbody>
            {data.lines.map((line) => (
              <tr key={line.key} className="border-b last:border-b-0">
                <td className="py-1.5 pr-2">
                  <span className="inline-flex items-center gap-1">{line.label}
                    {line.note && <Tip text={line.note}><span className="text-muted-foreground" aria-label={line.note}><Icon name="info" className="w-3 h-3" /></span></Tip>}
                  </span>
                </td>
                <td className={cn(CELL, "text-muted-foreground")}>{line.budget ? money(line.budget) : "—"}</td>
                <td className={CELL}>{money(line.realized)}</td>
                <td className={cn(CELL, "text-muted-foreground")}>{line.committed ? money(line.committed) : "—"}</td>
                <td className={cn(CELL, over(line) && "font-semibold text-red-600 dark:text-red-400")}>
                  {money(line.projected)}{over(line) && <span className="sr-only"> (acima do orçado)</span>}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t font-medium">
              <td className="py-1.5 pr-2">Custo total</td>
              <td className={CELL}>{money(totals.budget.cost)}</td><td className={CELL}>{money(totals.realized.cost)}</td><td className={CELL} />
              <td className={cn(CELL, totals.projected.cost > totals.budget.cost + 0.005 && "text-red-600 dark:text-red-400")}>{money(totals.projected.cost)}</td>
            </tr>
            <tr className="text-muted-foreground">
              <td className="py-1.5 pr-2">Receita</td>
              <td className={CELL}>{money(totals.budget.revenue)}</td>
              <td className={CELL}><Tip text="O que já foi faturado (nota fiscal registrada)"><span>{money(totals.realized.revenue)}</span></Tip></td><td className={CELL} />
              <td className={CELL}>{money(totals.projected.revenue)}</td>
            </tr>
            <tr className="border-t font-semibold">
              <td className="py-1.5 pr-2">Lucro</td>
              <td className={CELL}>{money(totals.budget.profit)}</td>
              <td className={CELL}><Tip text="Faturado menos o que já foi gasto: só fecha quando tudo for faturado"><span>{money(totals.realized.profit)}</span></Tip></td><td className={CELL} />
              <td className={cn(CELL, totals.projected.profit < 0 && "text-red-600 dark:text-red-400")}>{money(totals.projected.profit)}</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-2 text-muted-foreground">Margem</td>
              <td className={CELL}><MarginTag margin={totals.budget.margin} showLabel={false} /></td>
              <td className={CELL}><MarginTag margin={totals.realized.margin} showLabel={false} /></td><td className={CELL} />
              <td className={CELL}><MarginTag margin={totals.projected.margin} showLabel={false} /></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">O lucro já desconta impostos e a comissão do vendedor. Em vermelho, o que passa do orçado.</p>

      {data.pending.length > 0 && (
        <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <p className="font-medium">{data.frozen ? "Ficou em aberto no encerramento" : "Ainda em aberto nesta obra"}</p>
          <ul className="mt-1 list-disc pl-5">{data.pending.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      )}
    </section>
  );
}

/** O resultado da obra só em %: margens, custo contra o avanço e cada linha contra o orçado, sem nenhum R$. */
function PercentPanel({ data }: { data: PercentResult }) {
  const finished = data.status === "concluida" || data.status === "encerrada" || data.status === "cancelada";
  const drop = data.margin.projected !== null && data.margin.budget !== null ? data.margin.projected - data.margin.budget : null;
  return (
    <section className="min-w-0 rounded-card border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Resultado da obra</h2>
        {data.progress.done !== null && <span className="text-xs text-muted-foreground tabular-nums">{decimal(data.progress.done, 0)}% da obra feita</span>}
      </div>
      <p className="text-xs text-muted-foreground">
        Uso interno, em % do orçado (sem valores). {data.frozen ? `Congelado no encerramento${data.closedAt ? ` em ${new Date(data.closedAt).toLocaleDateString("pt-BR")}` : ""}.` : finished ? "Obra terminada." : "A projeção diz como a obra deve terminar."}
      </p>

      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <div className="rounded-md border p-3">
          <p className="text-xs text-muted-foreground">{finished ? "Margem da obra" : "Margem projetada"}</p>
          <p className="text-lg"><MarginTag margin={data.margin.projected} /></p>
          <p className="text-xs text-muted-foreground tabular-nums">orçada {percent(data.margin.budget, 1)}{drop !== null && Math.abs(drop) >= 0.05 ? <> · <span className={drop < 0 ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400"}>{points(drop)}</span></> : null}</p>
        </div>
        <div className="rounded-md border p-3">
          <p className="text-xs text-muted-foreground">Custo gasto × obra feita</p>
          <p className="text-lg font-semibold tabular-nums">{percent(data.cost.realized)} <span className="text-sm font-normal text-muted-foreground">× {percent(data.progress.done)}</span></p>
          <p className="text-xs tabular-nums">{data.cost.deviation === null ? <span className="text-muted-foreground">sem avanço lançado</span>
            : <span className={data.cost.deviation > 5 ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}>{data.cost.deviation > 0 ? "gastando à frente do avanço" : "gasto dentro do avanço"} ({points(data.cost.deviation)})</span>}</p>
          <p className="text-xs"><ToneTag tone={data.cost.tone} /></p>
        </div>
        <div className="rounded-md border p-3">
          <p className="text-xs text-muted-foreground">Faturado</p>
          <p className="text-lg font-semibold tabular-nums">{percent(data.revenue.invoiced)} <span className="text-sm font-normal text-muted-foreground">da venda</span></p>
          <p className="text-xs text-muted-foreground tabular-nums">recebido {percent(data.revenue.received)} do faturado</p>
        </div>
      </div>

      <ul className="mt-4 grid gap-3" aria-label="Custos contra o orçado">
        {data.lines.map((line) => (
          <li key={line.key} className="grid gap-1">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span className="inline-flex items-center gap-1">{line.label}
                {line.note && <Tip text={line.note}><span className="text-muted-foreground" aria-label={line.note}><Icon name="info" className="w-3 h-3" /></span></Tip>}
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {line.realized === null && line.projected === null ? "sem orçado" : <>gasto {percent(line.realized)} · {finished ? "final" : "projeção"} {percent(line.projected)}</>}
                {" · "}<ToneTag tone={line.tone} />
              </span>
            </div>
            <RatioBar realized={line.realized} projected={line.projected} tone={line.tone} label={line.label} />
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-muted-foreground">A barra cheia é o que já foi gasto; o traço, a projeção; a linha fina, 100% do orçado.</p>

      {data.pending.length > 0 && (
        <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <p className="font-medium">{data.frozen ? "Ficou em aberto no encerramento" : "Ainda em aberto nesta obra"}</p>
          <ul className="mt-1 list-disc pl-5">{data.pending.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      )}
    </section>
  );
}
