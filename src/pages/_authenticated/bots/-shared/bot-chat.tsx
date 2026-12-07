import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tip } from "../../comercial/-shared/commercial";
import { BotAvatar, COLORS, parseFace } from "./avatar";
import { Bot, Conversation, aiApi, useBots, useTeam } from "./bots";
import { ConversationPane, PageContextPayload } from "./conversation";
import { botOnPath, pageLabelFor, shortcutsFor } from "./pages";

/**
 * Bots nas páginas (plano: worksafe/bots-nas-paginas-planejamento).
 * - BotChatProvider: fica no layout, sobrevive à troca de página; guarda qual bot
 *   está aberto, a conversa de cada um, quem está trabalhando e quem terminou.
 * - BotDock: os rostinhos no topo (Header), à esquerda do "?".
 * - BotQuickChat: a janela flutuante (no celular quase tela cheia) e a bolha minimizada.
 * - useBotContext: a tela de detalhe diz qual registro está aberto ("esta proposta").
 */

export interface PageBot { id: number; key: string; persona: string; role: string; avatar: string; pages: string[]; allowed: boolean; permission: string }
export interface RecordContext { entity: string; id?: number; title?: string; label?: string }

type View = "open" | "min" | "closed";
interface ChatState {
  openBotId: number | null;
  view: View;
  /** conversa de cada bot: número, "nova" (pediu conversa nova) ou ainda não escolhida (usa a mais recente) */
  conversations: Record<number, number | "nova" | undefined>;
  running: Record<number, boolean>;
  /** terminou enquanto a janela não estava à vista */
  unread: Record<number, boolean>;
  /** quantas ações pendentes de cada bot a pessoa já viu (o rosto para de pedir atenção) */
  seen: Record<number, number>;
}

interface ChatApi extends ChatState {
  open: (botId: number) => void;
  minimize: () => void;
  close: () => void;
  ack: (botId: number, pending: number) => void;
  setConversation: (botId: number, id: number | "nova" | undefined) => void;
  setRunning: (botId: number, running: boolean, persona: string) => void;
  record: RecordContext | null;
  setRecord: (record: RecordContext | null) => void;
}

const ChatContext = createContext<ChatApi | null>(null);
export const useBotChat = () => useContext(ChatContext);

const MOBILE = "(max-width: 639px)";
function useMobile() {
  return useSyncExternalStore(
    (notify) => { const query = window.matchMedia(MOBILE); query.addEventListener("change", notify); return () => query.removeEventListener("change", notify); },
    () => window.matchMedia(MOBILE).matches,
  );
}

/** A área de Bots já é a conversa: lá não aparecem rostinhos nem janela. */
const inBotsArea = (path: string) => path === "/bots" || path.startsWith("/bots/");

export const usePageBots = () => useQuery({ queryKey: ["aiPageBots"], staleTime: 5 * 60 * 1000, queryFn: () => aiApi.get<PageBot[]>("bots/pages") });

export function BotChatProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ChatState>({ openBotId: null, view: "closed", conversations: {}, running: {}, unread: {}, seen: {} });
  const [record, setRecord] = useState<RecordContext | null>(null);
  const viewRef = useRef(state);
  viewRef.current = state;

  const open = useCallback((botId: number) => setState((s) => ({ ...s, openBotId: botId, view: "open", unread: { ...s.unread, [botId]: false } })), []);
  const minimize = useCallback(() => setState((s) => ({ ...s, view: "min" })), []);
  const close = useCallback(() => setState((s) => ({ ...s, view: "closed" })), []);
  const ack = useCallback((botId: number, pending: number) => setState((s) => (s.seen[botId] === pending ? s : { ...s, seen: { ...s.seen, [botId]: pending } })), []);
  const setConversation = useCallback((botId: number, id: number | "nova" | undefined) => setState((s) => ({ ...s, conversations: { ...s.conversations, [botId]: id } })), []);
  const setRunning = useCallback((botId: number, running: boolean, persona: string) => {
    const before = viewRef.current;
    if (!!before.running[botId] === running) return;
    const visible = before.view === "open" && before.openBotId === botId;
    // terminou longe dos olhos: ponto verde no rosto e um aviso
    if (!running && !visible) toast({ title: `${persona} terminou`, description: "Toque no rosto lá em cima para ver a resposta.", variant: "success" });
    setState((s) => ({ ...s, running: { ...s.running, [botId]: running }, unread: !running && !visible ? { ...s.unread, [botId]: true } : s.unread }));
  }, []);

  const value = useMemo<ChatApi>(() => ({ ...state, open, minimize, close, ack, setConversation, setRunning, record, setRecord }), [state, open, minimize, close, ack, setConversation, setRunning, record]);
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}

