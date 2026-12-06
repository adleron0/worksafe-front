import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import Icon from "@/components/general-components/Icon";
import KanbanPanel, { panelEvents } from "@/components/general-components/KanbanPanel";
import { dateBr, errorMessage, money } from "../../../comercial/-shared/commercial";
import {
  GROUP_LABEL, PURCHASE_KEY, PURCHASE_STATUS_LABEL, Purchase, PurchaseRow, PurchaseStageBadge, PurchaseStatus,
  moveLabel, nextStage, purchaseWhen, purchasesApi, targetOf,
} from "../../-shared/purchases";

/**
 * Painel do pedido de compra, aberto ao clicar no cartão do kanban: valor, prazo, destino,
 * itens e os últimos registros, com "Abrir o pedido" e o próximo passo da etapa.
 */
export default function PurchasePanel({ row, onClose, canUpdate, canApprove, onMove }: {
  row: PurchaseRow | null;
  onClose: () => void;
  canUpdate: boolean;
  canApprove: boolean;
  /** abre o diálogo da passagem (o mesmo do arrastar e do menu) */
  onMove: (row: PurchaseRow, target: PurchaseStatus) => void;
}) {
  const { data: purchase, isLoading, error } = useQuery({
    queryKey: [PURCHASE_KEY, String(row?.id)],
    queryFn: () => purchasesApi.get<Purchase>(String(row!.id)),
    enabled: !!row,
  });
  const loaded = purchase && row && purchase.id === row.id ? purchase : undefined;
  const next = row ? nextStage(row.status, canApprove) : null;
  const canMove = canUpdate && row && next && (!loaded || loaded.nextStatuses.includes(next));
  const items = loaded?.items ?? [];
  const ordered = items.reduce((sum, item) => sum + item.quantity, 0);
  const received = items.reduce((sum, item) => sum + (item.receivedQuantity ?? 0), 0);

  return (
    <KanbanPanel
      open={!!row}
      onClose={onClose}
      isLoading={!!row && !loaded && isLoading}
      error={error ? errorMessage(error) : null}
      number={row?.number}
      title={row?.title}
      subtitle={row?.supplier?.name ?? "Sem fornecedor"}
      badge={row && <PurchaseStageBadge status={row.status} />}
      alert={row?.late ? { text: "Atrasado: passou do prazo", tone: "danger" } : null}
      facts={[
        { label: "Valor", value: row ? money(row.total) : undefined },
        { label: "Prazo", value: row ? purchaseWhen(row) : undefined },
        { label: "Grupo", value: row ? GROUP_LABEL[row.group] ?? row.group : undefined },
        { label: "Para", value: row ? targetOf(row) : undefined },
        { label: "Pedido por", value: row?.requestedBy ?? undefined },
        { label: "Aprovado por", value: loaded?.approvedBy ?? undefined },
        { label: "Nota fiscal", value: loaded?.invoiceNumber ?? undefined },
        { label: "Pagamento", value: loaded?.paymentTerms ? `${loaded.paymentTerms.count}× · 1º em ${dateBr(loaded.paymentTerms.firstDueDate)}` : undefined },
      ]}
      progress={row?.status === "comprado" && ordered > 0 && received > 0 ? { label: "Recebido", value: (received / ordered) * 100, hint: `${received} de ${ordered}` } : null}
      sections={items.length > 0 ? [{
        title: `Itens (${items.length})`,
        content: (
          <ul className="space-y-1">
            {items.slice(0, 5).map((item, index) => (
              <li key={`${item.description}-${index}`} className="flex justify-between gap-3">
                <span className="truncate">{item.quantity} {item.unit ?? ""} {item.description}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{money(item.total)}</span>
              </li>
            ))}
            {items.length > 5 && <li className="text-xs text-muted-foreground">e mais {items.length - 5}</li>}
          </ul>
        ),
      }] : []}
      history={loaded ? panelEvents(loaded.events, PURCHASE_STATUS_LABEL, "Solicitado") : []}
      actions={row && (
        <>
          <Button asChild size="sm">
            <Link to="/suprimentos/pedidos-de-compra/$purchaseId" params={{ purchaseId: String(row.id) }}><Icon name="external-link" className="mr-1 h-4 w-4" /> Abrir o pedido</Link>
          </Button>
          {canMove && next && (
            <Button type="button" size="sm" variant="outline" onClick={() => onMove(row, next)}>
              <Icon name="arrow-right" className="mr-1 h-4 w-4" /> {moveLabel(row.status, next)}
            </Button>
          )}
        </>
      )}
    />
  );
}
