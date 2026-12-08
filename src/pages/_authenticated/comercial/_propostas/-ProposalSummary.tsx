import { cn } from "@/lib/utils";
import Icon from "@/components/general-components/Icon";
import InfoHint from "@/components/general-components/InfoHint";
import type { Bucket } from "@/components/general-components/SummaryCards";
import { money } from "../-shared/commercial";
import type { ProposalStatus } from "../-shared/proposals";

export type ProposalSummaryData = Partial<Record<ProposalStatus, Bucket>>;

/** Situações que formam a negociação em andamento (o funil). */
export const NEGOTIATION: ProposalStatus[] = ["enviada", "visualizada"];
/** Situações de fim de linha que não viraram venda. */
const OTHERS: ProposalStatus[] = ["rascunho", "recusada", "expirada", "cancelada"];

const EMPTY: Bucket = { count: 0, total: 0 };
const plural = (count: number) => `${count} ${count === 1 ? "proposta" : "propostas"}`;
const sum = (summary: ProposalSummaryData, ids: ProposalStatus[]) =>
  ids.reduce((acc, id) => ({ count: acc.count + (summary[id]?.count ?? 0), total: acc.total + (summary[id]?.total ?? 0) }), { ...EMPTY });

interface Props {
  summary: ProposalSummaryData;
  labels: Record<string, string>;
  colors: Record<string, string>;
  /** Filtro ativo da lista ("" = todas). Sem `onPick` (kanban) os blocos só mostram os números. */
  active?: string;
  onPick?: (view: string) => void;
}

/** Botão (quando filtra) ou bloco simples (quando só mostra). */
function Pick({ view, active, onPick, className, children, label, ring = true }: {
  view: string; active?: string; onPick?: (view: string) => void; className?: string; children: React.ReactNode; label?: string;
  /** false: quem marca a seleção é o bloco de fora (o botão ocupa só parte dele) */
  ring?: boolean;
}) {
  if (!onPick) return <div className={className}>{children}</div>;
  const on = active === view;
  return (
    <button type="button" data-card={view} aria-pressed={on} aria-label={label} onClick={() => onPick(view)}
      className={cn("text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40", className, on && ring && "ring-1 ring-primary border-primary bg-primary-soft/60")}>
      {children}
    </button>
  );
}

const Title = ({ children, icon, color }: { children: React.ReactNode; icon: string; color: string }) => (
  <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
    <span aria-hidden className="grid place-items-center size-6 rounded-full shrink-0"
      style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}>
      <Icon name={icon} className="w-3.5 h-3.5" />
    </span>
    {children}
  </span>
);

/**
 * Resumo do topo das Propostas: o que está em jogo (em negociação) e o que virou venda (aceitas)
 * em destaque; rascunhos e encerradas sem venda numa lista compacta. Os valores nunca são cortados:
 * quando não cabem, quebram de linha.
 */
