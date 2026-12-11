import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input as ShadInput } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import CalendarPicker from "@/components/general-components/Calendar";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Icon from "@/components/general-components/Icon";
import StatusBadge from "@/components/general-components/StatusBadge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { EntityBadge } from "@/components/general-components/EntitySelect";
import { cn } from "@/lib/utils";
import { COMMERCIAL_ABILITY, commercialApi, dateBr, errorMessage, money } from "../-shared/commercial";
import {
  CONTRACTS_KEY, CONTRACT_KEY, Contract, ContractClassSlot, ContractInstallment, ContractStatus, ContractStatusBadge,
  RecordStatusBadge, dueRuleText, pctBr, workText,
} from "../-shared/contracts";
import { BillDialog, CustomerOrderCard, MeasurementBillDialog } from "../-shared/billing";
import { RETENTION_TAXES, RetentionRates } from "../-shared/retentions";
import { SwitchToMeasurementDialog, WorkMeasurementsSection } from "./-WorkMeasurements";
import { ProgressMeasurementsSection } from "./-ProgressMeasurements";
import { NumField } from "../-shared/commercial";
import { DocumentPaper } from "../-shared/document";
import { CancelImpactNotes, useCancelImpact } from "../-shared/cancel-sale";
import { KIND_LABEL, formatCnpj } from "../-shared/proposals";
import { docLabel } from "@/utils/documento";
import VagasDoItem, { useContractReservations } from "@/pages/_authenticated/treinamentos/_turmas/-empresas/VagasDoItem";
import { useBotContext } from "@/pages/_authenticated/bots/-shared/bot-chat";
import { ContractFiscalCard, contractFiscalKey } from "../../financeiro/_notas/-shared/ContractFiscal";

export const Route = createFileRoute("/_authenticated/comercial/_contratos/contratos_/$contractId")({
  component: ContractPage,
  // ?cancelar=1: vem do menu da proposta aceita e já abre a confirmação de cancelar a venda
  validateSearch: (search: Record<string, unknown>): { cancelar?: boolean } => (search.cancelar === true || search.cancelar === "1" || search.cancelar === 1 ? { cancelar: true } : {}),
});

