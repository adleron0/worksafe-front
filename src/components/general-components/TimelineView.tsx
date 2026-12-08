import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * Linha do tempo por linha (pessoa, equipamento, sala...): o tempo corre na
 * horizontal, um dia por coluna, e cada linha recebe barras (períodos), faixas
 * de fundo (indisponibilidade) e marcas de dia (algo que aconteceu naquele dia).
 *
 * Só exibe: quem usa decide o que cada barra significa e o que o clique faz.
 * Datas sempre em "AAAA-MM-DD".
 */
export interface TimelineBar {
  id: string | number; start: string; end: string; label: string;
  /**
   * Parte do dia que a barra ocupa: dia inteiro (padrão), manhã (metade de cima da faixa),
   * tarde (metade de baixo) ou noite (faixa própria). Manhã e tarde dividem a mesma faixa.
   */
  part?: "full" | "am" | "pm" | "night";
  /** Cor de fundo da barra (hex ou rgb). */
  color?: string;
  /** Texto do balão ao passar o mouse. */
  hint?: string;
  onClick?: () => void;
}
export interface TimelineBand {
  id: string | number; start: string; end: string | null; label: string;
  /** Ainda vai acontecer (férias programadas): traço mais leve. */
  planned?: boolean;
  hint?: string; onClick?: () => void;
}
export interface TimelineMark { date: string; hint?: string }
export interface TimelineRow {
  id: string | number; title: string; subtitle?: string;
  bars: TimelineBar[]; bands?: TimelineBand[]; marks?: TimelineMark[];
  /** Realça a linha (por exemplo, quem atende ao filtro). */
  highlight?: boolean; onTitleClick?: () => void;
}
interface TimelineViewProps {
  from: string; to: string; today?: string; rows: TimelineRow[];
  /** Largura de cada dia, em pixels. */
  dayWidth?: number; titleWidth?: number; emptyMessage?: string;
  /** Período em destaque (por exemplo, as datas de uma busca por quem está livre). */
  focus?: { start: string; end: string } | null;
  /**
   * Altura mínima da área das linhas: com poucas linhas, a grade (fins de semana, hoje)
   * continua abaixo delas até essa altura, para a tela não parecer cortada.
   */
  minBodyHeight?: number;
  /** Aviso no meio da área vazia (por exemplo, "ninguém escalado neste período"). */
  overlay?: ReactNode;
  /** Dias sem expediente (feriado, recesso): marcados no cabeçalho e na coluna. */
  holidays?: Array<{ date: string; name: string }>;
  /** Clique num espaço vazio de uma linha: o dia clicado e onde o clique foi na tela. */
  onDayClick?: (rowId: string | number, date: string, at: { x: number; y: number }) => void;
  className?: string;
}

const DAY = 86400000;
const time = (date: string) => new Date(`${date}T00:00:00.000Z`).getTime();
const WEEKDAY = ["D", "S", "T", "Q", "Q", "S", "S"];
const MONTH = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const BAR_HEIGHT = 26;
const BAR_GAP = 3;
const ROW_PADDING = 6;
const MARK_SPACE = 8;

/** Duas partes do dia cabem na mesma faixa só quando são manhã e tarde. */
const sharesLane = (a: TimelineBar["part"], b: TimelineBar["part"]) => (a === "am" && b === "pm") || (a === "pm" && b === "am");

/** Barras que se cruzam vão para faixas diferentes da mesma linha, para nenhuma esconder a outra; manhã e tarde dividem a faixa. */
function lanesOf(bars: TimelineBar[]): Array<TimelineBar & { lane: number }> {
  const lanes: Array<Array<TimelineBar>> = [];
  return [...bars].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end)).map((bar) => {
    let lane = lanes.findIndex((placed) => placed.every((other) => other.end < bar.start || other.start > bar.end || sharesLane(other.part, bar.part)));
    if (lane < 0) { lane = lanes.length; lanes.push([]); }
    lanes[lane].push(bar);
    return { ...bar, lane };
  });
}

