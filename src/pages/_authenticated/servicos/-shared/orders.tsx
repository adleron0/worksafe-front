import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import CalendarPicker from "@/components/general-components/Calendar";
import Icon from "@/components/general-components/Icon";
import SlideConfirm from "@/components/general-components/SlideConfirm";
import StatusBadge, { StatusTone } from "@/components/general-components/StatusBadge";
import { dateBr, errorMessage, todayIso } from "../../comercial/-shared/commercial";
import { BILLING_KEY } from "../../comercial/-shared/contracts";
import { PROPOSAL_KEY } from "../../comercial/-shared/proposals";

/** Ordem de serviço: tipos (espelham a API), etapas e a passagem entre elas. */
export type OrderStatus = "a_liberar" | "a_mobilizar" | "agendada" | "em_execucao" | "concluida" | "encerrada" | "cancelada";

export interface OrderRow {
  id: number; number: string; entityId?: number | null; status: OrderStatus; title: string; customer: { id: number; name: string };
  proposal: { id: number; number: string } | null; customerOrderNumber: string | null;
  plannedStart: string | null; plannedEnd: string | null; startedAt: string | null; finishedAt: string | null;
  responsible: string | null; location: string | null; checklist: { done: number; total: number }; late: boolean;
  /** Obra andando: avanço × previsto e o RDO de hoje. */
  progress: { done: number | null; planned: number | null; todayReport: "nenhum" | "rascunho" | "fechado" | null; lastReport: string | null } | null;
}
export interface OrderList { rows: OrderRow[]; total: number; summary: Partial<Record<OrderStatus, number>> }

export interface ChecklistItem { id?: string; title: string; done: boolean; doneAt?: string | null; doneBy?: string | null }
/** Pessoa escalada; ligada a um usuário, a OS aparece para ela mesmo sem a permissão de ver todas. */
/** `employeeId`: pessoa do cadastro de funcionários; sem ele é pessoa avulsa. `from`/`to`: período dela dentro da obra. */
export interface TeamMember {
  name: string; role: string; userId?: number | null; employeeId?: number | null; professionalId?: number | null; from?: string | null; to?: string | null; shift?: string | null;
  /** Da Escala: dias escalados, confirmados no RDO e faltas. */
  days?: number; confirmed?: number; absences?: number;
}
export interface ScopeItem { type: string; description: string; unit: string | null; quantity: number; workDays: number | null; hoursPerDay: number | null; overtimeHours: number; night: boolean; weekend: boolean; travel: boolean }
export interface ScopeSection { title: string; kind: string; items: ScopeItem[] }
export interface OrderEvent { id: number; type: string; from: OrderStatus | null; to: OrderStatus | null; note: string | null; at: string; user: string | null }
export interface Order {
  id: number; number: string;
  /** CNPJ do grupo (herdado da proposta) */
  entityId?: number | null; status: OrderStatus; statusLabel: string; nextStatuses: OrderStatus[]; title: string; description: string | null; statusNote: string | null; late: boolean;
  customer: { id: number; name: string; corporateName: string; cnpj: string; phone: string | null; email: string | null } | null;
  proposal: { id: number; number: string } | null; contract: { id: number; number: string } | null;
  /** fileUrl e fileName só chegam com view_valores_os; hasFile diz que existe o PDF. */
  customerOrder: { number: string | null; date: string | null; fileUrl: string | null; fileName: string | null; hasFile?: boolean } | null;
  contactName: string | null; contactPhone: string | null; contactEmail: string | null; location: string | null;
  /** Ponto da obra no mapa: o próprio, o do local da empresa ou, sem eles, o do cliente. */
  point?: { latitude: number | null; longitude: number | null; source: "obra" | "local" | "cliente" | null; own: { latitude: number; longitude: number } | null; place: { id: number; name: string } | null; customer: { latitude: number; longitude: number } | null };
  responsible: { id: number; name: string } | null; team: TeamMember[];
  plannedStart: string | null; plannedEnd: string | null; startedAt: string | null; finishedAt: string | null;
  scope: ScopeSection[]; schedule: OrderSchedule | null;
  /** Cronograma da proposta, guardado quando a OS foi replanejada. */
  baseline: OrderSchedule | null;
  /** Riscos e EPIs obrigatórios (saem na folha). */
  safety: string | null; publicEnabled: boolean; canSeeValues: boolean;
  checklist: ChecklistItem[]; notes: string | null; conclusionNotes: string | null; closedAt: string | null;
  /** canSeeCosts: custos das obras (R$); canSeeResult: resultado (R$ ou só %); canClose: concluir/encerrar/reabrir. */
  canSeeCosts: boolean; canSeeResult?: boolean; canClose?: boolean; budget: { revenue: number; cost: number; tax: number; commission: number; profit: number; groups: Array<{ type: string; label: string; cost: number }> } | null;
  events: OrderEvent[];
}
export interface OrderSchedule { unit: "dia" | "semana" | "mes"; steps: Array<{ title: string; start: number; duration: number; details?: string | null }> }
export interface OrderOptions {
  users: Array<{ id: number; name: string }>;
  /** Só com `orderId`: a equipe salva separada entre quem tem usuário (pode ser responsável) e quem não tem. */
  responsibles?: {
    team: Array<{ userId: number; name: string; role: string; employeeId: number | null }>;
    withoutUser: Array<{ name: string; role: string; employeeId: number | null }>;
  };
}

