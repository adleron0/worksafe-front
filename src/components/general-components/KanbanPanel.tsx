import { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Um evento do histórico, já em texto: "Avançou: Agendada" e "06/12 14:20 · Marta". */
export interface KanbanPanelEvent { id: string | number; title: string; meta?: string }

export interface KanbanPanelProps {
  /** aberto quando há um item escolhido no quadro */
  open: boolean;
  onClose: () => void;
  isLoading?: boolean;
  error?: string | null;
  /** linha pequena de cima: o número (OS-2026-0084) */
  number?: string;
  /** cliente, fornecedor ou assunto, em destaque */
  title?: string;
  /** o que é (título da OS, assunto do pedido), abaixo do título */
  subtitle?: string;
  /** selo da etapa */
  badge?: ReactNode;
  /** aviso no topo: atrasada, sem RDO, a faturar */
  alert?: { text: string; tone: "warning" | "danger" } | null;
  /** fatos em duas colunas: período, valor, responsável... (vazios somem) */
  facts?: Array<{ label: string; value?: ReactNode }>;
  /** barra de andamento: avanço da obra, mobilização, recebido */
  progress?: { label: string; value: number; hint?: string } | null;
  /** blocos livres: equipe, itens, equipamentos */
  sections?: Array<{ title: string; content: ReactNode }>;
  /** últimos registros (os mais novos primeiro) */
  history?: KanbanPanelEvent[];
  /** botões do pé: "Abrir a OS" e a ação da etapa */
  actions?: ReactNode;
}

const ALERT = {
  warning: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300",
  danger: "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300",
};

/**
 * Painel lateral do kanban: clicar num cartão abre a ficha rápida do item ao lado do quadro,
 * sem sair dele. É o mesmo desenho em todas as telas (OS, Pedidos, Locações): a tela só
 * entrega os dados. Editar e mudar de etapa com formulário continuam na página do item.
 */
export default function KanbanPanel({
  open, onClose, isLoading, error, number, title, subtitle, badge, alert, facts = [], progress, sections = [], history = [], actions,
}: KanbanPanelProps) {
  const shownFacts = facts.filter((fact) => fact.value !== undefined && fact.value !== null && fact.value !== "");
  return (
    <Sheet open={open} onOpenChange={(value) => !value && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-[420px]">
        <SheetHeader className="space-y-1 border-b px-5 pb-4 pt-5 text-left">
          <div className="flex min-h-5 items-center gap-2 pr-8 text-xs font-medium tabular-nums text-muted-foreground">
            {isLoading ? <Skeleton className="h-3 w-24" /> : <span className="truncate">{number}</span>}
            {!isLoading && badge && <span className="ml-auto shrink-0">{badge}</span>}
          </div>
          <SheetTitle className="text-lg leading-snug">{isLoading ? <Skeleton className="h-5 w-3/4" /> : title}</SheetTitle>
          <SheetDescription className={cn("text-sm", !subtitle && !isLoading && "sr-only")}>
            {isLoading ? <Skeleton className="h-3.5 w-1/2" /> : subtitle || title}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {error && <p className="text-sm font-medium text-destructive">{error}</p>}
          {isLoading && !error && (
            <div className="space-y-3">
              {[0, 1, 2, 3].map((n) => <Skeleton key={n} className="h-4 w-full" />)}
            </div>
          )}
          {!isLoading && !error && (
            <>
              {alert && <p className={cn("rounded-lg border px-3 py-2 text-sm font-medium", ALERT[alert.tone])}>{alert.text}</p>}

              {shownFacts.length > 0 && (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
                  {shownFacts.map((fact) => (
                    <div key={fact.label} className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{fact.label}</dt>
                      <dd className="break-words text-sm font-medium tabular-nums">{fact.value}</dd>
                    </div>
                  ))}
                </dl>
              )}

              {progress && (
                <div>
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="text-muted-foreground">{progress.label}</span>
                    <span className="font-semibold tabular-nums">{progress.hint ?? `${Math.round(progress.value)}%`}</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, progress.value))}%` }} />
                  </div>
                </div>
              )}

              {sections.map((section) => (
                <section key={section.title}>
                  <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{section.title}</h3>
                  <div className="text-sm">{section.content}</div>
                </section>
              ))}

              {history.length > 0 && (
                <section>
                  <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Últimos registros</h3>
                  <ul className="space-y-2">
                    {history.map((event) => (
                      <li key={event.id} className="border-l-2 border-border pl-3">
                        <p className="text-sm">{event.title}</p>
                        {event.meta && <p className="text-xs text-muted-foreground">{event.meta}</p>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>

        {actions && <div className="flex flex-wrap gap-2 border-t px-5 py-3">{actions}</div>}
      </SheetContent>
    </Sheet>
  );
}

/** Data e hora curtas do histórico ("06/12 14:20"). */
export const panelDateTime = (value: string) => new Date(value).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Texto de um evento de etapa (os três módulos gravam o mesmo formato). */
export function panelEvents<S extends string>(
  events: Array<{ id: number; type: string; to: S | null; note: string | null; at: string; user: string | null }>,
  statusLabel: Record<S, string>,
  created = "Criado",
  limit = 4,
): KanbanPanelEvent[] {
  const typeLabel: Record<string, string> = { criado: created, avancou: "Avançou", voltou: "Voltou", cancelado: "Cancelado", recusado: "Recusado" };
  // fins (cancelada, recusado...) aparecem só pelo nome: a OS grava o cancelamento como "avançou"
  const ends = ["cancelado", "cancelada", "recusado", "recusada"];
  return [...events].reverse().slice(0, limit).map((event) => ({
    id: event.id,
    // "Recusado" e "Cancelado" já dizem a etapa: sem repetir ("Recusado: Recusado")
    title: event.to && ends.includes(event.to) ? statusLabel[event.to]
      : `${typeLabel[event.type] ?? event.type}${event.to && !["criado", ...ends].includes(event.type) ? `: ${statusLabel[event.to]}` : ""}`,
    meta: [panelDateTime(event.at), event.user, event.note].filter(Boolean).join(" · "),
  }));
}