export default function TimelineView({ from, to, today, rows, dayWidth: minDayWidth = 30, titleWidth = 208, emptyMessage = "Nada para mostrar neste período.", focus, minBodyHeight = 0, overlay, holidays, onDayClick, className }: TimelineViewProps) {
  const scroller = useRef<HTMLDivElement>(null);
  // largura disponível: os dias esticam até ocupar a caixa toda (nunca abaixo do mínimo pedido)
  const [boxWidth, setBoxWidth] = useState(0);
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const measure = () => setBoxWidth(box.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const days = useMemo(() => {
    const count = Math.max(1, Math.round((time(to) - time(from)) / DAY) + 1);
    return Array.from({ length: count }, (_, index) => {
      const date = new Date(time(from) + index * DAY);
      return { iso: date.toISOString().slice(0, 10), day: date.getUTCDate(), weekday: date.getUTCDay(), month: date.getUTCMonth(), year: date.getUTCFullYear() };
    });
  }, [from, to]);
  const months = useMemo(() => {
    const out: Array<{ key: string; label: string; span: number }> = [];
    for (const day of days) {
      const key = `${day.year}-${day.month}`;
      const last = out[out.length - 1];
      if (last?.key === key) last.span += 1;
      else out.push({ key, label: `${MONTH[day.month]} ${day.year}`, span: 1 });
    }
    return out;
  }, [days]);
  const dayWidth = Math.max(minDayWidth, Math.min(96, Math.floor((boxWidth - titleWidth) / days.length) || 0));
  const width = days.length * dayWidth;
  /** Posição de um período dentro da janela: recorta o que fica para fora. */
  const place = (start: string, end: string | null) => {
    const first = Math.max(0, Math.round((time(start) - time(from)) / DAY));
    const last = Math.min(days.length - 1, end ? Math.round((time(end) - time(from)) / DAY) : days.length - 1);
    return last < first ? null : { left: first * dayWidth, width: (last - first + 1) * dayWidth, cutLeft: start < from, cutRight: !end || end > to };
  };
  const laidOut = rows.map((row) => {
    const bars = lanesOf(row.bars);
    const lanes = Math.max(1, ...bars.map((bar) => bar.lane + 1));
    return { row, bars, height: ROW_PADDING * 2 + lanes * BAR_HEIGHT + (lanes - 1) * BAR_GAP + MARK_SPACE };
  });
  const filler = Math.max(overlay ? 200 : 0, minBodyHeight - laidOut.reduce((sum, item) => sum + item.height, 0));
  const todayAt = today && today >= from && today <= to ? Math.round((time(today) - time(from)) / DAY) * dayWidth : null;
  const focusAt = focus ? place(focus.start, focus.end) : null;
  const holidayOf = useMemo(() => {
    const out = new Map<string, string>();
    for (const day of holidays ?? []) out.set(day.date, out.has(day.date) ? `${out.get(day.date)} · ${day.name}` : day.name);
    return out;
  }, [holidays]);
  const holidayCols = days.map((day, index) => (holidayOf.has(day.iso) ? index : -1)).filter((index) => index >= 0);
  /** Clique no vazio da linha (não numa barra nem numa faixa clicável): vira o dia daquela coluna. */
  const dayClick = (rowId: string | number) => (event: React.MouseEvent<HTMLDivElement>) => {
    if (!onDayClick || (event.target as HTMLElement).closest("[data-timeline-item]")) return;
    const index = Math.floor((event.clientX - event.currentTarget.getBoundingClientRect().left) / dayWidth);
    const day = days[Math.min(days.length - 1, Math.max(0, index))];
    if (day) onDayClick(rowId, day.iso, { x: event.clientX, y: event.clientY });
  };

  // abre com o dia de hoje à vista
  useEffect(() => {
    if (todayAt !== null && scroller.current) scroller.current.scrollLeft = Math.max(0, todayAt - dayWidth * 3);
  }, [todayAt, dayWidth, from]);

  return (
    <div ref={scroller} className={cn("overflow-x-auto rounded-lg border", className)} role="table" aria-label="Linha do tempo">
      <div style={{ width: titleWidth + width }} className="relative">
        {/* cabeçalho: meses e dias */}
        <div className="sticky top-0 z-20 flex border-b bg-muted/60 text-xs" role="row">
          <div className="sticky left-0 z-30 shrink-0 border-r bg-muted" style={{ width: titleWidth }} />
          <div style={{ width }}>
            <div className="flex border-b">
              {months.map((month) => <div key={month.key} className="shrink-0 truncate border-r px-2 py-1 font-semibold capitalize" style={{ width: month.span * dayWidth }}>{month.label}</div>)}
            </div>
            <div className="flex">
              {days.map((day) => {
                const holiday = holidayOf.get(day.iso);
                const cell = (
                  <div key={day.iso} className={cn("shrink-0 border-r py-1 text-center leading-tight", (day.weekday === 0 || day.weekday === 6) && "bg-muted text-muted-foreground",
                    holiday && "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300", day.iso === today && "bg-primary text-primary-foreground font-semibold")} style={{ width: dayWidth }}
                    aria-label={holiday ? `${day.day}: ${holiday}` : undefined}>
                    <div className="text-[10px]">{holiday ? "F" : WEEKDAY[day.weekday]}</div>
                    <div className="tabular-nums">{day.day}</div>
                  </div>
                );
                return holiday ? <Tooltip key={day.iso}><TooltipTrigger asChild>{cell}</TooltipTrigger><TooltipContent>{holiday}</TooltipContent></Tooltip> : cell;
              })}
            </div>
          </div>
        </div>

        {!rows.length && !overlay && <p className="p-6 text-sm text-muted-foreground">{emptyMessage}</p>}
        {laidOut.map(({ row, bars, height }) => {
          return (
            <div key={row.id} className={cn("flex border-b last:border-b-0", row.highlight && "bg-primary/5")} role="row" style={{ height }}>
              <div className={cn("sticky left-0 z-10 flex shrink-0 flex-col justify-center border-r px-3", row.highlight ? "bg-[color-mix(in_oklab,var(--background)_92%,var(--primary))]" : "bg-background")} style={{ width: titleWidth }} role="rowheader">
                {row.onTitleClick
                  ? <button type="button" className="truncate text-left text-sm font-medium hover:underline" onClick={row.onTitleClick}>{row.title}</button>
                  : <p className="truncate text-sm font-medium">{row.title}</p>}
                {row.subtitle && <p className="truncate text-xs text-muted-foreground">{row.subtitle}</p>}
              </div>
              <div className={cn("relative", onDayClick && "cursor-cell")} style={{ width }} role="cell" onClick={onDayClick ? dayClick(row.id) : undefined}>
                {/* fins de semana, feriados, período em destaque e hoje */}
                {days.map((day, index) => (day.weekday === 0 || day.weekday === 6) && <div key={day.iso} className="absolute inset-y-0 bg-muted/50" style={{ left: index * dayWidth, width: dayWidth }} />)}
                {holidayCols.map((index) => <div key={`h${index}`} className="absolute inset-y-0 bg-rose-500/10" style={{ left: index * dayWidth, width: dayWidth }} />)}
                {focusAt && <div className="absolute inset-y-0 border-x border-primary/50 bg-primary/10" style={{ left: focusAt.left, width: focusAt.width }} />}
                {todayAt !== null && <div className="absolute inset-y-0 z-[5] border-l-2 border-primary" style={{ left: todayAt }} />}
                {/* faixas de fundo: indisponibilidade */}
                {(row.bands ?? []).map((band) => {
                  const at = place(band.start, band.end);
                  if (!at) return null;
                  const classes = cn("absolute inset-y-0 flex items-center overflow-hidden border-x px-1 text-left text-[10px] font-medium text-muted-foreground",
                    band.planned ? "border-dotted border-muted-foreground/50" : "border-dashed border-muted-foreground/40", band.onClick && "z-[4] cursor-pointer hover:bg-muted/40");
                  const style = { left: at.left, width: at.width, backgroundImage: `repeating-linear-gradient(135deg, color-mix(in oklab, currentColor ${band.planned ? 8 : 14}%, transparent) 0 6px, transparent 6px 12px)` };
                  const label = <span className={cn("truncate rounded bg-background/80 px-1", band.planned && "italic")}>{band.label}</span>;
                  return band.onClick
                    ? <button key={band.id} type="button" data-timeline-item className={classes} style={style} aria-label={band.hint ?? band.label} onClick={band.onClick}>{label}</button>
                    : <div key={band.id} className={classes} style={style}>{label}</div>;
                })}
                {/* barras: períodos */}
                {bars.map((bar) => {
                  const at = place(bar.start, bar.end);
                  if (!at) return null;
                  const half = bar.part === "am" || bar.part === "pm";
                  const top = ROW_PADDING + bar.lane * (BAR_HEIGHT + BAR_GAP) + (bar.part === "pm" ? BAR_HEIGHT / 2 : 0);
                  const style = { left: at.left + 1, width: at.width - 2, top, height: half ? BAR_HEIGHT / 2 - 1 : BAR_HEIGHT, backgroundColor: bar.color ?? "#64748b",
                    // noite: listras, para não se confundir com o dia inteiro
                    ...(bar.part === "night" ? { backgroundImage: "repeating-linear-gradient(90deg, rgba(0,0,0,.28) 0 5px, transparent 5px 10px)" } : {}) };
                  const classes = cn("absolute z-[6] flex items-center overflow-hidden px-1.5 font-medium text-white shadow-sm", half ? "text-[9px] leading-none" : "text-[11px]", at.cutLeft ? "rounded-l-none" : "rounded-l", at.cutRight ? "rounded-r-none" : "rounded-r");
                  return bar.onClick
                    ? <button key={bar.id} type="button" data-timeline-item className={cn(classes, "hover:brightness-110 focus-visible:outline focus-visible:outline-2")} style={style} aria-label={bar.hint ?? bar.label} onClick={bar.onClick}><span className="truncate">{bar.label}</span></button>
                    : <div key={bar.id} data-timeline-item className={classes} style={style}><span className="truncate">{bar.label}</span></div>;
                })}
                {/* marcas de dia */}
                {(row.marks ?? []).map((mark) => {
                  const at = place(mark.date, mark.date);
                  return at && <span key={mark.date} className="absolute z-[7] h-1.5 w-1.5 rounded-full bg-foreground" style={{ left: at.left + dayWidth / 2 - 3, bottom: 3 }} aria-label={mark.hint} />;
                })}
              </div>
            </div>
          );
        })}

        {/* espaço abaixo das linhas: a grade continua até o fim, com o aviso no meio */}
        {filler > 0 && (
          <div className={cn("flex", laidOut.length > 0 && "border-t")} style={{ height: filler }}>
            <div className="sticky left-0 z-10 shrink-0 border-r bg-background" style={{ width: titleWidth }} />
            <div className="relative" style={{ width }}>
              {days.map((day, index) => (day.weekday === 0 || day.weekday === 6) && <div key={day.iso} className="absolute inset-y-0 bg-muted/50" style={{ left: index * dayWidth, width: dayWidth }} />)}
              {holidayCols.map((index) => <div key={`h${index}`} className="absolute inset-y-0 bg-rose-500/10" style={{ left: index * dayWidth, width: dayWidth }} />)}
              {focusAt && <div className="absolute inset-y-0 border-x border-primary/50 bg-primary/10" style={{ left: focusAt.left, width: focusAt.width }} />}
              {todayAt !== null && <div className="absolute inset-y-0 z-[5] border-l-2 border-primary/60" style={{ left: todayAt }} />}
            </div>
          </div>
        )}
        {overlay && filler > 0 && (
          // fica preso à parte visível da caixa, mesmo rolando de lado
          <div className="pointer-events-none sticky left-0 z-20 flex items-center justify-center px-4" style={{ width: boxWidth || "100%", height: filler, marginTop: -filler }}>
            <div className="pointer-events-auto max-w-md rounded-lg border bg-background/95 p-5 text-center shadow-sm">{overlay}</div>
          </div>
        )}
      </div>
    </div>
  );
}
