import SlideConfirm from "@/components/general-components/SlideConfirm";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Icon from "@/components/general-components/Icon";
import { commercialApi, errorMessage, money } from "./commercial";
import { CONTRACT_KEY, CONTRACTS_KEY } from "./contracts";
import { PROPOSALS_KEY, ProposalRow } from "./proposals";

/** O que continua pendurado se a venda for cancelada: só avisos, nada impede. */
export interface CancelImpact {
  contract: { id: number; number: string; status: "vigente" | "concluido" | "cancelado" };
  openReceivables: { count: number; amount: number };
  receivedCount: number;
  authorizedInvoices: string[];
  serviceOrder: { id: number; number: string; status: string } | null;
  rentals: { id: number; number: string; status: string }[];
}

export const useCancelImpact = (contractId: number | null | undefined) => useQuery({
  queryKey: ["commercialCancelImpact", contractId],
  queryFn: () => commercialApi.get<CancelImpact>(`contracts/${contractId}/cancel-impact`),
  enabled: !!contractId,
  staleTime: 0,
});

const OS_STATUS: Record<string, string> = { a_liberar: "a liberar", a_mobilizar: "a mobilizar", agendada: "agendada", em_execucao: "em execução" };

/** Avisos do cancelamento da venda e a escolha de cancelar junto as contas em aberto. */
export function CancelImpactNotes({ impact, loading, cancelReceivables, onCancelReceivables }: {
  impact?: CancelImpact; loading?: boolean; cancelReceivables: boolean; onCancelReceivables: (on: boolean) => void;
}) {
  if (loading) return <Skeleton className="h-16 w-full" />;
  if (!impact) return null;
  const { openReceivables, receivedCount, authorizedInvoices, serviceOrder, rentals } = impact;
  const notes: React.ReactNode[] = [];
  if (receivedCount > 0) notes.push(<>{receivedCount} conta(s) já recebida(s) continuam no financeiro.</>);
  if (authorizedInvoices.length) notes.push(<>Nota(s) fiscal(is) autorizada(s): {authorizedInvoices.join(", ")}. Elas não são canceladas aqui: se precisar, cancele em Notas fiscais.</>);
  if (serviceOrder) {
    notes.push(<>A <Link to="/servicos/ordens-de-servico/$orderId" params={{ orderId: String(serviceOrder.id) }} className="underline font-medium">{serviceOrder.number}</Link> está {OS_STATUS[serviceOrder.status] ?? serviceOrder.status}: se o serviço não vai acontecer, cancele a OS também.</>);
  }
  for (const rental of rentals) {
    notes.push(<>A <Link to="/suprimentos/locacoes/$rentalId" params={{ rentalId: String(rental.id) }} className="underline font-medium">{rental.number}</Link> está {rental.status}: devolva ou cancele a locação se for o caso.</>);
  }
  if (!openReceivables.count && !notes.length) return null;
  return (
    <div className="space-y-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      {openReceivables.count > 0 && (
        <label className="flex items-start gap-2 cursor-pointer">
          <Checkbox className="mt-0.5" checked={cancelReceivables} onCheckedChange={(on) => onCancelReceivables(on === true)} />
          <span>Cancelar também {openReceivables.count === 1 ? "a conta a receber em aberto" : `as ${openReceivables.count} contas a receber em aberto`} ({money(openReceivables.amount)}). Sem marcar, {openReceivables.count === 1 ? "ela continua" : "elas continuam"} no financeiro.</span>
        </label>
      )}
      {notes.map((note, i) => (
        <p key={i} className="flex items-start gap-2"><Icon name="triangle-alert" className="w-3.5 h-3.5 mt-0.5 shrink-0" /><span>{note}</span></p>
      ))}
    </div>
  );
}

