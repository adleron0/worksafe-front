import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import api from "@/services/api";
import Icon from "@/components/general-components/Icon";
import StatusBadge, { StatusTone } from "@/components/general-components/StatusBadge";
import { cn } from "@/lib/utils";

/** Conversas: tipos (espelham a API), chamadas e pedaços de tela reaproveitados. */

export const CHAT_KEY = "chat";
export const PAGES = { inbox: "/conversas/caixa", channels: "/conversas/numeros", newChannel: "/conversas/numeros/novo", metrics: "/conversas/metricas", sectors: "/conversas/setores", flows: "/conversas/trilhas", supervision: "/conversas/supervisao" } as const;

export const chatApi = {
  get: async <T,>(path: string, params?: Record<string, unknown>) => (await api.get<T>(`chat/${path}`, { params })).data,
  post: async <T,>(path: string, body?: unknown) => (await api.post<T>(`chat/${path}`, body ?? {})).data,
  put: async <T,>(path: string, body?: unknown) => (await api.put<T>(`chat/${path}`, body ?? {})).data,
  patch: async <T,>(path: string, body?: unknown) => (await api.patch<T>(`chat/${path}`, body ?? {})).data,
  delete: async <T,>(path: string) => (await api.delete<T>(`chat/${path}`)).data,
};

