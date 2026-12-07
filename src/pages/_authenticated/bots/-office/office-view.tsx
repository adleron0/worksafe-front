import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import useVerify from "@/hooks/use-verify";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import Icon from "@/components/general-components/Icon";
import { Tip } from "../../comercial/-shared/commercial";
import { CHAT_KEY, PAGES, chatApi } from "../../conversas/-shared/chat";
import { ActionCard } from "../-shared/action-card";
import { BotAvatar } from "../-shared/avatar";
import { useBotChat, usePageBots, type PageBot } from "../-shared/bot-chat";
import { ACTIONS_KEY, BotOffice, ConversationView, PendingAction, TEAM_KEY, TeamMember, aiApi, dateTimeBr, useBots, usePendingActions, useTeam } from "../-shared/bots";
import type { ActKind, AnnexRoom, Office, OfficeBot, OfficePerson, OfficeVisitor } from "./engine";
import { AiLiveEvent, useAiLive } from "./live";
import { useOfficeSize } from "./office-size";
import { OrderBar, ReplyBubble, SentOrder } from "./order-bar";
import { BOT_ROOM, areaLabel, roomOfPath } from "./rooms";
import { TeamViewToggle, rememberTeamView } from "./view-toggle";

interface LiveRun { botId: number; mine: boolean; label: string | null }
interface Person { userId: number; name: string; initials: string; color: string; path: string }
interface Presence { me: { hidden: boolean }; people: Person[] }
interface Visitors { total: number; visitors: Array<{ conversationId: number; name: string; channel: string; botId: number | null; since: string | null }> }
interface TodayItem { id: number; at: string; botId: number | null; title: string; summary: string }
interface Reply { botId: number; conversationId: number; runId: number; done: boolean; text: string | null }

const MOBILE = "(max-width: 639px)";
const useMobile = () => useSyncExternalStore(
  (notify) => { const query = window.matchMedia(MOBILE); query.addEventListener("change", notify); return () => query.removeEventListener("change", notify); },
  () => window.matchMedia(MOBILE).matches,
);

/** O que cada bot está fazendo, em texto curto para o rótulo em cima dele. */
function stateOf(member: TeamMember | undefined, queue: number | null, waiting: number, live: LiveRun[]): { kind: ActKind; text: string } {
  if (queue != null) return { kind: "wait", text: waiting > 1 ? `${queue + 1}º · ${waiting} para você aprovar` : `${queue + 1}º · esperando você` };
  // tempo real primeiro: o passo de verdade (o texto só vem para quem pediu)
  const mine = live.find((run) => run.mine);
  if (mine) return { kind: "read", text: mine.label ? mine.label : "Seu pedido" };
  if (live.length) return { kind: "read", text: live.length > 1 ? `Atendendo ${live.length} pedidos` : "Trabalhando" };
  if (!member) return { kind: "idle", text: "" };
  if (member.status === "sem_chave") return { kind: "error", text: "Sem chave de IA" };
  if (member.status === "trabalhando") {
    const title = member.working.mine?.title;
    if (title) return { kind: "read", text: `Seu pedido: ${title}` };
    const people = member.working.people;
    return { kind: "read", text: people > 1 ? `Atendendo ${people} pessoas` : people === 1 ? "Atendendo 1 pessoa" : "Trabalhando" };
  }
  if (member.status === "aguardando") return { kind: "wait", text: "Esperando você" };
  return { kind: "idle", text: "" };
}

/**
 * Fila da Sua sala: um lugar por bot, na ordem da ação mais antiga de cada um
 * (quem preparou primeiro chega primeiro).
 */
