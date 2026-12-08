import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Icon from "@/components/general-components/Icon";
import KanbanView, { KanbanColumn, shortDate } from "@/components/general-components/KanbanView";
import PageHeader from "@/components/general-components/PageHeader";
import ListCard from "@/components/general-components/ListCard";
import ListToolbar from "@/components/general-components/ListToolbar";
import ListFooter from "@/components/general-components/ListFooter";
import StatusChips, { StatusChipOption } from "@/components/general-components/StatusChips";
import DataTable, { DataColumn, EmptyState, RowActionsTrigger } from "@/components/general-components/DataTable";
import ViewToggle, { useStoredView } from "@/components/general-components/ViewToggle";
import { errorMessage, money } from "../../comercial/-shared/commercial";
import {
  GROUP_LABEL, PURCHASES_ABILITY, PURCHASES_KEY, PURCHASE_MOVES, PURCHASE_STAGES, PURCHASE_STATUS_LABEL, PurchaseList, PurchaseMoveDialog, PurchaseRow, PurchaseStepper,
  PurchaseStatus, allowedMoves, isForward, moveLabel, needsApproval, nextStage, purchaseWhen, purchasesApi, targetOf,
} from "../-shared/purchases";
import { ItemThumb } from "../-shared/stock-photos";

const STATUSES: PurchaseStatus[] = ["solicitado", "aprovado", "comprado", "recebido", "recusado", "cancelado"];
import PurchasePanel from "./-components/PurchasePanel";

export const Route = createFileRoute("/_authenticated/suprimentos/_pedidos/pedidos-de-compra")({
  component: PurchasesPage,
  // ?status=comprado abre a lista já filtrada (ex.: cartão "Recebimentos pendentes" do estoque)
  validateSearch: (search: Record<string, unknown>): { status?: PurchaseStatus } =>
    (STATUSES.includes(search.status as PurchaseStatus) ? { status: search.status as PurchaseStatus } : {}),
});

const COLUMNS: KanbanColumn[] = PURCHASE_STAGES.map(({ id, name, color }) => ({ id, name, value: id, color }));
const KANBAN_LIMIT = 200;
const LIMITS = [10, 20, 50, 100];
const OFF: PurchaseStatus[] = ["recusado", "cancelado"];