export const ORDERS_KEY = "serviceOrders";
export const ORDER_KEY = "serviceOrder";
export const ORDER_RESULT_KEY = "serviceOrderResult";
export const ORDER_SHEET_KEY = "serviceOrderSheet";
export const ORDER_PUBLIC_KEY = "serviceOrderPublic";
export const ORDERS_ABILITY = "ordens_de_servico";
/** Lançar e fechar RDO tem permissão própria: o encarregado preenche o diário sem poder alterar a OS. */
export const RDO_PERMISSION = "update_rdo";
/** Devolver RDO e reabrir o RDO de outra pessoa. */
export const REVIEW_RDO_PERMISSION = "conferir_rdo";
/** Concluir, encerrar e reabrir a OS. */
export const CLOSE_ORDERS_PERMISSION = "concluir_ordens_de_servico";

/** Rotas da OS recebem JSON (o helper padrão envia multipart). */
export const ordersApi = {
  get: async <T,>(path = "", params?: Record<string, unknown>) => (await api.get<T>(`service-orders${path ? `/${path}` : ""}`, { params })).data,
  put: async <T,>(path: string, body?: unknown) => (await api.put<T>(`service-orders/${path}`, body ?? {})).data,
  patch: async <T,>(path: string, body?: unknown) => (await api.patch<T>(`service-orders/${path}`, body ?? {})).data,
  post: async <T,>(path: string, body?: unknown) => (await api.post<T>(`service-orders/${path}`, body ?? {})).data,
};

