import { useEffect, useMemo, useRef, useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Icon from "@/components/general-components/Icon";
import Input from "@/components/general-components/Input";
import Select from "@/components/general-components/Select";
import { cn } from "@/lib/utils";
import { Tip, errorMessage } from "../../comercial/-shared/commercial";
import {
  Box, CHAT_KEY, ChatMessage, ChatTag, ConversationDetail, ConversationItem, ConversationList, PAGES, TICK_LABEL,
  ChannelLogo, ContactAvatar, InstagramLogo, MessageTicks, QuickReply, useChatTags, WhatsAppLogo, chatApi, contactHandle, contactName, dayLabel, fillReply, timeBr, useChannels, useChatMeta, useLiveInterval, useMedia, usePresence, useQuickReplies, useSectors, when,
} from "../-shared/chat";
import { setSound, useChatSound } from "../-shared/live";
import { ACCEPT, MAX_FILE, MessageMedia, PendingFile, VoiceRecorder } from "./-components/media";
import { LinkPicker } from "./-components/CommercialSection";
import { AskSuggestion, BotBanner, HandToBotDialog, SuggestionCard } from "./-components/BotBits";
import ContactPanel from "./-components/ContactPanel";
import TemplateDialog from "./-components/TemplateDialog";

interface Search { conversa?: number; caixa?: Box; numero?: number; etiqueta?: number; setor?: number }

/** Endereços antigos continuam funcionando (abertas, sem dono, não lidas). */
const LEGACY: Record<string, Box> = { abertas: "todas", sem_dono: "fila", nao_lidas: "minhas" };
const BOX_KEYS: Box[] = ["minhas", "fila", "todas", "trilha", "resolvidas"];

export const Route = createFileRoute("/_authenticated/conversas/_conversas/caixa")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    conversa: Number(search.conversa) > 0 ? Number(search.conversa) : undefined,
    caixa: BOX_KEYS.includes(search.caixa as Box) ? (search.caixa as Box) : LEGACY[String(search.caixa)],
    numero: Number(search.numero) > 0 ? Number(search.numero) : undefined,
    etiqueta: Number(search.etiqueta) > 0 ? Number(search.etiqueta) : undefined,
    setor: Number(search.setor) > 0 ? Number(search.setor) : undefined,
  }),
  component: Inbox,
});

const LIST_MS = 4000;
const CHAT_MS = 3000;
const TABS: { key: Extract<Box, "minhas" | "fila" | "todas">; label: string }[] = [
  { key: "minhas", label: "Minhas" },
  { key: "fila", label: "Fila" },
  { key: "todas", label: "Todas" },
];
const EMPTY: Record<Box, string> = {
  minhas: "Nada com você agora. Veja a fila.",
  fila: "Fila vazia. Ninguém esperando.",
  todas: "Nenhuma conversa aberta. Tudo em dia!",
  trilha: "Ninguém na trilha de entrada agora.",
  resolvidas: "Nenhuma conversa resolvida ainda.",
};

/** Conversas → Caixa de entrada: lista, conversa e ficha do contato. */
function Inbox() {
  const { can } = useVerify();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/conversas/caixa" });
  const wide = useMedia("(min-width: 1024px)");
  const xl = useMedia("(min-width: 1440px)");
  const [panel, setPanel] = useState(true);
  const channels = useChannels(true, 30000);
  const home: Box = can("todas_conversas") ? "todas" : "minhas";
  const box = search.caixa ?? home;
  const open = (conversa?: number) => navigate({ search: (prev) => ({ ...prev, conversa }) });

  if (channels.isLoading) return <Skeleton className="h-full min-h-96 rounded-card" />;
  if (channels.data && !channels.data.length) return <NoChannels manage={can("canais_conversas")} />;

  const list = <ConversationListPane box={box} home={home} channelId={search.numero} tagId={search.etiqueta} sectorId={search.setor} current={search.conversa} onPick={open}
    onTag={(etiqueta) => navigate({ search: (prev) => ({ ...prev, etiqueta }) })}
    onSector={(setor) => navigate({ search: (prev) => ({ ...prev, setor }) })}
    onBox={(caixa) => navigate({ search: (prev) => ({ ...prev, caixa: caixa === home ? undefined : caixa }) })}
    onChannel={(numero) => navigate({ search: (prev) => ({ ...prev, numero }) })} />;

  if (!wide) {
    if (search.conversa) return <MobileChat id={search.conversa} onBack={() => open(undefined)} />;
    return <div className="flex h-full min-h-0 flex-col bg-background">{list}</div>;
  }

  const showPanel = panel && xl;
  return (
    <div className={cn("grid h-full min-h-0 overflow-hidden rounded-card border bg-background shadow-xs", showPanel ? "grid-cols-[22rem_minmax(0,1fr)_20rem]" : "grid-cols-[22rem_minmax(0,1fr)]")}>
      <aside className="flex min-h-0 min-w-0 flex-col border-r">{list}</aside>
      {search.conversa
        ? <ChatPane key={search.conversa} id={search.conversa} wide onBack={() => open(undefined)} panel={showPanel} onPanel={xl ? () => setPanel((v) => !v) : undefined} />
        : <EmptyChat />}
      {showPanel && search.conversa && <ContactPanel id={search.conversa} />}
      {showPanel && !search.conversa && <aside className="border-l bg-muted/20" />}
    </div>
  );
}

/** Celular: conversa em tela cheia; a ficha do contato abre num painel por cima. */
function MobileChat({ id, onBack }: { id: number; onBack: () => void }) {
  const [sheet, setSheet] = useState(false);
  return (
    <>
      <ChatPane key={id} id={id} wide={false} onBack={onBack} panel={false} onPanel={() => setSheet(true)} />
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent side="right" className="flex w-[88vw] max-w-sm flex-col p-0">
          <SheetTitle className="sr-only">Ficha do contato</SheetTitle>
          <ContactPanel id={id} />
        </SheetContent>
      </Sheet>
    </>
  );
}

function NoChannels({ manage }: { manage: boolean }) {
  return (
    <div className="grid h-full place-items-center rounded-card border bg-card p-6">
      <div className="grid max-w-md justify-items-center gap-4 text-center">
        <span className="grid h-16 w-16 place-items-center rounded-2xl bg-muted"><WhatsAppLogo className="h-9 w-9" /></span>
        <div>
          <h1 className="text-lg font-semibold">Nenhum número conectado ainda</h1>
          <p className="mt-1 text-sm text-muted-foreground">Conecte um WhatsApp da empresa e as conversas com os clientes aparecem aqui.</p>
        </div>
        {manage && <Button asChild><Link to={PAGES.newChannel}><Icon name="plus" className="mr-1.5 h-4 w-4" />Conectar um número</Link></Button>}
      </div>
    </div>
  );
}

