import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Icon from "@/components/general-components/Icon";
import KanbanPanel, { panelEvents } from "@/components/general-components/KanbanPanel";
import { errorMessage } from "../../../comercial/-shared/commercial";
import useVerify from "@/hooks/use-verify";
import { CLOSE_ORDERS_PERMISSION, ORDER_KEY, ORDER_MOVES, ORDER_STATUS_LABEL, Order, OrderRow, OrderStageBadge, OrderStatus, moveLabel, nextStage, orderMoves, ordersApi, periodText } from "../../-shared/orders";

/**
 * Painel da OS, aberto ao clicar no cartão do kanban: período, responsável, avanço ou
 * mobilização, equipe e os últimos registros, com "Abrir a OS", o próximo passo da etapa e,
 * no "⋯", "Cancelar a OS" (até em execução; o diálogo pede o motivo e confirma por deslize).
 */
export default function OrderPanel({ row, onClose, canUpdate, onMove }: {
  row: OrderRow | null;
  onClose: () => void;
  canUpdate: boolean;
  /** abre o diálogo da passagem (o mesmo do arrastar e do menu); o painel fica aberto por baixo */
  onMove: (row: OrderRow, target: OrderStatus) => void;
}) {
  const { data: order, isLoading, error } = useQuery({
    queryKey: [ORDER_KEY, String(row?.id)],
    queryFn: () => ordersApi.get<Order>(String(row!.id)),
    enabled: !!row,
  });
  const loaded = order && row && order.id === row.id ? order : undefined;
  const { can } = useVerify();
  const next = row ? nextStage(row.status) : null;
  const canMove = canUpdate && row && next && orderMoves(row.status, can(CLOSE_ORDERS_PERMISSION)).includes(next) && (!loaded || loaded.nextStatuses.includes(next));
  const canCancel = canUpdate && row && ORDER_MOVES[row.status].includes("cancelada") && (!loaded || loaded.nextStatuses.includes("cancelada"));
  const progress = row?.progress && row.progress.done !== null
    ? { label: "Avanço da obra", value: row.progress.done, hint: row.progress.planned !== null ? `${Math.round(row.progress.done)}% de ${Math.round(row.progress.planned)}% previsto` : undefined }
    : row && row.checklist.total > 0 && row.status !== "concluida" && row.status !== "encerrada"
      ? { label: "Mobilização", value: (row.checklist.done / row.checklist.total) * 100, hint: `${row.checklist.done} de ${row.checklist.total}` }
      : null;
  const team = loaded?.team ?? [];

  return (
    <KanbanPanel
      open={!!row}
      onClose={onClose}
      isLoading={!!row && !loaded && isLoading}
      error={error ? errorMessage(error) : null}
      number={row?.number}
      title={row?.customer.name}
      subtitle={row?.title}
      badge={row && <OrderStageBadge status={row.status} />}
      alert={row?.late ? { text: "Atrasada: passou do término previsto", tone: "danger" }
        : row?.status === "em_execucao" && row.progress?.todayReport === "nenhum" ? { text: "Ainda sem RDO hoje", tone: "warning" }
        : null}
      facts={[
        { label: "Período", value: loaded ? periodText(loaded) : row ? periodText(row) : undefined },
        { label: "Responsável", value: loaded?.responsible?.name ?? row?.responsible ?? undefined },
        { label: "Local", value: loaded?.location ?? row?.location ?? undefined },
        { label: "Proposta", value: loaded?.proposal?.number ?? row?.proposal?.number },
        { label: "Pedido do cliente", value: loaded?.customerOrder?.number ?? row?.customerOrderNumber ?? undefined },
        { label: "Contato", value: loaded?.contactName ?? undefined },
      ]}
      progress={progress}
      sections={team.length > 0 ? [{
        title: `Equipe (${team.length})`,
        content: (
          <ul className="space-y-1">
            {team.slice(0, 6).map((member, index) => (
              <li key={`${member.name}-${index}`} className="flex justify-between gap-3">
                <span className="truncate">{member.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{member.role}</span>
              </li>
            ))}
            {team.length > 6 && <li className="text-xs text-muted-foreground">e mais {team.length - 6}</li>}
          </ul>
        ),
      }] : []}
      history={loaded ? panelEvents(loaded.events, ORDER_STATUS_LABEL, "Criada") : []}
      actions={row && (
        <>
          <Button asChild size="sm">
            <Link to="/servicos/ordens-de-servico/$orderId" params={{ orderId: String(row.id) }}><Icon name="external-link" className="mr-1 h-4 w-4" /> Abrir a OS</Link>
          </Button>
          {canMove && next && (
            <Button type="button" size="sm" variant="outline" onClick={() => onMove(row, next)}>
              <Icon name="arrow-right" className="mr-1 h-4 w-4" /> {moveLabel(row.status, next)}
            </Button>
          )}
          {canCancel && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="sm" variant="ghost" className="ml-auto px-2" aria-label={`Mais ações de ${row.number}`}><Icon name="ellipsis" className="h-4 w-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="top">
                <DropdownMenuItem className="gap-2 text-destructive focus:text-destructive" onSelect={() => onMove(row, "cancelada")}>
                  <Icon name="ban" className="h-3 w-3" /> {moveLabel(row.status, "cancelada")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </>
      )}
    />
  );
}
