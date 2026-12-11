import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import Icon from "@/components/general-components/Icon";
import KanbanView, { KanbanColumn, shortDate } from "@/components/general-components/KanbanView";
import Input from "@/components/general-components/Input";
import PageHeader from "@/components/general-components/PageHeader";
import ListCard from "@/components/general-components/ListCard";
import ListFooter from "@/components/general-components/ListFooter";
import DataTable, { EmptyState } from "@/components/general-components/DataTable";
import Select from "@/components/general-components/Select";
import { EntityFilter } from "@/components/general-components/EntitySelect";
import StatusChips from "@/components/general-components/StatusChips";
import { COMMERCIAL_ABILITY, commercialApi, errorMessage, money } from "../-shared/commercial";
import { dueLabel } from "../-shared/activities";
import { ProposalPanelSheet } from "../-shared/proposal-panel";
import { downloadProposalPdf } from "../-shared/pdf";
import DecisionDialog from "./-DecisionDialog";
import { WarningsConfirm, confirmWarnings } from "../-shared/status-confirm";
import ProposalSummary, { NEGOTIATION } from "./-ProposalSummary";
import ProposalRowActions, { ProposalRowAction, ProposalRowHandlers } from "./-ProposalRowActions";
import { proposalColumns } from "./-proposalColumns";
import {
  KIND_LABEL, PROPOSALS_KEY, Proposal, ProposalRow, ProposalStatus, STATUS_LABEL,
} from "../-shared/proposals";
import { useStageActions, useStages } from "../-shared/stages";

export const Route = createFileRoute("/_authenticated/comercial/_propostas/propostas")({
  component: ProposalsPage,
});

interface ListResponse { rows: ProposalRow[]; total: number; summary: Partial<Record<ProposalStatus, { count: number; total: number }>> }

const STATUS_OPTIONS: Array<{ id: ProposalStatus; name: string }> = [
  { id: "rascunho", name: "Rascunhos" }, { id: "enviada", name: "Enviadas" }, { id: "visualizada", name: "Visualizadas" },
  { id: "aceita", name: "Aceitas" }, { id: "recusada", name: "Recusadas" }, { id: "expirada", name: "Expiradas" }, { id: "cancelada", name: "Canceladas" },
];
/** Cor de cada situação no cabeçalho da coluna do kanban. */
const STATUS_COLOR: Record<string, string> = {
  rascunho: "#9ca3af", enviada: "#3b82f6", visualizada: "#6366f1", aceita: "#22c55e", recusada: "#ef4444", expirada: "#f59e0b", cancelada: "#6b7280",
};
/** Colunas do kanban (o KanbanView do sistema): uma para cada situação do filtro da lista, na mesma ordem. */
const COLUMNS: KanbanColumn[] = STATUS_OPTIONS.map(({ id, name }) => ({ id, name, value: id, color: STATUS_COLOR[id] }));
/** Filtro de situação da lista: uma situação ou "Em negociação" (enviadas + visualizadas). */
type StatusFilter = "" | ProposalStatus | "negociacao";
type View = "lista" | "kanban";
const VIEW_KEY = "worksafe.comercial.propostas.view";
/** Quadro por etapa do funil (CRM) ou por situação. */
type Board = "etapa" | "situacao";
const BOARD_KEY = "worksafe.comercial.propostas.board";
/** No funil não entram as canceladas (nem as substituídas, que a lista já esconde). */
const FUNNEL_STATUSES = ["rascunho", "enviada", "visualizada", "aceita", "recusada", "expirada"].join(",");
const NO_STAGE = "sem-etapa";
type FunnelRow = ProposalRow & { funnel: string };
const KANBAN_LIMIT = 100;
const LIMITS = [10, 20, 50, 100];