/** As etapas, na ordem da esteira. Cancelada fica fora do quadro. */
export const ORDER_STAGES: Array<{ id: OrderStatus; name: string; color: string; hint: string }> = [
  { id: "a_liberar", name: "A liberar", color: "#9ca3af", hint: "Esperando o pedido do cliente" },
  { id: "a_mobilizar", name: "A mobilizar", color: "#f59e0b", hint: "Separar equipe, materiais e marcar a data" },
  { id: "agendada", name: "Agendada", color: "#6366f1", hint: "Com data marcada" },
  { id: "em_execucao", name: "Em execução", color: "#3b82f6", hint: "Obra em andamento" },
  { id: "concluida", name: "Concluída", color: "#22c55e", hint: "Serviço entregue; libera o faturamento" },
  { id: "encerrada", name: "Encerrada", color: "#0f766e", hint: "Resultado fechado" },
];
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  ...(Object.fromEntries(ORDER_STAGES.map((stage) => [stage.id, stage.name])) as Record<Exclude<OrderStatus, "cancelada">, string>), cancelada: "Cancelada",
};
const ORDER: OrderStatus[] = ["a_liberar", "a_mobilizar", "agendada", "em_execucao", "concluida", "encerrada", "cancelada"];
/** As passagens que existem (as mesmas da API). */
export const ORDER_MOVES: Record<OrderStatus, OrderStatus[]> = {
  a_liberar: ["a_mobilizar", "cancelada"], a_mobilizar: ["agendada", "a_liberar", "cancelada"], agendada: ["em_execucao", "a_mobilizar", "cancelada"],
  em_execucao: ["concluida", "agendada", "cancelada"], concluida: ["encerrada", "em_execucao"], encerrada: ["concluida"], cancelada: ["a_mobilizar"],
};
export const isForward = (from: OrderStatus, to: OrderStatus) => to !== "cancelada" && from !== "cancelada" && ORDER.indexOf(to) > ORDER.indexOf(from);
/** O próximo passo natural de cada etapa (o botão em destaque). */
/** Etapas de gestão: entrar ou sair delas pede concluir_ordens_de_servico. */
const CLOSING: OrderStatus[] = ["concluida", "encerrada"];
/** As passagens que a pessoa pode fazer (sem concluir/encerrar/reabrir, se ela não tem a permissão). */
export const orderMoves = (status: OrderStatus, canClose: boolean): OrderStatus[] =>
  canClose ? ORDER_MOVES[status] : CLOSING.includes(status) ? [] : ORDER_MOVES[status].filter((target) => !CLOSING.includes(target));
export const nextStage = (status: OrderStatus): OrderStatus | null => ORDER_MOVES[status].find((to) => isForward(status, to)) ?? (status === "cancelada" ? "a_mobilizar" : null);
/** Nome da ação de uma passagem. */
export function moveLabel(from: OrderStatus, to: OrderStatus): string {
  if (to === "cancelada") return "Cancelar a OS";
  if (from === "cancelada") return "Reativar";
  if (!isForward(from, to)) return `Voltar para "${ORDER_STATUS_LABEL[to]}"`;
  return ({ a_mobilizar: "Liberar sem pedido", agendada: "Agendar", em_execucao: "Iniciar a execução", concluida: "Concluir o serviço", encerrada: "Encerrar" } as Record<string, string>)[to] ?? ORDER_STATUS_LABEL[to];
}

/** Tom do selo de cada etapa da OS (o mais próximo da cor do quadro). */
const ORDER_STAGE_TONE: Record<OrderStatus, StatusTone> = {
  a_liberar: "neutral", a_mobilizar: "warning", agendada: "info", em_execucao: "primary", concluida: "success", encerrada: "success", cancelada: "neutral",
};

export function OrderStageBadge({ status, late }: { status: OrderStatus; late?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1">
      <StatusBadge tone={ORDER_STAGE_TONE[status] ?? "neutral"} pulse={status !== "encerrada" && status !== "cancelada"}>{ORDER_STATUS_LABEL[status]}</StatusBadge>
      {late && <StatusBadge tone="danger">Atrasada</StatusBadge>}
    </span>
  );
}

/** Período da OS em uma frase: o real quando já começou, senão o previsto. */
export function periodText(row: Pick<OrderRow, "plannedStart" | "plannedEnd" | "startedAt" | "finishedAt">): string {
  if (row.finishedAt) return `Feita de ${dateBr(row.startedAt)} a ${dateBr(row.finishedAt)}`;
  if (row.startedAt) return `Começou em ${dateBr(row.startedAt)}${row.plannedEnd ? ` · término previsto ${dateBr(row.plannedEnd)}` : ""}`;
  if (row.plannedStart) return `Marcada para ${dateBr(row.plannedStart)}${row.plannedEnd ? ` a ${dateBr(row.plannedEnd)}` : ""}`;
  return "Sem data marcada";
}