export default function ProposalSummary({ summary, labels, colors, active, onPick }: Props) {
  const negotiation = sum(summary, NEGOTIATION);
  const accepted = summary.aceita ?? EMPTY;
  // taxa de aceite sobre as propostas que já tiveram resposta (aceitas, recusadas ou vencidas)
  const decided = sum(summary, ["aceita", "recusada", "expirada"]).count;
  const rate = decided ? Math.round((accepted.count / decided) * 100) : null;
  const card = "rounded-card border bg-card min-w-0 transition-colors";
  const marked = (view: string) => !!onPick && active === view && "ring-1 ring-primary border-primary";

  return (
    <div role="group" aria-label="Resumo por situação" className="grid gap-3 md:grid-cols-2 lg:grid-cols-12">
      {/* Em negociação: o funil (enviadas + visualizadas) */}
      <div data-card="negociacao-bloco" className={cn(card, "@container md:col-span-2 lg:col-span-5 flex flex-col border-primary/40 bg-gradient-to-br from-primary-soft/50 to-card", marked("negociacao"))}>
        <Pick view="negociacao" active={active} onPick={onPick} ring={false} label="Filtrar: em negociação" className="rounded-t-card rounded-b-none border-0 px-4 pt-3 pb-2 hover:bg-primary-soft/40">
          <Title icon="handshake" color="hsl(var(--primary))">Em negociação</Title>
          <p className="mt-2 text-2xl @[22rem]:text-3xl font-bold tabular-nums leading-tight">{money(negotiation.total)}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{plural(negotiation.count)} aguardando o cliente</p>
        </Pick>
        <div className="px-4 pb-3 pt-1 mt-auto">
          <div aria-hidden className="flex h-1.5 rounded-full overflow-hidden bg-muted">
            {negotiation.total > 0 && NEGOTIATION.map((id) => (
              <span key={id} style={{ width: `${((summary[id]?.total ?? 0) / negotiation.total) * 100}%`, background: colors[id] }} />
            ))}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {NEGOTIATION.map((id) => {
              const bucket = summary[id] ?? EMPTY;
              return (
                <Pick key={id} view={id} active={active} onPick={onPick} label={`Filtrar: ${labels[id]}`}
                  className="rounded-lg border border-transparent px-2 py-1.5 -mx-1 hover:bg-muted/60">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span aria-hidden className="size-2 rounded-full shrink-0" style={{ background: colors[id] }} />
                    {labels[id]} <span className="tabular-nums">· {bucket.count}</span>
                  </span>
                  <span className="block text-sm font-semibold tabular-nums">{money(bucket.total)}</span>
                </Pick>
              );
            })}
          </div>
        </div>
      </div>

      {/* Aceitas: o que virou venda (a ⓘ fica fora do botão: botão dentro de botão não vale) */}
      <div data-card="aceita-bloco" className={cn(card, "@container lg:col-span-3 flex flex-col", marked("aceita"))}>
        <Pick view="aceita" active={active} onPick={onPick} ring={false} label="Filtrar: aceitas" className="rounded-t-card rounded-b-none border-0 px-4 pt-3 pb-2 hover:bg-muted/40">
          <Title icon="circle-check" color={colors.aceita}>Aceitas</Title>
          <p className={cn("mt-2 text-xl @[15rem]:text-2xl @[19rem]:text-3xl font-bold tabular-nums leading-tight", accepted.count ? "text-green-600 dark:text-green-400" : "text-muted-foreground")}>{money(accepted.total)}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{plural(accepted.count)} viraram venda</p>
        </Pick>
        <div className="mt-auto px-4 pb-3 pt-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1 text-muted-foreground">
              Taxa de aceite
              <InfoHint label="Como é calculada" lines={["Aceitas ÷ propostas que já tiveram resposta", "(aceitas, recusadas e vencidas)."]} />
            </span>
            <span className="font-semibold tabular-nums">{rate === null ? "—" : `${rate}%`}</span>
          </div>
          <div aria-hidden className="mt-1.5 h-1.5 rounded-full bg-muted overflow-hidden">
            <span className="block h-full rounded-full" style={{ width: `${rate ?? 0}%`, background: colors.aceita }} />
          </div>
        </div>
      </div>

      {/* Demais situações: lista compacta */}
      <div className={cn(card, "lg:col-span-4 px-2 py-2")}>
        <p className="px-2 pt-1 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Outras situações</p>
        <ul className="flex flex-col">
          {OTHERS.map((id) => {
            const bucket = summary[id] ?? EMPTY;
            return (
              <li key={id}>
                <Pick view={id} active={active} onPick={onPick} label={`Filtrar: ${labels[id]}`}
                  className="w-full grid grid-cols-[auto_1fr_auto] items-center gap-x-2 rounded-lg border border-transparent px-2 py-1.5 hover:bg-muted/60">
                  <span aria-hidden className="size-2 rounded-full" style={{ background: colors[id] }} />
                  <span className="text-sm min-w-0">{labels[id]} <span className="text-xs text-muted-foreground tabular-nums">· {bucket.count}</span></span>
                  <span className={cn("text-sm font-semibold tabular-nums text-right", !bucket.count && "text-muted-foreground font-normal")}>{money(bucket.total)}</span>
                </Pick>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