const DESCRIPTION: Partial<Record<ProposalRow["status"], string>> = {
  rascunho: "A proposta deixa de valer. Ela continua no histórico.",
  enviada: "A proposta deixa de valer e o link do cliente para de mostrá-la. Ela continua no histórico.",
  visualizada: "O cliente já abriu esta proposta. Ela deixa de valer e o link para de mostrá-la. Continua no histórico.",
  recusada: "A proposta já foi recusada. Ela passa a constar como cancelada e continua no histórico.",
  expirada: "A validade já venceu. Ela passa a constar como cancelada e continua no histórico.",
  substituida: "Esta versão já foi substituída por uma revisão. Ela passa a constar como cancelada.",
};

/** Cancela a proposta em qualquer situação. Se ela já virou venda, a venda é cancelada junto. */
/**
 * Cancelar a proposta (ou registrar a recusa de uma aceita): se há venda, ela vai junto, e a
 * pessoa escolhe aqui o que fazer com as contas em aberto. Nada em cascata sem ela saber.
 */
export function CancelProposalDialog({ row, onClose, target = "cancelada" }: { row: ProposalRow; onClose: () => void; target?: "cancelada" | "recusada" }) {
  const queryClient = useQueryClient();
  const sale = row.status === "aceita" && row.contract && row.contract.status !== "cancelado" ? row.contract : null;
  const { data: impact, isLoading } = useCancelImpact(sale?.id);
  const [note, setNote] = useState("");
  const [cancelReceivables, setCancelReceivables] = useState(true);
  const [error, setError] = useState("");
  const { mutate, isPending } = useMutation({
    // force: os avisos (a venda vai junto) já estão nesta janela
    mutationFn: () => commercialApi.patch(`proposals/status/${row.id}`, { status: target, note, cancelReceivables: !!sale && cancelReceivables, force: true }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [PROPOSALS_KEY] });
      queryClient.invalidateQueries({ queryKey: [CONTRACTS_KEY] });
      if (sale) queryClient.invalidateQueries({ queryKey: [CONTRACT_KEY, String(sale.id)] });
      // as contas canceladas mudam o Contas a Receber
      queryClient.invalidateQueries({ predicate: (query) => String(query.queryKey[0] ?? "").startsWith("list") });
      const done = target === "recusada" ? "recusada" : "cancelada";
      toast({ title: sale ? `${row.number} ${done}, e a venda cancelada` : `${row.number} ${done}`, variant: "success" });
      onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });
  const description = row.status === "aceita"
    ? sale
      ? `A proposta já foi aceita e virou a venda ${impact?.contract.number ?? ""}. ${target === "recusada" ? "Registrar a recusa" : "Cancelar a proposta"} cancela a venda junto; as duas continuam no histórico, e a venda volta se a proposta for aceita de novo.`
      : "A proposta já foi aceita. Ela passa a constar como cancelada e continua no histórico."
    : DESCRIPTION[row.status] ?? "A proposta deixa de valer. Ela continua no histórico.";
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{target === "recusada" ? `Registrar a recusa de ${row.number}?` : `Cancelar ${row.number}?`}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {sale && <CancelImpactNotes impact={impact} loading={isLoading} cancelReceivables={cancelReceivables} onCancelReceivables={setCancelReceivables} />}
        <div><Label htmlFor={`cancelNote-${row.id}`}>Motivo (opcional)</Label>
          <Textarea id={`cancelNote-${row.id}`} className="mt-1" rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></div>
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        {/* com a venda indo junto, confirma deslizando (pesa mais que um clique) */}
        {sale ? (<>
          {!isLoading && <SlideConfirm label={target === "recusada" ? "Deslize para recusar e cancelar a venda" : "Deslize para cancelar a proposta e a venda"} pending={isPending} onConfirm={() => mutate()} />}
          <Button type="button" variant="outline" onClick={onClose}>Voltar</Button>
        </>) : (
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Voltar</Button>
            <Button type="button" variant="destructive" disabled={isPending} onClick={() => mutate()}>{isPending ? "Salvando..." : target === "recusada" ? "Registrar recusa" : "Cancelar proposta"}</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