/** A conferência vem inteira da folha da OS; da lista vem só a contagem, e o diálogo busca os itens. */
type Movable = Pick<Order, "id" | "number" | "status" | "plannedStart" | "plannedEnd" | "startedAt"> & { checklist?: ChecklistItem[] | { done: number; total: number } };

/**
 * Passagem de etapa: pede só o que aquela passagem exige (a data para agendar,
 * a data real para iniciar e concluir, o motivo para cancelar).
 */
export function MoveDialog({ order, target, onClose, onDone }: { order: Movable; target: OrderStatus; onClose: () => void; onDone?: (order: Order) => void }) {
  const queryClient = useQueryClient();
  const forward = isForward(order.status, target);
  const [plannedStart, setPlannedStart] = useState(order.plannedStart ?? "");
  const [plannedEnd, setPlannedEnd] = useState(order.plannedEnd ?? "");
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  const [conclusionNotes, setConclusionNotes] = useState("");
  const [error, setError] = useState("");
  const scheduling = target === "agendada" && forward;
  const starting = target === "em_execucao" && forward;
  const finishing = target === "concluida" && forward;
  const cancelling = target === "cancelada";
  // iniciar com a mobilização incompleta: a API aceita (decisão do dono), mas o diálogo lista o que falta e pede o deslize
  const fullChecklist = Array.isArray(order.checklist) ? order.checklist : null;
  const countOnly = !fullChecklist && order.checklist && "done" in order.checklist ? order.checklist : null;
  const { data: loaded } = useQuery({
    queryKey: [ORDER_KEY, String(order.id)], enabled: starting && !fullChecklist && (!countOnly || countOnly.done < countOnly.total),
    queryFn: () => ordersApi.get<Order>(String(order.id)),
  });
  const missingChecks = starting ? (fullChecklist ?? loaded?.checklist ?? []).filter((item) => !item.done) : [];

  const { mutate, isPending } = useMutation({
    mutationFn: () => ordersApi.patch<Order>(`${order.id}/status`, {
      status: target, note,
      ...(scheduling ? { plannedStart, plannedEnd: plannedEnd || null } : {}),
      ...(starting || finishing ? { date } : {}),
      ...(finishing ? { conclusionNotes } : {}),
    }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: [ORDERS_KEY] });
      queryClient.setQueryData([ORDER_KEY, String(result.id)], result);
      // concluir libera parcelas no faturamento e muda o que a proposta mostra
      queryClient.invalidateQueries({ queryKey: [BILLING_KEY] });
      queryClient.invalidateQueries({ queryKey: [PROPOSAL_KEY] });
      // encerrar congela o resultado; reabrir volta a calcular
      queryClient.invalidateQueries({ queryKey: [ORDER_RESULT_KEY] });
      queryClient.invalidateQueries({ queryKey: ["serviceOrderResults"] });
      toast({ title: `${result.number}: ${result.statusLabel.toLowerCase()}`, variant: "success" });
      onDone?.(result); onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });
  /** Confere o que a passagem exige e manda; devolve se foi enviado. */
  const send = (): boolean => {
    if (scheduling && !plannedStart) { setError("Escolha a data de início."); return false; }
    if (cancelling && !note.trim()) { setError("Informe o motivo do cancelamento."); return false; }
    setError(""); mutate();
    return true;
  };
  const submit = (event: React.FormEvent) => { event.preventDefault(); send(); };
  // passagens que pesam (liberam faturamento, congelam o resultado, tiram a OS do quadro) pedem o deslize, não um clique
  const slide = finishing ? "Deslize para concluir o serviço" : target === "encerrada" ? "Deslize para encerrar a OS" : cancelling ? "Deslize para cancelar a OS"
    : missingChecks.length ? "Deslize para iniciar mesmo assim" : null;
  const description = scheduling ? "Marque quando a equipe começa. A OS passa a aparecer como agendada."
    : starting ? "Registre o dia em que a equipe começou de fato."
      : finishing ? "Registre o dia em que o serviço foi entregue. Isso libera para faturar as parcelas combinadas para depois da conclusão."
        : cancelling ? "A OS sai do quadro. Ela continua guardada e pode ser reativada."
          : target === "a_mobilizar" && order.status === "a_liberar" ? "Use quando o cliente não emite pedido de compra, ou quando a obra vai começar antes de ele chegar."
            : target === "encerrada" ? "Use quando não há mais nada a lançar nesta obra. O resultado (orçado × realizado) fica congelado como está agora, e a OS deixa de receber RDO e pedido de compra."
              : order.status === "encerrada" ? "A OS volta para concluída e o resultado volta a ser calculado com o que for lançado."
              : !forward && order.status === "concluida" ? "A OS volta para execução e as parcelas de depois da conclusão voltam a aguardar."
                : `A OS volta para "${ORDER_STATUS_LABEL[target]}".`;

  return (
    <Dialog open onOpenChange={(isOpen) => { if (!isOpen) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{moveLabel(order.status, target)}: {order.number}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={submit}>
          {scheduling && (
            <div className="grid sm:grid-cols-2 gap-3">
              <div><Label>Início previsto <span>*</span></Label>
                <CalendarPicker mode="single" name="plannedStart" className="mt-1 w-full" value={plannedStart} placeholder="Escolha o dia" fromYear={2024} toYear={2040}
                  onValueChange={(_, value) => setPlannedStart(String(value ?? ""))} /></div>
              <div><Label>Término previsto</Label>
                <CalendarPicker mode="single" name="plannedEnd" className="mt-1 w-full" value={plannedEnd} placeholder="Opcional" fromYear={2024} toYear={2040}
                  onValueChange={(_, value) => setPlannedEnd(String(value ?? ""))} /></div>
            </div>
          )}
          {(starting || finishing) && (
            <div><Label>{starting ? "Dia em que começou" : "Dia em que terminou"}</Label>
              <CalendarPicker mode="single" name="moveDate" className="mt-1 w-full sm:w-1/2" value={date} fromYear={2024} toYear={2040}
                onValueChange={(_, value) => setDate(String(value ?? "") || todayIso())} /></div>
          )}
          {missingChecks.length > 0 && (
            <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <p className="flex items-center gap-1.5 font-medium"><Icon name="triangle-alert" className="w-4 h-4 shrink-0" /> A mobilização não foi toda conferida</p>
              <p className="mt-1 text-xs">Falta{missingChecks.length === 1 ? "" : "m"} {missingChecks.length} {missingChecks.length === 1 ? "item" : "itens"}:</p>
              <ul className="mt-1 list-disc pl-5 text-xs">{missingChecks.map((item, index) => <li key={item.id ?? index}>{item.title}</li>)}</ul>
              <p className="mt-1 text-xs">Dá para iniciar assim mesmo; o que falta continua na folha da OS para marcar depois.</p>
            </div>
          )}
          {finishing && (
            <div><Label htmlFor="conclusionNotes">Como foi a entrega (opcional)</Label>
              <Textarea id="conclusionNotes" className="mt-1" rows={3} maxLength={5000} value={conclusionNotes} onChange={(event) => setConclusionNotes(event.target.value)}
                placeholder="Ex.: entregue sem pendências; cliente assinou o termo de aceite" /></div>
          )}
          <div><Label htmlFor="moveNote">{cancelling ? "Motivo" : "Observação (opcional)"}{cancelling && <span> *</span>}</Label>
            <Textarea id="moveNote" className="mt-1" rows={2} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></div>
          {error && <p className="text-red-500 text-sm">{error}</p>}
          {slide ? (
            <div className="grid gap-3">
              <SlideConfirm label={slide} pending={isPending} onConfirm={send} />
              <Button type="button" variant="outline" className="w-full sm:w-fit sm:justify-self-end" onClick={onClose}>Voltar</Button>
            </div>
          ) : (
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>Voltar</Button>
              <Button type="submit" disabled={isPending}>{isPending ? "Salvando..." : moveLabel(order.status, target)}</Button>
            </DialogFooter>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
