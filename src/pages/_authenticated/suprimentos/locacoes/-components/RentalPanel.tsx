import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import Icon from "@/components/general-components/Icon";
import KanbanPanel, { panelEvents } from "@/components/general-components/KanbanPanel";
import { dateBr, errorMessage, money } from "../../../comercial/-shared/commercial";
import { PERIOD_LABEL, RENTAL_KEYS, RENTAL_STATUS_LABEL, Rental, RentalRow, RentalStageBadge, rentalsApi } from "../../-shared/rentals";

/**
 * Painel da OL, aberto ao clicar no cartão do kanban: período, valor, caução, entrega,
 * equipamentos e os últimos registros. Entregar, receber e encerrar pedem dados, então
 * a mudança de etapa fica na ficha ("Abrir a OL"). No "⋯", só "Cancelar a locação",
 * enquanto ainda está a entregar (a API só cancela daí).
 */
export default function RentalPanel({ row, onClose, canUpdate, onCancel }: {
  row: RentalRow | null;
  onClose: () => void;
  canUpdate: boolean;
  /** abre o diálogo de cancelar (pede o motivo); o painel fica aberto por baixo */
  onCancel: (row: RentalRow) => void;
}) {
  const { data: rental, isLoading, error } = useQuery({
    queryKey: [RENTAL_KEYS.one, String(row?.id)],
    queryFn: () => rentalsApi.get<Rental>(String(row!.id)),
    enabled: !!row,
  });
  const loaded = rental && row && rental.id === row.id ? rental : undefined;
  const lines = loaded?.lines ?? [];
  const canCancel = canUpdate && !!loaded && loaded.nextStatuses.includes("cancelada");
  const deposit = loaded?.depositState
    ? `${money(loaded.depositState.value)} · ${loaded.depositState.settled ? "acertada" : loaded.depositState.received ? "recebida" : "a receber"}`
    : row?.deposit ? money(row.deposit) : undefined;

  return (
    <KanbanPanel
      open={!!row}
      onClose={onClose}
      isLoading={!!row && !loaded && isLoading}
      error={error ? errorMessage(error) : null}
      number={row?.number}
      title={row?.customer}
      subtitle={row?.summary}
      badge={row && <RentalStageBadge stage={row.stage} />}
      alert={row?.stage === "atrasada" ? { text: "Atrasada: passou da devolução prevista", tone: "danger" }
        : row?.toBill ? { text: row.fromContract ? `A faturar ${money(row.pendingValue)}` : "Tem período para faturar", tone: "warning" }
        : null}
      facts={[
        { label: "Início", value: row ? dateBr(row.startDate) : undefined },
        { label: "Devolução", value: row ? (row.expectedEnd ? dateBr(row.expectedEnd) : "até devolver") : undefined },
        { label: "Valor", value: row ? `${money(row.ratePerPeriod)}/${PERIOD_LABEL[row.period]}${row.billing === "unico" ? " · único" : ""}` : undefined },
        { label: "Faturado", value: row && row.billed > 0 ? money(row.billed) : undefined },
        { label: "Caução", value: deposit },
        { label: "Venda", value: row?.contract?.number },
        { label: "Responsável", value: loaded?.responsibleName ?? undefined },
        { label: "Próximo período", value: loaded?.nextPeriod ? `${dateBr(loaded.nextPeriod.start)} a ${dateBr(loaded.nextPeriod.end)}` : undefined },
      ]}
      sections={[
        ...(loaded?.deliveryAddress ? [{ title: "Entrega", content: <p className="text-muted-foreground">{loaded.deliveryAddress}</p> }] : []),
        ...(lines.length > 0 ? [{
          title: `Equipamentos (${lines.length})`,
          content: (
            <ul className="space-y-1">
              {lines.slice(0, 6).map((line) => (
                <li key={line.id} className="flex justify-between gap-3">
                  <span className="truncate">{line.quantity} {line.unit} {line.item}{line.tag ? ` · ${line.tag}` : ""}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{money(line.rate)}</span>
                </li>
              ))}
              {lines.length > 6 && <li className="text-xs text-muted-foreground">e mais {lines.length - 6}</li>}
            </ul>
          ),
        }] : []),
      ]}
      history={loaded ? panelEvents(loaded.events, RENTAL_STATUS_LABEL, "Criada") : []}
      actions={row && (
        <>
          <Button asChild size="sm">
            <Link to="/suprimentos/locacoes/$rentalId" params={{ rentalId: String(row.id) }}><Icon name="external-link" className="mr-1 h-4 w-4" /> Abrir a OL</Link>
          </Button>
          {canCancel && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="sm" variant="ghost" className="ml-auto px-2" aria-label={`Mais ações de ${row.number}`}><Icon name="ellipsis" className="h-4 w-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="top">
                <DropdownMenuItem className="gap-2 text-destructive focus:text-destructive" onSelect={() => onCancel(row)}>
                  <Icon name="ban" className="h-3 w-3" /> Cancelar a locação
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </>
      )}
    />
  );
}