const dateTime = (value?: string | null) => (value ? new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
const cpfBr = (cpf?: string) => (cpf && cpf.length === 11 ? cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : cpf ?? "");

function ContractPage() {
  const { contractId } = Route.useParams();
  const { can } = useVerify();
  const queryClient = useQueryClient();
  const [billing, setBilling] = useState<ContractInstallment | null>(null);
  const [measuring, setMeasuring] = useState<NonNullable<Contract["rentals"]>[number] | null>(null);
  const [creatingClass, setCreatingClass] = useState<ContractClassSlot | null>(null);
  const [document, setDocument] = useState<string | null>(null);
  const [statusTarget, setStatusTarget] = useState<ContractStatus | null>(null);
  const [switching, setSwitching] = useState(false);
  const [dates, setDates] = useState<{ startDate: string | null; endDate: string | null; notes: string }>({ startDate: null, endDate: null, notes: "" });

  const { data: contract, isLoading, error } = useQuery({
    queryKey: [CONTRACT_KEY, contractId],
    queryFn: () => commercialApi.get<Contract>(`contracts/${contractId}`),
  });
  // bots nas páginas: o bot sabe qual registro está aberto ("este", "esta")
  useBotContext({ entity: "contrato", id: Number(contractId) || undefined, label: "Contrato", title: contract ? `${contract.number} · ${contract.title}` : undefined });
  const { data: reservations } = useContractReservations(Number(contractId), Boolean(contract?.classes.length) && (can("list_classes") || can("list_comercial")));
  useEffect(() => { if (contract) setDates({ startDate: contract.startDate, endDate: contract.endDate, notes: contract.notes ?? "" }); }, [contract]);
  const { cancelar } = Route.useSearch();
  const navigate = useNavigate();
  useEffect(() => {
    if (!cancelar || !contract) return;
    if (contract.status === "vigente" && can(`update_${COMMERCIAL_ABILITY}`)) setStatusTarget("cancelado");
    navigate({ to: "/comercial/contratos/$contractId", params: { contractId }, search: {}, replace: true });
  }, [cancelar, contract, contractId, can, navigate]);

  const apply = (result: Contract) => {
    queryClient.setQueryData([CONTRACT_KEY, contractId], result);
    queryClient.invalidateQueries({ queryKey: [CONTRACTS_KEY] });
    // faturar e desfazer mudam o "Com nota" do card de notas (NF registrada à mão conta)
    queryClient.invalidateQueries({ queryKey: contractFiscalKey(Number(contractId)) });
    // o que mudou aqui também muda em Contas a Receber
    queryClient.invalidateQueries({ predicate: (query) => String(query.queryKey[0] ?? "").startsWith("list") });
  };
  const fail = (title: string) => (err: unknown) => toast({ title, description: errorMessage(err), variant: "destructive" });

  const { mutate: saveDates, isPending: saving } = useMutation({
    mutationFn: () => commercialApi.put<Contract>(`contracts/${contractId}`, dates),
    onSuccess: (result) => { apply(result); toast({ title: "Venda atualizada", variant: "success" }); },
    onError: fail("Não foi possível salvar"),
  });
  const { mutate: unbill } = useMutation({
    mutationFn: (installment: ContractInstallment) => commercialApi.post<Contract>(`contracts/${contractId}/installments/${installment.id}/unbill`),
    onSuccess: (result) => { apply(result); toast({ title: "Faturamento desfeito", description: "O título saiu do Contas a Receber.", variant: "success" }); },
    onError: fail("Não foi possível desfazer"),
  });
  const { mutate: unbillMeasurement } = useMutation({
    mutationFn: (measurementId: number) => commercialApi.post<Contract>(`contracts/${contractId}/measurements/${measurementId}/unbill`),
    onSuccess: (result) => { apply(result); toast({ title: "Medição desfeita", description: "A conta a receber foi cancelada e os períodos voltaram a pendentes.", variant: "success" }); },
    onError: fail("Não foi possível desfazer"),
  });
  const { mutate: loadDocument, isPending: loadingDocument } = useMutation({
    mutationFn: () => commercialApi.get<{ html: string }>(`contracts/${contractId}/document`),
    onSuccess: (result) => setDocument(result.html),
    onError: fail("Não foi possível abrir o documento"),
  });

  if (!can(`view_${COMMERCIAL_ABILITY}`)) return null;
  if (error) return <div className="p-4"><p className="text-destructive font-medium">Erro: {errorMessage(error)}</p><Link to="/comercial/propostas" className="underline text-sm">Voltar para as propostas</Link></div>;
  if (isLoading || !contract) return <div className="grid gap-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-24 w-full" /><Skeleton className="h-64 w-full" /></div>;

  const canUpdate = can(`update_${COMMERCIAL_ABILITY}`);
  const canBill = can("create_financeiro");
  const canUnbill = can("inactive_financeiro");
  const active = contract.status === "vigente";
  const signer = contract.signer;
  const dirty = dates.startDate !== contract.startDate || dates.endDate !== contract.endDate || dates.notes !== (contract.notes ?? "");

  return (
    <>
      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-3">
        <div className="min-w-0">
          {contract.proposal
            ? <Link to="/comercial/propostas/$proposalId" params={{ proposalId: String(contract.proposal.id) }} className="text-xs text-muted-foreground hover:underline inline-flex items-center gap-1"><Icon name="arrow-left" className="w-3 h-3" /> Proposta {contract.proposal.number}</Link>
            : <Link to="/comercial/propostas" className="text-xs text-muted-foreground hover:underline inline-flex items-center gap-1"><Icon name="arrow-left" className="w-3 h-3" /> Propostas</Link>}
          <p className="text-xs text-muted-foreground mt-1">Venda fechada</p>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <h1 className="text-xl font-bold tabular-nums">{contract.number}</h1>
            <ContractStatusBadge status={contract.status} />
            <EntityBadge id={contract.entityId} />
          </div>
          <p className="text-sm text-muted-foreground truncate">{contract.customer.name} · {contract.title} · {KIND_LABEL[contract.kind]}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {contract.hasDocument && <Button type="button" variant="outline" disabled={loadingDocument} onClick={() => loadDocument()}><Icon name="file-text" className="w-4 h-4 mr-1" /> Ver o documento aceito</Button>}
          {canUpdate && active && <Button type="button" variant="outline" onClick={() => setStatusTarget("concluido")}><Icon name="check" className="w-4 h-4 mr-1" /> Concluir</Button>}
          {canUpdate && active && <Button type="button" variant="ghost" onClick={() => setStatusTarget("cancelado")}>Cancelar a venda</Button>}
          {canUpdate && !active && <Button type="button" variant="outline" onClick={() => setStatusTarget("vigente")}>Reabrir</Button>}
        </div>
      </div>

      {contract.statusNote && !active && <p className="mt-3 rounded-md border px-3 py-2 text-sm text-muted-foreground">Observação: {contract.statusNote}</p>}

      {/* OS concluída e tudo faturado: só a sugestão, a conclusão continua manual */}
      {contract.closingHint && active && (
        <div role="status" className="mt-3 rounded-lg border border-green-300 bg-green-50 dark:bg-green-950 px-3 py-2 flex flex-col sm:flex-row sm:items-center gap-2 text-sm text-green-900 dark:text-green-100">
          <p className="flex-1"><Icon name="circle-check" className="w-4 h-4 inline mr-1 -mt-0.5" /><b>Tudo faturado. Concluir o contrato?</b> {contract.serviceOrder ? "A OS terminou e todas as parcelas têm nota." : "Todas as parcelas têm nota."} O que falta receber continua em Contas a Receber.</p>
          {canUpdate && <Button type="button" size="sm" onClick={() => setStatusTarget("concluido")}><Icon name="check" className="w-4 h-4 mr-1" /> Concluir o contrato</Button>}
        </div>
      )}

      {/* a conta fecha: recebido + retido + caução a liberar + a receber = faturado */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 my-4">
        <Stat label={contract.billingMode === "periodo" ? "Valor previsto" : "Valor da venda"} value={money(contract.value)} />
        <Stat label="Faturado (com nota)" value={money(contract.billed)} hint={(contract.depositHeld ?? 0) > 0 ? `inclui ${money(contract.depositHeld)} de caução retida` : undefined} />
        <Stat label="Recebido" value={money(contract.received)} />
        <Stat label="Retido (impostos)" value={money(contract.retained ?? 0)} hint={(contract.retained ?? 0) > 0 ? "recolhido pelo cliente" : undefined} />
        <Stat label={contract.billingMode === "medicao" ? "Saldo a medir" : "A faturar"} value={money(contract.toBill)} highlight={contract.toBill > 0.005 && active} />
      </div>

      <div className="grid xl:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
        <div className="grid gap-4 min-w-0">
          {contract.billingMode === "periodo" && (
            <section className="rounded-card border bg-card p-4">
              <h2 className="font-semibold">Ordens de locação e medições</h2>
              <p className="text-xs text-muted-foreground">Locação é cobrada por medição: cada período vencido, as avarias e o frete viram um boletim (BM) com a nota fiscal e a conta a receber. Prorrogar é só continuar faturando.</p>
              {(contract.rentals ?? []).length === 0 && <p className="mt-3 text-sm text-muted-foreground">Nenhuma ordem de locação nesta venda.</p>}
              <div className="mt-2 divide-y">
                {(contract.rentals ?? []).map((rental) => (
                  <div key={rental.id} className="py-3 grid gap-2 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p>
                        <Link to="/suprimentos/locacoes/$rentalId" params={{ rentalId: String(rental.id) }} className="font-semibold tabular-nums underline">{rental.number}</Link>
                        <span className="text-muted-foreground"> · {money(rental.ratePerPeriod)} por {rental.period === "mes" ? "mês" : rental.period}{rental.billing === "unico" ? " (pagamento único)" : ""} · {rental.expectedEnd ? `até ${dateBr(rental.expectedEnd)}` : "até devolver"}{rental.billedUntil ? ` · faturado até ${dateBr(rental.billedUntil)}` : ""}</span>
                      </p>
                      {rental.pending.length > 0 && active && canBill && (
                        <Button type="button" size="sm" onClick={() => setMeasuring(rental)}><Icon name="receipt" className="w-4 h-4 mr-1" /> Faturar medição ({money(rental.pendingValue)})</Button>
                      )}
                    </div>
                    {rental.pending.length > 0
                      ? <ul className="rounded border divide-y">{rental.pending.map((line, index) => <li key={index} className="px-3 py-1 flex justify-between gap-3"><span>{line.description}</span><span className="tabular-nums">{money(line.value)}</span></li>)}</ul>
                      : <p className="text-xs text-muted-foreground">Nada a faturar agora{rental.openPeriod ? `: o período em curso fecha em ${dateBr(rental.openPeriod.end)}` : rental.status === "reservada" ? ": ainda não foi entregue" : ""}.</p>}
                  </div>
                ))}
              </div>
              {(contract.measurements ?? []).length > 0 && (
                <>
                  <h3 className="mt-3 font-medium text-sm">Medições faturadas</h3>
                  <div className="mt-1 divide-y">
                    {(contract.measurements ?? []).map((m) => (
                      <div key={m.id} className="py-2 flex flex-col lg:flex-row lg:items-center gap-1 lg:gap-4 text-sm">
                        <div className="lg:w-56"><p className="font-medium tabular-nums">{m.label}{m.rentalNumber ? ` · ${m.rentalNumber}` : ""}</p><p className="text-xs text-muted-foreground">{m.periodStart ? `${dateBr(m.periodStart)} a ${dateBr(m.periodEnd)}` : ""}</p></div>
                        <div className="lg:w-32 font-semibold tabular-nums">{money(m.value)}</div>
                        <div className="flex-1 min-w-0">
                          {m.record ? (
                            <p><RecordStatusBadge status={m.record.status} paid={m.record.paid} />{" "}
                              NF {m.record.invoiceNumber} de {dateBr(m.record.invoiceIssuedAt)} · vence em {dateBr(m.record.dueDate)}{m.record.paidAt ? ` · pago em ${dateBr(m.record.paidAt)}` : ""}</p>
                          ) : <p className="text-muted-foreground">Sem valor a cobrar (coberta pela caução)</p>}
                        </div>
                        <div className="flex gap-1 shrink-0">
                          {m.record && !m.record.paid && canUnbill && (
                            <ConfirmDialog title={`Desfazer a ${m.label}?`} description="A conta a receber desta medição é cancelada e os períodos e cobranças dela voltam a ficar pendentes. Só a medição mais nova de cada OL pode ser desfeita."
                              onConfirm={() => unbillMeasurement(m.id)}>
                              <Button type="button" variant="ghost" size="sm">Desfazer</Button>
                            </ConfirmDialog>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          )}

          {contract.billingMode === "medicao" && contract.measurementPlan && contract.works && (
            <WorkMeasurementsSection contract={contract} canUpdate={canUpdate} canBill={canBill} canUnbill={canUnbill} onDone={apply} />
          )}

          {contract.billingMode !== "medicao" && (contract.billingMode !== "periodo" || contract.installments.length > 0) && <section className="rounded-card border bg-card p-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div>
                <h2 className="font-semibold">Parcelas</h2>
                <p className="text-xs text-muted-foreground">Registrar a nota fiscal de uma parcela cria a conta a receber dela, com baixa manual no financeiro. Várias parcelas podem ir na mesma nota.</p>
              </div>
              {contract.workProgress && contract.installments.some((i) => i.dueRule === "percentual_obra") && (
                <p className="shrink-0 text-sm"><span className="text-muted-foreground">Avanço da obra:</span> <b className="tabular-nums">{contract.workProgress.percent === null ? "sem RDO fechado" : pctBr(contract.workProgress.percent)}</b>
                  {contract.workProgress.date && <span className="block text-xs text-muted-foreground sm:text-right">último RDO fechado em {dateBr(contract.workProgress.date)}</span>}</p>
              )}
            </div>
            {contract.installments.length === 0 && <p className="mt-3 text-sm text-muted-foreground">A proposta foi aceita sem condições de pagamento.</p>}
            <div className="mt-2 divide-y">
              {contract.installments.map((installment) => (
                <div key={installment.id} className="py-3 flex flex-col lg:flex-row lg:items-center gap-2 lg:gap-4 text-sm">
                  <div className="lg:w-56">
                    <p className="font-medium">{installment.total > 1 ? `Parcela ${installment.number}/${installment.total}` : "Pagamento único"}{installment.description ? ` · ${installment.description}` : ""}
                      {installment.billedEarly && (
                        <Tooltip>
                          <TooltipTrigger asChild><span tabIndex={0} className="ml-1.5 inline-flex align-middle"><StatusBadge tone="warning" pulse={false}>adiantada</StatusBadge></span></TooltipTrigger>
                          <TooltipContent className="max-w-xs">{installment.billedEarlyReason ? `Adiantada: ${installment.billedEarlyReason}` : "Faturada antes da condição combinada"}</TooltipContent>
                        </Tooltip>
                      )}</p>
                    <p className="text-xs text-muted-foreground">Combinado: {dueRuleText(installment)}</p>
                    {installment.work && !installment.record && (
                      <p className={cn("text-xs", installment.work.reached ? "text-green-700 dark:text-green-400" : "text-muted-foreground")}>{workText(installment.work)}</p>
                    )}
                  </div>
                  <div className="lg:w-32 font-semibold tabular-nums">{money(installment.value)}
                    {installment.depositValue ? <span className="block text-xs font-normal text-muted-foreground">caução {money(installment.depositValue)}</span> : null}</div>
                  <div className="flex-1 min-w-0">
                    {installment.record ? (
                      <p>
                        <RecordStatusBadge status={installment.record.status} paid={installment.record.paid} />{" "}
                        NF {installment.record.invoiceNumber} de {dateBr(installment.record.invoiceIssuedAt)} · vence em {dateBr(installment.record.dueDate)}
                        {installment.record.netValue != null && installment.record.netValue < installment.value ? ` · líquido ${money(installment.record.netValue)}` : ""}
                        {installment.record.paidAt ? ` · pago em ${dateBr(installment.record.paidAt)}` : ""}
                        {!installment.record.hasInvoiceFile && <span className="block text-xs text-muted-foreground">Arquivo da nota ainda não anexado (anexe em Contas a Receber).</span>}
                      </p>
                    ) : (
                      <p className="text-muted-foreground">Ainda sem nota fiscal · vencimento sugerido {dateBr(installment.suggestedDue)}
                        {installment.waitingFor && <span className="block text-xs">Espera {installment.waitingFor}: faturar agora é adiantar (pede o motivo).</span>}</p>
                    )}
                  </div>
                  <div className="flex gap-1 shrink-0">
                    {!installment.record && active && canBill && (
                      <Button type="button" size="sm" variant={installment.waitingFor ? "outline" : "default"} onClick={() => setBilling(installment)}>
                        <Icon name={installment.waitingFor ? "fast-forward" : "receipt"} className="w-4 h-4 mr-1" /> {installment.waitingFor ? "Adiantar" : "Faturar"}</Button>
                    )}
                    {installment.record && !installment.record.paid && canUnbill && (
                      <ConfirmDialog title="Desfazer o faturamento desta parcela?" description="A conta a receber desta parcela é cancelada e a parcela volta a ficar sem nota. Use quando a nota foi lançada errada."
                        onConfirm={() => unbill(installment)}>
                        <Button type="button" variant="ghost" size="sm">Desfazer</Button>
                      </ConfirmDialog>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {contract.billed > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">A baixa do pagamento é feita em <Link to="/financeiro/receber" className="underline">Financeiro → Contas a Receber</Link>.</p>
            )}
          </section>}

          {contract.kind === "servico" && contract.billingMode === "parcelas" && contract.status !== "cancelado" && (
            <ProgressMeasurementsSection contract={contract} canUpdate={canUpdate} />
          )}

          {contract.classes.length > 0 && (
            <section className="rounded-card border bg-card p-4">
              <h2 className="font-semibold">Treinamentos do contrato</h2>
              <p className="text-xs text-muted-foreground">Cada item pode virar uma turma fechada (só do cliente) ou usar vagas de turmas abertas que já estão no site. Nos dois casos os alunos não pagam nada: quem cobra é esta venda, e o certificado sai com a empresa.</p>
              <div className="mt-2 divide-y">
                {contract.classes.map((slot) => {
                  const wanted = Math.max(1, Math.ceil(slot.quantity));
                  // vagas todas reservadas em turmas abertas: não precisa de turma fechada
                  const seatOption = reservations?.slots.find((s) => s.index === slot.index);
                  const coveredByOpenClasses = Boolean(seatOption && seatOption.reserved > 0 && seatOption.missing === 0);
                  return (
                    <div key={slot.index} className="py-3 flex flex-col lg:flex-row lg:items-start gap-2 lg:gap-4 text-sm">
                      <div className="flex-1 min-w-0">
                        <p className="font-medium">{slot.description}</p>
                        <p className="text-xs text-muted-foreground">
                          {[`${wanted} turma${wanted === 1 ? "" : "s"}`, slot.students ? `${slot.students} alunos` : "", slot.workload ? `${slot.workload} h` : "", slot.dates, slot.location].filter(Boolean).join(" · ")}
                        </p>
                        {slot.classes.map((klass) => (
                          <p key={klass.id} className="mt-1">
                            <Icon name="graduation-cap" className="w-3 h-3 inline mr-1" />
                            <Link to="/treinamentos/turmas/$turmaId" params={{ turmaId: String(klass.id) }} className="underline">{klass.name}</Link>
                            {klass.initialDate ? ` · ${dateBr(klass.initialDate)}` : ""}{klass.inactiveAt ? " · inativa" : ""}
                          </p>
                        ))}
                        <VagasDoItem contractId={contract.id} index={slot.index} disabled={contract.status === "cancelado"} />
                      </div>
                      {contract.status !== "cancelado" && slot.courseId && slot.classes.length < wanted && !coveredByOpenClasses && can("create_classes") && (
                        <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => setCreatingClass(slot)}>
                          <Icon name="plus" className="w-4 h-4 mr-1" /> Criar turma fechada
                        </Button>
                      )}
                      {!slot.courseId && <span className="text-xs text-muted-foreground shrink-0">Item sem curso: crie a turma em Treinamentos → Turmas.</span>}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {(contract.otherClasses?.length ?? 0) > 0 && (
            <section className="rounded-card border bg-card p-4">
              <h2 className="font-semibold">Turmas ligadas a esta venda</h2>
              <p className="text-xs text-muted-foreground">Ligadas pela própria turma (venda rápida ou "ligar a uma venda"), fora dos itens acima.</p>
              <div className="mt-2 grid gap-1 text-sm">
                {contract.otherClasses!.map((klass) => (
                  <p key={klass.id}>
                    <Icon name="graduation-cap" className="w-3 h-3 inline mr-1" />
                    <Link to="/treinamentos/turmas/$turmaId" params={{ turmaId: String(klass.id) }} className="underline">{klass.name}</Link>
                    {klass.initialDate ? ` · ${dateBr(klass.initialDate)}` : ""}{klass.inactiveAt ? " · inativa" : ""}
                  </p>
                ))}
              </div>
            </section>
          )}

          <section className="rounded-card border bg-card p-4 grid gap-3">
            <h2 className="font-semibold">Execução</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <div><Label className="text-xs">Início</Label>
                <CalendarPicker mode="single" name="startDate" className="mt-1 w-full" value={dates.startDate} disabled={!canUpdate} placeholder="A definir" fromYear={2024} toYear={2040}
                  onValueChange={(_, value) => setDates((d) => ({ ...d, startDate: value }))} /></div>
              <div><Label className="text-xs">Conclusão</Label>
                <CalendarPicker mode="single" name="endDate" className="mt-1 w-full" value={dates.endDate} disabled={!canUpdate} placeholder="A definir" fromYear={2024} toYear={2040}
                  onValueChange={(_, value) => setDates((d) => ({ ...d, endDate: value }))} />
                <p className="text-xs text-muted-foreground mt-1">Usada para sugerir o vencimento das parcelas "após a conclusão".</p></div>
            </div>
            <div><Label htmlFor="contractNotes" className="text-xs">Observações internas</Label>
              <Textarea id="contractNotes" className="mt-1" rows={3} value={dates.notes} disabled={!canUpdate} onChange={(event) => setDates((d) => ({ ...d, notes: event.target.value }))} /></div>
            {canUpdate && <div><Button type="button" disabled={!dirty || saving} onClick={() => saveDates()}>{saving ? "Salvando..." : "Salvar"}</Button></div>}
          </section>
        </div>

        <aside className="grid gap-4">
          <CustomerOrderCard contractId={contract.id} order={contract.customerOrder} canEdit={canUpdate} onSaved={apply} />
          <RetentionRatesCard contract={contract} canEdit={canUpdate} onSaved={apply} />
          <ContractFiscalCard contractId={contract.id} />
          <section className="rounded-card border bg-card p-4 text-sm grid gap-1">
            <h2 className="font-semibold text-base">Cliente</h2>
            <p className="font-medium">{contract.customer.corporateName}</p>
            <p className="text-muted-foreground">{docLabel(contract.customer.cnpj)} {formatCnpj(contract.customer.cnpj)}</p>
            <p className="text-muted-foreground">{[contract.customer.email, contract.customer.phone].filter(Boolean).join(" · ")}</p>
            {contract.proposal && (
              <p className="mt-2">Proposta <Link to="/comercial/propostas/$proposalId" params={{ proposalId: String(contract.proposal.id) }} className="underline font-medium">{contract.proposal.number}</Link></p>
            )}
          </section>
          <section className="rounded-card border bg-card p-4 text-sm grid gap-1">
            <h2 className="font-semibold text-base">Aceite</h2>
            <p>Em {dateTime(contract.acceptedAt)}</p>
            {signer?.manual ? (
              <p className="text-muted-foreground">Registrado manualmente no sistema{signer.note ? `: ${signer.note}` : "."}</p>
            ) : signer ? (
              <>
                <p className="font-medium">{signer.name}</p>
                <p className="text-muted-foreground">{[signer.role, signer.cpf ? `CPF ${cpfBr(signer.cpf)}` : "", signer.email].filter(Boolean).join(" · ")}</p>
                <p className="text-xs text-muted-foreground break-all">
                  Aceite eletrônico pelo link · IP {signer.ip ?? "não registrado"} · {signer.codeVerified ? "código confirmado por e-mail" : "sem confirmação por código"}
                </p>
              </>
            ) : null}
            {contract.documentHash && <p className="text-xs text-muted-foreground break-all mt-1">Documento: {contract.documentHash}</p>}
          </section>
        </aside>
      </div>

      {billing && <BillDialog contract={contract} installment={billing} others={contract.installments.filter((i) => !i.record && i.id !== billing.id)} onClose={() => setBilling(null)} onDone={apply} />}
      {measuring && <MeasurementBillDialog contract={contract} rental={measuring} lines={measuring.pending} onClose={() => setMeasuring(null)} onDone={apply} />}
      {switching && <SwitchToMeasurementDialog contract={contract} steps={contract.scheduleSteps ?? []} onClose={() => setSwitching(false)} onDone={apply} />}
      {creatingClass && <ClassDialog contract={contract} slot={creatingClass} onClose={() => setCreatingClass(null)} onDone={apply} />}
      {statusTarget && <StatusDialog contract={contract} target={statusTarget} onClose={() => setStatusTarget(null)} onDone={apply} />}
      <Dialog open={document !== null} onOpenChange={(open) => { if (!open) setDocument(null); }}>
        <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Documento aceito — {contract.number}</DialogTitle>
            <DialogDescription>Exatamente o que o cliente leu e aceitou. Não pode ser alterado.</DialogDescription>
          </DialogHeader>
          {document !== null && <DocumentPaper html={document} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Stat({ label, value, highlight, hint }: { label: string; value: string; highlight?: boolean; hint?: string }) {
  return (
    <div className={cn("rounded-lg border px-3 py-2", highlight && "border-amber-400 bg-amber-50 dark:bg-amber-950")}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ClassDialog({ contract, slot, onClose, onDone }: { contract: Contract; slot: ContractClassSlot; onClose: () => void; onDone: (contract: Contract) => void }) {
  const [form, setForm] = useState<{ name: string; initialDate: string | null; finalDate: string | null }>({ name: `${slot.description} — ${contract.customer.name}`.slice(0, 100), initialDate: null, finalDate: null });
  const [error, setError] = useState("");
  const { mutate, isPending } = useMutation({
    mutationFn: () => commercialApi.post<Contract>(`contracts/${contract.id}/classes/${slot.index}`, form),
    onSuccess: (result) => { onDone(result); toast({ title: "Turma fechada criada", description: "Complete os dados e inscreva os alunos em Treinamentos → Turmas.", variant: "success" }); onClose(); },
    onError: (err) => setError(errorMessage(err)),
  });
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Criar turma fechada</DialogTitle>
          <DialogDescription>A turma nasce ligada a {contract.customer.name}, fora do site e sem venda. Os demais dados você completa em Treinamentos → Turmas.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); if (form.name.trim().length < 2) return setError("Informe o nome da turma"); setError(""); mutate(); }}>
          <div><Label htmlFor="className">Nome da turma <span>*</span></Label>
            <ShadInput id="className" className="mt-1" value={form.name} maxLength={100} onChange={(event) => setForm((f) => ({ ...f, name: event.target.value }))} /></div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><Label>Início</Label>
              <CalendarPicker mode="single" name="initialDate" className="mt-1 w-full" value={form.initialDate} placeholder="A definir" fromYear={2024} toYear={2040} onValueChange={(_, value) => setForm((f) => ({ ...f, initialDate: value }))} /></div>
            <div><Label>Término</Label>
              <CalendarPicker mode="single" name="finalDate" className="mt-1 w-full" value={form.finalDate} placeholder="A definir" fromYear={2024} toYear={2040} onValueChange={(_, value) => setForm((f) => ({ ...f, finalDate: value }))} /></div>
          </div>
          {slot.dates && <p className="text-xs text-muted-foreground">Datas previstas na proposta: {slot.dates}</p>}
          {error && <p className="text-red-500 text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>{isPending ? "Criando..." : "Criar turma"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const STATUS_TEXT: Record<ContractStatus, { title: string; description: string; action: string }> = {
  concluido: { title: "Concluir o contrato", description: "Marca o serviço ou treinamento como entregue. Contrato concluído não recebe faturamento novo; os títulos já lançados continuam no financeiro.", action: "Concluir" },
  cancelado: { title: "Cancelar a venda", description: "A proposta continua aceita no histórico, e dá para reabrir a venda depois.", action: "Cancelar a venda" },
  vigente: { title: "Reabrir o contrato", description: "O contrato volta a ficar vigente e pode receber faturamento.", action: "Reabrir" },
};

function StatusDialog({ contract, target, onClose, onDone }: { contract: Contract; target: ContractStatus; onClose: () => void; onDone: (contract: Contract) => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [cancelReceivables, setCancelReceivables] = useState(true);
  const cancelling = target === "cancelado";
  const { data: impact, isLoading: loadingImpact } = useCancelImpact(cancelling ? contract.id : null);
  const text = STATUS_TEXT[target];
  const { mutate, isPending } = useMutation({
    mutationFn: () => commercialApi.patch<Contract>(`contracts/status/${contract.id}`, { status: target, note, ...(cancelling ? { cancelReceivables } : {}) }),
    onSuccess: (result) => { onDone(result); toast({ title: cancelling ? "Venda cancelada" : "Contrato atualizado", variant: "success" }); onClose(); },
    onError: (err) => setError(errorMessage(err)),
  });
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{text.title} {contract.number}</DialogTitle>
          <DialogDescription>{text.description}</DialogDescription>
        </DialogHeader>
        {cancelling && <CancelImpactNotes impact={impact} loading={loadingImpact} cancelReceivables={cancelReceivables} onCancelReceivables={setCancelReceivables} />}
        <div><Label htmlFor="statusNote">Observação (opcional)</Label>
          <Textarea id="statusNote" className="mt-1" rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></div>
        {error && <p className="text-red-500 text-sm">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Voltar</Button>
          <Button type="button" variant={cancelling ? "destructive" : "default"} disabled={isPending || (cancelling && loadingImpact)} onClick={() => mutate()}>{text.action}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Alíquotas que o cliente costuma reter na nota: viram a sugestão ao registrar cada nota desta venda. */
function RetentionRatesCard({ contract, canEdit, onSaved }: { contract: Contract; canEdit: boolean; onSaved: (contract: Contract) => void }) {
  const [editing, setEditing] = useState(false);
  const [rates, setRates] = useState<RetentionRates>(contract.retentionRates ?? {});
  const saved = Object.entries(contract.retentionRates ?? {}).filter(([, v]) => (v ?? 0) > 0);
  const { mutate, isPending } = useMutation({
    mutationFn: () => commercialApi.put<Contract>(`contracts/${contract.id}/retention-rates`, { rates }),
    onSuccess: (result) => { onSaved(result); setEditing(false); toast({ title: "Retenções do cliente salvas", variant: "success" }); },
    onError: (err) => toast({ title: "Não foi possível salvar", description: errorMessage(err), variant: "destructive" }),
  });
  return (
    <section className="rounded-card border bg-card p-4 text-sm" aria-label="Retenções do cliente">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-base">Retenções do cliente</h2>
          <p className="text-xs text-muted-foreground">Impostos que este cliente retém na nota. Viram a sugestão ao registrar cada nota.</p>
        </div>
        {canEdit && !editing && <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => { setRates(contract.retentionRates ?? {}); setEditing(true); }}><Icon name={saved.length ? "pencil" : "plus"} className="w-4 h-4 mr-1" /> {saved.length ? "Editar" : "Informar"}</Button>}
      </div>
      {!editing && (saved.length
        ? <p className="mt-3">{saved.map(([tax, rate]) => `${RETENTION_TAXES.find((t) => t.id === tax)?.name} ${String(rate).replace(".", ",")}%`).join(" · ")}</p>
        : <p className="mt-3 text-muted-foreground">Nenhuma retenção combinada.</p>)}
      {!editing && saved.length > 0 && contract.retentionRatesFrom && (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Sugestão: {contract.retentionRatesFrom}. Confirme ao registrar a primeira nota ou em Editar.</p>
      )}
      {editing && (
        <form className="mt-3 grid gap-2" onSubmit={(event) => { event.preventDefault(); mutate(); }}>
          {RETENTION_TAXES.map((tax) => (
            <div key={tax.id} className="grid grid-cols-[4.5rem_6.5rem_minmax(0,1fr)] items-center gap-2">
              <label htmlFor={`rate-${tax.id}`} className="font-medium">{tax.name}</label>
              <NumField id={`rate-${tax.id}`} kind="number" digits={2} suffix="%" value={rates[tax.id] ?? null} placeholder="—"
                onChange={(value) => setRates((r) => ({ ...r, [tax.id]: value }))} onEmpty={() => setRates((r) => { const next = { ...r }; delete next[tax.id]; return next; })} />
              <span className="text-xs text-muted-foreground truncate">{tax.hint}</span>
            </div>
          ))}
          <div className="flex gap-2 mt-1">
            <Button type="submit" size="sm" disabled={isPending}>{isPending ? "Salvando..." : "Salvar"}</Button>
            <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={() => setEditing(false)}>Cancelar</Button>
          </div>
        </form>
      )}
    </section>
  );
}
