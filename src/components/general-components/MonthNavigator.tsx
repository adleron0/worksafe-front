import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import MonthRangePicker, { shift, thisMonth } from "./MonthRangePicker";

/** Quantos meses tem o período (Out a Dez = 3). */
const span = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;

/**
 * Filtro de mês com setas: ‹ mês anterior · [mês ou período] · próximo mês ›.
 * O meio é o MonthRangePicker (escolhe um mês, um período ou limpa no "x").
 * Com um período, as setas andam o tamanho dele (um trimestre pula para o
 * próximo trimestre). Sem mês escolhido, as setas partem do mês atual.
 * Valores no formato AAAA-MM; vazio = todos os meses.
 */
export default function MonthNavigator({ from, to, onChange, placeholder = "Todos os meses", className, align = "end", labels = ["Mês anterior", "Próximo mês"] }: {
  from?: string; to?: string; onChange: (from: string, to: string) => void; placeholder?: string; className?: string;
  align?: "start" | "end";
  /** dicas das setas: [anterior, próximo] */
  labels?: [string, string];
}) {
  const step = (direction: 1 | -1) => {
    if (!from && !to) { const month = shift(thisMonth(), direction); return onChange(month, month); }
    const a = from || to!;
    const b = to || from!;
    const size = span(a, b);
    onChange(shift(a, direction * size), shift(b, direction * size));
  };
  const arrow = (direction: 1 | -1) => {
    const text = direction < 0 ? labels[0] : labels[1];
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="outline" size="icon" className="h-9 w-9 shrink-0" aria-label={text} onClick={() => step(direction)}>
            {direction < 0 ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{text}</TooltipContent>
      </Tooltip>
    );
  };
  return (
    <div className={cn("flex items-center gap-1", className)}>
      {arrow(-1)}
      <MonthRangePicker className="flex-1 min-w-36" align={align} placeholder={placeholder} from={from} to={to} onChange={onChange} />
      {arrow(1)}
    </div>
  );
}