/** Pedidos de compra: o quadro de Suprimentos (solicitar, aprovar, comprar, receber). */
function PurchasesPage() {
  const { can } = useVerify();
  const navigate = useNavigate();
  const [view, changeView] = useStoredView("worksafe.suprimentos.pc.view");
  const initial = Route.useSearch();
  const [status, setStatus] = useState<string>(initial.status ?? "");
  // filtro de etapa só existe na lista: chegando filtrado, abre em lista
  useEffect(() => { if (initial.status) changeView("lista"); }, [initial.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(20);
  const [moving, setMoving] = useState<{ purchase: PurchaseRow; target: PurchaseStatus } | null>(null);
  // painel lateral: clicar no cartão do kanban abre a ficha rápida do pedido ao lado do quadro
  const [panel, setPanel] = useState<PurchaseRow | null>(null);
  const kanban = view === "kanban";

  const params = kanban
    ? { page: 0, limit: KANBAN_LIMIT, ...(search.trim() ? { search: search.trim() } : {}) }
    : { page, limit, ...(status ? { status } : {}), ...(search.trim() ? { search: search.trim() } : {}) };
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: [PURCHASES_KEY, params],
    queryFn: () => purchasesApi.get<PurchaseList>("", params),
    placeholderData: (previous) => previous,
  });
  const open = (id: number | "novo") => navigate({ to: "/suprimentos/pedidos-de-compra/$purchaseId", params: { purchaseId: String(id) } });

  if (!can(`view_${PURCHASES_ABILITY}`)) return null;
  const canUpdate = can(`update_${PURCHASES_ABILITY}`);
  const canApprove = can(`approve_${PURCHASES_ABILITY}`);
  const summary = data?.summary ?? {};
  const activeCount = PURCHASE_STAGES.reduce((sum, stage) => sum + (summary[stage.id]?.count ?? 0), 0);
  const offCount = OFF.reduce((sum, id) => sum + (summary[id]?.count ?? 0), 0);

  /** Arrastar um cartão (ele volta ao lugar): só vira passagem se ela existir e a pessoa puder; a etapa só muda quando o formulário é confirmado. */
  const drop = (target: string | number, _id: string | number, purchase: PurchaseRow) => {
    const to = String(target) as PurchaseStatus;
    if (to === purchase.status) return;
    if (!canUpdate) return toast({ title: "Sem permissão para mudar a etapa", variant: "destructive" });
    if (!PURCHASE_MOVES[purchase.status].includes(to)) {
      const next = nextStage(purchase.status, true);
      return toast({
        title: `De "${PURCHASE_STATUS_LABEL[purchase.status]}" não dá para ir direto para "${PURCHASE_STATUS_LABEL[to]}"`,
        description: next ? `O próximo passo é "${PURCHASE_STATUS_LABEL[next]}".` : undefined, variant: "destructive",
      });
    }
    if (needsApproval(purchase.status, to) && !canApprove) return toast({ title: "Só quem tem a permissão de aprovação aprova pedidos de compra", variant: "destructive" });
    setMoving({ purchase, target: to });
  };

  const rowMenu = (row: PurchaseRow, onCard = false) => {
    const moves = canUpdate ? allowedMoves(row.status, canApprove) : [];
    return (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          {onCard
            ? <Button className="h-6 w-6 p-0 shrink-0" variant="ghost" size="sm" aria-label={`Ações de ${row.number}`}><Icon name="ellipsis-vertical" className="w-3 h-3" /></Button>
            : <RowActionsTrigger label={`Ações de ${row.number}`} />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem className="gap-2" onSelect={() => open(row.id)}><Icon name="eye" className="w-3 h-3" /> Abrir</DropdownMenuItem>
          {moves.length > 0 && <DropdownMenuSeparator />}
          {moves.map((target) => (
            <DropdownMenuItem key={target} className="gap-2" onSelect={() => setMoving({ purchase: row, target })}>
              <Icon name={OFF.includes(target) ? "ban" : isForward(row.status, target) || OFF.includes(row.status) ? "arrow-right" : "undo-2"} className="w-3 h-3" /> {moveLabel(row.status, target)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };
  const empty = search || status ? "Nenhum pedido de compra com esses filtros." : "Nenhum pedido de compra ainda.";

  const filtered = !!(search || status);
  const statusOptions: StatusChipOption[] = [
    { value: "todas", label: "Todas as etapas", count: activeCount },
    ...PURCHASE_STAGES.map(({ id, name, color }) => ({ value: id, label: name, color, count: summary[id]?.count ?? 0 })),
    { value: "recusado", label: "Recusados", color: "#ef4444", count: summary.recusado?.count ?? 0 },
    { value: "cancelado", label: "Cancelados", color: "#6b7280", count: summary.cancelado?.count ?? 0 },
  ];
  const columns: DataColumn<PurchaseRow>[] = [
    {
      id: "number", header: "Número", className: "w-32", cell: (row) => (
        <div>
          <p className="font-semibold tabular-nums">{row.number}</p>
          <p className="text-xs text-muted-foreground">{GROUP_LABEL[row.group] ?? row.group}</p>
        </div>
      ),
    },
    {
      id: "title", header: "Pedido", cell: (row) => (
        <div className="flex items-center gap-3 min-w-0 max-w-lg">
          <PurchaseThumbs row={row} />
          <div className="min-w-0">
            <p className="font-medium truncate">{row.title}</p>
            <p className="text-xs text-muted-foreground truncate">{[row.supplier?.name ?? "Sem fornecedor", targetOf(row), row.requestedBy && `pedido por ${row.requestedBy}`].filter(Boolean).join(" · ")}</p>
          </div>
        </div>
      ),
    },
    {
      id: "status", header: "Etapa", className: "w-44", cell: (row) => (
        <div className="grid gap-1">
          <PurchaseStepper status={row.status} partial={row.partial} compact />
          {row.status !== "recusado" && row.status !== "cancelado" && <span className="text-xs"><span className="font-medium">{PURCHASE_STATUS_LABEL[row.status]}</span>{row.partial && <span className="text-amber-700 dark:text-amber-400"> · em parte</span>}{row.late && <span className="text-red-600 dark:text-red-400 font-medium"> · atrasado</span>}</span>}
        </div>
      ),
    },
    { id: "when", header: "Prazo", className: "text-muted-foreground text-xs whitespace-nowrap", cell: (row) => purchaseWhen(row) },
    { id: "total", header: "Valor", align: "right", className: "w-32 tabular-nums font-medium", cell: (row) => money(row.total) },
  ];

  return (
    <>
      <PageHeader title="Pedidos de compra" description="Compras, locações e contratação de terceiros: solicitar, aprovar, comprar e receber." />

      <ListCard>
        {!kanban && <StatusChips options={statusOptions} value={status || "todas"} onChange={(value) => { setStatus(value === "todas" ? "" : value); setPage(0); }} ariaLabel="Etapa" />}

        <ListToolbar search={{ value: search, onChange: (text) => { setSearch(text); setPage(0); }, placeholder: "Buscar por número, título ou fornecedor..." }}>
          {(summary.solicitado?.count ?? 0) > 0 && (
            <p className="hidden md:block text-sm text-muted-foreground">Esperando aprovação: <span className="font-semibold text-foreground tabular-nums">{money(summary.solicitado?.total)}</span></p>
          )}
          <ViewToggle view={view} onChange={(next) => { changeView(next); setPage(0); }} />
          {can(`create_${PURCHASES_ABILITY}`) && <Button onClick={() => open("novo")}><Icon name="plus" className="w-4 h-4" /> <span className="hidden sm:inline">Novo pedido</span></Button>}
        </ListToolbar>

        {kanban && error && <p className="p-4 text-destructive font-medium">Erro: {errorMessage(error)}</p>}
        {kanban && !error && (
          <div className="p-2">
            <KanbanView drag="confirm" data={data?.rows ?? []} columns={COLUMNS} statusField="status" isLoading={isLoading} storageKey="worksafe.suprimentos.pc.kanban.hidden"
              emptyMessage={empty} onStatusChange={drop} onOpen={(row: PurchaseRow) => setPanel(row)} selectedId={panel?.id ?? null}
              card={(row: PurchaseRow) => ({
                number: row.number,
                title: row.title,
                // prazo curto (sem o ano) antes do fornecedor, que encurta se não couber
                status: {
                  text: [row.late ? "Atrasado" : "", row.status === "comprado" && row.deliveryDate ? `entrega ${shortDate(row.deliveryDate)}` : row.neededBy ? `até ${shortDate(row.neededBy)}` : "", row.supplier?.name ?? "Sem fornecedor"].filter(Boolean).join(" · "),
                  tone: row.late ? "danger" : "neutral",
                },
                footer: money(row.total),
                stripe: row.late ? "danger" : undefined,
                menu: rowMenu(row, true),
              })} />
          </div>
        )}
        {kanban && data && data.total > KANBAN_LIMIT && (
          <p className="text-xs text-muted-foreground">O kanban mostra {KANBAN_LIMIT} de {data.total} pedidos. Use a busca ou a visão em lista para chegar aos demais.</p>
        )}

        {!kanban && (
          <>
            <DataTable rows={data?.rows} columns={columns} getRowId={(row) => row.id} ariaLabel="Pedidos de compra"
              loading={isLoading || isFetching} error={error ? errorMessage(error) : null} onRetry={() => refetch()}
              onRowClick={(row) => open(row.id)} actions={(row) => rowMenu(row)}
              empty={filtered
                ? <EmptyState icon="search-x" title={empty} action={<Button variant="outline" size="sm" onClick={() => { setSearch(""); setStatus(""); setPage(0); }}>Limpar filtros</Button>} />
                : <EmptyState title={empty} action={can(`create_${PURCHASES_ABILITY}`) && <Button size="sm" onClick={() => open("novo")}><Icon name="plus" className="w-4 h-4" /> Novo pedido</Button>} />} />
            <ListFooter total={data?.total ?? 0} page={page} limit={limit} limits={LIMITS} onPageChange={setPage} onLimitChange={(value) => { setLimit(value); setPage(0); }} />
          </>
        )}
        {offCount > 0 && (kanban || !status) && (
          <p className="text-xs text-muted-foreground">{offCount} pedido(s) recusado(s) ou cancelado(s) não aparecem aqui; na visão em lista, filtre por "Recusados" ou "Cancelados".</p>
        )}
      </ListCard>

      <PurchasePanel row={panel} onClose={() => setPanel(null)} canUpdate={canUpdate} canApprove={canApprove} onMove={(row, target) => setMoving({ purchase: row, target })} />
      {/* o painel fica aberto: depois da passagem ele mostra a etapa nova e o registro com o motivo */}
      {moving && <PurchaseMoveDialog purchase={moving.purchase} target={moving.target} onClose={() => setMoving(null)}
        onDone={(result) => setPanel((current) => (current && current.id === result.id ? { ...current, status: result.status, late: result.late } : current))} />}
    </>
  );
}

/** Até 3 capas dos itens do estoque no pedido, sobrepostas; "+N" quando há mais linhas. */
function PurchaseThumbs({ row }: { row: PurchaseRow }) {
  const thumbs = row.thumbs ?? [];
  const more = (row.itemCount ?? 0) - thumbs.length;
  if (!thumbs.length) return <ItemThumb size={40} />;
  return (
    <div className="flex shrink-0 items-center -space-x-3">
      {thumbs.map((url, i) => <ItemThumb key={`${url}-${i}`} url={url} size={40} className="ring-2 ring-card" />)}
      {more > 0 && <span className="z-10 flex h-10 w-10 items-center justify-center rounded-lg border bg-muted text-xs font-semibold ring-2 ring-card">+{more}</span>}
    </div>
  );
}
