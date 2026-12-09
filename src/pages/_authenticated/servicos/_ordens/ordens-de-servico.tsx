import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import KanbanView, { KanbanColumn, shortDate } from "@/components/general-components/KanbanView";
import PageHeader from "@/components/general-components/PageHeader";
import ListCard from "@/components/general-components/ListCard";
import ListToolbar from "@/components/general-components/ListToolbar";
import ListFooter from "@/components/general-components/ListFooter";
import StatusChips from "@/components/general-components/StatusChips";
import DataTable, { EmptyState } from "@/components/general-components/DataTable";
import { EntityFilter } from "@/components/general-components/EntitySelect";
import ViewToggle, { useStoredView } from "@/components/general-components/ViewToggle";
import { errorMessage } from "../../comercial/-shared/commercial";
import {
  CLOSE_ORDERS_PERMISSION, MoveDialog, ORDERS_ABILITY, ORDERS_KEY, ORDER_MOVES, ORDER_STAGES, ORDER_STATUS_LABEL, OrderList, OrderRow, OrderStatus, orderMoves,
  nextStage, ordersApi,
} from "../-shared/orders";
import OrderRowActions from "./-components/OrderRowActions";
import OrderPanel from "./-components/OrderPanel";
import { orderColumns } from "./-components/orderColumns";

export const Route = createFileRoute("/_authenticated/servicos/_ordens/ordens-de-servico")({
  component: OrdersPage,
});

const COLUMNS: KanbanColumn[] = ORDER_STAGES.map(({ id, name, color }) => ({ id, name, value: id, color }));
const KANBAN_LIMIT = 200;
/** Datas curtas do cartão do kanban (sem o ano; o período por extenso fica na ficha e na lista). */
const orderDates = (row: OrderRow) => (row.finishedAt ? `feita ${shortDate(row.finishedAt)}`
  : row.startedAt ? (row.plannedEnd ? `até ${shortDate(row.plannedEnd)}` : `desde ${shortDate(row.startedAt)}`)
  : row.plannedStart ? `${shortDate(row.plannedStart)}${row.plannedEnd ? ` a ${shortDate(row.plannedEnd)}` : ""}`
  : "sem data");
const LIMIT = 20;