/** A tela de detalhe avisa qual registro está aberto. Sai quando a tela sai. */
export function useBotContext(record: RecordContext | null | undefined) {
  const chat = useBotChat();
  const setRecord = chat?.setRecord;
  const key = record ? `${record.entity}|${record.id ?? ""}|${record.title ?? ""}|${record.label ?? ""}` : "";
  useEffect(() => {
    if (!setRecord) return;
    setRecord(key ? (record as RecordContext) : null);
    return () => setRecord(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setRecord, key]);
}

// ---------------------------------------------------------------- rostinhos no topo

const MAX_FACES = 3;
/** Grupo orgânico: cada rosto um pouco acima ou abaixo, de tamanho levemente diferente, encostando no vizinho. */
const FACE_SPOTS = [
  { y: -3, scale: 1 },
  { y: 3, scale: 0.92 },
  { y: -1, scale: 1.04 },
  { y: 2, scale: 0.9 },
];
const spot = (index: number) => FACE_SPOTS[index % FACE_SPOTS.length];

export function BotDock() {
  const chat = useBotChat();
  const { can } = useVerify();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const mobile = useMobile();
  const { data } = usePageBots();
  const onPage = !!chat && !!data && !inBotsArea(path);
  // ações esperando a confirmação da pessoa, por bot: o rosto pede atenção (motivo real, nunca sorteado)
  const { data: team } = useTeam(onPage && can("usar_bots"), 60 * 1000);
  // quem foi tocado por último fica na frente dos outros (e continua lá até tocar em outro)
  const [front, setFront] = useState<number | null>(null);
  if (!chat || !data || !onPage) return null;
  const pendingOf = (botId: number) => team?.members.find((member) => member.id === botId)?.pendingForMe ?? 0;
  const questionsOf = (botId: number) => team?.members.find((member) => member.id === botId)?.questions ?? [];
  const here = data.filter((bot) => botOnPath(bot.pages, path));
  if (!here.length) return null;
  const limit = mobile ? 2 : MAX_FACES;
  // se passar do limite, quem pode usar vem primeiro
  const sorted = here.length > limit ? [...here].sort((a, b) => Number(b.allowed) - Number(a.allowed)) : here;
  const shown = sorted.slice(0, limit);
  const rest = sorted.slice(limit);

  return (
    <div className="flex items-center gap-2 sm:gap-3" aria-label="Bots desta página">
      <div className="flex items-center py-1 pl-0.5" data-bot-dock>
        {shown.map((bot, index) => (
          <DockFace key={bot.id} bot={bot} pending={pendingOf(bot.id)} questions={questionsOf(bot.id)} index={index} front={front === bot.id} onFront={() => setFront(bot.id)} />
        ))}
        {rest.length > 0 && (
          <DropdownMenu>
            <Tip text="Outros bots desta página">
              <DropdownMenuTrigger asChild>
                <button type="button" style={{ translate: `0 ${spot(shown.length).y}px` }} className="relative -ml-2 grid h-7 w-7 cursor-pointer place-items-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground ring-2 ring-background transition-transform hover:z-30 hover:scale-110 max-sm:h-6 max-sm:w-6" aria-label={`Mais ${rest.length} bots`}>
                  +{rest.length}
                </button>
              </DropdownMenuTrigger>
            </Tip>
            <DropdownMenuContent align="end" className="min-w-52">
              {rest.map((bot) => (
                <DropdownMenuItem key={bot.id} disabled={!bot.allowed} onSelect={() => bot.allowed && chat.open(bot.id)} className="gap-2">
                  <span className={bot.allowed ? "" : "grayscale opacity-50"}><BotAvatar look={bot.avatar} size={24} still /></span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{bot.persona}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">{bot.allowed ? bot.role : `Sem acesso (${bot.permission})`}</span>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <span className="h-6 w-px bg-border" aria-hidden />
    </div>
  );
}

function DockFace({ bot, pending, questions, index, front, onFront }: { bot: PageBot; pending: number; questions: string[]; index: number; front: boolean; onFront: () => void }) {
  const chat = useBotChat()!;
  const working = !!chat.running[bot.id];
  const done = !!chat.unread[bot.id];
  const active = chat.view === "open" && chat.openBotId === bot.id;
  const seen = chat.seen[bot.id] ?? 0;
  const { ack } = chat;
  // confirmou ou cancelou alguma: o que já foi visto acompanha (uma nova volta a chamar)
  useEffect(() => { if (seen > pending) ack(bot.id, pending); }, [seen, pending, ack, bot.id]);
  // tom claro da cor do rosto sobre o fundo (opaco: onde dois se cruzam, um não aparece através do outro)
  // no escuro, a cor forte bem suave (o tom claro ficaria acinzentado)
  const [light, strong] = COLORS[parseFace(bot.avatar).color]?.colors ?? ["#e5e7eb", "#9ca3af"];
  const tint = { "--face-tint": `${light}66`, "--face-tint-dark": `${strong}38` } as CSSProperties;
  // perguntas em aberto (ex.: mês do faturamento que falta) também pedem atenção, até serem respondidas
  const attention = bot.allowed && !active && !working && (pending > seen || questions.length > 0);
  const waiting = pending > 0 ? ` — ${pending} ${pending === 1 ? "ação espera" : "ações esperam"} a sua confirmação` : questions.length ? ` — quer saber: ${questions[0]}${questions.length > 1 ? ` (e mais ${questions.length - 1})` : ""}` : "";
  const tip = !bot.allowed
    ? `${bot.persona} · ${bot.role} — você não tem acesso. Peça ao administrador a permissão "${bot.permission}".`
    : `${bot.persona} · ${bot.role}${working ? " — trabalhando..." : done ? " — terminou, toque para ver" : waiting}`;
  return (
    <Tip text={tip}>
      {/* o botão bloqueado continua focável para o aviso aparecer, mas não abre nada */}
      <button
        type="button"
        aria-label={bot.allowed ? `Conversar com ${bot.persona}` : `${bot.persona}: sem acesso`}
        aria-disabled={!bot.allowed || undefined}
        onClick={() => {
          // bloqueado: no celular não há "passar o mouse", então o toque explica
          if (!bot.allowed) { toast({ title: `Sem acesso a ${bot.persona}`, description: `Peça ao administrador a permissão "${bot.permission}".` }); return; }
          onFront();
          ack(bot.id, pending);
          if (active) chat.minimize(); else chat.open(bot.id);
        }}
        // disco claro na cor do rosto: na sobreposição, o anel da cor do fundo separa um do outro
        style={{ translate: `0 ${spot(index).y}px`, scale: String(spot(index).scale), ...(bot.allowed ? tint : {}) }}
        className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full ring-2 ${bot.allowed ? "bg-background bg-[image:linear-gradient(var(--face-tint),var(--face-tint))] dark:bg-[image:linear-gradient(var(--face-tint-dark),var(--face-tint-dark))]" : "bg-muted"} transition-[scale,translate] duration-200 max-sm:h-7 max-sm:w-7 ${
          index > 0 ? "-ml-2" : ""
        } ${bot.allowed ? "cursor-pointer hover:z-30 hover:!scale-110" : "cursor-not-allowed"} ${
          active || front ? "z-20" : ""
        } ${active ? "ring-primary" : working ? "ring-primary/60" : "ring-background"}`}
      >
        <span className={bot.allowed ? "" : "grayscale opacity-40"}>
          <BotAvatar look={bot.avatar} size={26} still={!bot.allowed} lively={bot.allowed} attention={attention} status={working ? "trabalhando" : undefined} className="max-sm:scale-90" />
        </span>
        {!bot.allowed && <span className="absolute -bottom-0.5 -right-0.5 grid h-3.5 w-3.5 place-items-center rounded-full bg-muted text-muted-foreground ring-2 ring-background"><LockGlyph /></span>}
        {done && !working && !attention && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-background" aria-label="Terminou" />}
      </button>
    </Tip>
  );
}

const LockGlyph = () => (
  <svg viewBox="0 0 24 24" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
);

// ---------------------------------------------------------------- posição (arrastar)

/**
 * A janela (fora do celular) e a bolinha (em qualquer tela, com o dedo também) podem ser arrastadas. A posição fica no
 * navegador; sem posição guardada, valem os cantos de sempre.
 * - janela: canto de cima à esquerda, em px;
 * - bolinha: encostada numa lateral (side) ou solta no meio da tela.
 */
interface WindowPos { x: number; y: number }
interface BubblePos { side: "left" | "right" | null; x: number; y: number }
interface SavedPos { janela?: WindowPos | null; bolinha?: BubblePos | null }

const POS_KEY = "ws-bot-chat-posicao";
const EDGE = 8; // folga mínima até a borda da tela
const BUBBLE = 56; // h-14
const SNAP = 32; // perto assim da lateral, a bolinha encosta
const DRAG_START = 4; // px andados antes de virar arraste (abaixo disso é clique)

const windowSize = () => ({ w: Math.min(400, window.innerWidth - EDGE * 2), h: Math.min(640, window.innerHeight - 96) });
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function clampWindow(pos: WindowPos): WindowPos {
  const { w, h } = windowSize();
  return { x: clamp(pos.x, EDGE, window.innerWidth - w - EDGE), y: clamp(pos.y, EDGE, window.innerHeight - h - EDGE) };
}

function clampBubble(pos: BubblePos): BubblePos {
  const y = clamp(pos.y, EDGE, window.innerHeight - BUBBLE - EDGE);
  if (pos.side === "left") return { side: "left", x: 0, y };
  if (pos.side === "right") return { side: "right", x: window.innerWidth - BUBBLE, y };
  return { side: null, x: clamp(pos.x, EDGE, window.innerWidth - BUBBLE - EDGE), y };
}

function readSaved(): SavedPos {
  try {
    const raw = window.localStorage.getItem(POS_KEY);
    const parsed = raw ? (JSON.parse(raw) as SavedPos) : {};
    const okWindow = parsed.janela && Number.isFinite(parsed.janela.x) && Number.isFinite(parsed.janela.y);
    const okBubble = parsed.bolinha && Number.isFinite(parsed.bolinha.x) && Number.isFinite(parsed.bolinha.y);
    return { janela: okWindow ? parsed.janela : null, bolinha: okBubble ? parsed.bolinha : null };
  } catch {
    return {};
  }
}

function writeSaved(next: SavedPos) {
  try { window.localStorage.setItem(POS_KEY, JSON.stringify(next)); } catch { /* sem armazenamento: só não lembra */ }
}

function useFloatingPositions() {
  const [saved, setSaved] = useState<SavedPos>(() => readSaved());
  const [, setTick] = useState(0);
  // tela mudou de tamanho: redesenha (as posições são reajustadas à tela nova a cada desenho)
  useEffect(() => {
    const onResize = () => setTick((tick) => tick + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const update = useCallback((patch: SavedPos) => setSaved((before) => { const next = { ...before, ...patch }; writeSaved(next); return next; }), []);
  return {
    janela: saved.janela ? clampWindow(saved.janela) : null,
    bolinha: saved.bolinha ? clampBubble(saved.bolinha) : null,
    setJanela: useCallback((pos: WindowPos | null) => update({ janela: pos }), [update]),
    setBolinha: useCallback((pos: BubblePos | null) => update({ bolinha: pos }), [update]),
    /** tudo de volta ao lugar de sempre (janela no canto, bolinha na lateral) */
    reset: useCallback(() => update({ janela: null, bolinha: null }), [update]),
  };
}

/**
 * Arraste por ponteiro (mouse, toque, caneta). Só vira arraste depois de andar alguns px:
 * um toque parado continua sendo clique (os botões do cabeçalho seguem funcionando).
 * Depois de arrastar, o clique que o navegador dispara ao soltar é engolido.
 */
function startDrag(event: ReactPointerEvent, el: HTMLElement, handlers: { onMove: (dx: number, dy: number) => void; onEnd: (moved: boolean) => void }) {
  if (event.button !== 0) return;
  const startX = event.clientX;
  const startY = event.clientY;
  const pointerId = event.pointerId;
  let moved = false;
  const previousSelect = document.body.style.userSelect;

  const move = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!moved) {
      if (Math.hypot(dx, dy) < DRAG_START) return;
      moved = true;
      document.body.style.userSelect = "none";
      el.dataset.arrastando = "";
    }
    e.preventDefault();
    handlers.onMove(dx, dy);
  };
  const end = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    document.body.style.userSelect = previousSelect;
    delete el.dataset.arrastando;
    if (moved) {
      const swallow = (click: MouseEvent) => { click.stopPropagation(); click.preventDefault(); };
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
    }
    handlers.onEnd(moved);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
}

// ---------------------------------------------------------------- janela rápida

export function BotQuickChat() {
  const chat = useBotChat();
  const { can } = useVerify();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const mobile = useMobile();
  const { data: bots } = useBots(can("usar_bots"));
  const positions = useFloatingPositions();
  if (!chat || !bots) return null;
  // no escritório virtual a janela rápida é a conversa (clicar no bot abre)
  const hidden = inBotsArea(path) && !path.startsWith("/bots/escritorio");
  // abertas: a do bot escolhido; e qualquer outra que ainda esteja trabalhando (para saber quando termina)
  const mounted = bots.filter((bot) => (bot.id === chat.openBotId && chat.view !== "closed") || chat.running[bot.id]);
  const current = bots.find((bot) => bot.id === chat.openBotId);

  return (
    <>
      {mounted.map((bot) => {
        const visible = !hidden && chat.view === "open" && bot.id === chat.openBotId;
        return (
          <QuickWindow
            key={bot.id}
            bot={bot}
            visible={visible}
            mobile={mobile}
            path={path}
            position={mobile ? null : positions.janela}
            onPosition={positions.setJanela}
            onReset={positions.reset}
          />
        );
      })}
      {!hidden && chat.view === "min" && current && (
        <MinimizedBubble
          bot={current}
          running={!!chat.running[current.id]}
          unread={!!chat.unread[current.id]}
          // no celular a bolinha também arrasta com o dedo (a janela lá é tela cheia e não move)
          position={positions.bolinha}
          onPosition={positions.setBolinha}
          onOpen={() => chat.open(current.id)}
        />
      )}
    </>
  );
}

/** A bolinha da conversa minimizada. Arrasta; um clique sem arrastar abre de novo. */
function MinimizedBubble({ bot, running, unread, position, onPosition, onOpen }: {
  bot: Bot; running: boolean; unread: boolean; position: BubblePos | null;
  onPosition: (pos: BubblePos | null) => void; onOpen: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [live, setLive] = useState<BubblePos | null>(null);
  const shown = live ?? position;
  // padrão: aba encostada na lateral direita, na meia altura (não cobre os rodapés fixos nem o conteúdo)
  const side = shown ? shown.side : "right";

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    startDrag(event, el, {
      onMove: (dx, dy) => setLive(clampBubble({ side: null, x: rect.left + dx, y: rect.top + dy })),
      onEnd: (moved) => {
        if (!moved) return;
        setLive((last) => {
          if (last) {
            // perto da lateral: encosta (vira aba de novo)
            const snapped: BubblePos = last.x <= SNAP ? { ...last, side: "left" } : last.x >= window.innerWidth - BUBBLE - SNAP ? { ...last, side: "right" } : last;
            onPosition(clampBubble(snapped));
          }
          return null;
        });
      },
    });
  };

  const shape = side === "right" ? "rounded-l-full border-r-0 pl-1" : side === "left" ? "rounded-r-full border-l-0 pr-1" : "rounded-full";
  const grow = side ? "hover:w-16 active:w-16" : "hover:scale-105";

  return (
    <Tip text={`Voltar para ${bot.persona}`}>
      <button
        ref={ref}
        type="button"
        onClick={onOpen}
        onPointerDown={onPointerDown}
        aria-label={`Abrir conversa com ${bot.persona}`}
        // encostada à direita, ancora pela direita: o "crescer" no hover vai para dentro da tela
        style={shown ? (side === "right" ? { right: 0, top: shown.y } : { left: shown.x, top: shown.y }) : undefined}
        className={`fixed z-40 md:z-50 grid h-14 w-14 cursor-pointer touch-none select-none [-webkit-touch-callout:none] place-items-center border bg-background shadow-lg transition-[width,transform] data-[arrastando]:cursor-grabbing data-[arrastando]:transition-none ${shape} ${grow} ${
          shown ? "" : "right-0 top-[55%]"
        }`}
      >
        <BotAvatar look={bot.avatar} size={40} status={running ? "trabalhando" : undefined} lively />
        {unread && <span className={`absolute top-0.5 h-3.5 w-3.5 rounded-full bg-emerald-500 ring-2 ring-background ${side === "left" ? "left-0.5" : "right-0.5"}`} aria-label="Terminou" />}
      </button>
    </Tip>
  );
}

function QuickWindow({ bot, visible, mobile, path, position, onPosition, onReset }: {
  bot: Bot; visible: boolean; mobile: boolean; path: string;
  position: WindowPos | null; onPosition: (pos: WindowPos | null) => void; onReset: () => void;
}) {
  const chat = useBotChat()!;
  const chosen = chat.conversations[bot.id];
  // sem escolha: continua a conversa mais recente com o bot (a mesma da área Bots)
  const { data: list } = useQuery({ queryKey: ["aiConversations", bot.id], enabled: chosen === undefined, queryFn: () => aiApi.get<Conversation[]>(`bots/${bot.id}/conversations`) });
  const conversationId = chosen === "nova" ? undefined : chosen ?? list?.[0]?.id;
  const ready = chosen !== undefined || !!list;
  const queryClient = useQueryClient();
  const record = chat.record;
  const recordRef = useRef(record);
  recordRef.current = record;
  const pathRef = useRef(path);
  pathRef.current = path;

  const pageContext = useCallback((): PageContextPayload | null => {
    const where = pathRef.current;
    const current = recordRef.current;
    const label = current?.label ?? pageLabelFor(where);
    if (!label) return null;
    return { label, path: where, ...(current ? { entity: current.entity, id: current.id, title: current.title } : {}) };
  }, []);

  useEffect(() => {
    if (!visible) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !document.querySelector("[role=dialog]:not([data-bot-window])")) chat.minimize(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, chat]);

  // ---- arrastar pelo cabeçalho (fora do celular)
  const box = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<WindowPos | null>(null);
  const shown = mobile ? null : live ?? position;
  /** o cabeçalho desta janela (as gavetas abrem em portal e também têm cabeçalho: ficam de fora) */
  const inHeader = (target: EventTarget) => {
    const el = box.current;
    if (!el || !(target instanceof Element) || !el.contains(target)) return false;
    return !!target.closest("[data-bot-grip]") || target.closest("header") === el.querySelector("header");
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const el = box.current;
    if (mobile || !el || !inHeader(event.target)) return;
    const rect = el.getBoundingClientRect();
    startDrag(event, el, {
      onMove: (dx, dy) => setLive(clampWindow({ x: rect.left + dx, y: rect.top + dy })),
      onEnd: (moved) => {
        if (!moved) return;
        setLive((last) => { if (last) onPosition(last); return null; });
      },
    });
  };
  // dois cliques no cabeçalho (fora dos botões) ou no puxador: volta ao canto de sempre (a bolinha também)
  const onDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (mobile || !inHeader(event.target)) return;
    const target = event.target as Element;
    if (!target.closest("[data-bot-grip]") && target.closest("button, a")) return;
    setLive(null);
    onReset();
  };

  return (
    <div
      ref={box}
      role="dialog"
      data-bot-window
      aria-label={`Conversa com ${bot.persona}`}
      aria-hidden={!visible || undefined}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      style={shown ? { left: shown.x, top: shown.y } : undefined}
      className={`group/janela fixed flex flex-col border bg-background shadow-2xl ${visible ? "" : "hidden"} ${
        mobile
          ? "z-40 inset-x-1.5 top-[max(0.75rem,env(safe-area-inset-top))] bottom-[max(0.375rem,env(safe-area-inset-bottom))] rounded-2xl"
          : // com a sidebar fixa (md+), z-50 e depois dela no DOM: arrastada para a esquerda, fica por cima dela;
            // abaixo de md a sidebar é gaveta e cobre a janela. Menus e gavetas em portal seguem por cima.
            `z-40 md:z-50 h-[min(640px,calc(100dvh-6rem))] w-[min(400px,calc(100vw-1rem))] rounded-xl [&>section>header]:cursor-grab [&>section>header]:touch-none data-[arrastando]:[&>section>header]:cursor-grabbing ${shown ? "" : "right-4 bottom-4"}`
      }`}
    >
      {!mobile && (
        // puxador discreto no alto: mostra que dá para arrastar e, com dois cliques, volta ao canto
        <Tip text={shown ? "Arraste para mover · dois cliques voltam ao canto" : "Arraste para mover"}>
          <div data-bot-grip className="absolute left-1/2 top-0 z-10 grid h-2 w-14 -translate-x-1/2 cursor-grab touch-none place-items-center" aria-hidden>
            <span className="h-1 w-8 rounded-full bg-muted-foreground/20 transition-colors group-hover/janela:bg-muted-foreground/40" />
          </div>
        </Tip>
      )}
      {ready ? (
        <ConversationPane
          key={`${bot.id}-${conversationId ?? "nova"}`}
          variant="float"
          bot={bot}
          wide={!mobile}
          conversationId={conversationId}
          pageContext={pageContext}
          shortcuts={shortcutsFor(path, bot.key, record?.entity)}
          onPick={(id) => chat.setConversation(bot.id, id ?? "nova")}
          onBack={chat.minimize}
          onCreated={(id) => { chat.setConversation(bot.id, id); queryClient.invalidateQueries({ queryKey: ["aiConversations", bot.id] }); }}
          onMinimize={chat.minimize}
          onClose={chat.close}
          onRunChange={(running) => chat.setRunning(bot.id, running, bot.persona)}
        />
      ) : (
        <div className="grid flex-1 place-items-center"><BotAvatar look={bot.avatar} size={56} status="trabalhando" /></div>
      )}
    </div>
  );
}
