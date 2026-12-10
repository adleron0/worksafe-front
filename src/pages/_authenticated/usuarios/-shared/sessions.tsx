import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** Mexeu nos últimos 5 min = "agora". */
export const ONLINE_MS = 5 * 60 * 1000;

export function fullDateTime(value?: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

/** "há instantes", "há 12 min", "há 3 h", "ontem às 14:20", "05/12 às 09:10", "05/12/2025". */
export function timeAgo(value?: string | null, now = Date.now()) {
  if (!value) return "";
  const date = new Date(value);
  const diff = now - date.getTime();
  if (diff < ONLINE_MS) return "há instantes";
  const min = Math.floor(diff / 60000);
  if (min < 60) return `há ${min} min`;
  const hours = Math.floor(min / 60);
  const today = new Date(now);
  const sameDay = date.toDateString() === today.toDateString();
  if (sameDay) return `há ${hours} h`;
  const time = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const yesterday = new Date(now - 86400000);
  if (date.toDateString() === yesterday.toDateString()) return `ontem às ${time}`;
  if (date.getFullYear() === today.getFullYear()) {
    return `${date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${time}`;
  }
  return date.toLocaleDateString("pt-BR");
}

/**
 * Última atividade com bolinha verde quando está mexendo agora; data exata no balão.
 * `live={false}` (sessão já encerrada) nunca mostra "Agora".
 */
export function LastSeen({ value, live = true, className }: { value?: string | null; live?: boolean; className?: string }) {
  if (!value) return <span className={cn("text-muted-foreground", className)}>Nunca entrou</span>;
  const online = live && Date.now() - new Date(value).getTime() < ONLINE_MS;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums", className)}>
          {online && <span className="size-2 rounded-full bg-green-500 ring-2 ring-green-500/25" aria-hidden />}
          <span className={online ? "font-medium text-green-700 dark:text-green-400" : undefined}>{online ? "Agora" : timeAgo(value)}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{fullDateTime(value)}</TooltipContent>
    </Tooltip>
  );
}

/** Navegador, sistema e tipo de aparelho a partir do User-Agent. */
export function deviceOf(ua?: string | null): { browser: string; os: string; icon: "smartphone" | "tablet" | "monitor" } {
  const s = ua ?? "";
  const browser = /Edg\//.test(s) ? "Edge"
    : /OPR\/|Opera/.test(s) ? "Opera"
    : /SamsungBrowser/.test(s) ? "Samsung Internet"
    : /Firefox\/|FxiOS/.test(s) ? "Firefox"
    : /Chrome\/|CriOS/.test(s) ? "Chrome"
    : /Safari\//.test(s) ? "Safari"
    : s ? "Navegador" : "Desconhecido";
  const os = /iPad/.test(s) ? "iPad"
    : /iPhone/.test(s) ? "iPhone"
    : /Android/.test(s) ? "Android"
    : /Windows/.test(s) ? "Windows"
    : /Mac OS X|Macintosh/.test(s) ? "Mac"
    : /Linux/.test(s) ? "Linux"
    : "";
  const icon = /iPad|Tablet/.test(s) ? "tablet" : /Mobi|iPhone|Android/.test(s) ? "smartphone" : "monitor";
  return { browser, os, icon };
}