/** Ordens de serviço: o quadro da operação. Cada OS nasce de uma proposta de serviço aceita. */
function OrdersPage() {
  const { can } = useVerify();
  const navigate = useNavigate();
  const [view, changeView] = useStoredView("worksafe.servicos.os.view");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  // CNPJ do grupo (só aparece com mais de um)
  const [entityId, setEntityId] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  // painel lateral: clicar no cartão do kanban abre a ficha rápida da OS ao lado do quadro
  const [panel, setPanel] = useState<OrderRow | null>(null);
  const [moving, setMoving] = useState<{ order: OrderRow; target: OrderStatus } | null>(null);
  const kanban = view === "kanban";

  const params = kanban
    ? { page: 0, limit: KANBAN_LIMIT, ...(entityId ? { entityId } : {}), ...(search.trim() ? { search: search.trim() } : {}) }
    : { page, limit: LIMIT, ...(status === "sem_rdo" ? { noReportToday: 1 } : status ? { status } : {}), ...(entityId ? { entityId } : {}), ...(search.trim() ? { search: search.trim() } : {}) };
  const { data, isLoading, error } = useQuery({
    queryKey: [ORDERS_KEY, params],
    queryFn: () => ordersApi.get<OrderList>("", params),
    placeholderData: (previous) => previous,
  });
  const open = (id: number) => navigate({ to: "/servicos/ordens-de-servico/$orderId", params: { orderId: String(id) } });

  if (!can(`view_${ORDERS_ABILITY}`)) return null;
  const canUpdate = can(`update_${ORDERS_ABILITY}`);
  const summary = data?.summary ?? {};
  const activeCount = ORDER_STAGES.reduce((sum, stage) => sum + (summary[stage.id] ?? 0), 0);

  /** Arrastar um cartão: só vira passagem se ela existir; a etapa só muda quando o formulário é confirmado. */
  const drop = (target: string | number, _id: string | number, order: OrderRow) => {
    const to = String(target) as OrderStatus;
    if (to === order.status) return;
    if (!canUpdate) return toast({ title: "Sem permissão para mudar a etapa", variant: "destructive" });
    if (!ORDER_MOVES[order.status].includes(to)) {
      const next = nextStage(order.status);
      return toast({
        title: `De "${ORDER_STATUS_LABEL[order.status]}" não dá para ir direto para "${ORDER_STATUS_LABEL[to]}"`,
        description: next ? `O próximo passo é "${ORDER_STATUS_LABEL[next]}".` : undefined, variant: "destructive",
      });
    }
    if (!orderMoves(order.status, can(CLOSE_ORDERS_PERMISSION)).includes(to)) {
      return toast({ title: "Sem permissão para concluir, encerrar ou reabrir a OS", description: "Peça a quem tem a permissão de concluir ordens de serviço.", variant: "destructive" });
    }
    setMoving({ order, target: to });
  };

  const move = (row: OrderRow, target: OrderStatus) => setMoving({ order: row, target });
  const rowMenu = (row: OrderRow, onCard = false) => <OrderRowActions row={row} canUpdate={canUpdate} onOpen={open} onMove={move} onCard={onCard} />;
  const empty = status === "sem_rdo" ? "Todas as obras em execução já têm RDO hoje." : search || status || entityId ? "Nenhuma ordem de serviço com esses filtros." : "Nenhuma ordem de serviço ainda. Ela nasce sozinha quando uma proposta de serviço é aceita.";

  return (
    <>
      <PageHeader title="Ordens de serviço" description="Cada proposta de serviço aceita vira uma OS: mobilizar, agendar, executar e concluir." />

      <ListCard>
        <ViewToggle view={view} onChange={(next) => { changeView(next); setPage(0); }} />
        {!kanban && (
          <StatusChips ariaLabel="Etapa" value={status} onChange={(value) => { setStatus(value); setPage(0); }}
            options={[
              { value: "", label: "Todas as etapas", count: activeCount },
              ...ORDER_STAGES.map(({ id, name, color }) => ({ value: id as string, label: name, count: summary[id] ?? 0, color })),
              { value: "cancelada", label: "Canceladas", count: summary.cancelada ?? 0 },
              ...((summary.em_execucao ?? 0) > 0 ? [{ value: "sem_rdo", label: "Sem RDO hoje" }] : []),
            ]} />
        )}
        <ListToolbar search={{ value: search, onChange: (text) => { setSearch(text); setPage(0); }, placeholder: "Buscar por número, título ou cliente..." }}>
          <EntityFilter value={entityId} onChange={(id) => { setEntityId(id); setPage(0); }} />
        </ListToolbar>

        {kanban && error && <p className="text-sm text-destructive font-medium">Erro: {errorMessage(error)}</p>}
        {kanban && !error && (
          <div>
            <KanbanView drag="confirm" data={data?.rows ?? []} columns={COLUMNS} statusField="status" isLoading={isLoading} storageKey="worksafe.servicos.os.kanban.hidden"
              emptyMessage={empty} onStatusChange={drop} onOpen={(row: OrderRow) => setPanel(row)} selectedId={panel?.id ?? null}
              card={(row: OrderRow) => {
                const mobilizing = (row.status === "a_liberar" || row.status === "a_mobilizar" || row.status === "agendada") && row.checklist.total > 0;
                const flag = row.late ? { text: "Atrasada", tone: "danger" as const }
                  : row.status === "em_execucao" && row.progress?.todayReport === "nenhum" ? { text: "Sem RDO hoje", tone: "warning" as const }
                  : mobilizing && row.checklist.done < row.checklist.total ? { text: `Mobilização ${row.checklist.done}/${row.checklist.total}`, tone: "neutral" as const }
                  // avanço atrás do previsto (mesma folga de 5 pontos da lista) fica em amarelo
                  : row.progress && row.progress.done !== null ? (row.progress.planned !== null && row.progress.done + 5 < row.progress.planned
                    ? { text: `Avanço ${Math.round(row.progress.done)}% de ${Math.round(row.progress.planned)}%`, tone: "warning" as const }
                    : { text: `Avanço ${Math.round(row.progress.done)}%`, tone: "neutral" as const })
                  : null;
                return {
                  number: row.number,
                  title: row.customer.name,
                  status: { text: [flag?.text, row.title].filter(Boolean).join(" · "), tone: flag?.tone ?? "neutral" },
                  footer: <>{orderDates(row)}{row.responsible && <span className="font-normal text-muted-foreground"> · {row.responsible}</span>}</>,
                  stripe: row.late ? "danger" : undefined,
                  menu: rowMenu(row, true),
                };
              }} />
          </div>
        )}
        {kanban && data && data.total > KANBAN_LIMIT && (
          <p className="text-xs text-muted-foreground">O kanban mostra {KANBAN_LIMIT} de {data.total} ordens de serviço. Use a busca ou a visão em lista para chegar às demais.</p>
        )}

        {!kanban && (
          <>
            <DataTable rows={data?.rows} columns={orderColumns} getRowId={(row) => row.id} ariaLabel="Ordens de serviço" minWidth={880}
              loading={isLoading} error={error ? errorMessage(error) : null}
              onRowClick={(row) => open(row.id)} actions={(row) => rowMenu(row)}
              empty={<EmptyState icon={search || status || entityId ? "search-x" : "inbox"} title={empty} />} />
            <ListFooter total={data?.total ?? 0} page={page} limit={LIMIT} limits={[LIMIT]} onPageChange={setPage} />
          </>
        )}
        {(summary.cancelada ?? 0) > 0 && (kanban || !status) && (
          <p className="text-xs text-muted-foreground">{summary.cancelada} ordem(ns) de serviço cancelada(s) não aparecem aqui; na visão em lista, filtre por "Canceladas".</p>
        )}
      </ListCard>

      <OrderPanel row={panel} onClose={() => setPanel(null)} canUpdate={canUpdate} onMove={move} />
      {/* o painel fica aberto: depois da passagem ele mostra a etapa nova e o registro com o motivo */}
      {moving && <MoveDialog order={moving.order} target={moving.target} onClose={() => setMoving(null)}
        onDone={(result) => setPanel((current) => (current && current.id === result.id ? { ...current, status: result.status } : current))} />}
    </>
  );
}