export type ChannelStatus = "desconectado" | "aguardando" | "conectado" | "caiu" | "banido";
export type BotMode = "desligado" | "sugere" | "triagem" | "atende";
export interface ChatSettings {
  limites: { novosPorDia: number; porMinuto: number; porHora: number; porDia: number };
  intervalo: { min: number; max: number };
  horario: { enabled: boolean; dias: number[]; inicio: string; fim: string; mensagemFora: string };
  /** o que o bot do número pode fazer */
  bot?: { instrucoes: string; foraDoHorario: boolean; limitePorConversa: number };
  /** nome de quem respondeu na frente de cada mensagem enviada pelo sistema */
  assinatura: { enabled: boolean; formato: "primeiro" | "completo" };
  /** áudios dos clientes viram texto */
  transcrever?: boolean;
}
export interface Channel {
  id: number; type: "whatsapp" | "instagram"; provider?: "evolution" | "cloud" | "meta"; name: string; color: string | null; sectorId: number | null; defaultBotId: number | null; botMode: BotMode;
  phone: string | null; profileName: string | null; status: ChannelStatus; statusReason: string | null; statusAt: string | null; connectedAt: string | null;
  settings: ChatSettings; memberIds: number[]; termsOk: boolean; historyDays: number;
  /** direto (fila do setor) ou trilha (menu de entrada) */
  entry?: "direto" | "trilha"; flowId?: number | null;
  stats?: { sentToday: number; newToday: number; open: number; unread: number };
  /** aproveitamento dos rascunhos do bot nos últimos 30 dias */
  botStats?: { total: number; enviada: number; editada: number; descartada: number; ignorada: number } | null;
}
export interface ChatMeta {
  sectors: SectorOption[];
  flows?: { id: number; name: string; published: boolean }[];
  botModes: { id: BotMode; name: string; description: string }[];
  terms: { version: string; title: string; intro: string; riscos: string[]; protecoes: string[]; boasPraticas: string[]; aceite: string };
  defaults: ChatSettings;
  bots: { id: number; name: string; persona: string | null; role: string | null; avatar: string | null; key: string }[];
  users: { id: number; name: string; imageUrl: string | null }[];
  tagColors: string[];
  serverReady: boolean;
}
export interface ChannelHealth {
  id: number; name: string; type: "whatsapp" | "instagram"; provider: string; status: ChannelStatus; statusReason: string | null; statusAt: string | null; connectedAt: string | null; phone: string | null;
  level: "ok" | "atencao" | "erro";
  warnings: { level: "erro" | "atencao"; text: string }[];
  usage: { minute: number; hour: number; day: number; newToday: number; limits: ChatSettings["limites"] };
  queue: { queued: number; oldestAt: string | null };
  week: { inbound: number; outbound: number; talked: number; answered: number; replyRate: number | null; optOuts: number; drops: number; uptime: number | null };
  failed24: number; lastInboundAt: string | null; lastOutboundAt: string | null;
  events: { id: number; status: ChannelStatus; reason: string | null; createdAt: string }[];
}
export interface FirstResponse { turns: number; answered: number; unanswered: number; medianSec: number | null; avgSec: number | null; humanMedianSec: number | null; within5m: number | null; within1h: number | null; byBot: number }
export interface ChatMetrics {
  days: number; from: string; channels: { id: number; name: string }[];
  totals: { conversations: number; newContacts: number; inbound: number; outbound: number; outHuman: number; outBot: number; outPhone: number; outAuto: number; resolved: number; open: number; waiting: number } | null;
  firstResponse: FirstResponse | null;
  bySector: { sector: number | null; name: string; conversations: number; inbound: number; outbound: number; open: number; medianSec: number | null; within1h: number | null; unanswered: number }[];
  byUser: { userId: number; name: string; imageUrl: string | null; messages: number; conversations: number; firstResponses: number; medianSec: number | null; open: number }[];
  byChannel: { channelId: number; name: string; color: string | null; type: string; conversations: number; inbound: number; outbound: number; medianSec: number | null; unanswered: number }[];
  byDay: { day: string; inbound: number; outbound: number }[];
  byHour: { hour: number; inbound: number }[];
}
/** 45 s · 12 min · 2 h 10 min · 3 dias */
export function duration(sec: number | null | undefined) {
  if (sec === null || sec === undefined) return "—";
  if (sec < 60) return `${Math.round(sec)} s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
  return `${Math.round(h / 24)} dias`;
}
export const useChannelHealth = (id: number, enabled = true) => useQuery({ queryKey: [CHAT_KEY, "health", id], enabled, refetchInterval: 30000, queryFn: () => chatApi.get<ChannelHealth>(`channels/${id}/health`) });
export type ConversationStatus = "aberta" | "aguardando" | "resolvida";
export interface ConversationItem {
  id: number; status: ConversationStatus; sectorId: number | null; sector: { id: number; name: string; color: string | null; waitGoalMin?: number | null } | null;
  /** na fila desde (atendimento sem dono) */
  waitingSince?: string | null; ticketId: number | null; unread: number; lastMessageAt: string | null; lastMessagePreview: string | null; lastDirection: "in" | "out" | null;
  channel: { id: number; name: string; color: string | null; type: string };
  contact: { id: number; name: string | null; pushName: string | null; phone: string | null; avatarUrl: string | null; optOut: boolean; isNew: boolean };
  customer: { id: number; name: string } | null;
  assignedUser: { id: number; name: string; imageUrl: string | null } | null;
  tags: ChatTag[];
}
export interface ChatTag { id: number; name: string; color: string; conversations?: number }
export interface QuickReply { id: number; shortcut: string; title: string; text: string; sectorId: number | null; uses: number }
/** minhas · fila (sem dono, dos meus setores) · todas (visão geral) · resolvidas */
export type Box = "minhas" | "fila" | "todas" | "trilha" | "resolvidas";
export interface ConversationList {
  items: ConversationItem[];
  counts: { minhas: number; minhas_nao_lidas: number; fila: number; todas: number; trilha: number; sem_dono: number; nao_lidas: number; abertas: number };
  seesAll: boolean;
  /** vê mais que as suas e a fila (visão geral ou responsável de setor) */
  wide: boolean;
}
/** Setor de atendimento (fila); o código `key` é o que os bots usam. */
export interface SectorOption { id: number; key: string; name: string; color: string | null }
export interface SectorMember { userId: number; role: "atende" | "responsavel"; name: string; imageUrl: string | null }
export type Distribution = "manual" | "rodizio" | "menos_ocupado";
export type SectorBotMode = "desligado" | "sugere" | "atende";
export interface Sector extends SectorOption {
  teamSeesAll: boolean; order: number; members: SectorMember[]; channels: { id: number; name: string }[]; open: number; waiting: number;
  hours?: ChatSettings["horario"]; botId?: number | null; botMode?: SectorBotMode; botOutOfHours?: boolean;
  distribution?: Distribution; maxPerAgent?: number | null; announcePosition?: boolean; waitGoalMin?: number | null; replyGoalMin?: number | null;
}
export const useSectors = (enabled = true) => useQuery({ queryKey: [CHAT_KEY, "sectors"], enabled, staleTime: 30000, queryFn: () => chatApi.get<Sector[]>("sectors") });
/** Um trecho da conversa: cada vez que ela entra numa fila. */
export interface ChatTicket {
  id: number; status: "fila" | "atendendo" | "transferido" | "resolvido"; origin: "entrada" | "volta" | "transferencia" | "inicio";
  startedAt: string; assignedAt: string | null; firstReplyAt: string | null; endedAt: string | null; sector: string | null; user: string | null;
}
export type MessageStatus = "queued" | "sending" | "sent" | "delivered" | "read" | "failed" | "received";
export interface ChatMedia {
  url?: string | null; mimetype?: string | null; fileName?: string | null; size?: number | null; seconds?: number | null; ptt?: boolean;
  /** pending (baixando) | ok | failed | too_big */
  state?: string; lat?: number; lng?: number;
  /** áudio transcrito (pending | ok | failed) */
  transcript?: string | null; transcriptState?: string | null;
}
export interface ChatMessage {
  id: number; direction: "in" | "out" | "note"; type: string; text: string; media: ChatMedia | null; status: MessageStatus; error: string | null;
  origin: string; sentAt: string; sentBy: string | null;
}
export interface ConversationDetail extends ConversationItem {
  channel: ConversationItem["channel"] & { status: ChannelStatus; phone: string | null; sectorId: number | null; botMode: BotMode; defaultBotId?: number | null; provider?: "evolution" | "cloud" | "meta" };
  /** atendimento aberto agora (protocolo) */
  ticket: { id: number; status: ChatTicket["status"]; origin: ChatTicket["origin"]; startedAt: string } | null;
  messages: ChatMessage[];
  hasMore: boolean;
  /** Instagram e WhatsApp oficial: até quando dá para responder (24 h depois da última mensagem do cliente) */
  replyUntil: string | null;
  /** conversa passando pela trilha de entrada agora */
  trail?: { id: number; flow: string; startedAt: string; expiresAt: string | null } | null;
  /** como as minhas mensagens saem assinadas neste número (null = sem assinatura) */
  signature: string | null;
  /** bot atendendo esta conversa (passar para bot / modo atende) */
  bot?: ChatBotLite | null;
  /** rascunho do bot esperando alguém enviar, editar ou descartar */
  suggestion?: { id: number; text: string; createdAt: string; bot: ChatBotLite | null } | null;
}
// ---------------------------------------------------------------- trilhas de entrada

export type FlowNodeType = "message" | "menu" | "question" | "condition" | "ai" | "sector" | "bot" | "end";
export type FlowValidation = "texto" | "nome" | "cpf_cnpj" | "email" | "numero" | "cidade";
export type FlowRule = "horario" | "cliente" | "os_aberta" | "proposta_aberta";
export interface FlowOption { id: string; label: string; keywords?: string; description?: string; next?: string | null }
export interface FlowNode {
  id: string; type: FlowNodeType; text?: string; next?: string | null; options?: FlowOption[]; ai?: boolean;
  field?: string; validate?: FlowValidation; rule?: FlowRule; hours?: { dias: number[]; inicio: string; fim: string };
  yes?: string | null; no?: string | null; sectorId?: number | null;
}
export interface FlowSettings { fallbackSectorId: number | null; timeoutMin: number; reentryHours: number; continueDays: number; maxAttempts: number; humanLabel: string }
export interface FlowDoc { start: string; nodes: Record<string, FlowNode>; settings: FlowSettings }
export interface FlowListItem { id: number; name: string; version: number; publishedAt: string | null; changed: boolean; channels: { id: number; name: string }[]; last30: { total: number; alone: number } }
export interface FlowDetail { id: number; name: string; version: number; publishedAt: string | null; draft: FlowDoc; changed: boolean; problems: string[]; channels: { id: number; name: string }[] }
export interface FlowInteractive { kind: "buttons" | "list"; body: string; button?: string; rows: { id: string; title: string; description?: string }[] }
export interface FlowSimOut {
  texts: string[]; interactive: FlowInteractive | null; state: unknown;
  finish: { kind: "sector" | "recepcao" | "bot" | "end" | "continue"; sectorId: number | null; via: string; note: string; sectorName: string | null } | null;
}
export const useFlows = (enabled = true) => useQuery({ queryKey: [CHAT_KEY, "flows"], enabled, staleTime: 30000, queryFn: () => chatApi.get<FlowListItem[]>("flows") });

/** Disponível/ausente na fila (e se está com o sistema aberto). */
export const usePresence = (enabled = true) => useQuery({ queryKey: [CHAT_KEY, "presence"], enabled, staleTime: 60000, queryFn: () => chatApi.get<{ available: boolean; online: boolean }>("presence") });

export interface ChatBotLite { id: number; name: string; persona: string | null; avatar: string | null }

// ---------------------------------------------------------------- tempo real (estado)

let liveOn = false;
const liveListeners = new Set<() => void>();
export const setChatLive = (value: boolean) => { if (liveOn !== value) { liveOn = value; liveListeners.forEach((fn) => fn()); } };
/** true enquanto o tempo real (SSE) está ligado: as telas atualizam com menos frequência. */
export const useChatLive = () => useSyncExternalStore((fn) => { liveListeners.add(fn); return () => liveListeners.delete(fn); }, () => liveOn);
/** Intervalo de atualização: devagar com o tempo real ligado, rápido sem ele. */
export const useLiveInterval = (fallbackMs: number, liveMs = 60000) => (useChatLive() ? liveMs : fallbackMs);

export const useQuickReplies = (enabled = true) => useQuery({ queryKey: [CHAT_KEY, "replies"], enabled, staleTime: 60000, queryFn: () => chatApi.get<QuickReply[]>("quick-replies") });
export const useChatTags = (enabled = true) => useQuery({ queryKey: [CHAT_KEY, "tags"], enabled, staleTime: 60000, queryFn: () => chatApi.get<ChatTag[]>("tags") });

/** Etiqueta pequena: bolinha na cor + nome. */
export function TagChip({ tag, className, onRemove }: { tag: Pick<ChatTag, "name" | "color">; className?: string; onRemove?: () => void }) {
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1 rounded-full border bg-background px-1.5 py-px text-[10px] font-medium text-muted-foreground", className)}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: tag.color }} />
      <span className="truncate">{tag.name}</span>
      {onRemove && <button type="button" onClick={onRemove} aria-label={`Tirar ${tag.name}`} className="-mr-0.5 cursor-pointer rounded-full hover:text-foreground"><Icon name="x" className="h-2.5 w-2.5" /></button>}
    </span>
  );
}

/** Troca as variáveis da resposta rápida pelos dados da conversa. */
export function fillReply(text: string, vars: { nome?: string | null; empresa?: string | null; atendente?: string | null }) {
  const nome = (vars.nome ?? "").trim();
  const looksLikeName = !!nome && !/^[+\d\s()-]+$/.test(nome) && !nome.startsWith("@");
  const first = looksLikeName ? nome.split(/\s+/)[0] : "";
  return text
    .replace(/\{primeiro_nome\}/gi, first)
    .replace(/\{nome\}/gi, looksLikeName ? nome : "")
    .replace(/\{empresa\}/gi, (vars.empresa ?? "").trim())
    .replace(/\{atendente\}/gi, (vars.atendente ?? "").trim().split(/\s+/)[0] ?? "")
    .replace(/ +([!?.,])/g, "$1").replace(/ {2,}/g, " ");
}

export const useChatMeta = (enabled = true) => useQuery({ queryKey: [CHAT_KEY, "meta"], enabled, staleTime: 5 * 60 * 1000, queryFn: () => chatApi.get<ChatMeta>("meta") });
export const useChannels = (enabled = true, refetchInterval: number | false = 15000) =>
  useQuery({ queryKey: [CHAT_KEY, "channels"], enabled, refetchInterval, queryFn: () => chatApi.get<Channel[]>("channels") });
/** Conversas com mensagem não lida (contador do menu). */
export function useChatUnread(enabled = true) {
  const refetchInterval = useLiveInterval(20000, 120000);
  const { data } = useQuery({ queryKey: [CHAT_KEY, "unread"], enabled, refetchInterval, retry: false, queryFn: () => chatApi.get<{ conversations: number }>("unread") });
  return data?.conversations ?? 0;
}

/** Tela larga (desktop): três colunas. Abaixo disso, uma tela de cada vez. */
export function useMedia(query: string) {
  return useSyncExternalStore(
    (notify) => { const list = window.matchMedia(query); list.addEventListener("change", notify); return () => list.removeEventListener("change", notify); },
    () => window.matchMedia(query).matches,
  );
}

// ---------------------------------------------------------------- formatação

/** 5511912345678 → (11) 91234-5678 */
export function formatPhone(value: string | null | undefined) {
  const digits = String(value ?? "").replace(/\D/g, "");
  const local = digits.startsWith("55") && digits.length >= 12 ? digits.slice(2) : digits;
  if (local.length === 11) return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
  if (local.length === 10) return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
  return value ? `+${digits}` : "";
}
export const contactName = (contact: Pick<ConversationItem["contact"], "name" | "pushName" | "phone">) => contact.name || contact.pushName || formatPhone(contact.phone) || "Contato";
export const timeBr = (value: string) => new Date(value).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
/** Hora se for hoje, "ontem", dia da semana nesta semana, senão a data curta. */
export function when(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const today = new Date();
  const days = Math.floor((new Date(today.toDateString()).getTime() - new Date(date.toDateString()).getTime()) / 86400000);
  if (days <= 0) return timeBr(value);
  if (days === 1) return "ontem";
  if (days < 7) return date.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}
export function dayLabel(value: string) {
  const date = new Date(value);
  const days = Math.floor((new Date(new Date().toDateString()).getTime() - new Date(date.toDateString()).getTime()) / 86400000);
  if (days <= 0) return "Hoje";
  if (days === 1) return "Ontem";
  return date.toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });
}

// ---------------------------------------------------------------- pedaços de tela

export function ContactAvatar({ name, url, size = 44, color, className }: { name: string | null; url?: string | null; size?: number; color?: string | null; className?: string }) {
  const clean = (name ?? "").replace(/[^\p{L}\p{N} ]/gu, "").trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : (parts[0] ?? "?").slice(0, 2);
  let hash = 0;
  for (const char of clean) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return (
    <span className={cn("relative inline-grid shrink-0", className)} style={{ width: size, height: size }}>
      {url
        ? <img src={url} alt="" className="h-full w-full rounded-full object-cover" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = "none"; }} />
        : (
          <span className="grid h-full w-full place-items-center rounded-full font-semibold text-white select-none" style={{ fontSize: size * 0.36, background: `linear-gradient(135deg, hsl(${hash} 45% 52%), hsl(${(hash + 35) % 360} 50% 40%))` }}>
            {letters.toUpperCase()}
          </span>
        )}
      {color && <span className="absolute -right-0.5 -bottom-0.5 rounded-full ring-2 ring-background" style={{ width: Math.max(10, size * 0.28), height: Math.max(10, size * 0.28), background: color }} />}
    </span>
  );
}

/** Ícone do WhatsApp (marca), na cor oficial. */
export function WhatsAppLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="#25D366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Z" />
      <path fill="#fff" d="M17.3 14.6c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1l-.9 1.1c-.2.2-.3.2-.6.1a8 8 0 0 1-2.4-1.5 9 9 0 0 1-1.7-2.1c-.2-.3 0-.4.1-.6l.5-.5.3-.5v-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6a1.1 1.1 0 0 0-.8.4 3.4 3.4 0 0 0-1 2.5 5.9 5.9 0 0 0 1.2 3.1 13.5 13.5 0 0 0 5.2 4.6c1.9.8 2.6.9 3.5.7a3 3 0 0 0 2-1.4 2.4 2.4 0 0 0 .2-1.4c-.1-.1-.3-.2-.6-.3Z" />
    </svg>
  );
}

/** Ícone do Instagram (marca). */
export function InstagramLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="ws-ig" cx="30%" cy="107%" r="150%">
          <stop offset="0" stopColor="#fdf497" /><stop offset=".05" stopColor="#fdf497" /><stop offset=".45" stopColor="#fd5949" /><stop offset=".6" stopColor="#d6249f" /><stop offset=".9" stopColor="#285AEB" />
        </radialGradient>
      </defs>
      <rect x="2" y="2" width="20" height="20" rx="6" fill="url(#ws-ig)" />
      <rect x="6.5" y="6.5" width="11" height="11" rx="5.5" fill="none" stroke="#fff" strokeWidth="1.8" />
      <circle cx="17.3" cy="6.8" r="1.1" fill="#fff" />
    </svg>
  );
}

/** Logo do canal pelo tipo. */
export const ChannelLogo = ({ type, className }: { type?: string | null; className?: string }) => (type === "instagram" ? <InstagramLogo className={className} /> : <WhatsAppLogo className={className} />);

/** Telefone ou @usuário, conforme o canal. */
export const contactHandle = (contact: { phone: string | null; pushName: string | null }, type?: string | null) => (type === "instagram" ? contact.pushName ?? "Instagram" : formatPhone(contact.phone));

const STATUS: Record<ChannelStatus, { tone: StatusTone; label: string; pulse: boolean }> = {
  conectado: { tone: "success", label: "Conectado", pulse: true },
  aguardando: { tone: "warning", label: "Aguardando conexão", pulse: true },
  caiu: { tone: "warning", label: "Conexão caiu", pulse: true },
  banido: { tone: "danger", label: "Bloqueado", pulse: false },
  desconectado: { tone: "neutral", label: "Desconectado", pulse: false },
};
export const channelStatusLabel = (status: ChannelStatus) => STATUS[status]?.label ?? status;
export const ChannelStatusBadge = ({ status }: { status: ChannelStatus }) => <StatusBadge tone={STATUS[status].tone} pulse={STATUS[status].pulse}>{STATUS[status].label}</StatusBadge>;

/** Selo do número na conversa: bolinha na cor do canal + nome. */
export function ChannelPill({ channel, className }: { channel: { name: string; color: string | null }; className?: string }) {
  return (
    <span className={cn("inline-flex max-w-full items-center gap-1.5 rounded-full border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground", className)}>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: channel.color ?? "#149E5E" }} />
      <span className="truncate">{channel.name}</span>
    </span>
  );
}

/** ✓ enviada · ✓✓ entregue · ✓✓ azul lida · relógio na fila · ! falhou */
export function MessageTicks({ status, className }: { status: MessageStatus; className?: string }) {
  if (status === "queued" || status === "sending") return <Icon name="clock-3" className={cn("h-3.5 w-3.5 opacity-70", className)} />;
  if (status === "failed") return <Icon name="circle-alert" className={cn("h-3.5 w-3.5 text-red-500", className)} />;
  if (status === "sent") return <Icon name="check" className={cn("h-3.5 w-3.5 opacity-70", className)} />;
  if (status === "delivered") return <Icon name="check-check" className={cn("h-3.5 w-3.5 opacity-70", className)} />;
  if (status === "read") return <Icon name="check-check" className={cn("h-3.5 w-3.5 text-sky-500", className)} />;
  return null;
}

export const TICK_LABEL: Partial<Record<MessageStatus, string>> = {
  queued: "Na fila: sai em instantes, no ritmo do número", sending: "Enviando…", sent: "Enviada", delivered: "Entregue", read: "Lida", failed: "Não foi enviada",
};

export const DAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