function queueOf(actions: PendingAction[], visible: Set<number>) {
  const first = new Map<number, number>();
  const count = new Map<number, number>();
  for (const action of actions) {
    if (action.status !== "pendente" || !action.botId || !visible.has(action.botId)) continue;
    const at = new Date(action.createdAt).getTime();
    first.set(action.botId, Math.min(first.get(action.botId) ?? Infinity, at));
    count.set(action.botId, (count.get(action.botId) ?? 0) + 1);
  }
  const order = [...first.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  return { position: new Map(order.map((id, i) => [id, i])), count };
}

type Panel =
  | { type: "approvals"; botId: number | null; index: number }
  | { type: "locked"; bot: PageBot }
  | { type: "person"; person: Person }
  | { type: "today" }
  | null;

export function OfficeView() {
  const { can } = useVerify();
  const canBots = can("usar_bots");
  const canChat = can("view_conversas") || can("todas_conversas") || can("canais_conversas");
  const chat = useBotChat();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const mobile = useMobile();
  const [runs, setRuns] = useState<Record<number, LiveRun>>({});
  const [reply, setReply] = useState<Reply | null>(null);
  const replyRef = useRef(reply);
  replyRef.current = reply;
  const wrap = useRef<HTMLDivElement>(null);
  const office = useRef<Office | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const box = useOfficeSize(wrap, mobile);

  // ---------------------------------------------------------------- tempo real
  const onLive = useCallback((event: AiLiveEvent) => {
    const engine = office.current;
    if (event.type === "run") {
      if (event.phase === "started") setRuns((all) => ({ ...all, [event.runId]: { botId: event.botId, mine: event.mine, label: null } }));
      if (event.phase === "step") {
        setRuns((all) => ({ ...all, [event.runId]: { botId: event.botId, mine: event.mine, label: event.label ?? all[event.runId]?.label ?? null } }));
        engine?.step(event.botId, event.tool, event.colleague);
        if (event.mine && event.label) engine?.say(event.botId, event.label, "info", 3800);
      }
      if (event.phase === "finished") {
        setRuns((all) => { const next = { ...all }; delete next[event.runId]; return next; });
        void queryClient.invalidateQueries({ queryKey: [TEAM_KEY] });
        void queryClient.invalidateQueries({ queryKey: [ACTIONS_KEY] });
        if (event.mine && event.status === "error") engine?.say(event.botId, "Não consegui terminar. Veja na conversa.", "warn", 6000);
        const current = replyRef.current;
        if (current && current.runId === event.runId) void loadReply(current);
      }
    }
    if (event.type === "action") {
      void queryClient.invalidateQueries({ queryKey: [ACTIONS_KEY] });
      void queryClient.invalidateQueries({ queryKey: [TEAM_KEY] });
      if (!event.botId) return;
      if (event.phase === "created") engine?.say(event.botId, "Preparei algo para você aprovar", "warn", 5000);
      if (event.phase === "decided" && event.decision === "confirmed") engine?.cheer(event.botId);
      if (event.phase === "auto") {
        engine?.say(event.botId, `Feito sozinho: ${event.summary ?? "ação"}`, "ok", 7000);
        engine?.cheer(event.botId);
        void queryClient.invalidateQueries({ queryKey: ["aiTrustToday"] });
      }
    }
    if (event.type === "presence") void queryClient.invalidateQueries({ queryKey: ["aiPresence"] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryClient]);
  const live = useAiLive(canBots, onLive);

  // com o tempo real ligado, a consulta é só a rede de segurança
  const { data: team } = useTeam(canBots, live ? 60000 : 10000);
  const { data: pageBots } = usePageBots();
  const { data: myBots = [] } = useBots(canBots);
  const { data: actions = [] } = usePendingActions();
  const presence = useQuery({ queryKey: ["aiPresence"], enabled: canBots, refetchInterval: 60000, queryFn: () => aiApi.get<Presence>("presence") });
  const visitors = useQuery({ queryKey: [CHAT_KEY, "officeVisitors"], enabled: canChat, refetchInterval: 30000, queryFn: () => chatApi.get<Visitors>("visitors") });
  const today = useQuery({ queryKey: ["aiTrustToday"], enabled: canBots, refetchInterval: 60000, queryFn: () => aiApi.get<TodayItem[]>("trust/today") });

  // da mais antiga para a mais nova: a mesma ordem da fila na porta da Sua sala
  const pending = useMemo(() => actions.filter((action) => action.status === "pendente").sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id), [actions]);

  // todos os bots ligados: os da equipe (com o estado) e os que a pessoa não pode usar (foscos)
  const bots = useMemo<OfficeBot[]>(() => {
    const members = new Map((team?.members ?? []).map((member) => [member.id, member]));
    const list = new Map<number, { id: number; key: string; persona: string; role: string; avatar: string; allowed: boolean; office?: BotOffice }>();
    (pageBots ?? []).forEach((bot) => list.set(bot.id, { ...bot, allowed: canBots && bot.allowed && (members.size === 0 || members.has(bot.id)) }));
    members.forEach((member) => list.set(member.id, { id: member.id, key: member.key, persona: member.persona, role: member.role, avatar: member.avatar, allowed: true, office: member.office }));
    const queue = queueOf(pending, new Set(members.keys()));
    const liveOf = new Map<number, LiveRun[]>();
    Object.values(runs).forEach((run) => liveOf.set(run.botId, [...(liveOf.get(run.botId) ?? []), run]));
    // bot do número atendendo um cliente que espera: vai para o balcão da recepção
    const attending = new Set((visitors.data?.visitors ?? []).map((visitor) => visitor.botId).filter(Boolean) as number[]);
    return [...list.values()].map((bot) => {
      const position = bot.allowed ? queue.position.get(bot.id) ?? null : null;
      const runsOf = liveOf.get(bot.id) ?? [];
      const member = members.get(bot.id);
      const state = stateOf(member, position, queue.count.get(bot.id) ?? 0, runsOf);
      const busyForOthers = runsOf.some((run) => !run.mine) || (!runsOf.length && member?.status === "trabalhando" && !member.working.mine);
      const post = attending.has(bot.id) && busyForOthers && position == null ? "reception" as const : null;
      return { id: bot.id, key: bot.key, name: bot.persona, role: bot.role, look: bot.avatar, allowed: bot.allowed, kind: state.kind, text: state.text, queue: position, post, office: bot.office };
    });
  }, [team, pageBots, pending, canBots, runs, visitors.data]);

  // salas do anexo: bots criados na tela com sala própria (na ordem de criação). Mudou a lista, o prédio é refeito
  const annex = useMemo<AnnexRoom[]>(() => bots
    .filter((bot) => !BOT_ROOM[bot.key] && bot.office?.room !== "reuniao")
    .sort((a, b) => a.id - b.id)
    .map((bot) => ({ id: bot.id, name: bot.office?.name || bot.role || bot.name, look: bot.look })), [bots]);
  const annexKey = annex.map((room) => `${room.id}:${room.name}:${room.look}`).join("|");
  const annexRef = useRef(annex);
  annexRef.current = annex;

  const people = useMemo<OfficePerson[]>(() => (presence.data?.people ?? []).map((person) => ({ id: person.userId, initials: person.initials, name: person.name, color: person.color, room: roomOfPath(person.path) })), [presence.data]);
  const visitorList = useMemo<OfficeVisitor[]>(() => (visitors.data?.visitors ?? []).map((visitor) => ({ id: visitor.conversationId, name: visitor.name })), [visitors.data]);
  const visitorExtra = Math.max(0, (visitors.data?.total ?? 0) - (visitors.data?.visitors.length ?? 0));

  // cliques do 3D chegam aqui pelo ref (o motor é criado uma vez)
  const clicks = useRef({ bots, pending, pageBots, presence: presence.data, people, visitorList, visitorExtra, today: today.data });
  clicks.current = { bots, pending, pageBots, presence: presence.data, people, visitorList, visitorExtra, today: today.data };

  useEffect(() => {
    let alive = true;
    let created: Office | null = null;
    setReady(false);
    // o three.js só é baixado quando o escritório abre
    import("./engine").then(({ createOffice }) => {
      if (!alive || !wrap.current) return;
      created = createOffice(wrap.current, {
        onPile: () => setPanel(clicks.current.pending.length || !clicks.current.today?.length ? { type: "approvals", botId: null, index: 0 } : { type: "today" }),
        onBot: (id) => {
          const { bots: current, pending: open, pageBots: all } = clicks.current;
          const bot = current.find((item) => item.id === id);
          if (!bot) return;
          if (!bot.allowed) {
            const info = all?.find((item) => item.id === id);
            if (info) setPanel({ type: "locked", bot: info });
            return;
          }
          if (open.some((action) => action.botId === id)) { setPanel({ type: "approvals", botId: id, index: 0 }); return; }
          setPanel(null);
          chat?.open(id);
        },
        onPerson: (id) => {
          const person = clicks.current.presence?.people.find((item) => item.userId === id);
          if (person) setPanel({ type: "person", person });
        },
        onVisitor: (id) => { void navigate({ to: PAGES.inbox, search: { conversa: id } as never }); },
      }, annexRef.current);
      if (!created) { setFailed(true); return; }
      office.current = created;
      // já nasce com o estado atual (não espera a próxima mudança dos dados)
      created.sync(clicks.current.bots, clicks.current.pending.length);
      created.setPeople(clicks.current.people);
      created.setVisitors(clicks.current.visitorList, clicks.current.visitorExtra);
      setReady(true);
    }).catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      created?.dispose();
      office.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [annexKey]);

  useEffect(() => { if (ready) office.current?.sync(bots, pending.length); }, [ready, bots, pending.length]);
  useEffect(() => { if (ready) office.current?.setPeople(people); }, [ready, people]);
  useEffect(() => { if (ready) office.current?.setVisitors(visitorList, visitorExtra); }, [ready, visitorList, visitorExtra]);

  // ---------------------------------------------------------------- resposta do pedido da barra
  const loadReply = useCallback(async (target: Reply) => {
    try {
      const view = await aiApi.get<ConversationView>(`conversations/${target.conversationId}`);
      const last = [...view.messages].reverse().find((message) => message.role === "assistant" && "text" in message && message.text);
      setReply((current) => (current && current.runId === target.runId ? { ...current, done: true, text: last && "text" in last ? last.text : null } : current));
    } catch {
      setReply((current) => (current && current.runId === target.runId ? { ...current, done: true } : current));
    }
  }, []);
  // sem tempo real: confere a execução de tempos em tempos
  useEffect(() => {
    if (!reply || reply.done || live) return;
    const timer = window.setInterval(async () => {
      const run = await aiApi.get<{ status: string }>(`runs/${reply.runId}`).catch(() => null);
      if (run && run.status !== "running") void loadReply(reply);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [reply, live, loadReply]);

  const onSent = (order: SentOrder) => {
    office.current?.summon(order.botId);
    setReply({ ...order, done: false, text: null });
    void queryClient.invalidateQueries({ queryKey: ["aiConversations", order.botId] });
  };
  const replyBot = reply ? myBots.find((bot) => bot.id === reply.botId) : undefined;
  const anchor = useCallback(() => (reply ? office.current?.screenOf(reply.botId) ?? null : null), [reply]);

  const setHidden = async (hidden: boolean) => {
    try {
      await aiApi.put("presence/visibility", { hidden });
      if (!hidden) await aiApi.post("presence", { path: "/bots/escritorio" });
      void queryClient.invalidateQueries({ queryKey: ["aiPresence"] });
      toast({ title: hidden ? "Você está invisível no escritório" : "Você aparece de novo para os colegas", variant: "success" });
    } catch {
      toast({ title: "Não foi possível mudar", variant: "destructive" });
    }
  };

  const working = bots.filter((bot) => bot.allowed && bot.kind === "read").length;
  const online = presence.data?.people ?? [];
  const autoToday = today.data?.length ?? 0;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <div className="mr-auto min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold leading-tight">
            Escritório
            <Tip text={live ? "Ao vivo: o que os bots fazem aparece na hora" : "Atualizando a cada 10 segundos"}>
              <span className={`h-2 w-2 rounded-full ${live ? "bg-emerald-500" : "bg-muted-foreground/40"}`} aria-label={live ? "Ao vivo" : "Sem tempo real"} />
            </Tip>
          </h1>
          <p className="text-xs text-muted-foreground max-sm:hidden">Cada assistente na sua sala. Clique num deles para conversar; o que espera você fica na Sua sala.</p>
        </div>
        {canBots && (
          <div className="flex items-center gap-1">
            {online.slice(0, 5).map((person) => (
              <Tip key={person.userId} text={`${person.name} · ${areaLabel(person.path)}`}>
                <button type="button" onClick={() => setPanel({ type: "person", person })} className="-ml-1 grid h-7 w-7 cursor-pointer place-items-center rounded-full text-[10px] font-bold text-white ring-2 ring-background first:ml-0" style={{ background: person.color }} aria-label={`${person.name}, online`}>
                  {person.initials}
                </button>
              </Tip>
            ))}
            {online.length > 5 && <span className="ml-1 text-xs text-muted-foreground">+{online.length - 5}</span>}
            <Tip text={presence.data?.me.hidden ? "Você está invisível. Clique para aparecer." : "Clique para ficar invisível para os colegas"}>
              <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={() => void setHidden(!presence.data?.me.hidden)} aria-label={presence.data?.me.hidden ? "Aparecer para os colegas" : "Ficar invisível"}>
                <Icon name={presence.data?.me.hidden ? "eye-off" : "eye"} className="h-4 w-4" />
              </Button>
            </Tip>
          </div>
        )}
        <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">{working} trabalhando</span>
        {autoToday > 0 && (
          <button type="button" onClick={() => setPanel({ type: "today" })} className="cursor-pointer rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300">
            {autoToday} {autoToday === 1 ? "feita sozinha" : "feitas sozinhas"} hoje
          </button>
        )}
        <button
          type="button"
          onClick={() => setPanel({ type: "approvals", botId: null, index: 0 })}
          className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${pending.length ? "bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300" : "bg-muted text-muted-foreground hover:bg-muted/70"}`}
        >
          {pending.length ? `${pending.length} esperando você` : "Nada esperando você"}
        </button>
        {box.custom && (
          <Tip text="Volta ao tamanho que cabe inteiro na tela">
            <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={box.reset}>
              <Icon name="scan" className="h-3.5 w-3.5" />Caber na tela
            </Button>
          </Tip>
        )}
        <TeamViewToggle current="escritorio" />
      </div>

      {!canBots && <p className="rounded-lg border p-3 text-sm text-muted-foreground">Você ainda não tem acesso aos bots: todas as salas aparecem fechadas. Peça ao administrador a permissão "usar_bots".</p>}

      <div
        ref={wrap}
        style={box.style}
        className="relative overflow-hidden rounded-2xl border bg-gradient-to-b from-sky-100 to-sky-50 dark:from-sky-950/40 dark:to-background"
      >
        {box.resizable && ready && (
          <>
            {/* puxar as bordas muda o tamanho; clique duplo volta a caber na tela */}
            <div {...box.handle("bottom")} aria-hidden className="group absolute inset-x-8 bottom-0 z-[6] flex h-2.5 cursor-ns-resize touch-none items-end justify-center">
              <span className="mb-0.5 h-1 w-12 rounded-full bg-foreground/15 transition-colors group-hover:bg-primary/60" />
            </div>
            <div {...box.handle("right")} aria-hidden className="group absolute inset-y-8 right-0 z-[6] flex w-2.5 cursor-ew-resize touch-none items-center justify-end">
              <span className="mr-0.5 h-12 w-1 rounded-full bg-foreground/15 transition-colors group-hover:bg-primary/60" />
            </div>
            <div {...box.handle("corner")} aria-hidden className="absolute bottom-0 right-0 z-[6] h-5 w-5 cursor-nwse-resize touch-none">
              <svg viewBox="0 0 20 20" className="h-full w-full text-foreground/30"><path d="M18 8 8 18M18 13l-5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
            </div>
          </>
        )}
        {!ready && !failed && <div className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Montando o escritório…</div>}
        {failed && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted-foreground">
            <div>
              <p>Este navegador não abriu o 3D (WebGL desligado ou sem suporte).</p>
              <Button asChild size="sm" variant="outline" className="mt-3"><Link to="/bots/equipe" onClick={() => rememberTeamView("classico")}>Ver na tela clássica</Link></Button>
            </div>
          </div>
        )}
        {mobile && ready && <p className="pointer-events-none absolute left-1/2 top-2 z-[1] -translate-x-1/2 rounded-full bg-background/80 px-2.5 py-0.5 text-[11px] text-muted-foreground">Arraste para os lados</p>}
        {reply && replyBot && (
          <ReplyBubble
            anchor={anchor}
            persona={replyBot.persona}
            text={reply.text}
            working={!reply.done}
            onClose={() => setReply(null)}
            onOpen={() => { chat?.setConversation(reply.botId, reply.conversationId); chat?.open(reply.botId); setReply(null); }}
          />
        )}
        {canBots && ready && myBots.length > 0 && (
          <div className="pointer-events-none absolute inset-x-2 bottom-2 z-[4] mx-auto max-w-2xl sm:inset-x-4 sm:bottom-4">
            <OrderBar bots={myBots} onSent={onSent} compact={mobile || box.height < 560} />
          </div>
        )}
        {panel?.type === "approvals" && <ApprovalsPanel mobile={mobile} actions={pending} bots={bots} botId={panel.botId} index={panel.index} onIndex={(index) => setPanel({ ...panel, index })} onClose={() => setPanel(null)} />}
        {panel?.type === "locked" && <LockedPanel mobile={mobile} bot={panel.bot} onClose={() => setPanel(null)} />}
        {panel?.type === "person" && <PersonPanel mobile={mobile} person={panel.person} onClose={() => setPanel(null)} />}
        {panel?.type === "today" && <TodayPanel mobile={mobile} items={today.data ?? []} bots={bots} onClose={() => setPanel(null)} />}
      </div>
    </div>
  );
}

function PanelShell({ title, onClose, children, mobile }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode; mobile: boolean }) {
  return (
    <div className={mobile
      ? "fixed inset-x-1.5 bottom-[max(0.375rem,env(safe-area-inset-bottom))] top-[max(0.75rem,env(safe-area-inset-top))] z-50 flex flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl"
      : "absolute right-3 top-3 z-10 flex max-h-[calc(100%-1.5rem)] w-[min(24rem,calc(100%-1.5rem))] flex-col overflow-hidden rounded-xl border bg-background shadow-xl"}
    >
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <div className="min-w-0 flex-1 text-sm">{title}</div>
        <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label="Fechar" onClick={onClose}><Icon name="x" className="h-4 w-4" /></Button>
      </div>
      <div className="scroll-fino overflow-y-auto p-3">{children}</div>
    </div>
  );
}

/** Cartões das ações pendentes, um de cada vez (do bot clicado ou de todos). Confirmar continua sendo deslizar. */
function ApprovalsPanel({ actions, bots, botId, index, onIndex, onClose, mobile }: { actions: PendingAction[]; bots: OfficeBot[]; botId: number | null; index: number; onIndex: (index: number) => void; onClose: () => void; mobile: boolean }) {
  // do bot clicado; quando as dele acabam (confirmou ou cancelou), segue com as dos outros
  const mine = botId ? actions.filter((action) => action.botId === botId) : [];
  const list = mine.length ? mine : actions;
  const at = Math.min(index, Math.max(0, list.length - 1));
  const action = list[at];
  const bot = action?.botId ? bots.find((item) => item.id === action.botId) : undefined;
  const queryClient = useQueryClient();

  if (!action) {
    return (
      <PanelShell mobile={mobile} title={<span className="font-medium">Sua sala</span>} onClose={onClose}>
        <p className="text-sm text-muted-foreground">Nada esperando você agora.</p>
      </PanelShell>
    );
  }
  return (
    <PanelShell
      mobile={mobile}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          {bot && <BotAvatar look={bot.look} size={24} still />}
          <span className="truncate"><span className="font-medium">{bot?.name ?? "Um app de IA"}</span> preparou</span>
          <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{at + 1} de {list.length}</span>
        </span>
      }
    >
      {/* decidiu: a equipe atualiza já (o bot sai da fila sem esperar a próxima consulta) */}
      <ActionCard key={action.id} action={action} onDone={() => queryClient.invalidateQueries({ queryKey: [TEAM_KEY] })} />
      {list.length > 1 && (
        <div className="mt-3 flex items-center justify-between">
          <Button type="button" size="sm" variant="ghost" disabled={at === 0} onClick={() => onIndex(at - 1)}><Icon name="chevron-left" className="mr-1 h-4 w-4" />Anterior</Button>
          <Button type="button" size="sm" variant="ghost" disabled={at >= list.length - 1} onClick={() => onIndex(at + 1)}>Próxima<Icon name="chevron-right" className="ml-1 h-4 w-4" /></Button>
        </div>
      )}
      <Link to="/bots/acoes" className="mt-2 block text-center text-xs text-muted-foreground underline-offset-2 hover:underline">Ver todas em Ações pendentes</Link>
    </PanelShell>
  );
}

function LockedPanel({ bot, onClose, mobile }: { bot: PageBot; onClose: () => void; mobile: boolean }) {
  return (
    <PanelShell
      mobile={mobile}
      onClose={onClose}
      title={<span className="flex items-center gap-2"><BotAvatar look={bot.avatar} size={24} status="desligado" still /><span className="font-medium">{bot.persona}</span><span className="text-xs text-muted-foreground">{bot.role}</span></span>}
    >
      <p className="text-sm">Você não tem acesso a {bot.persona}. Por isso a sala aparece fechada, com a plaquinha "Ocupado".</p>
      <p className="mt-2 text-sm text-muted-foreground">Peça ao administrador a permissão <code className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{bot.permission}</code>.</p>
    </PanelShell>
  );
}

/** Colega online: só nome e área (nunca o registro que ele está vendo). */
function PersonPanel({ person, onClose, mobile }: { person: Person; onClose: () => void; mobile: boolean }) {
  return (
    <PanelShell
      mobile={mobile}
      onClose={onClose}
      title={<span className="flex items-center gap-2"><span className="grid h-6 w-6 place-items-center rounded-full text-[10px] font-bold text-white" style={{ background: person.color }}>{person.initials}</span><span className="font-medium">{person.name}</span></span>}
    >
      <p className="text-sm">Online agora, em <span className="font-medium">{areaLabel(person.path)}</span>.</p>
      <p className="mt-2 text-xs text-muted-foreground">O escritório mostra só a área, não o que a pessoa está vendo.</p>
    </PanelShell>
  );
}

/** Extrato do que os bots fizeram sozinhos hoje (regras de confiança), a seu pedido. */
function TodayPanel({ items, bots, onClose, mobile }: { items: TodayItem[]; bots: OfficeBot[]; onClose: () => void; mobile: boolean }) {
  return (
    <PanelShell mobile={mobile} onClose={onClose} title={<span className="font-medium">Feito sozinho hoje</span>}>
      {!items.length && <p className="text-sm text-muted-foreground">Nada hoje.</p>}
      <ul className="grid gap-2">
        {items.map((item) => {
          const bot = bots.find((b) => b.id === item.botId);
          return (
            <li key={item.id} className="flex gap-2 rounded-lg border p-2 text-sm">
              {bot && <BotAvatar look={bot.look} size={24} still />}
              <div className="min-w-0 flex-1">
                <p className="font-medium">{item.title}</p>
                <p className="text-xs text-muted-foreground">{item.summary}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{bot?.name ?? "Bot"} · {dateTimeBr(item.at)}</p>
              </div>
            </li>
          );
        })}
      </ul>
      <Link to="/bots/confianca" className="mt-3 block text-center text-xs text-muted-foreground underline-offset-2 hover:underline">Regras de confiança</Link>
    </PanelShell>
  );
}
