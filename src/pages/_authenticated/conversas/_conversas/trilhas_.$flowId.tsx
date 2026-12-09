import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Icon from "@/components/general-components/Icon";
import Input from "@/components/general-components/Input";
import Select from "@/components/general-components/Select";
import StatusBadge from "@/components/general-components/StatusBadge";
import { FormPageHeader, FormPageSkeleton } from "@/components/general-components/FormPage";
import { cn } from "@/lib/utils";
import { NumField, errorMessage } from "../../comercial/-shared/commercial";
import { CHAT_KEY, FlowDetail, FlowDoc, FlowNode, FlowNodeType, FlowOption, FlowSimOut, PAGES, SectorOption, chatApi, useChatMeta } from "../-shared/chat";
import { HoursFields } from "./-components/HoursFields";

export const Route = createFileRoute("/_authenticated/conversas/_conversas/trilhas_/$flowId")({
  component: FlowEditorPage,
});

const TYPES: Record<FlowNodeType, { name: string; icon: string; hint: string; tone: string }> = {
  message: { name: "Mensagem", icon: "message-square", hint: "Um texto para o cliente e segue.", tone: "bg-sky-500/12 text-sky-700 dark:text-sky-300" },
  menu: { name: "Menu", icon: "list", hint: "Opções numeradas; cada uma leva a um caminho.", tone: "bg-primary/12 text-primary" },
  question: { name: "Pergunta", icon: "circle-help", hint: "Pergunta algo e guarda a resposta.", tone: "bg-violet-500/12 text-violet-700 dark:text-violet-300" },
  condition: { name: "Condição", icon: "git-branch", hint: "Horário, cliente cadastrado, OS ou proposta aberta.", tone: "bg-amber-500/12 text-amber-700 dark:text-amber-300" },
  ai: { name: "IA escolhe", icon: "sparkles", hint: "A IA entende o texto livre e confirma.", tone: "bg-fuchsia-500/12 text-fuchsia-700 dark:text-fuchsia-300" },
  sector: { name: "Enviar ao setor", icon: "inbox", hint: "Termina a trilha na fila de um setor.", tone: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" },
  bot: { name: "Bot do setor", icon: "bot", hint: "O bot do setor continua a conversa.", tone: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" },
  end: { name: "Encerrar", icon: "circle-check", hint: "Manda um texto e resolve a conversa.", tone: "bg-muted text-muted-foreground" },
};
const ADDABLE: FlowNodeType[] = ["message", "menu", "question", "condition", "sector", "bot", "end"];
const RULES = [
  { id: "horario", name: "Está no horário?" },
  { id: "cliente", name: "É cliente cadastrado?" },
  { id: "os_aberta", name: "Tem OS em andamento?" },
  { id: "proposta_aberta", name: "Tem proposta em aberto?" },
];
const VALIDATIONS = [
  { id: "texto", name: "Qualquer texto" }, { id: "nome", name: "Nome" }, { id: "cpf_cnpj", name: "CPF ou CNPJ" },
  { id: "email", name: "E-mail" }, { id: "numero", name: "Número" }, { id: "cidade", name: "Cidade" },
];

/** Para onde um passo leva: o "próximo", o sim/não da condição ou uma opção do menu. */
type Slot = { node: string; key: "next" | "yes" | "no" } | { node: string; option: number };

const firstLine = (text?: string) => (text ?? "").split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? "";
function summary(node: FlowNode, sectors: SectorOption[]) {
  const sector = sectors.find((s) => s.id === node.sectorId)?.name;
  if (node.type === "sector") return sector ? `Fila de ${sector}` : "Escolha o setor";
  if (node.type === "bot") return sector ? `Bot de ${sector}` : "Escolha o setor";
  if (node.type === "condition") return RULES.find((r) => r.id === node.rule)?.name ?? "Condição";
  return firstLine(node.text) || "Sem texto";
}
const newId = (doc: FlowDoc, type: FlowNodeType) => {
  for (;;) { const id = `${type.slice(0, 3)}_${Math.random().toString(36).slice(2, 6)}`; if (!doc.nodes[id]) return id; }
};
function makeNode(id: string, type: FlowNodeType, sectors: SectorOption[]): FlowNode {
  switch (type) {
    case "message": return { id, type, text: "", next: null };
    case "menu": return { id, type, text: "Sobre o que você quer falar?", options: [{ id: "o1", label: "Opção 1", keywords: "", next: null }], ai: true };
    case "question": return { id, type, text: "Qual é o seu nome?", field: "nome", validate: "nome", next: null };
    case "condition": return { id, type, rule: "horario", hours: { dias: [1, 2, 3, 4, 5], inicio: "08:00", fim: "18:00" }, yes: null, no: null };
    case "sector": return { id, type, sectorId: sectors[0]?.id ?? null, text: "Certo! Já vou te passar para a equipe." };
    case "bot": return { id, type, sectorId: sectors[0]?.id ?? null, text: "" };
    case "end": return { id, type, text: "Obrigado! Qualquer coisa é só chamar." };
    default: return { id, type, text: "" };
  }
}
function writeSlot(doc: FlowDoc, slot: Slot, target: string | null): FlowDoc {
  const node = { ...doc.nodes[slot.node] };
  if ("option" in slot) node.options = (node.options ?? []).map((o, i) => (i === slot.option ? { ...o, next: target } : o));
  else node[slot.key] = target;
  return { ...doc, nodes: { ...doc.nodes, [node.id]: node } };
}
/** Tira o passo e o que apontava para ele. */
function removeNode(doc: FlowDoc, id: string): FlowDoc {
  const nodes: Record<string, FlowNode> = {};
  const clear = (v?: string | null) => (v === id ? null : v);
  for (const node of Object.values(doc.nodes)) {
    if (node.id === id) continue;
    nodes[node.id] = { ...node, next: clear(node.next), yes: clear(node.yes), no: clear(node.no), options: node.options?.map((o) => ({ ...o, next: clear(o.next) })) };
    for (const key of ["next", "yes", "no"] as const) if (nodes[node.id][key] === undefined) delete nodes[node.id][key];
    if (!node.options) delete nodes[node.id].options;
  }
  return { ...doc, nodes };
}
function reachable(doc: FlowDoc) {
  const seen = new Set<string>();
  const walk = (id?: string | null) => {
    if (!id || seen.has(id) || !doc.nodes[id]) return;
    seen.add(id);
    const n = doc.nodes[id];
    [n.next, n.yes, n.no, ...(n.options ?? []).map((o) => o.next)].forEach(walk);
  };
  walk(doc.start);
  return seen;
}

/** Editor da trilha: o caminho do cliente em árvore, o passo escolhido, o teste e os ajustes. */
function FlowEditorPage() {
  const { can } = useVerify();
  const { flowId } = Route.useParams();
  const queryClient = useQueryClient();
  const meta = useChatMeta();
  const flow = useQuery({ queryKey: [CHAT_KEY, "flow", flowId], queryFn: () => chatApi.get<FlowDetail>(`flows/${flowId}`), refetchOnWindowFocus: false });
  const [doc, setDoc] = useState<FlowDoc | null>(null);
  const [name, setName] = useState("");
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<"passo" | "testar" | "ajustes">("passo");
  const [problems, setProblems] = useState<string[]>([]);
  const loaded = useRef(false);

  useEffect(() => {
    if (!flow.data || loaded.current) return;
    loaded.current = true;
    setDoc(flow.data.draft); setName(flow.data.name); setProblems(flow.data.problems); setSelected(flow.data.draft.start);
  }, [flow.data]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const sectors = meta.data?.sectors ?? [];
  const change = (next: FlowDoc) => { setDoc(next); setDirty(true); };
  const after = (saved: FlowDetail) => {
    queryClient.setQueryData([CHAT_KEY, "flow", flowId], saved);
    queryClient.invalidateQueries({ queryKey: [CHAT_KEY, "flows"] });
    queryClient.invalidateQueries({ queryKey: [CHAT_KEY, "meta"] });
    setProblems(saved.problems); setDirty(false);
  };
  const saveDraft = async () => {
    if (!doc) return null;
    const saved = await chatApi.patch<FlowDetail>(`flows/${flowId}`, { name: name.trim() || "Trilha", draft: doc });
    after(saved);
    return saved;
  };
  const save = useMutation({
    mutationFn: saveDraft,
    onSuccess: () => toast({ title: "Rascunho salvo", description: "Os números só usam depois de publicar.", variant: "success" }),
    onError: (err) => toast({ title: "Não deu para salvar", description: errorMessage(err), variant: "destructive" }),
  });
  const publish = useMutation({
    mutationFn: async () => { if (dirty) await saveDraft(); return chatApi.post<FlowDetail>(`flows/${flowId}/publish`); },
    onSuccess: (saved) => { after(saved); toast({ title: "Trilha publicada", description: saved.channels.length ? `Já vale em ${saved.channels.map((c) => c.name).join(", ")}.` : "Escolha a trilha na entrada de um número para usar.", variant: "success" }); },
    onError: (err) => {
      const data = (err as { response?: { data?: { problems?: string[] } } }).response?.data;
      if (data?.problems) setProblems(data.problems);
      toast({ title: "Ainda não dá para publicar", description: errorMessage(err), variant: "destructive" });
    },
  });

  if (!can("canais_conversas")) return null;
  const detail = flow.data;
  const status = !detail ? null : !detail.publishedAt ? <StatusBadge tone="neutral">Rascunho</StatusBadge>
    : detail.changed || dirty ? <StatusBadge tone="warning">Mudanças não publicadas</StatusBadge> : <StatusBadge tone="success">Publicada</StatusBadge>;
  const node = doc && selected ? doc.nodes[selected] : null;
  const select = (id: string) => {
    setSelected(id); setTab("passo");
    // no celular o painel do passo fica embaixo da árvore
    if (window.matchMedia("(max-width: 1023px)").matches) setTimeout(() => document.getElementById("flow-aside")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  };

  return (
    <>
      <FormPageHeader backTo={PAGES.flows} backLabel="Trilhas" title={name || "Trilha"} badge={status}
        description={detail?.channels.length ? `Usada em ${detail.channels.map((c) => c.name).join(", ")}` : "Nenhum número usa esta trilha ainda"} />
      {flow.error && <p className="text-sm text-destructive">{errorMessage(flow.error)}</p>}
      {!doc || !meta.data ? (!flow.error && <FormPageSkeleton />) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
          <section className="min-w-0 rounded-card border bg-card p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Caminho do cliente</h2>
                <p className="text-xs text-muted-foreground">Clique num passo para editar. Em qualquer ponto, “menu” volta ao começo e “0” chama uma pessoa.</p>
              </div>
            </div>
            <FlowTree doc={doc} sectors={sectors} selected={selected} onSelect={select} onChange={change} />
          </section>

          <aside id="flow-aside" className="flex scroll-mt-4 flex-col gap-3 lg:sticky lg:top-0">
            <div className="flex rounded-lg border bg-card p-0.5 text-xs font-medium" role="tablist">
              {([["passo", "Passo", "mouse-pointer-click"], ["testar", "Testar", "play"], ["ajustes", "Ajustes", "settings-2"]] as const).map(([key, label, icon]) => (
                <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
                  className={cn("flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 py-1.5 transition-colors", tab === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
                  <Icon name={icon} className="h-3.5 w-3.5" />{label}
                </button>
              ))}
            </div>
            {tab === "passo" && (node
              ? <NodeEditor key={node.id} doc={doc} node={node} sectors={sectors} onChange={change} onRemoved={() => setSelected(doc.start)} />
              : <p className="rounded-card border bg-card p-4 text-sm text-muted-foreground">Escolha um passo no caminho ao lado.</p>)}
            {tab === "testar" && <Simulator flowId={flowId} dirty={dirty} saveDraft={saveDraft} />}
            {tab === "ajustes" && <Settings doc={doc} name={name} sectors={sectors} onName={(v) => { setName(v); setDirty(true); }} onChange={change} />}

            {problems.length > 0 && (
              <div className="rounded-card border border-amber-500/40 bg-amber-500/5 p-3">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300"><Icon name="triangle-alert" className="h-3.5 w-3.5" />Antes de publicar{dirty ? " (do último salvo)" : ""}</p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">{problems.slice(0, 6).map((p) => <li key={p}>{p}</li>)}</ul>
              </div>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="flex-1" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Salvando..." : dirty ? "Salvar rascunho" : "Salvo"}</Button>
              <Button type="button" className="flex-1" disabled={publish.isPending || (!dirty && !detail?.changed && !!detail?.publishedAt)} onClick={() => publish.mutate()}>
                {publish.isPending ? "Publicando..." : "Publicar"}
              </Button>
            </div>
            {detail?.publishedAt && <p className="px-1 text-[11px] text-muted-foreground">Versão {detail.version} publicada em {new Date(detail.publishedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}. Quem já está no meio da trilha termina na versão em que entrou.</p>}
          </aside>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- árvore

function FlowTree({ doc, sectors, selected, onSelect, onChange }: { doc: FlowDoc; sectors: SectorOption[]; selected: string | null; onSelect: (id: string) => void; onChange: (doc: FlowDoc) => void }) {
  const seen = reachable(doc);
  const loose = Object.values(doc.nodes).filter((n) => !seen.has(n.id));
  const link = (slot: Slot, target: string | null) => onChange(writeSlot(doc, slot, target));
  const create = (slot: Slot, type: FlowNodeType) => {
    const id = newId(doc, type);
    const next = writeSlot({ ...doc, nodes: { ...doc.nodes, [id]: makeNode(id, type, sectors) } }, slot, id);
    onChange(next);
    onSelect(id);
  };
  const props = { doc, sectors, selected, onSelect, link, create };
  return (
    <div className="flex flex-col gap-1">
      <Branch id={doc.start} path={[]} {...props} />
      {doc.settings.humanLabel && (
        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Icon name="user-round" className="h-3 w-3" />No menu sempre aparece “0 · {doc.settings.humanLabel}”: vai para {sectors.find((s) => s.id === doc.settings.fallbackSectorId)?.name ?? "o setor do número"}.
        </p>
      )}
      {loose.length > 0 && (
        <div className="mt-4 border-t pt-3">
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Passos soltos (nenhum caminho leva até eles)</p>
          <div className="flex flex-col gap-1">{loose.map((n) => <NodeCard key={n.id} node={n} sectors={sectors} selected={selected === n.id} onSelect={() => onSelect(n.id)} />)}</div>
        </div>
      )}
    </div>
  );
}

interface BranchProps {
  id: string | null | undefined; path: string[]; doc: FlowDoc; sectors: SectorOption[]; selected: string | null;
  onSelect: (id: string) => void; link: (slot: Slot, target: string | null) => void; create: (slot: Slot, type: FlowNodeType) => void;
  slot?: Slot;
}
function Branch(props: BranchProps) {
  const { id, path, doc, sectors, selected, onSelect, slot } = props;
  if (!id || !doc.nodes[id]) return slot ? <AddStep {...props} slot={slot} /> : null;
  const node = doc.nodes[id];
  if (path.includes(id) || path.length > 12) {
    return (
      <button type="button" onClick={() => onSelect(id)} className="flex w-fit cursor-pointer items-center gap-1.5 rounded-lg border border-dashed px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted">
        <Icon name="corner-up-left" className="h-3.5 w-3.5" />Volta para: {summary(node, sectors)}
      </button>
    );
  }
  const child = (target: string | null | undefined, childSlot: Slot) => <Branch {...props} id={target} path={[...path, id]} slot={childSlot} />;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <NodeCard node={node} sectors={sectors} selected={selected === id} onSelect={() => onSelect(id)} start={path.length === 0} />
        {slot && <Unlink onClick={() => props.link(slot, null)} />}
      </div>
      {(node.type === "message" || node.type === "question") && <Indent>{child(node.next, { node: id, key: "next" })}</Indent>}
      {(node.type === "menu" || node.type === "ai") && (
        <Indent>
          {(node.options ?? []).map((option, i) => (
            <div key={option.id} className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 pt-1 text-xs font-medium"><span className="grid h-5 min-w-5 place-items-center rounded-full bg-muted px-1 text-[10px] tabular-nums">{i + 1}</span>{option.label || <i className="text-muted-foreground">sem texto</i>}</span>
              <div className="pl-6">{child(option.next, { node: id, option: i })}</div>
            </div>
          ))}
        </Indent>
      )}
      {node.type === "condition" && (
        <Indent>
          <span className="pt-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">Sim</span>
          <div className="pl-6">{child(node.yes, { node: id, key: "yes" })}</div>
          <span className="pt-1 text-xs font-medium text-red-600 dark:text-red-400">Não</span>
          <div className="pl-6">{child(node.no, { node: id, key: "no" })}</div>
        </Indent>
      )}
    </div>
  );
}

const Indent = ({ children }: { children: React.ReactNode }) => <div className="ml-3.5 flex flex-col gap-1 border-l pl-4">{children}</div>;
const Unlink = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} aria-label="Desligar este caminho" className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground/60 hover:bg-muted hover:text-foreground"><Icon name="unlink" className="h-3.5 w-3.5" /></button>
);

function NodeCard({ node, sectors, selected, onSelect, start }: { node: FlowNode; sectors: SectorOption[]; selected: boolean; onSelect: () => void; start?: boolean }) {
  const type = TYPES[node.type];
  return (
    <button type="button" onClick={onSelect} aria-pressed={selected}
      className={cn("flex min-w-0 max-w-md cursor-pointer items-center gap-2.5 rounded-lg border bg-background px-2.5 py-1.5 text-left transition-all", selected ? "border-primary ring-1 ring-primary" : "hover:border-foreground/25")}>
      <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-md", type.tone)}><Icon name={type.icon} className="h-3.5 w-3.5" /></span>
      <span className="min-w-0">
        <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{start ? `Começo · ${type.name}` : type.name}</span>
        <span className="line-clamp-2 block break-words text-sm leading-snug">{summary(node, sectors)}</span>
      </span>
    </button>
  );
}

function AddStep({ doc, sectors, slot, link, create }: BranchProps & { slot: Slot }) {
  const existing = Object.values(doc.nodes).filter((n) => n.id !== slot.node);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="flex w-fit cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-amber-500/60 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-500/5 dark:text-amber-300">
          <Icon name="plus" className="h-3.5 w-3.5" />Escolher o próximo passo
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-[11px] text-muted-foreground">Novo passo</DropdownMenuLabel>
        {ADDABLE.map((type) => (
          <DropdownMenuItem key={type} onSelect={() => create(slot, type)}>
            <Icon name={TYPES[type].icon} className="mr-2 h-4 w-4" />
            <span className="min-w-0"><span className="block">{TYPES[type].name}</span><span className="block text-[11px] text-muted-foreground">{TYPES[type].hint}</span></span>
          </DropdownMenuItem>
        ))}
        {existing.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger><Icon name="corner-up-left" className="mr-2 h-4 w-4" />Ir para um passo que já existe</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-72 w-64 overflow-y-auto">
                {existing.map((n) => (
                  <DropdownMenuItem key={n.id} onSelect={() => link(slot, n.id)}>
                    <Icon name={TYPES[n.type].icon} className="mr-2 h-4 w-4 shrink-0" /><span className="truncate">{summary(n, sectors)}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------- passo escolhido

function NodeEditor({ doc, node, sectors, onChange, onRemoved }: { doc: FlowDoc; node: FlowNode; sectors: SectorOption[]; onChange: (doc: FlowDoc) => void; onRemoved: () => void }) {
  const [removing, setRemoving] = useState(false);
  const type = TYPES[node.type];
  const set = (patch: Partial<FlowNode>) => onChange({ ...doc, nodes: { ...doc.nodes, [node.id]: { ...node, ...patch } } });
  const isStart = doc.start === node.id;
  const sectorOptions = sectors.map((s) => ({ id: String(s.id), name: s.name }));
  return (
    <section className="flex flex-col gap-3 rounded-card border bg-card p-4">
      <div className="flex items-center gap-2.5">
        <span className={cn("grid h-8 w-8 place-items-center rounded-lg", type.tone)}><Icon name={type.icon} className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{type.name}{isStart && <span className="ml-1.5 text-xs font-normal text-muted-foreground">· começo da trilha</span>}</p>
          <p className="text-xs text-muted-foreground">{type.hint}</p>
        </div>
        {!isStart && <button type="button" onClick={() => setRemoving(true)} aria-label="Remover este passo" className="grid h-8 w-8 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-red-500/10 hover:text-red-600"><Icon name="trash-2" className="h-4 w-4" /></button>}
      </div>

      {(node.type === "sector" || node.type === "bot") && (
        <div>
          <Label>Setor</Label>
          <div className="mt-1"><Select name="nodeSector" options={sectorOptions} state={node.sectorId ? String(node.sectorId) : ""} placeholder="Escolha o setor" onChange={(_, v) => set({ sectorId: Number(v) || null })} /></div>
          {node.type === "bot" && <p className="mt-1 text-[11px] text-muted-foreground">Usa o bot configurado no setor. Sem bot no setor, a conversa fica na fila.</p>}
        </div>
      )}

      {node.type === "condition" && (
        <>
          <div>
            <Label>Pergunta</Label>
            <div className="mt-1"><Select name="rule" options={RULES} state={node.rule ?? "horario"} onChange={(_, v) => set({ rule: v as FlowNode["rule"], hours: v === "horario" ? node.hours ?? { dias: [1, 2, 3, 4, 5], inicio: "08:00", fim: "18:00" } : undefined })} /></div>
          </div>
          {(node.rule ?? "horario") === "horario" && <HoursFields value={node.hours ?? { dias: [1, 2, 3, 4, 5], inicio: "08:00", fim: "18:00" }} onChange={(patch) => set({ hours: { ...(node.hours ?? { dias: [1, 2, 3, 4, 5], inicio: "08:00", fim: "18:00" }), ...patch } })} />}
          {node.rule === "cliente" && <p className="text-xs text-muted-foreground">Sim quando o telefone está ligado a um cliente cadastrado.</p>}
          {(node.rule === "os_aberta" || node.rule === "proposta_aberta") && <p className="text-xs text-muted-foreground">Sim quando o cliente da conversa tem {node.rule === "os_aberta" ? "uma OS a liberar, agendada ou em execução" : "uma proposta em rascunho, enviada ou visualizada"}.</p>}
        </>
      )}

      {node.type !== "condition" && (
        <div>
          <Label htmlFor="nodeText">{node.type === "menu" || node.type === "ai" ? "Pergunta do menu" : node.type === "question" ? "Pergunta" : node.type === "message" ? "Mensagem" : "Mensagem para o cliente (opcional)"}</Label>
          <Textarea id="nodeText" value={node.text ?? ""} maxLength={1000} onChange={(e) => set({ text: e.target.value })} className="mt-1 min-h-20" />
          <p className="mt-1 text-[11px] text-muted-foreground">Dá para usar {"{primeiro_nome}"}, {"{nome}"} e {"{empresa}"}.</p>
        </div>
      )}

      {node.type === "question" && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label className="text-xs">Resposta esperada</Label>
            <div className="mt-1"><Select name="validate" options={VALIDATIONS} state={node.validate ?? "texto"} onChange={(_, v) => set({ validate: v as FlowNode["validate"] })} /></div>
          </div>
          <div>
            <Label className="text-xs" htmlFor="field">Guardar como</Label>
            <Input id="field" name="field" value={node.field ?? ""} maxLength={30} className="mt-1" onValueChange={(_, v) => set({ field: String(v).replace(/[^a-z0-9_]/gi, "").toLowerCase() })} />
          </div>
          <p className="col-span-2 text-[11px] text-muted-foreground">A resposta aparece para a equipe numa nota na conversa. Resposta fora do esperado: o cliente tenta de novo.</p>
        </div>
      )}

      {(node.type === "menu" || node.type === "ai") && <OptionsEditor node={node} set={set} />}

      <ConfirmDialog open={removing} onOpenChange={setRemoving} title="Remover este passo?" description="Os caminhos que levavam até ele ficam sem próximo passo. O que vinha depois continua na lista de passos soltos."
        onConfirm={() => { onChange(removeNode(doc, node.id)); onRemoved(); }} />
    </section>
  );
}

function OptionsEditor({ node, set }: { node: FlowNode; set: (patch: Partial<FlowNode>) => void }) {
  const options = node.options ?? [];
  const update = (i: number, patch: Partial<FlowOption>) => set({ options: options.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
  const move = (i: number, delta: number) => { const list = [...options]; const [item] = list.splice(i, 1); list.splice(i + delta, 0, item); set({ options: list }); };
  const add = () => {
    let n = options.length + 1;
    while (options.some((o) => o.id === `o${n}`)) n++;
    set({ options: [...options, { id: `o${n}`, label: "", keywords: "", next: null }] });
  };
  return (
    <div className="flex flex-col gap-2">
      <Label>Opções</Label>
      {options.map((option, i) => (
        <div key={option.id} className="rounded-lg border p-2.5">
          <div className="flex items-center gap-1.5">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold tabular-nums">{i + 1}</span>
            <Input name={`opt${i}`} value={option.label} maxLength={60} placeholder="Ex.: Boletos e pagamentos" onValueChange={(_, v) => update(i, { label: String(v) })} />
            <div className="flex shrink-0">
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Subir opção" className="grid h-7 w-6 cursor-pointer place-items-center rounded text-muted-foreground hover:bg-muted disabled:opacity-30"><Icon name="chevron-up" className="h-3.5 w-3.5" /></button>
              <button type="button" disabled={i === options.length - 1} onClick={() => move(i, 1)} aria-label="Descer opção" className="grid h-7 w-6 cursor-pointer place-items-center rounded text-muted-foreground hover:bg-muted disabled:opacity-30"><Icon name="chevron-down" className="h-3.5 w-3.5" /></button>
              <button type="button" disabled={options.length < 2} onClick={() => set({ options: options.filter((_, j) => j !== i) })} aria-label="Tirar opção" className="grid h-7 w-6 cursor-pointer place-items-center rounded text-muted-foreground hover:bg-red-500/10 hover:text-red-600 disabled:opacity-30"><Icon name="x" className="h-3.5 w-3.5" /></button>
            </div>
          </div>
          <Input name={`kw${i}`} value={option.keywords ?? ""} maxLength={300} className="mt-1.5 h-8 text-xs" placeholder="Palavras que também levam aqui: boleto, nota, pagamento" onValueChange={(_, v) => update(i, { keywords: String(v) })} />
          {option.label.length > 24 && <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">No WhatsApp oficial a lista mostra só 24 letras: “{option.label.slice(0, 24)}”.</p>}
        </div>
      ))}
      {options.length < 9 && <Button type="button" variant="outline" size="sm" className="w-fit" onClick={add}><Icon name="plus" className="mr-1.5 h-3.5 w-3.5" />Opção</Button>}
      {node.type === "menu" && (
        <label className="mt-1 flex cursor-pointer items-start justify-between gap-3">
          <span>
            <span className="block text-sm font-medium">IA entende o que o cliente escrever</span>
            <span className="block text-xs text-muted-foreground">Se o cliente escrever em vez de escolher (“quero a 2ª via do boleto”), a IA escolhe a opção e pergunta se está certo.</span>
          </span>
          <Switch checked={node.ai === true} onCheckedChange={(ai) => set({ ai })} />
        </label>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- ajustes

function Settings({ doc, name, sectors, onName, onChange }: { doc: FlowDoc; name: string; sectors: SectorOption[]; onName: (v: string) => void; onChange: (doc: FlowDoc) => void }) {
  const s = doc.settings;
  const set = (patch: Partial<FlowDoc["settings"]>) => onChange({ ...doc, settings: { ...s, ...patch } });
  return (
    <section className="flex flex-col gap-4 rounded-card border bg-card p-4">
      <div>
        <Label htmlFor="flowName">Nome da trilha</Label>
        <Input id="flowName" name="flowName" value={name} maxLength={80} className="mt-1" onValueChange={(_, v) => onName(String(v))} />
      </div>
      <div>
        <Label>Quando a trilha não resolver</Label>
        <p className="text-[11px] text-muted-foreground">“0”, respostas que ela não entendeu ou cliente que parou de responder.</p>
        <div className="mt-1"><Select name="fallback" clearable placeholder="O setor do número" options={sectors.map((x) => ({ id: String(x.id), name: x.name }))} state={s.fallbackSectorId ? String(s.fallbackSectorId) : ""} onChange={(_, v) => set({ fallbackSectorId: Number(v) || null })} /></div>
      </div>
      <div>
        <Label htmlFor="humanLabel">Texto do “0”</Label>
        <Input id="humanLabel" name="humanLabel" value={s.humanLabel} maxLength={24} className="mt-1" onValueChange={(_, v) => set({ humanLabel: String(v) })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <SmallNum label="Tentativas" hint="Respostas não entendidas antes de chamar uma pessoa" value={s.maxAttempts} min={1} max={5} onChange={(v) => set({ maxAttempts: v })} />
        <SmallNum label="Espera" suffix="min" hint="Sem resposta, vai para a fila" value={s.timeoutMin} min={5} max={1440} onChange={(v) => set({ timeoutMin: v })} />
        <SmallNum label="Passa de novo" suffix="h" hint="Quem volta antes disso vai direto para o mesmo setor" value={s.reentryHours} min={0} max={720} onChange={(v) => set({ reentryHours: v })} />
        <SmallNum label="Continuar com" suffix="dias" hint="“Quer continuar com a Ana?” (0 desliga)" value={s.continueDays} min={0} max={90} onChange={(v) => set({ continueDays: v })} />
      </div>
    </section>
  );
}
function SmallNum({ label, hint, value, min, max, suffix, onChange }: { label: string; hint: string; value: number; min: number; max: number; suffix?: string; onChange: (v: number) => void }) {
  return (
    <div>
      <Label className="text-xs">{label}</Label>
      <NumField value={value} digits={0} suffix={suffix} ariaLabel={label} className="mt-1" onChange={(v) => onChange(Math.min(max, Math.max(min, Math.round(v))))} />
      <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{hint}</p>
    </div>
  );
}

// ---------------------------------------------------------------- simulador

interface SimLine { id: number; from: "cliente" | "trilha" | "sistema"; text: string; interactive?: FlowSimOut["interactive"]; note?: string }
const ASSUME = [
  { id: "horario", label: "No horário" }, { id: "cliente", label: "Cliente cadastrado" }, { id: "os_aberta", label: "OS em andamento" },
  { id: "proposta_aberta", label: "Proposta aberta" }, { id: "conhecido", label: "Já falou com alguém" },
] as const;
function finishLabel(finish: NonNullable<FlowSimOut["finish"]>) {
  const sector = finish.sectorName ?? "o setor do número";
  if (finish.kind === "end") return "Conversa encerrada";
  if (finish.kind === "bot") return `O bot de ${sector} assume`;
  if (finish.kind === "continue") return "Volta para a mesma pessoa";
  if (finish.kind === "recepcao") return `Vai para uma pessoa (${sector})`;
  return `Vai para a fila de ${sector}`;
}

function Simulator({ flowId, dirty, saveDraft }: { flowId: string; dirty: boolean; saveDraft: () => Promise<FlowDetail | null> }) {
  const [lines, setLines] = useState<SimLine[]>([]);
  const [state, setState] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const [text, setText] = useState("");
  const [assume, setAssume] = useState<Record<string, boolean>>({ horario: true });
  const [official, setOfficial] = useState(false);
  const seq = useRef(0);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "nearest" }); }, [lines]);
  const push = (line: Omit<SimLine, "id">) => setLines((list) => [...list, { ...line, id: ++seq.current }]);
  const reset = () => { setLines([]); setState(null); setDone(false); };

  const send = useMutation({
    mutationFn: async (message: string) => {
      if (dirty) await saveDraft();
      return chatApi.post<FlowSimOut>(`flows/${flowId}/simulate`, { state, text: message, assume, interactive: official });
    },
    onSuccess: (out) => {
      for (const t of out.texts) if (!out.interactive || t !== out.texts[out.texts.length - 1]) push({ from: "trilha", text: t });
      if (out.interactive) push({ from: "trilha", text: out.interactive.body, interactive: out.interactive });
      setState(out.state);
      if (out.finish) { push({ from: "sistema", text: finishLabel(out.finish), note: out.finish.note }); setDone(true); }
    },
    onError: (err) => push({ from: "sistema", text: errorMessage(err) }),
  });
  const say = (message: string) => {
    const clean = message.trim();
    if (!clean || send.isPending || done) return;
    push({ from: "cliente", text: clean });
    setText("");
    send.mutate(clean);
  };
  const assumed = useMemo(() => ASSUME.filter((a) => assume[a.id]).length, [assume]);

  return (
    <section className="flex flex-col rounded-card border bg-card">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <p className="text-xs text-muted-foreground">Teste como se fosse o cliente. Nada é enviado.</p>
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={reset} disabled={!lines.length}><Icon name="rotate-ccw" className="mr-1 h-3.5 w-3.5" />Recomeçar</Button>
      </div>
      <div className="flex flex-wrap gap-1 border-b px-3 py-2">
        {ASSUME.map((a) => {
          const on = !!assume[a.id];
          return (
            <button key={a.id} type="button" aria-pressed={on} onClick={() => setAssume((cur) => ({ ...cur, [a.id]: !on }))}
              className={cn("cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors", on ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted")}>{a.label}</button>
          );
        })}
        <button type="button" aria-pressed={official} onClick={() => setOfficial(!official)}
          className={cn("cursor-pointer rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors", official ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted")}>WhatsApp oficial</button>
        <span className="sr-only">{assumed} situações marcadas</span>
      </div>
      <div className="chat-wallpaper flex h-[22rem] flex-col gap-1.5 overflow-y-auto p-3">
        {!lines.length && <p className="m-auto max-w-56 text-center text-xs text-muted-foreground">Escreva a primeira mensagem do cliente (ex.: “oi”) para ver a trilha começar.</p>}
        {lines.map((line) => line.from === "sistema" ? (
          <div key={line.id} className="my-1 self-center rounded-lg bg-background/90 px-3 py-1.5 text-center shadow-xs">
            <p className="text-xs font-semibold">{line.text}</p>
            {line.note && <p className="mt-0.5 text-[11px] text-muted-foreground">{line.note}</p>}
          </div>
        ) : (
          <div key={line.id} className={cn("flex max-w-[85%] flex-col gap-1", line.from === "cliente" ? "self-end" : "self-start")}>
            <div className={cn("whitespace-pre-wrap rounded-2xl px-3 py-1.5 text-[13px] leading-snug shadow-xs", line.from === "cliente" ? "rounded-br-md bg-primary-soft" : "rounded-bl-md bg-background")}>{line.text.replace(/\*([^*]+)\*/g, "$1")}</div>
            {line.interactive && (
              <div className="flex flex-col gap-1">
                {line.interactive.rows.map((row) => (
                  <button key={row.id} type="button" disabled={done || send.isPending} onClick={() => say(row.title)}
                    className="cursor-pointer rounded-xl bg-background px-3 py-1.5 text-center text-[13px] font-medium text-sky-600 shadow-xs hover:bg-muted disabled:cursor-default disabled:opacity-60">{row.title}</button>
                ))}
              </div>
            )}
          </div>
        ))}
        {send.isPending && <span className="self-start rounded-2xl bg-background px-3 py-1.5 text-xs text-muted-foreground shadow-xs">digitando…</span>}
        <div ref={bottom} />
      </div>
      <form className="flex gap-2 border-t p-2" onSubmit={(e) => { e.preventDefault(); say(text); }}>
        {done ? (
          <Button type="button" className="flex-1" variant="outline" onClick={reset}>Testar de novo</Button>
        ) : (
          <>
            <Input name="simText" value={text} placeholder="Mensagem do cliente" maxLength={500} onValueChange={(_, v) => setText(String(v))} autoComplete="off" />
            <Button type="submit" size="icon" aria-label="Enviar" disabled={!text.trim() || send.isPending}><Icon name="send-horizontal" className="h-4 w-4" /></Button>
          </>
        )}
      </form>
      <p className="border-t px-3 py-2 text-[11px] text-muted-foreground">Texto livre usa a IA de verdade (custa centavos). Números e palavras-chave não usam IA.</p>
    </section>
  );
}