function EmptyChat() {
  return (
    <section className="chat-wallpaper grid place-items-center p-6 text-center">
      <div className="grid justify-items-center gap-3">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-background shadow-sm"><Icon name="messages-square" className="h-6 w-6 text-primary" /></span>
        <div>
          <p className="font-medium">Escolha uma conversa</p>
          <p className="text-sm text-muted-foreground">As mensagens novas aparecem no topo da lista, em tempo real.</p>
        </div>
        <div className="mt-2 flex flex-wrap justify-center gap-2 text-[11px] text-muted-foreground">
          <kbd className="rounded border bg-background px-1.5 py-0.5">Enter</kbd> envia
          <kbd className="rounded border bg-background px-1.5 py-0.5">Shift + Enter</kbd> quebra a linha
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- lista

function ConversationListPane({ box, home, channelId, tagId, sectorId, current, onPick, onBox, onChannel, onTag, onSector }: {
  box: Box; home: Box; channelId?: number; tagId?: number; sectorId?: number; current?: number;
  onPick: (id: number) => void; onBox: (box: Box) => void; onChannel: (id?: number) => void; onTag: (id?: number) => void; onSector: (id?: number) => void;
}) {
  const tags = useChatTags();
  const meta = useChatMeta();
  const listMs = useLiveInterval(LIST_MS, 30000);
  const sound = useChatSound();
  const { can } = useVerify();
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [starting, setStarting] = useState(false);
  const channels = useChannels(true, 30000);
  useEffect(() => { const timer = setTimeout(() => setTerm(search.trim()), 300); return () => clearTimeout(timer); }, [search]);
  const list = useQuery({
    queryKey: [CHAT_KEY, "list", box, channelId ?? null, tagId ?? null, sectorId ?? null, term],
    refetchInterval: listMs,
    placeholderData: keepPreviousData,
    queryFn: () => chatApi.get<ConversationList>("conversations", { box, channelId, tagId, sectorId, search: term || undefined }),
  });
  const counts = list.data?.counts;
  const many = (channels.data?.length ?? 0) > 1;
  const down = channels.data?.filter((c) => c.status !== "conectado") ?? [];
  const wide = list.data?.wide ?? can("todas_conversas");
  const tabs = TABS.filter((t) => t.key !== "todas" || wide);
  const aside = box === "resolvidas" || box === "trilha";
  const sectors = wide ? meta.data?.sectors ?? [] : [];

  return (
    <>
      <div className="grid gap-3 border-b p-3">
        <div className="flex items-center gap-2">
          <h1 className="text-lg font-bold">Conversas</h1>
          {can("responder_conversas") && <PresencePill />}
          <span className="mr-auto" />
          {list.isFetching && !list.isLoading && <Icon name="loader-circle" className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
          {can("responder_conversas") && (
            <Tip text="Começar uma conversa">
              <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-muted-foreground" onClick={() => setStarting(true)} aria-label="Nova conversa"><Icon name="square-pen" className="h-4 w-4" /></Button>
            </Tip>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-muted-foreground" aria-label="Mais opções"><Icon name="ellipsis-vertical" className="h-4 w-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={() => onBox(box === "resolvidas" ? home : "resolvidas")}><Icon name="archive" className="mr-2 h-4 w-4" />{box === "resolvidas" ? "Voltar às abertas" : "Resolvidas"}</DropdownMenuItem>
              {list.data?.seesAll && !!counts?.trilha && (
                <DropdownMenuItem onSelect={() => onBox("trilha")}><Icon name="route" className="mr-2 h-4 w-4" />Na trilha de entrada<span className="ml-auto text-xs text-muted-foreground">{counts.trilha}</span></DropdownMenuItem>
              )}
              {wide && <DropdownMenuItem asChild><Link to={PAGES.supervision}><Icon name="monitor-check" className="mr-2 h-4 w-4" />Supervisão</Link></DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => setSound(!sound)}><Icon name={sound ? "bell-ring" : "bell-off"} className="mr-2 h-4 w-4" />{sound ? "Desligar o som" : "Ligar o som"}</DropdownMenuItem>
              {can("canais_conversas") && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild><Link to={PAGES.channels}><Icon name="smartphone" className="mr-2 h-4 w-4" />Números</Link></DropdownMenuItem>
                  <DropdownMenuItem asChild><Link to={PAGES.sectors}><Icon name="users-round" className="mr-2 h-4 w-4" />Setores e equipes</Link></DropdownMenuItem>
                  <DropdownMenuItem asChild><Link to={PAGES.flows}><Icon name="route" className="mr-2 h-4 w-4" />Trilhas de entrada</Link></DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <div className="flex gap-2">
          <Input name="busca" value={search} onValueChange={(_, value) => setSearch(String(value))} placeholder="Buscar" icon="search" className="h-9 min-w-0 flex-1" />
          <ChannelFilter channels={many ? channels.data! : []} value={channelId} onChange={onChannel} tags={tags.data ?? []} tagId={tagId} onTag={onTag} sectors={sectors} sectorId={sectorId} onSector={onSector} />
        </div>
        {aside ? (
          <div className="flex h-8 items-center gap-2 rounded-lg bg-muted px-2.5 text-xs">
            <Icon name={box === "resolvidas" ? "archive" : "route"} className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="mr-auto font-medium">{box === "resolvidas" ? "Resolvidas" : "Na trilha de entrada"}</span>
            <button type="button" onClick={() => onBox(home)} className="cursor-pointer font-medium text-primary hover:underline">Voltar</button>
          </div>
        ) : (
          <div role="tablist" className={cn("grid gap-0.5 rounded-lg bg-muted p-0.5", tabs.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
            {tabs.map((tab) => {
              const on = box === tab.key;
              const count = tab.key === "fila" ? counts?.fila : tab.key === "minhas" ? counts?.minhas : undefined;
              const alert = tab.key === "minhas" ? !!counts?.minhas_nao_lidas : tab.key === "fila" && !!counts?.fila;
              return (
                <button key={tab.key} type="button" role="tab" aria-selected={on} onClick={() => onBox(tab.key)}
                  className={cn("flex h-7 min-w-0 cursor-pointer items-center justify-center gap-1 rounded-md px-1 text-xs font-medium transition-colors", on ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground")}>
                  <span className="truncate">{tab.label}</span>
                  {!!count && (
                    <span className={cn("shrink-0 text-[10px] font-semibold tabular-nums", alert ? "rounded-full bg-primary px-1 leading-4 text-primary-foreground" : "text-muted-foreground")}>{count > 99 ? "99+" : count}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {down.length > 0 && (
        <Link to={PAGES.channels} className="flex items-center gap-2 border-b bg-amber-500/8 px-3 py-2 text-xs text-amber-800 hover:bg-amber-500/12 dark:text-amber-300">
          <Icon name="wifi-off" className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{down.length === 1 ? `${down[0].name} está desconectado` : `${down.length} números desconectados`}</span>
          <Icon name="chevron-right" className="h-3.5 w-3.5" />
        </Link>
      )}

      <div className="scroll-fino min-h-0 flex-1 overflow-y-auto">
        {list.isLoading && <div className="grid gap-2 p-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}</div>}
        {list.error && <p className="p-4 text-sm text-destructive">{errorMessage(list.error)}</p>}
        {list.data && !list.data.items.length && (
          <div className="grid justify-items-center gap-2 px-6 py-12 text-center">
            <Icon name={term ? "search-x" : box === "resolvidas" ? "archive" : "party-popper"} className="h-7 w-7 text-muted-foreground/60" />
            <p className="text-sm text-muted-foreground">{term ? "Nada encontrado com essa busca." : EMPTY[box]}</p>
          </div>
        )}
        {box === "fila" && !!list.data?.items.length && can("responder_conversas") && <TakeNext onPick={onPick} />}
        {list.data?.items.map((conv) => <ConversationRow key={conv.id} conv={conv} active={conv.id === current} showChannel={many} showOwner={box === "todas" || box === "resolvidas"} queue={box === "fila"} onClick={() => onPick(conv.id)} />)}
      </div>
      <StartDialog open={starting} onOpenChange={setStarting} onStarted={(id) => { setStarting(false); onPick(id); }} />
    </>
  );
}

/** Linha enxuta: quem, a última mensagem e quando. Em "Todas", uma linha discreta com setor e dono. */
function ConversationRow({ conv, active, showChannel, showOwner, queue, onClick }: { conv: ConversationItem; active: boolean; showChannel: boolean; showOwner: boolean; queue?: boolean; onClick: () => void }) {
  const name = contactName(conv.contact);
  const waitMin = queue && conv.waitingSince ? Math.max(0, Math.floor((Date.now() - new Date(conv.waitingSince).getTime()) / 60000)) : null;
  const late = waitMin !== null && !!conv.sector?.waitGoalMin && waitMin >= conv.sector.waitGoalMin;
  const unread = conv.unread > 0;
  const owner = conv.assignedUser ? `com ${conv.assignedUser.name.split(" ")[0]}` : conv.status !== "resolvida" ? "na fila" : "";
  return (
    <button type="button" onClick={onClick}
      className={cn("relative flex w-full cursor-pointer items-center gap-3 px-3 py-2.5 text-left transition-colors", active ? "bg-primary/8" : "hover:bg-muted/60 active:bg-muted")}>
      {active && <span className="absolute inset-y-2 left-0 w-0.5 rounded-r bg-primary" />}
      <ContactAvatar name={name} url={conv.contact.avatarUrl} size={42} color={showChannel ? conv.channel.color : null} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          {conv.channel.type === "instagram" && <InstagramLogo className="h-3.5 w-3.5 shrink-0 self-center" />}
          <span className={cn("truncate text-[14px]", unread ? "font-bold" : "font-medium")}>{name}</span>
          {waitMin !== null
            ? <span className={cn("ml-auto flex shrink-0 items-center gap-1 text-[11px] tabular-nums", late ? "rounded-full bg-amber-500/15 px-1.5 font-semibold text-amber-800 dark:text-amber-300" : "text-muted-foreground")}><Icon name="clock-3" className="h-3 w-3" />{waitLabel(waitMin)}</span>
            : <span className={cn("ml-auto shrink-0 text-[11px] tabular-nums", unread ? "font-semibold text-primary" : "text-muted-foreground")}>{when(conv.lastMessageAt)}</span>}
        </span>
        <span className="mt-0.5 flex items-center gap-1.5">
          {conv.lastDirection === "out" && <Icon name="reply" className="h-3 w-3 shrink-0 -scale-x-100 text-muted-foreground" />}
          <span className={cn("min-w-0 flex-1 truncate text-[13px]", unread ? "font-medium text-foreground" : "text-muted-foreground")}>{conv.lastMessagePreview ?? "Sem mensagens"}</span>
          {unread && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-primary" aria-label={`${conv.unread} não lidas`} />}
        </span>
        {showOwner && (conv.sector || owner) && (
          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground/80">{[conv.sector?.name, owner].filter(Boolean).join(" · ")}</span>
        )}
      </span>
    </button>
  );
}

const waitLabel = (min: number) => (min < 1 ? "agora" : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ""}`);

/** Disponível/ausente: quem está ausente não recebe conversa da distribuição automática. */
function PresencePill() {
  const queryClient = useQueryClient();
  const presence = usePresence();
  const available = presence.data?.available ?? true;
  const toggle = useMutation({
    mutationFn: (next: boolean) => chatApi.put<{ available: boolean; online: boolean }>("presence", { available: next }),
    onSuccess: (out) => { queryClient.setQueryData([CHAT_KEY, "presence"], out); queryClient.invalidateQueries({ queryKey: [CHAT_KEY, "list"] }); },
    onError: (err) => toast({ title: "Não deu para mudar", description: errorMessage(err), variant: "destructive" }),
  });
  if (!presence.data) return null;
  return (
    <Tip text={available ? "Recebendo conversas da fila. Clique para ficar ausente." : "Ausente: a fila não manda conversas para você. Clique para voltar."}>
      <button type="button" role="switch" aria-checked={available} disabled={toggle.isPending} onClick={() => toggle.mutate(!available)}
        className={cn("flex h-6 cursor-pointer items-center gap-1.5 rounded-full border px-2 text-[11px] font-medium transition-colors", available ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-300" : "text-muted-foreground hover:bg-muted")}>
        <span className={cn("h-2 w-2 rounded-full", available ? "bg-emerald-500" : "bg-muted-foreground/50")} />{available ? "Disponível" : "Ausente"}
      </button>
    </Tip>
  );
}

/** Fila: pega a conversa que espera há mais tempo nos meus setores. */
function TakeNext({ onPick }: { onPick: (id: number) => void }) {
  const queryClient = useQueryClient();
  const take = useMutation({
    mutationFn: () => chatApi.post<{ id: number | null }>("queue/next"),
    onSuccess: (out) => {
      queryClient.invalidateQueries({ queryKey: [CHAT_KEY] });
      if (out.id) onPick(out.id); else toast({ title: "Fila vazia", description: "Alguém pegou antes. Ninguém mais esperando." });
    },
    onError: (err) => toast({ title: "Não deu para pegar", description: errorMessage(err), variant: "destructive" }),
  });
  return (
    <div className="border-b p-2">
      <Button size="sm" className="w-full" disabled={take.isPending} onClick={() => take.mutate()}><Icon name="hand" className="mr-1.5 h-4 w-4" />{take.isPending ? "Pegando..." : "Pegar a próxima"}</Button>
    </div>
  );
}

// ---------------------------------------------------------------- nova conversa

function StartDialog({ open, onOpenChange, onStarted }: { open: boolean; onOpenChange: (open: boolean) => void; onStarted: (id: number) => void }) {
  const channels = useChannels(open, false);
  const connected = (channels.data ?? []).filter((c) => c.status === "conectado");
  const [channelId, setChannelId] = useState("");
  const [phone, setPhone] = useState("");
  const [text, setText] = useState("");
  const [confirmNew, setConfirmNew] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { if (open) { setPhone(""); setText(""); setError(""); setChannelId(connected.length === 1 ? String(connected[0].id) : ""); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = useMutation({
    mutationFn: (confirmed: boolean) => chatApi.post<{ id: number }>("conversations", { channelId: Number(channelId), phone, text: text.trim() || undefined, confirmedNew: confirmed }),
    onSuccess: (out) => onStarted(out.id),
    onError: (err: unknown) => {
      const data = (err as { response?: { status?: number; data?: { code?: string } } }).response;
      if (data?.status === 409 && data.data?.code === "confirm_new") setConfirmNew(true);
      else setError(errorMessage(err));
    },
  });

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Nova conversa</DialogTitle>
            <DialogDescription>Para falar com quem pediu contato. Para proteger o número, o sistema limita quantas pessoas novas recebem mensagem por dia.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            {connected.length > 1 && (
              <div className="grid gap-1">
                <label className="text-xs font-medium">Enviar pelo número</label>
                <Select name="channel" modal options={connected.map((c) => ({ id: String(c.id), name: c.name }))} state={channelId} placeholder="Escolha o número" onChange={(_, value) => setChannelId(String(value))} />
              </div>
            )}
            <div className="grid gap-1">
              <label htmlFor="start-phone" className="text-xs font-medium">Celular do cliente</label>
              <Input id="start-phone" name="phone" format="phone" value={phone} placeholder="(11) 91234-5678" onValueChange={(_, value) => setPhone(String(value))} />
            </div>
            <div className="grid gap-1">
              <label htmlFor="start-text" className="text-xs font-medium">Primeira mensagem <span className="font-normal text-muted-foreground">(sem link)</span></label>
              <Textarea id="start-text" value={text} onChange={(event) => setText(event.target.value)} className="min-h-24" placeholder="Olá, aqui é da WorkSafe. Você pediu um contato sobre…" />
            </div>
            {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-600">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
              <Button disabled={start.isPending || !channelId || phone.replace(/\D/g, "").length < 10} onClick={() => { setError(""); start.mutate(false); }}>
                {start.isPending ? <Icon name="loader-circle" className="mr-1.5 h-4 w-4 animate-spin" /> : <Icon name="send-horizontal" className="mr-1.5 h-4 w-4" />}{text.trim() ? "Enviar" : "Abrir conversa"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={confirmNew} onOpenChange={setConfirmNew} title="Essa pessoa pediu o contato?"
        description="Ela nunca falou com este número. Mandar mensagem para quem não pediu é o que mais leva o WhatsApp a bloquear. Conta no limite de contatos novos do dia."
        onConfirm={() => start.mutate(true)} />
    </>
  );
}

// ---------------------------------------------------------------- a conversa

function useConversation(id: number) {
  const refetchInterval = useLiveInterval(CHAT_MS, 45000);
  return useQuery({ queryKey: [CHAT_KEY, "conversation", id], refetchInterval, queryFn: () => chatApi.get<ConversationDetail>(`conversations/${id}`) });
}

function ChatPane({ id, wide, onBack, panel, onPanel }: { id: number; wide: boolean; onBack: () => void; panel: boolean; onPanel?: () => void }) {
  const { can } = useVerify();
  const { user } = useVerifyUser();
  const queryClient = useQueryClient();
  const conv = useConversation(id);
  const data = conv.data;
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastCount = useRef(0);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: [CHAT_KEY] });
  const read = useMutation({ mutationFn: () => chatApi.post(`conversations/${id}/read`), onSuccess: invalidate });
  useEffect(() => { if (data?.unread && !read.isPending) read.mutate(); }, [data?.unread]); // eslint-disable-line react-hooks/exhaustive-deps

  // rola para o fim ao abrir e quando chega mensagem (se a pessoa já estava no fim)
  useEffect(() => {
    const box = scroller.current;
    const count = data?.messages.length ?? 0;
    if (box && count !== lastCount.current && (stick.current || lastCount.current === 0)) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
    lastCount.current = count;
  }, [data?.messages.length]);

  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => chatApi.patch<ConversationDetail | { id: number; gone: true }>(`conversations/${id}`, body),
    onSuccess: (out) => {
      // passou para quem eu não acompanho: a conversa sai da minha lista
      if ("gone" in out) { toast({ title: "Conversa transferida", variant: "success" }); invalidate(); onBack(); return; }
      queryClient.setQueryData([CHAT_KEY, "conversation", id], out); invalidate();
    },
    onError: (err) => toast({ title: "Não deu certo", description: errorMessage(err), variant: "destructive" }),
  });
  const [transferring, setTransferring] = useState(false);

  const [hiding, setHiding] = useState(false);
  const [handing, setHanding] = useState(false);
  const hide = useMutation({
    mutationFn: () => chatApi.post(`conversations/${id}/hide`),
    onSuccess: () => { toast({ title: "Contato oculto", description: "Nada dele aparece ou é gravado no sistema. Para mostrar de novo: Números → Configurar.", variant: "success" }); invalidate(); onBack(); },
    onError: (err) => toast({ title: "Não deu para ocultar", description: errorMessage(err), variant: "destructive" }),
  });
  const name = data ? contactName(data.contact) : "";
  const mine = !!data?.assignedUser && data.assignedUser.id === user;
  const resolved = data?.status === "resolvida";
  const where = data ? [data.sector?.name, resolved ? null : data.assignedUser ? (mine ? "com você" : `com ${data.assignedUser.name.split(" ")[0]}`) : data.trail ? "na trilha" : "na fila"].filter(Boolean).join(" · ") : "";

  return (
    <section className="@container flex h-full min-h-0 min-w-0 flex-col bg-background">
      <header className="flex items-center gap-2 border-b px-2 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-3">
        {!wide && <Button variant="ghost" size="sm" className="h-10 w-10 shrink-0 p-0" aria-label="Voltar" onClick={onBack}><Icon name="arrow-left" className="h-5 w-5" /></Button>}
        {data ? <ContactAvatar name={name} url={data.contact.avatarUrl} size={38} /> : <Skeleton className="h-[38px] w-[38px] rounded-full" />}
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate font-semibold">{name || " "}</p>
          <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            {data && <>{data.channel.type === "instagram" && <ChannelLogo type={data.channel.type} className="h-3 w-3 shrink-0" />}<span className="truncate">{where || contactHandle(data.contact, data.channel.type)}</span></>}
          </p>
        </div>
        {data && can("responder_conversas") && !data.assignedUser && !resolved && (
          <Button size="sm" variant="outline" disabled={patch.isPending} onClick={() => patch.mutate({ assignedUserId: "me" })}>
            <Icon name="hand" className="h-4 w-4 @xl:mr-1.5" /><span className="hidden @xl:inline">Assumir</span>
          </Button>
        )}
        {data && !resolved && (can("responder_conversas") || can("canais_conversas")) && (
          <Tip text="Transferir">
            <Button size="sm" variant="outline" className="h-9 w-9 p-0" aria-label="Transferir" onClick={() => setTransferring(true)}><Icon name="arrow-right-left" className="h-4 w-4" /></Button>
          </Tip>
        )}
        {data && (resolved
          ? <Button size="sm" variant="outline" disabled={patch.isPending} onClick={() => patch.mutate({ status: "aberta" })}><Icon name="rotate-ccw" className="h-4 w-4 @xl:mr-1.5" /><span className="hidden @xl:inline">Reabrir</span></Button>
          : <Button size="sm" disabled={patch.isPending} onClick={() => patch.mutate({ status: "resolvida" })}><Icon name="check" className="h-4 w-4 @xl:mr-1.5" /><span className="hidden @xl:inline">Resolver</span></Button>)}
        {data && (can("responder_conversas") || can("canais_conversas") || !wide) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" className="h-9 w-9 shrink-0 p-0" aria-label="Mais ações"><Icon name="ellipsis-vertical" className="h-4 w-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {can("responder_conversas") && !data.bot && (
                <DropdownMenuItem onSelect={() => setHanding(true)}><Icon name="bot" className="mr-2 h-4 w-4" />Passar para bot</DropdownMenuItem>
              )}
              {!wide && onPanel && <DropdownMenuItem onSelect={onPanel}><Icon name="contact-round" className="mr-2 h-4 w-4" />Ficha do contato</DropdownMenuItem>}
              {(can("responder_conversas") || can("canais_conversas")) && <DropdownMenuItem onSelect={() => setHiding(true)}><Icon name="eye-off" className="mr-2 h-4 w-4" />Ocultar do sistema</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {onPanel && wide && (
          <Tip text={panel ? "Esconder a ficha do contato" : "Mostrar a ficha do contato"}>
            <Button size="sm" variant="ghost" className="h-9 w-9 p-0" onClick={onPanel} aria-label="Ficha do contato"><Icon name={panel ? "panel-right-close" : "panel-right-open"} className="h-4 w-4" /></Button>
          </Tip>
        )}
      </header>

      {data?.trail && (
        <p className="flex items-center gap-2 border-b bg-sky-500/8 px-3 py-1.5 text-xs text-sky-800 dark:text-sky-300">
          <Icon name="route" className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">Na trilha “{data.trail.flow}” desde {timeBr(data.trail.startedAt)}. Assumir ou responder tira a conversa da trilha.</span>
        </p>
      )}
      <div ref={scroller} onScroll={(event) => { const el = event.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}
        className="chat-wallpaper scroll-fino min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4 sm:px-6">
        <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-end gap-1">
          {conv.isLoading && <div className="grid gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className={cn("h-12 w-2/3 rounded-2xl", i % 2 && "ml-auto")} />)}</div>}
          {conv.error && <p className="text-sm text-destructive">{errorMessage(conv.error)}</p>}
          {data?.messages.map((message, index) => {
            const prev = data.messages[index - 1];
            const newDay = !prev || new Date(prev.sentAt).toDateString() !== new Date(message.sentAt).toDateString();
            const grouped = !!prev && !newDay && prev.direction === message.direction && message.direction !== "note" && new Date(message.sentAt).getTime() - new Date(prev.sentAt).getTime() < 5 * 60000;
            return (
              <div key={message.id} className={cn(!grouped && index > 0 && "mt-2")}>
                {newDay && <p className="sticky top-0 z-10 mx-auto my-2 w-fit rounded-full border bg-background/90 px-3 py-0.5 text-[11px] font-medium capitalize text-muted-foreground shadow-xs backdrop-blur">{dayLabel(message.sentAt)}</p>}
                <Bubble message={message} conversationId={id} grouped={grouped} />
              </div>
            );
          })}
        </div>
      </div>

      {/* um compositor por conversa: o rascunho de uma nunca vai para outra */}
      {data && <Composer key={data.id} conv={data} />}
      {handing && data && <HandToBotDialog conv={data} onClose={() => setHanding(false)} />}
      {data && <TransferDialog open={transferring} onOpenChange={setTransferring} conv={data} me={user} busy={patch.isPending}
        onSubmit={(body) => patch.mutate(body, { onSuccess: () => setTransferring(false) })} />}
      <ConfirmDialog open={hiding} onOpenChange={setHiding} title={`Ocultar ${name || "este contato"} do sistema?`}
        description="Para conversas pessoais. As mensagens dele são apagadas do sistema e as próximas não são gravadas. No celular nada muda. Dá para mostrar de novo em Números → Configurar, mas o que foi apagado não volta."
        slideLabel="Deslize para ocultar" onConfirm={() => hide.mutate()} />
    </section>
  );
}

function useVerifyUser() {
  const { user } = useAuth();
  return { user: Number(user?.sub ?? 0) };
}

/** Transferir: escolhe o setor (e, se quiser, a pessoa). Nota e aviso ao cliente ficam em "mais opções". */
function TransferDialog({ open, onOpenChange, conv, me, busy, onSubmit }: {
  open: boolean; onOpenChange: (open: boolean) => void; conv: ConversationDetail; me: number; busy: boolean; onSubmit: (body: Record<string, unknown>) => void;
}) {
  const sectors = useSectors(open);
  const [sectorId, setSectorId] = useState<number | null>(conv.sectorId);
  const [personId, setPersonId] = useState<number | null>(null);
  const [people, setPeople] = useState(false);
  const [more, setMore] = useState(false);
  const [notify, setNotify] = useState(true);
  const [note, setNote] = useState("");
  useEffect(() => { if (open) { setSectorId(conv.sectorId); setPersonId(null); setPeople(false); setMore(false); setNotify(true); setNote(""); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const sector = sectors.data?.find((s) => s.id === sectorId);
  const team = (sector?.members ?? []).filter((m) => m.userId !== conv.assignedUser?.id);
  const person = team.find((m) => m.userId === personId);
  const same = sectorId === conv.sectorId;
  const backToQueue = same && !personId;
  const nothing = backToQueue && !conv.assignedUser;
  const label = person ? `Passar para ${person.userId === me ? "mim" : person.name.split(" ")[0]}` : backToQueue && !nothing ? "Devolver para a fila" : "Transferir";
  const submit = () => onSubmit({ sectorId, assignedUserId: personId === me ? "me" : personId, notify: notify && !backToQueue, note: note.trim() || undefined });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-3 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Transferir</DialogTitle>
          <DialogDescription className="sr-only">Escolha o setor ou a pessoa que continua o atendimento.</DialogDescription>
        </DialogHeader>
        <div className="scroll-fino -mx-1 grid max-h-[50vh] gap-0.5 overflow-y-auto px-1">
          {sectors.isLoading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}
          {sectors.data?.map((s) => {
            const on = s.id === sectorId;
            return (
              <button key={s.id} type="button" onClick={() => { setSectorId(s.id); setPersonId(null); }}
                className={cn("flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm transition-colors", on ? "bg-primary/8 font-medium" : "hover:bg-muted")}>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color ?? "#94a3b8" }} />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                {s.id === conv.sectorId && <span className="text-[11px] font-normal text-muted-foreground">atual</span>}
                {on && <Icon name="check" className="h-4 w-4 text-primary" />}
              </button>
            );
          })}
        </div>

        {sector && (people ? (
          <div className="grid gap-0.5 rounded-lg border p-1">
            <button type="button" onClick={() => setPersonId(null)} className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted", !personId && "bg-muted font-medium")}>
              <Icon name="users-round" className="h-4 w-4 text-muted-foreground" /><span className="flex-1">Quem estiver livre (fila)</span>{!personId && <Icon name="check" className="h-3.5 w-3.5 text-primary" />}
            </button>
            {team.map((m) => (
              <button key={m.userId} type="button" onClick={() => setPersonId(m.userId)} className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted", personId === m.userId && "bg-muted font-medium")}>
                <ContactAvatar name={m.name} url={m.imageUrl} size={22} /><span className="min-w-0 flex-1 truncate">{m.userId === me ? `${m.name} (eu)` : m.name}</span>
                {personId === m.userId && <Icon name="check" className="h-3.5 w-3.5 text-primary" />}
              </button>
            ))}
            {!team.length && <p className="px-2 py-1.5 text-xs text-muted-foreground">Ninguém na equipe deste setor.</p>}
          </div>
        ) : (
          <button type="button" onClick={() => setPeople(true)} className="flex w-fit cursor-pointer items-center gap-1.5 text-xs font-medium text-primary hover:underline">
            <Icon name="user-round" className="h-3.5 w-3.5" />Uma pessoa específica…
          </button>
        ))}

        {more ? (
          <div className="grid gap-2.5">
            <Textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder="Nota para quem vai atender (só a equipe vê)" className="min-h-16 border-amber-500/40 bg-amber-50/60 text-sm dark:bg-amber-500/5" />
            {!backToQueue && (
              <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
                <span>Avisar o cliente</span>
                <Switch checked={notify} onCheckedChange={setNotify} />
              </label>
            )}
          </div>
        ) : (
          <button type="button" onClick={() => setMore(true)} className="w-fit cursor-pointer text-xs text-muted-foreground hover:text-foreground hover:underline">Mais opções</button>
        )}

        <Button disabled={busy || !sectorId || nothing} onClick={submit}>
          {busy && <Icon name="loader-circle" className="mr-1.5 h-4 w-4 animate-spin" />}{label}
        </Button>
        <p className="-mt-1 text-center text-[11px] text-muted-foreground">
          {nothing ? "Escolha outro setor ou uma pessoa." : backToQueue ? "A conversa volta para a fila do setor." : notify ? "O cliente recebe um aviso curto." : "O cliente não é avisado."}
        </p>
      </DialogContent>
    </Dialog>
  );
}

function Bubble({ message, conversationId, grouped }: { message: ChatMessage; conversationId: number; grouped: boolean }) {
  const queryClient = useQueryClient();
  const retry = useMutation({
    mutationFn: () => chatApi.post(`conversations/${conversationId}/messages/${message.id}/retry`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CHAT_KEY] }),
    onError: (err) => toast({ title: "Não foi possível reenviar", description: errorMessage(err), variant: "destructive" }),
  });
  const refetchMedia = useMutation({
    mutationFn: () => chatApi.post(`conversations/${conversationId}/messages/${message.id}/media`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CHAT_KEY] }),
    onError: (err) => toast({ title: "Não deu para baixar", description: errorMessage(err), variant: "destructive" }),
  });

  if (message.direction === "note" && message.type === "event") {
    return (
      <p className="mx-auto my-1 flex w-fit max-w-[90%] items-center gap-1.5 rounded-full bg-background/80 px-3 py-1 text-[11px] text-muted-foreground shadow-xs">
        <Icon name="info" className="h-3 w-3" />{message.text}{message.sentBy ? ` · ${message.sentBy}` : ""} · {timeBr(message.sentAt)}
      </p>
    );
  }
  if (message.direction === "note") {
    return (
      <div className="mx-auto my-1 w-full max-w-md rounded-xl border border-amber-500/30 bg-amber-50 px-3 py-2 text-[13px] shadow-xs dark:bg-amber-500/10">
        <p className="mb-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300"><Icon name="sticky-note" className="h-3 w-3" />Nota interna{message.sentBy ? ` · ${message.sentBy}` : ""} <span className="ml-auto font-normal">{timeBr(message.sentAt)}</span></p>
        <p className="whitespace-pre-wrap break-words">{message.text}</p>
      </div>
    );
  }

  const out = message.direction === "out";
  const media = message.type !== "text";
  return (
    <div className={cn("flex", out ? "justify-end" : "justify-start")}>
      <div className={cn("group relative max-w-[85%] px-3 py-1.5 text-[14px] leading-snug shadow-xs sm:max-w-[70%]",
        out ? "rounded-2xl rounded-br-md bg-primary-soft text-foreground" : "rounded-2xl rounded-bl-md bg-background",
        grouped && (out ? "rounded-br-2xl" : "rounded-bl-2xl"),
        message.status === "failed" && "ring-1 ring-red-400")}>
        {media && <MessageMedia message={message} out={out} onRetry={() => refetchMedia.mutate()} retrying={refetchMedia.isPending} conversationId={conversationId} />}
        {message.text && <span className="whitespace-pre-wrap break-words">{message.text}</span>}
        <span className="float-right mt-1 ml-2 flex translate-y-0.5 items-center gap-1 text-[10px] text-muted-foreground">
          {out && message.sentBy && <span className="hidden max-w-24 truncate group-hover:inline">{message.sentBy}</span>}
          {timeBr(message.sentAt)}
          {out && <Tip text={message.error ?? TICK_LABEL[message.status]}><span><MessageTicks status={message.status} /></span></Tip>}
        </span>
        {message.status === "failed" && (
          <button type="button" disabled={retry.isPending} onClick={() => retry.mutate()} className="mt-1 flex cursor-pointer items-center gap-1 text-[11px] font-medium text-red-600 hover:underline">
            <Icon name="rotate-ccw" className="h-3 w-3" />Não enviada · tentar de novo
          </button>
        )}
      </div>
    </div>
  );
}

/** "Pode responder por mais 3 h" (Instagram: 24 h depois da última mensagem do cliente). */
function windowLeft(until: string | null) {
  if (!until) return { open: false, label: "" };
  const ms = new Date(until).getTime() - Date.now();
  if (ms <= 0) return { open: false, label: "" };
  const hours = Math.floor(ms / 3600000);
  return { open: true, label: hours >= 1 ? `${hours} h` : `${Math.max(1, Math.round(ms / 60000))} min`, soon: ms < 2 * 3600000 };
}

function Composer({ conv }: { conv: ConversationDetail }) {
  const { can } = useVerify();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"reply" | "note">("reply");
  // cada aba tem o seu rascunho: o que foi escrito como nota nunca sai para o cliente ao trocar de aba
  const [drafts, setDrafts] = useState<{ reply: string; note: string }>({ reply: "", note: "" });
  const text = drafts[mode];
  const setText = (value: string | ((current: string) => string), which: "reply" | "note" = mode) =>
    setDrafts((current) => ({ ...current, [which]: typeof value === "function" ? value(current[which]) : value }));
  /** o texto da caixa veio de uma sugestão do bot (para medir o aproveitamento) */
  const [fromSuggestion, setFromSuggestion] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [recording, setRecording] = useState(false);
  const [confirmNew, setConfirmNew] = useState<null | { kind: "text" | "file"; ptt?: boolean; file?: File; body?: string }>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const replies = useQuickReplies();
  const meta = useChatMeta();
  const { user: me } = useAuth();
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashOff, setSlashOff] = useState(false);
  const canReply = can("responder_conversas");
  const instagram = conv.channel.type === "instagram";
  const cloud = conv.channel.provider === "cloud";
  const [, tick] = useState(0);
  useEffect(() => { if (!instagram && !cloud) return; const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t); }, [instagram, cloud]);
  const win = windowLeft(conv.replyUntil);
  const [templating, setTemplating] = useState(false);
  const cloudClosed = cloud && !win.open && conv.channel.status === "conectado" && !conv.contact.optOut;
  const blocked = conv.contact.optOut ? "Este cliente pediu para não receber mais mensagens."
    : conv.channel.status === "banido" ? "Este número foi bloqueado pelo WhatsApp."
    : conv.channel.status !== "conectado" ? (instagram ? "A conta do Instagram está desconectada." : "O número desta conversa está desconectado.")
    : instagram && !win.open ? "Passaram 24 h desde a última mensagem do cliente. O Instagram só libera a resposta quando ele escrever de novo."
    : cloudClosed ? "Passaram 24 h desde a última mensagem do cliente. No WhatsApp oficial, só modelos aprovados até ele responder."
    : !canReply ? "Você pode ler, mas não responder (falta a permissão \"responder_conversas\")." : "";
  const isNote = mode === "note";

  // a caixa nunca fica travada: o texto sai na hora e dá para continuar digitando
  const keepFocus = () => { area.current?.focus(); setTimeout(() => area.current?.focus(), 0); };
  const done = () => { setFile(null); setRecording(false); queryClient.invalidateQueries({ queryKey: [CHAT_KEY] }); keepFocus(); };
  const failed = (err: unknown, retry: { kind: "text" | "file"; ptt?: boolean; file?: File; body?: string; note?: boolean }) => {
    // não deu: o texto volta para a caixa de onde saiu (se a pessoa não começou outro)
    if (retry.body) setText((current) => (current.trim() ? current : retry.body!), retry.note ? "note" : "reply");
    const res = (err as { response?: { status?: number; data?: { code?: string } } }).response;
    if (res?.status === 409 && res.data?.code === "confirm_new") return setConfirmNew(retry);
    toast({ title: retry.note ? "Não foi possível salvar a nota" : "Não foi possível enviar", description: errorMessage(err), variant: "destructive" });
  };
  const send = useMutation({
    // `note` vai junto do pedido: o destino é decidido na hora do Enter, não depois
    mutationFn: ({ body, note, confirmed, suggestionId }: { body: string; note?: boolean; confirmed?: boolean; suggestionId?: number | null }) => note
      ? chatApi.post(`conversations/${conv.id}/notes`, { text: body })
      : chatApi.post(`conversations/${conv.id}/messages`, { text: body, confirmedNew: confirmed, ...(suggestionId ? { suggestionId } : {}) }),
    onSuccess: done,
    onError: (err, vars) => failed(err, { kind: "text", body: vars.body, note: vars.note }),
  });
  const upload = useMutation({
    mutationFn: ({ upload, caption, ptt, confirmed }: { upload: File; caption: string; ptt?: boolean; confirmed?: boolean }) => {
      const form = new FormData();
      form.append("file", upload);
      if (caption) form.append("caption", caption);
      if (ptt) form.append("ptt", "true");
      if (confirmed) form.append("confirmedNew", "true");
      return chatApi.post(`conversations/${conv.id}/media`, form);
    },
    onSuccess: () => { setText("", "reply"); done(); },
    onError: (err, vars) => failed(err, { kind: "file", ptt: vars.ptt, file: vars.upload }),
  });
  const busy = send.isPending || upload.isPending;

  const choose = (picked: File | undefined) => {
    if (!picked) return;
    if (picked.size > MAX_FILE) return toast({ title: "Arquivo grande demais", description: "O limite do WhatsApp é 16 MB. Mande um link ou um arquivo menor.", variant: "destructive" });
    setMode("reply");
    setFile(picked);
    keepFocus();
  };
  const submit = () => {
    if (!isNote && file) { if (!blocked && !upload.isPending) upload.mutate({ upload: file, caption: text.trim() }); return; }
    const body = text.trim();
    if (!body || (!isNote && blocked)) return;
    setText("");
    keepFocus();
    send.mutate({ body, note: isNote, suggestionId: isNote ? null : fromSuggestion });
    setFromSuggestion(null);
  };
  const placeholder = isNote ? "Nota interna: só a equipe vê" : file ? "Legenda (opcional)" : `Mensagem para ${contactName(conv.contact)}`;
  const firstLink = useMemo(() => !isNote && conv.contact.isNew && /(https?:\/\/|www\.)/i.test(text), [isNote, conv.contact.isNew, text]);
  const showMic = !isNote && !instagram && !file && !text.trim();

  // respostas rápidas: "/" no começo da caixa abre a lista
  const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const slashQuery = /^\/[^\n]{0,40}$/.test(text) ? fold(text.slice(1)) : null;
  const matches = slashQuery === null ? [] : (replies.data ?? [])
    .filter((r) => !r.sectorId || r.sectorId === conv.sectorId)
    .filter((r) => !slashQuery || r.shortcut.includes(slashQuery) || fold(r.title).includes(slashQuery))
    .slice(0, 6);
  const showSlash = !slashOff && slashQuery !== null && (matches.length > 0 || !replies.data?.length);
  useEffect(() => { setSlashIndex(0); if (slashQuery === null) setSlashOff(false); }, [slashQuery]);
  const applyReply = (reply: QuickReply) => {
    const atendente = meta.data?.users.find((u) => u.id === Number(me?.sub))?.name ?? "";
    setText(fillReply(reply.text, { nome: conv.contact.name || conv.contact.pushName, empresa: conv.customer?.name, atendente }));
    void chatApi.post(`quick-replies/${reply.id}/used`).catch(() => undefined);
    keepFocus();
  };

  return (
    <footer className={cn("border-t px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] transition-colors sm:px-4", isNote && "bg-amber-50/70 dark:bg-amber-500/5")}
      onDragOver={(event) => { if (!isNote && !blocked && event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
      onDrop={(event) => { if (isNote || blocked) return; event.preventDefault(); choose(event.dataTransfer.files?.[0]); }}>
      <div className="mx-auto max-w-3xl">
        <BotBanner conv={conv} canReply={canReply} />
        <div className="mb-1.5 flex items-center gap-1">
          <Tip text={isNote ? "Voltar a responder o cliente" : "Escrever uma nota que só a equipe vê"}>
            <button type="button" role="switch" aria-checked={isNote} onClick={() => { setMode(isNote ? "reply" : "note"); keepFocus(); }}
              className={cn("flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors", isNote ? "bg-amber-500/15 text-amber-800 dark:text-amber-300" : "text-muted-foreground hover:bg-muted")}>
              <Icon name="sticky-note" className="h-3.5 w-3.5" />{isNote ? "Nota interna · só a equipe vê" : "Nota"}
              {isNote && <Icon name="x" className="h-3 w-3" />}
            </button>
          </Tip>
          {!isNote && conv.signature && !blocked && (
            <Tip text="O cliente vê seu nome na frente da mensagem. Dá para mudar em Números → Configurar.">
              <span className="ml-2 hidden min-w-0 items-center gap-1 truncate text-[11px] text-muted-foreground sm:flex"><Icon name="signature" className="h-3 w-3 shrink-0" /><span className="truncate">sai como <i className="text-foreground/80">{conv.signature}:</i></span></span>
            </Tip>
          )}
          {!isNote && (instagram || cloud) && win.open && (
            <Tip text={instagram ? "O Instagram só deixa responder até 24 h depois da última mensagem do cliente." : "O WhatsApp oficial só deixa texto livre até 24 h depois da última mensagem do cliente."}>
              <span className={cn("ml-auto flex items-center gap-1 text-[11px]", win.soon ? "font-medium text-amber-700 dark:text-amber-300" : "text-muted-foreground")}><Icon name="clock-3" className="h-3 w-3" />pode responder por mais {win.label}</span>
            </Tip>
          )}
        </div>
        {!isNote && blocked ? (
          <p className="flex items-start gap-2 rounded-xl bg-muted px-3 py-2.5 text-xs text-muted-foreground">
            <Icon name={(instagram || cloud) && !win.open && conv.channel.status === "conectado" ? "clock-3" : "lock"} className="mt-0.5 h-3.5 w-3.5 shrink-0" />{blocked}
            {cloudClosed && canReply && <button type="button" onClick={() => setTemplating(true)} className="ml-auto shrink-0 cursor-pointer font-medium text-primary hover:underline">Usar um modelo</button>}
            {conv.channel.status !== "conectado" && instagram && <Link to="/bots/conectores" search={{ instagram: undefined, motivo: undefined }} className="ml-auto shrink-0 font-medium text-primary hover:underline">Conectores</Link>}
            {conv.channel.status !== "conectado" && !instagram && can("canais_conversas") && <Link to={PAGES.channels} className="ml-auto shrink-0 font-medium text-primary hover:underline">Ver números</Link>}
          </p>
        ) : recording ? (
          <VoiceRecorder onCancel={() => setRecording(false)} onDone={(voice) => upload.mutate({ upload: voice, caption: "", ptt: true })} />
        ) : (
          <>
            {!isNote && conv.suggestion && fromSuggestion !== conv.suggestion.id && !text.trim() && (
              <SuggestionCard conv={conv} sending={send.isPending}
                onUse={(value, id) => { setText(value); setFromSuggestion(id); keepFocus(); }}
                onSend={(value, id) => send.mutate({ body: value, suggestionId: id })} />
            )}
            {showSlash && (
              <div className="mb-2 overflow-hidden rounded-xl border bg-background shadow-sm">
                <p className="flex items-center gap-1.5 border-b px-3 py-1.5 text-[11px] text-muted-foreground"><Icon name="zap" className="h-3 w-3" />Respostas rápidas · ↑↓ escolhe, Enter usa, Esc fecha</p>
                {matches.length ? matches.map((reply, i) => (
                  <button key={reply.id} type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => applyReply(reply)} onMouseEnter={() => setSlashIndex(i)}
                    className={cn("flex w-full cursor-pointer items-start gap-3 px-3 py-2 text-left", i === slashIndex ? "bg-primary/8" : "hover:bg-muted")}>
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">/{reply.shortcut}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{reply.title}</span><span className="block truncate text-xs text-muted-foreground">{reply.text}</span></span>
                  </button>
                )) : (
                  <p className="px-3 py-3 text-xs text-muted-foreground">Nenhuma resposta rápida ainda. <Link to="/conversas/respostas" className="font-medium text-primary hover:underline">Criar respostas</Link></p>
                )}
              </div>
            )}
            {file && !isNote && <PendingFile file={file} onRemove={() => setFile(null)} />}
            <div className="flex items-end gap-2">
              {!isNote && (
                <>
                  <input ref={picker} type="file" accept={ACCEPT} className="hidden" onChange={(event) => { choose(event.target.files?.[0]); event.target.value = ""; }} />
                  <Tip text="Respostas rápidas (ou digite / na caixa)">
                    <Button type="button" variant="ghost" className="hidden h-11 w-9 shrink-0 rounded-full p-0 text-muted-foreground sm:inline-flex" onClick={() => { setText((t) => (t.startsWith("/") ? t : "/")); setSlashOff(false); keepFocus(); }} aria-label="Respostas rápidas">
                      <Icon name="zap" className="h-5 w-5" />
                    </Button>
                  </Tip>
                  <AskSuggestion conv={conv} />
                  <LinkPicker conv={conv} onPick={(snippet) => { setText((t) => (t.trim() ? `${t.trimEnd()}\n${snippet}` : snippet)); keepFocus(); }} />
                  <Tip text="Anexar foto, vídeo ou documento (até 16 MB)">
                    <Button type="button" variant="ghost" className="h-11 w-11 shrink-0 rounded-full p-0 text-muted-foreground" onClick={() => picker.current?.click()} disabled={busy} aria-label="Anexar arquivo">
                      <Icon name="paperclip" className="h-5 w-5" />
                    </Button>
                  </Tip>
                </>
              )}
              <Textarea ref={area} value={text} onChange={(event) => setText(event.target.value)} rows={1}
                onKeyDown={(event) => {
                  if (showSlash && matches.length) {
                    if (event.key === "ArrowDown") { event.preventDefault(); setSlashIndex((i) => (i + 1) % matches.length); return; }
                    if (event.key === "ArrowUp") { event.preventDefault(); setSlashIndex((i) => (i - 1 + matches.length) % matches.length); return; }
                    if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") { event.preventDefault(); applyReply(matches[slashIndex] ?? matches[0]); return; }
                  }
                  if (showSlash && event.key === "Escape") { event.preventDefault(); setSlashOff(true); return; }
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); }
                }}
                onPaste={(event) => { const pasted = event.clipboardData.files?.[0]; if (pasted && !isNote) { event.preventDefault(); choose(pasted); } }}
                placeholder={placeholder} disabled={upload.isPending}
                className={cn("field-sizing-content max-h-40 min-h-11 flex-1 resize-none rounded-2xl py-2.5 text-base sm:text-sm", isNote && "border-amber-500/40 bg-background")} />
              {showMic ? (
                <Tip text="Gravar áudio">
                  <Button type="button" onClick={() => setRecording(true)} disabled={busy} aria-label="Gravar áudio" className="h-11 w-11 shrink-0 rounded-full p-0">
                    <Icon name={busy ? "loader-circle" : "mic"} className={cn("h-5 w-5", busy && "animate-spin")} />
                  </Button>
                </Tip>
              ) : (
                <Button type="button" onClick={submit} disabled={upload.isPending || (!text.trim() && !(file && !isNote))} aria-label={isNote ? "Salvar nota" : "Enviar"}
                  className={cn("h-11 w-11 shrink-0 rounded-full p-0", isNote && "bg-amber-500 text-white hover:bg-amber-600")}>
                  <Icon name={busy ? "loader-circle" : isNote ? "check" : "send-horizontal"} className={cn("h-5 w-5", busy && "animate-spin")} />
                </Button>
              )}
            </div>
          </>
        )}
        {firstLink && <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300"><Icon name="triangle-alert" className="h-3 w-3" />Esta pessoa ainda não respondeu: mande sem link por enquanto.</p>}
      </div>
      {cloud && <TemplateDialog conv={conv} open={templating} onOpenChange={setTemplating} />}
      <ConfirmDialog open={!!confirmNew} onOpenChange={(open) => !open && setConfirmNew(null)} title="Essa pessoa pediu o contato?"
        description="Ela nunca escreveu para este número. Mandar mensagem para quem não pediu é o que mais leva o WhatsApp a bloquear."
        onConfirm={() => {
          const retry = confirmNew;
          setConfirmNew(null);
          if (retry?.kind === "file" && retry.file) upload.mutate({ upload: retry.file, caption: retry.ptt ? "" : text.trim(), ptt: retry.ptt, confirmed: true });
          else if (retry?.body) { setText((current) => (current.trim() === retry.body ? "" : current), "reply"); send.mutate({ body: retry.body, confirmed: true }); }
        }} />
    </footer>
  );
}

/** Filtro por número e etiqueta: um botão compacto ao lado da busca, sem rolagem lateral. */
function ChannelFilter({ channels, value, onChange, tags, tagId, onTag, sectors, sectorId, onSector }: {
  channels: { id: number; name: string; color?: string | null; status: string }[]; value?: number; onChange: (id?: number) => void;
  tags: ChatTag[]; tagId?: number; onTag: (id?: number) => void;
  sectors: { id: number; name: string; color: string | null }[]; sectorId?: number; onSector: (id?: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = channels.find((c) => c.id === value);
  const tag = tags.find((t) => t.id === tagId);
  const sector = sectors.find((t) => t.id === sectorId);
  const active = (current ? 1 : 0) + (tag ? 1 : 0) + (sector ? 1 : 0);
  if (!channels.length && !tags.length && !sectors.length) return null;
  const row = (on: boolean, children: React.ReactNode, onClick: () => void, key: string) => (
    <button key={key} type="button" onClick={() => { onClick(); setOpen(false); }}
      className={cn("flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted", on && "bg-muted font-medium")}>
      {children}{on && <Icon name="check" className="ml-auto h-3.5 w-3.5 text-primary" />}
    </button>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tip text={active ? "Filtros ligados" : "Filtrar"}>
        <PopoverTrigger asChild>
          <Button size="sm" variant="outline" aria-label="Filtrar" className={cn("h-9 shrink-0 gap-1.5 px-2.5", active && "border-primary/50")}>
            <Icon name="list-filter" className="h-4 w-4" />
            {active > 0 && <span className="hidden max-w-24 truncate text-xs sm:inline">{sector?.name ?? tag?.name ?? current?.name}</span>}
            {active > 0 && <span className="grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">{active}</span>}
          </Button>
        </PopoverTrigger>
      </Tip>
      <PopoverContent align="end" className="scroll-fino max-h-96 w-64 overflow-y-auto p-1">
        {sectors.length > 0 && (
          <>
            <p className="px-2 py-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Setor</p>
            {row(!sectorId, <><Icon name="layers" className="h-3.5 w-3.5 text-muted-foreground" /><span className="flex-1 truncate">Todos os setores</span></>, () => onSector(undefined), "sall")}
            {sectors.map((t) => row(t.id === sectorId, <><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: t.color ?? "#94a3b8" }} /><span className="min-w-0 flex-1 truncate">{t.name}</span></>, () => onSector(t.id), `s${t.id}`))}
          </>
        )}
        {channels.length > 0 && (
          <>
            <p className={cn("px-2 py-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground", sectors.length > 0 && "mt-1")}>Número</p>
            {row(!value, <><Icon name="layers" className="h-3.5 w-3.5 text-muted-foreground" /><span className="flex-1 truncate">Todos os números</span></>, () => onChange(undefined), "all")}
            {channels.map((c) => row(c.id === value, <><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: c.color ?? "#149E5E" }} /><span className="min-w-0 flex-1 truncate">{c.name}</span>{c.status !== "conectado" && <Icon name="wifi-off" className="h-3.5 w-3.5 text-amber-600" />}</>, () => onChange(c.id), `c${c.id}`))}
          </>
        )}
        {tags.length > 0 && (
          <>
            <p className="mt-1 px-2 py-1.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Etiqueta</p>
            {row(!tagId, <><Icon name="tags" className="h-3.5 w-3.5 text-muted-foreground" /><span className="flex-1 truncate">Todas as etiquetas</span></>, () => onTag(undefined), "tall")}
            {tags.map((t) => row(t.id === tagId, <><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: t.color }} /><span className="min-w-0 flex-1 truncate">{t.name}</span></>, () => onTag(t.id), `t${t.id}`))}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