function ProposalsPage() {
  const { can } = useVerify();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<StatusFilter>("");
  const [kind, setKind] = useState("");
  // CNPJ do grupo (só aparece com mais de um)
  const [entityId, setEntityId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(20);
  // arquivadas (tiradas da lista) só aparecem quando pedidas
  const [archived, setArchived] = useState(false);
  // a visão escolhida (lista ou kanban) fica guardada neste navegador
  const [view, setView] = useState<View>(() => { try { return localStorage.getItem(VIEW_KEY) === "kanban" ? "kanban" : "lista"; } catch { return "lista"; } });
  const changeView = (next: View) => { setView(next); setPage(0); try { localStorage.setItem(VIEW_KEY, next); } catch { /* sem armazenamento: vale só nesta visita */ } };
  const kanban = view === "kanban";
  const { data: stageList } = useStages();
  const stages = stageList?.rows ?? [];
  const { move: moveStage } = useStageActions();
  const [boardChoice, setBoardChoice] = useState<Board | null>(() => { try { const saved = localStorage.getItem(BOARD_KEY); return saved === "etapa" || saved === "situacao" ? saved : null; } catch { return null; } });
  // sem escolha guardada: por etapa quando o funil tem etapas
  const board: Board = boardChoice ?? (stages.length ? "etapa" : "situacao");
  const changeBoard = (next: Board) => { setBoardChoice(next); try { localStorage.setItem(BOARD_KEY, next); } catch { /* vale só nesta visita */ } };
  const byStage = kanban && board === "etapa";

  // no kanban as colunas já são as situações: vêm todas de uma vez, sem paginação
  const params = kanban
    ? { page: 0, limit: KANBAN_LIMIT, ...(byStage ? { status: FUNNEL_STATUSES } : {}), ...(kind ? { kind } : {}), ...(entityId ? { entityId } : {}), ...(search.trim() ? { search: search.trim() } : {}), ...(archived ? { inactive: "true" } : {}) }
    : { page, limit, ...(status ? { status: status === "negociacao" ? NEGOTIATION.join(",") : status } : {}), ...(kind ? { kind } : {}), ...(entityId ? { entityId } : {}), ...(search.trim() ? { search: search.trim() } : {}), ...(archived ? { inactive: "true" } : {}) };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: [PROPOSALS_KEY, params],
    queryFn: () => commercialApi.get<ListResponse>("proposals", params),
    placeholderData: (previous) => previous,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [PROPOSALS_KEY] });
  const open = (id: number) => navigate({ to: "/comercial/propostas/$proposalId", params: { proposalId: String(id) } });

  const { mutate: act } = useMutation({
    mutationFn: ({ row, action }: { row: ProposalRow; action: ProposalRowAction }) => {
      if (action === "duplicate" || action === "revise") return commercialApi.post<Proposal>(`proposals/${row.id}/${action}`);
      if (action === "inactive" || action === "active") return commercialApi.patch<Proposal>(`proposals/${action}/${row.id}`);
      return commercialApi.patch<Proposal>(`proposals/status/${row.id}`, { status: action });
    },
    onSuccess: (result, { action }) => {
      refresh();
      if (action === "duplicate" || action === "revise") {
        toast({ title: action === "revise" ? `Revisão ${result.number} criada` : `Proposta ${result.number} criada`, variant: "success" });
        open(result.id);
      } else {
        toast({ title: action === "inactive" ? "Proposta arquivada" : action === "active" ? "Proposta de volta à lista" : "Proposta cancelada", variant: "success" });
      }
    },
    onError: (err) => toast({ title: "Não foi possível concluir", description: errorMessage(err), variant: "destructive" }),
  });

  const pdf = (row: ProposalRow) => {
    toast({ title: `Gerando o PDF de ${row.number}...` });
    downloadProposalPdf(row.id, row.customer.name).catch((err) => toast({ title: "Não foi possível gerar o PDF", description: errorMessage(err), variant: "destructive" }));
  };

  // enviar, aceite e recusa direto da lista e do kanban
  const [decision, setDecision] = useState<{ row: ProposalRow; kind: "aceita" | "recusada" } | null>(null);
  // painel lateral de acompanhamento (contatos e retornos) sem sair da lista
  const [following, setFollowing] = useState<ProposalRow | null>(null);
  const copyLink = async (source: Proposal) => {
    const url = source.publicUrl ?? (source.publicKey ? `${window.location.origin}/proposta/${source.publicKey}` : "");
    if (!url) return false;
    try { await navigator.clipboard.writeText(url); return true; } catch { return false; }
  };
  const { mutate: copyRowLink } = useMutation({
    mutationFn: (row: ProposalRow) => commercialApi.get<Proposal>(`proposals/${row.id}`),
    onSuccess: async (proposal) => {
      if (await copyLink(proposal)) toast({ title: "Link copiado", description: "Cole no e-mail ou no WhatsApp para o cliente.", variant: "success" });
      else toast({ title: "Não foi possível copiar", description: "Abra a proposta e copie o link no passo Enviar.", variant: "destructive" });
    },
    onError: (err) => toast({ title: "Não foi possível copiar o link", description: errorMessage(err), variant: "destructive" }),
  });
  // a situação não trava: o que a API pede para conferir aparece numa janela, e confirmando vai com force
  type StatusChange = { row: ProposalRow; status: "enviada" | "aceita" | "recusada"; note?: string; notify?: boolean; customerOrderNumber?: string; customerOrderDate?: string; force?: boolean };
  const [forceAsk, setForceAsk] = useState<{ change: StatusChange; warnings: string[] } | null>(null);
  const { mutate: changeStatus, isPending: changing } = useMutation({
    mutationFn: ({ row, ...body }: StatusChange) =>
      commercialApi.patch<Proposal>(`proposals/status/${row.id}`, body),
    onSuccess: async (result, body) => {
      refresh(); setDecision(null); setForceAsk(null);
      if (result.status !== "enviada") { toast({ title: `Proposta ${result.number} ${result.status === "aceita" ? "aceita" : "recusada"}`, variant: "success" }); return; }
      const copied = await copyLink(result);
      if (result.emailError) toast({ title: "Proposta enviada, mas o e-mail falhou", description: `${result.emailError} ${copied ? "O link foi copiado: mande por outro canal." : "Abra a proposta para copiar o link."}`, variant: "destructive" });
      else if (body.notify) toast({ title: "Proposta enviada", description: `O link foi enviado para ${result.draft.contactEmail}${copied ? " e também copiado" : ""}.`, variant: "success" });
      else toast({ title: "Link criado", description: copied ? "O link foi copiado: cole no e-mail ou no WhatsApp para o cliente." : "Abra a proposta para copiar o link.", variant: "success" });
    },
    onError: (err, change) => {
      const warnings = confirmWarnings(err);
      if (warnings && !change.force) { setDecision(null); setForceAsk({ change, warnings }); return; }
      toast({ title: "Não foi possível concluir", description: errorMessage(err), variant: "destructive" });
    },
  });

  if (!can(`view_${COMMERCIAL_ABILITY}`)) return null;
  const canCreate = can(`create_${COMMERCIAL_ABILITY}`);
  /** Ações do menu ⋯ de uma proposta: as mesmas na linha da lista e no cartão do kanban. */
  const handlers: ProposalRowHandlers = {
    open, pdf,
    openPanel: setFollowing,
    copyLink: (row) => copyRowLink(row),
    send: (row, notify) => changeStatus({ row, status: "enviada", ...(notify ? { notify: true } : {}) }),
    decide: (row, kind) => setDecision({ row, kind }),
    act: (row, action) => act({ row, action }),
  };
  // quadro por etapa: uma coluna por etapa (e "Sem etapa" quando há proposta fora do funil)
  const canMove = can(`update_${COMMERCIAL_ABILITY}`);
  const stageRows: FunnelRow[] = (data?.rows ?? []).map((row) => ({ ...row, funnel: row.stageId && stages.some((stage) => stage.id === row.stageId) ? String(row.stageId) : NO_STAGE }));
  const stageColumns: KanbanColumn[] = [
    ...(stageRows.some((row) => row.funnel === NO_STAGE) ? [{ id: NO_STAGE, name: "Sem etapa", value: NO_STAGE, color: "#cbd5e1" }] : []),
    ...stages.map((stage) => ({ id: String(stage.id), name: stage.requiresApproval ? `${stage.name} ✓` : stage.name, value: String(stage.id), color: stage.color })),
  ];
  const summary = data?.summary ?? {};
  const allCount = Object.entries(summary).reduce((sum, [key, value]) => sum + (key === "substituida" ? 0 : value?.count ?? 0), 0);
  const negotiationCount = NEGOTIATION.reduce((acc, id) => acc + (summary[id]?.count ?? 0), 0);
  const labels: Record<string, string> = Object.fromEntries(STATUS_OPTIONS.map(({ id, name }) => [id, name]));
  // chips da lista: as mesmas situações dos blocos do topo, com a contagem (o resumo não depende da situação escolhida)
  const chips = [
    { value: "todas", label: "Todas", color: "hsl(var(--primary))", count: allCount },
    { value: "negociacao", label: "Em negociação", color: "hsl(var(--primary))", count: negotiationCount },
    ...STATUS_OPTIONS.map(({ id, name }) => ({ value: id, label: name, color: STATUS_COLOR[id], count: summary[id]?.count ?? 0 })),
  ];
  // clicar no cartão já marcado volta para todas as situações
  const pickStatus = (next: string) => { setStatus(next === status ? "" : (next as StatusFilter)); setPage(0); };
  const hasFilters = !!(search.trim() || kind || entityId || archived);

  return (
    <>
      <PageHeader title="Propostas" description="Propostas comerciais de serviços e de treinamentos para empresas." className="mb-0"
        actions={<>
          <div role="group" aria-label="Visualização" className="flex gap-1 p-1 bg-muted rounded-lg w-fit">
            <Button variant={view === "lista" ? "default" : "ghost"} size="sm" onClick={() => changeView("lista")} aria-pressed={view === "lista"} className="h-7 gap-2">
              <Icon name="list" className="w-4 h-4" /> Lista
            </Button>
            <Button variant={view === "kanban" ? "default" : "ghost"} size="sm" onClick={() => changeView("kanban")} aria-pressed={view === "kanban"} className="h-7 gap-2">
              <Icon name="columns" className="w-4 h-4" /> Kanban
            </Button>
          </div>
          {canCreate && <Button onClick={() => navigate({ to: "/comercial/propostas/nova" })}><Icon name="plus" className="w-4 h-4 mr-1" /> Nova proposta</Button>}
        </>} />

      <section aria-label="Resumo das propostas" className="mt-5">
        <ProposalSummary summary={summary} labels={labels} colors={STATUS_COLOR}
          active={kanban ? undefined : status} onPick={kanban ? undefined : pickStatus} />
      </section>

      <div role="search" aria-label="Filtros" className="flex flex-col lg:flex-row lg:items-center gap-3 my-4 p-3 rounded-card border bg-card bg-muted/30">
        <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground shrink-0">
          <Icon name="sliders-horizontal" className="w-4 h-4" /> Filtros
        </div>
        <div className="w-full lg:flex-1 lg:max-w-md">
          <Input name="search" value={search} onValueChange={(_, value) => { setSearch(String(value)); setPage(0); }}
            placeholder="Buscar por número, título ou cliente..." icon="search" />
        </div>
        <div className="w-full lg:w-56">
          <Select name="kind" state={kind} clearable placeholder="Todos os tipos" modal={false}
            options={Object.entries(KIND_LABEL).map(([id, name]) => ({ id, name }))}
            onChange={(_, value) => { setKind(String(value ?? "")); setPage(0); }} />
        </div>
        <EntityFilter className="w-full lg:w-56" value={entityId} onChange={(id) => { setEntityId(id); setPage(0); }} />
        <div className="flex items-center gap-2 shrink-0">
          <Checkbox id="showArchived" checked={archived} onCheckedChange={(checked) => { setArchived(checked === true); setPage(0); }} />
          <Label htmlFor="showArchived" className="cursor-pointer text-sm font-normal">Mostrar arquivadas</Label>
        </div>
        {hasFilters && (
          <Button variant="ghost" size="sm" className="h-8 gap-1 w-fit lg:ml-auto" onClick={() => { setSearch(""); setKind(""); setEntityId(null); setArchived(false); setPage(0); }}>
            <Icon name="eraser" className="w-4 h-4" /> Limpar filtros
          </Button>
        )}
      </div>

      {kanban && !error && (
        <div className="p-2">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Colunas do quadro" className="flex gap-1 p-1 bg-muted rounded-lg w-fit">
              <Button variant={board === "etapa" ? "default" : "ghost"} size="sm" className="h-7" aria-pressed={board === "etapa"} onClick={() => changeBoard("etapa")}>Por etapa do funil</Button>
              <Button variant={board === "situacao" ? "default" : "ghost"} size="sm" className="h-7" aria-pressed={board === "situacao"} onClick={() => changeBoard("situacao")}>Por situação</Button>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground flex-1 min-w-60">
              <Icon name="columns-3" className="w-3.5 h-3.5 shrink-0" />
              {byStage
                ? "Arraste a proposta entre as etapas. A situação (enviada, aceita...) muda sozinha e aparece no cartão; canceladas ficam fora do funil."
                : "Cada situação é uma coluna do quadro. Para esconder alguma, use o botão “Colunas”."}
            </p>
            {stageList?.canManage && (
              <Button variant="outline" size="sm" className="h-8" onClick={() => navigate({ to: "/comercial/etapas" })}><Icon name="settings-2" className="w-4 h-4 mr-1" /> Etapas do funil</Button>
            )}
          </div>
          {byStage && !stages.length && (
            <p className="mb-2 rounded-md border border-dashed p-3 text-sm text-muted-foreground">
              O funil ainda não tem etapas.{stageList?.canManage ? " Crie as etapas em “Etapas do funil”." : " Peça a quem administra o Comercial para criar as etapas."}
            </p>
          )}
          {byStage && stages.length > 0 && (
            <KanbanView key="etapas" drag={canMove ? "move" : "off"} data={stageRows} columns={stageColumns} statusField="funnel" isLoading={isLoading} storageKey="worksafe.comercial.propostas.funil.hidden"
              emptyMessage={search || kind || entityId ? "Nenhuma proposta com esses filtros." : "Nenhuma proposta ainda. Crie a primeira em \"Nova proposta\"."}
              onStatusChange={(value, id) => moveStage.mutate({ id: Number(id), stageId: value === NO_STAGE ? null : Number(value) })}
              onOpen={(row: FunnelRow) => setFollowing(row)} selectedId={following?.id ?? null}
              card={(row: FunnelRow) => {
                const next = row.followUp?.next;
                const flag = row.stageApproval === "pendente" ? { text: "Aguardando aprovação", tone: "warning" as const }
                  : row.inactiveAt ? { text: "Arquivada", tone: "neutral" as const }
                  : next?.overdue ? { text: `Atrasado: ${dueLabel(next.dueDate, next.dueTime)}`, tone: "danger" as const }
                  : next ? { text: `Retorno ${dueLabel(next.dueDate, next.dueTime)}`, tone: next.today ? "warning" as const : "neutral" as const }
                  : null;
                return {
                  number: row.number,
                  title: row.customer.name,
                  status: { text: [STATUS_LABEL[row.status], flag?.text, row.title].filter(Boolean).join(" · "), tone: flag?.tone ?? "neutral" },
                  footer: <>{money(row.total)}{row.validUntil && <span className="font-normal text-muted-foreground"> · até {shortDate(row.validUntil)}</span>}</>,
                  stripe: row.stageApproval === "pendente" ? "warning" : next?.overdue && !row.inactiveAt ? "danger" : undefined,
                  dimmed: !!row.inactiveAt,
                  menu: <ProposalRowActions row={row} handlers={handlers} onCard />,
                };
              }} />
          )}
          {!byStage && <KanbanView key="situacoes" drag="confirm" data={data?.rows ?? []} columns={COLUMNS} statusField="status" isLoading={isLoading} storageKey="worksafe.comercial.propostas.kanban.hidden"
            emptyMessage={search || kind || entityId ? "Nenhuma proposta com esses filtros." : "Nenhuma proposta ainda. Crie a primeira em \"Nova proposta\"."}
            onStatusChange={() => {
              // a situação de uma proposta muda dentro dela (enviar congela o documento, aceitar gera contrato); o cartão volta
              toast({ title: "A situação muda dentro da proposta", description: "Abra a proposta para enviar, registrar o aceite, a recusa ou cancelar." });
            }}
            // clicar abre o painel da proposta (contatos, retornos e o botão "Abrir proposta")
            onOpen={(row: ProposalRow) => setFollowing(row)} selectedId={following?.id ?? null}
            card={(row: ProposalRow) => {
              const next = row.followUp?.next;
              const flag = row.inactiveAt ? { text: "Arquivada", tone: "neutral" as const }
                : next?.overdue ? { text: `Atrasado: ${dueLabel(next.dueDate, next.dueTime)}`, tone: "danger" as const }
                : next ? { text: `Retorno ${dueLabel(next.dueDate, next.dueTime)}`, tone: next.today ? "warning" as const : "neutral" as const }
                : row.expired ? { text: "Vencida", tone: "warning" as const }
                : null;
              return {
                number: row.number,
                title: row.customer.name,
                status: { text: [flag?.text, row.title].filter(Boolean).join(" · "), tone: flag?.tone ?? "neutral" },
                footer: <>{money(row.total)}{row.validUntil && <span className="font-normal text-muted-foreground"> · até {shortDate(row.validUntil)}</span>}</>,
                stripe: next?.overdue && !row.inactiveAt ? "danger" : undefined,
                dimmed: !!row.inactiveAt,
                menu: <ProposalRowActions row={row} handlers={handlers} onCard />,
              };
            }} />}
        </div>
      )}
      {kanban && error && <p className="p-4 text-destructive font-medium">Erro: {errorMessage(error)}</p>}
      {kanban && data && data.total > KANBAN_LIMIT && (
        <p className="mt-3 text-xs text-muted-foreground">O kanban mostra as {KANBAN_LIMIT} propostas mais recentes de {data.total}. Use a busca, o tipo ou a visão em lista para chegar às demais.</p>
      )}

      {!kanban && (
        <ListCard>
          <StatusChips ariaLabel="Situação" options={chips} value={status || "todas"}
            onChange={(next) => { setStatus(next === "todas" ? "" : (next as StatusFilter)); setPage(0); }} />
          <DataTable rows={data?.rows} columns={proposalColumns} getRowId={(row) => row.id} ariaLabel="Propostas" minWidth={860}
            loading={isLoading || isFetching} error={error ? errorMessage(error) : null} onRetry={() => refetch()}
            onRowClick={(row) => open(row.id)}
            rowClassName={(row) => (row.inactiveAt ? "opacity-60" : undefined)}
            actions={(row) => <ProposalRowActions row={row} handlers={handlers} />}
            empty={search || status || kind || entityId
              ? <EmptyState icon="search-x" title="Nenhuma proposta com esses filtros." />
              : <EmptyState title="Nenhuma proposta ainda." description={'Crie a primeira em "Nova proposta".'}
                  action={canCreate && <Button size="sm" onClick={() => navigate({ to: "/comercial/propostas/nova" })}><Icon name="plus" className="w-4 h-4" /> Nova proposta</Button>} />} />
          <ListFooter total={data?.total ?? 0} page={page} limit={limit} limits={LIMITS}
            onPageChange={setPage} onLimitChange={(next) => { setLimit(next); setPage(0); }} />
        </ListCard>
      )}
      {(kanban || status === "") && (summary.substituida?.count ?? 0) > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          {summary.substituida!.count} versão(ões) antiga(s) substituída(s) por revisão não aparecem aqui; abra a proposta para ver o histórico de versões.
        </p>
      )}

      <ProposalPanelSheet proposalId={following?.id ?? null} createdBy={following?.createdBy} onClose={() => setFollowing(null)} />

      {decision && (
        <DecisionDialog decision={decision.kind} number={decision.row.number} pending={changing} onClose={() => setDecision(null)}
          onConfirm={(note, extra) => changeStatus({ row: decision.row, status: decision.kind, note, ...extra })} />
      )}
      {forceAsk && (
        <WarningsConfirm title={`${forceAsk.change.status === "enviada" ? "Enviar" : forceAsk.change.status === "aceita" ? "Registrar o aceite de" : "Registrar a recusa de"} ${forceAsk.change.row.number}?`}
          warnings={forceAsk.warnings} pending={changing} onClose={() => setForceAsk(null)}
          onConfirm={() => changeStatus({ ...forceAsk.change, force: true })} />
      )}
    </>
  );
}

/** Dados mínimos para a proposta nascer como rascunho numerado; o resto é no editor. */
