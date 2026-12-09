import { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Tom de uma informação do cartão. São só estes quatro, iguais em todos os quadros:
 * neutro (cinza), atenção (amarelo), problema (vermelho) e concluído (verde).
 */
export type KanbanTone = "neutral" | "warning" | "danger" | "success";

/** O que a tela entrega para o quadro desenhar um cartão (o quadro desenha; a tela só passa os dados). */
export interface KanbanCardData {
  /** linha 1, pequena: o número (PC-2026-0142, OS-2026-0084…). O nome acessível do cartão termina nele. */
  number?: string;
  /** linha 2, em negrito, até 2 linhas: cliente, aluno ou assunto */
  title: string;
  /** linha 3: a situação ou o que pede atenção */
  status?: { text: string; tone?: KanbanTone };
  /** linha 4: valor e data */
  footer?: ReactNode;
  /** faixa fina embaixo do cartão: vermelha para problema, amarela para espera, verde para concluído */
  stripe?: "danger" | "warning" | "success";
  /** menu ⋯ (fica por cima do cartão, nunca dentro do botão que abre) */
  menu?: ReactNode;
  /** botões pequenos no rodapé (ex.: "Registrar NF"); também por cima do botão que abre */
  actions?: ReactNode;
  /** apagado (arquivada, cancelada) */
  dimmed?: boolean;
}

const TONE_TEXT: Record<KanbanTone, string> = {
  neutral: "text-muted-foreground",
  warning: "text-amber-700 dark:text-amber-400",
  danger: "text-red-600 dark:text-red-400",
  success: "text-emerald-700 dark:text-emerald-400",
};
const TONE_DOT: Partial<Record<KanbanTone, string>> = { warning: "bg-amber-500", danger: "bg-red-500" };
const STRIPE: Record<NonNullable<KanbanCardData["stripe"]>, string> = {
  danger: "shadow-[inset_0_-2px_0_var(--color-red-500)]",
  warning: "shadow-[inset_0_-2px_0_var(--color-amber-500)]",
  success: "shadow-[inset_0_-2px_0_var(--color-emerald-500)]",
};

interface KanbanCardProps {
  card: KanbanCardData;
  /** clicar em qualquer ponto do cartão abre o item (painel ou página) */
  onOpen?: () => void;
  /** o cartão que está aberto no painel fica marcado */
  selected?: boolean;
}

/**
 * Cartão do kanban compacto: uma linha de lista (sem caixa, sem espaço entre cartões), com
 * número, título, situação e rodapé. Um botão esticado por baixo do conteúdo abre o item; o
 * menu e as ações ficam por cima dele, para nunca haver botão dentro de botão.
 */
export default function KanbanCard({ card, onOpen, selected = false }: KanbanCardProps) {
  const tone = card.status?.tone ?? "neutral";
  const label = [card.title, card.number].filter(Boolean).join(" ");
  return (
    <div
      className={cn(
        "group/kcard relative border-b border-border/70 px-3 py-2 transition-colors",
        onOpen && "hover:bg-muted/50",
        selected && "bg-primary/10 hover:bg-primary/10",
        card.stripe && STRIPE[card.stripe],
        card.dimmed && "opacity-60",
      )}
    >
      {onOpen && (
        <button type="button" onClick={onOpen} aria-label={label}
          className="absolute inset-0 z-0 w-full rounded-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary" />
      )}
      <div className="pointer-events-none relative z-[1] flex min-w-0 flex-col gap-px">
        <div className={cn("flex min-h-4 items-center gap-1.5 pr-6 text-[11px] font-medium tabular-nums", selected ? "text-primary" : "text-muted-foreground")}>
          <span className="truncate">{card.number}</span>
          {TONE_DOT[tone] && <span className={cn("ml-auto h-1.5 w-1.5 shrink-0 rounded-full", TONE_DOT[tone])} aria-hidden="true" />}
        </div>
        <p className="line-clamp-2 break-words text-[13px] font-semibold leading-snug text-foreground">{card.title}</p>
        {card.status?.text && <p className={cn("truncate text-xs", TONE_TEXT[tone])}>{card.status.text}</p>}
        {card.footer && <div className="mt-0.5 truncate text-xs font-semibold tabular-nums text-foreground">{card.footer}</div>}
      </div>
      {/* a faixa das ações ocupa a largura e o pé do cartão (mesmo visual): clicar perto de um botão não abre o item por engano */}
      {card.actions && <div className="relative z-[2] -mx-3 -mb-2 mt-0.5 flex flex-wrap gap-1 px-3 pb-2 pt-1">{card.actions}</div>}
      {card.menu && <div className="absolute right-1 top-1 z-[2]">{card.menu}</div>}
    </div>
  );
}

/** Data curta para o cartão ("20/12", sem o ano: a coluna é estreita). Aceita "2026-12-20" ou ISO completo. */
export const shortDate = (value?: string | null) => (value ? `${value.slice(8, 10)}/${value.slice(5, 7)}` : "");
