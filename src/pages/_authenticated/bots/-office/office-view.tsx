import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import Icon from "@/components/general-components/Icon";
import { ActionCard } from "../-shared/action-card";
import { BotAvatar } from "../-shared/avatar";
import { useBotChat, usePageBots, type PageBot } from "../-shared/bot-chat";
import { PendingAction, TEAM_KEY, TeamMember, usePendingActions, useTeam } from "../-shared/bots";
import type { ActKind, Office, OfficeBot } from "./engine";
import { TeamViewToggle } from "./view-toggle";

/** O que cada bot está fazendo, em texto curto para o rótulo em cima dele. */
function stateOf(member: TeamMember | undefined, queue: number | null, waiting: number): { kind: ActKind; text: string } {
  if (queue != null) return { kind: "wait", text: waiting > 1 ? `${queue + 1}º · ${waiting} para você aprovar` : `${queue + 1}º · esperando você` };
  if (!member) return { kind: "idle", text: "" };
  if (member.status === "sem_chave") return { kind: "error", text: "Sem chave de IA" };
  if (member.status === "trabalhando") {
    const mine = member.working.mine?.title;
    if (mine) return { kind: "read", text: `Seu pedido: ${mine}` };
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

type Panel = { type: "approvals"; botId: number | null; index: number } | { type: "locked"; bot: PageBot } | null;

export function OfficeView() {
  const { can } = useVerify();
  const canBots = can("usar_bots");
  const chat = useBotChat();
  const { data: team } = useTeam(canBots, 10000);
  const { data: pageBots } = usePageBots();
  const { data: actions = [] } = usePendingActions();
  const wrap = useRef<HTMLDivElement>(null);
  const office = useRef<Office | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);

  // da mais antiga para a mais nova: a mesma ordem da fila na porta da Sua sala
  const pending = useMemo(() => actions.filter((action) => action.status === "pendente").sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id), [actions]);

  // todos os bots ligados: os da equipe (com o estado) e os que a pessoa não pode usar (foscos)
  const bots = useMemo<OfficeBot[]>(() => {
    const members = new Map((team?.members ?? []).map((member) => [member.id, member]));
    const list = new Map<number, { id: number; key: string; persona: string; role: string; avatar: string; allowed: boolean }>();
    (pageBots ?? []).forEach((bot) => list.set(bot.id, { ...bot, allowed: canBots && bot.allowed && (members.size === 0 || members.has(bot.id)) }));
    members.forEach((member) => list.set(member.id, { id: member.id, key: member.key, persona: member.persona, role: member.role, avatar: member.avatar, allowed: true }));
    const queue = queueOf(pending, new Set(members.keys()));
    return [...list.values()].map((bot) => {
      const position = bot.allowed ? queue.position.get(bot.id) ?? null : null;
      const state = stateOf(members.get(bot.id), position, queue.count.get(bot.id) ?? 0);
      return { id: bot.id, key: bot.key, name: bot.persona, role: bot.role, look: bot.avatar, allowed: bot.allowed, kind: state.kind, text: state.text, queue: position };
    });
  }, [team, pageBots, pending, canBots]);

  // cliques do 3D chegam aqui pelo ref (o motor é criado uma vez)
  const clicks = useRef({ bots, pending, pageBots });
  clicks.current = { bots, pending, pageBots };

  useEffect(() => {
    let alive = true;
    let created: Office | null = null;
    // o three.js só é baixado quando o escritório abre
    import("./engine").then(({ createOffice }) => {
      if (!alive || !wrap.current) return;
      created = createOffice(wrap.current, {
        onPile: () => setPanel({ type: "approvals", botId: null, index: 0 }),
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
      });
      if (!created) { setFailed(true); return; }
      office.current = created;
      // já nasce com o estado atual (não espera a próxima mudança dos dados)
      created.sync(clicks.current.bots, clicks.current.pending.length);
      setReady(true);
    }).catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      created?.dispose();
      office.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (ready) office.current?.sync(bots, pending.length);
  }, [ready, bots, pending.length]);

  const working = bots.filter((bot) => bot.allowed && bot.kind === "read").length;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h1 className="text-xl font-bold leading-tight">Escritório</h1>
          <p className="text-xs text-muted-foreground">Cada assistente na sua sala. Clique num deles para conversar; o que espera você fica na Sua sala.</p>
        </div>
        <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">{working} trabalhando agora</span>
        <button
          type="button"
          onClick={() => setPanel({ type: "approvals", botId: null, index: 0 })}
          className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${pending.length ? "bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300" : "bg-muted text-muted-foreground hover:bg-muted/70"}`}
        >
          {pending.length ? `${pending.length} esperando você` : "Nada esperando você"}
        </button>
        <TeamViewToggle current="escritorio" />
      </div>

      {!canBots && <p className="rounded-lg border p-3 text-sm text-muted-foreground">Você ainda não tem acesso aos bots: todas as salas aparecem fechadas. Peça ao administrador a permissão "usar_bots".</p>}

      <div
        ref={wrap}
        className="relative h-[calc(100dvh-10.5rem)] min-h-[460px] overflow-hidden max-sm:h-[78vw] max-sm:min-h-[300px] rounded-2xl border bg-gradient-to-b from-sky-100 to-sky-50 dark:from-sky-950/40 dark:to-background"
      >
        {!ready && !failed && <div className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">Montando o escritório…</div>}
        {failed && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted-foreground">
            <div>
              <p>Este navegador não abriu o 3D (WebGL desligado ou sem suporte).</p>
              <Button asChild size="sm" variant="outline" className="mt-3"><Link to="/bots/equipe">Ver na tela clássica</Link></Button>
            </div>
          </div>
        )}
        {panel?.type === "approvals" && <ApprovalsPanel actions={pending} bots={bots} botId={panel.botId} index={panel.index} onIndex={(index) => setPanel({ ...panel, index })} onClose={() => setPanel(null)} />}
        {panel?.type === "locked" && <LockedPanel bot={panel.bot} onClose={() => setPanel(null)} />}
      </div>
    </div>
  );
}

function PanelShell({ title, onClose, children }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="absolute right-3 top-3 z-10 flex max-h-[calc(100%-1.5rem)] w-[min(24rem,calc(100%-1.5rem))] flex-col overflow-hidden rounded-xl border bg-background shadow-xl">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <div className="min-w-0 flex-1 text-sm">{title}</div>
        <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label="Fechar" onClick={onClose}><Icon name="x" className="h-4 w-4" /></Button>
      </div>
      <div className="scroll-fino overflow-y-auto p-3">{children}</div>
    </div>
  );
}

/** Cartões das ações pendentes, um de cada vez (do bot clicado ou de todos). Confirmar continua sendo deslizar. */
function ApprovalsPanel({ actions, bots, botId, index, onIndex, onClose }: { actions: PendingAction[]; bots: OfficeBot[]; botId: number | null; index: number; onIndex: (index: number) => void; onClose: () => void }) {
  // do bot clicado; quando as dele acabam (confirmou ou cancelou), segue com as dos outros
  const mine = botId ? actions.filter((action) => action.botId === botId) : [];
  const list = mine.length ? mine : actions;
  const at = Math.min(index, Math.max(0, list.length - 1));
  const action = list[at];
  const bot = action?.botId ? bots.find((item) => item.id === action.botId) : undefined;
  const queryClient = useQueryClient();

  if (!action) {
    return (
      <PanelShell title={<span className="font-medium">Sua sala</span>} onClose={onClose}>
        <p className="text-sm text-muted-foreground">Nada esperando você agora.</p>
      </PanelShell>
    );
  }
  return (
    <PanelShell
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

function LockedPanel({ bot, onClose }: { bot: PageBot; onClose: () => void }) {
  return (
    <PanelShell
      onClose={onClose}
      title={<span className="flex items-center gap-2"><BotAvatar look={bot.avatar} size={24} status="desligado" still /><span className="font-medium">{bot.persona}</span><span className="text-xs text-muted-foreground">{bot.role}</span></span>}
    >
      <p className="text-sm">Você não tem acesso a {bot.persona}. Por isso a sala aparece fechada, com a plaquinha "Ocupado".</p>
      <p className="mt-2 text-sm text-muted-foreground">Peça ao administrador a permissão <code className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{bot.permission}</code>.</p>
    </PanelShell>
  );
}
