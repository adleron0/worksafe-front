import { Link } from "@tanstack/react-router";
import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { get, post, put } from "@/services/api";
import { toast } from "@/hooks/use-toast";
import { useLoader } from "@/context/GeneralContext";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import Input from "@/components/general-components/Input";
import Select from "@/components/general-components/Select";
import CalendarPicker from "@/components/general-components/Calendar";
import { ApiError, Response } from "@/general-interfaces/api.interface";
import { IDefaultEntity } from "@/general-interfaces/defaultEntity.interface";
import { IFinancialRecord } from "../-interfaces/entity.interface";
import { formatCurrency, paymentMethodOptions, toDateInput } from "./options";
import Icon from "@/components/general-components/Icon";
import { FormPageGrid, FormSection, SummaryRow } from "@/components/general-components/FormPage";
import AccountSelect from "../../-shared/AccountSelect";
import { useChartAccounts, useCostCenters } from "../../-shared/financial";
import { EntityBadge, EntitySelect } from "@/components/general-components/EntitySelect";
import { AttachmentsDialog, PendingAttachment, PendingAttachments, sendPending, useAttachmentCount } from "../../-shared/attachments";

interface FormProps {
  formData: IFinancialRecord | null;
  setOpenForm: (open: boolean) => void;
  entity: IDefaultEntity;
}

interface FormState {
  customerId: string;
  description: string;
  value: number;
  netValue: number;
  dueDate: string;
  accrualDate: string;
  paymentMethod: string;
  installmentNumber: string;
  installmentTotal: string;
  invoiceNumber: string;
  invoiceIssuedAt: string;
  observations: string;
  chartAccountId: string;
  costCenterId: string;
  entityId: number | null;
}

const INVOICE_TYPES = "application/pdf,application/xml,text/xml,image/*";

const FinancialRecordsForm: React.FC<FormProps> = ({ formData, setOpenForm, entity }) => {
  const { showLoader, hideLoader } = useLoader();
  const queryClient = useQueryClient();
  const isEdit = Boolean(formData);
  // Cobrança de gateway espelha o provedor: aqui só entram NF e anotações.
  const gatewayOwned = isEdit && formData?.gateway !== "manual";
  const settled = formData?.status === "received";
  // conta que veio do faturamento de um contrato: cliente e valor vêm de lá (corrige-se desfazendo o faturamento)
  const fromContract = isEdit && !!formData?.contractId;

  const [state, setState] = useState<FormState>({
    customerId: formData?.customerId ? String(formData.customerId) : "",
    description: formData?.description ?? "",
    value: Number(formData?.value ?? 0),
    netValue: Number(formData?.netValue ?? 0),
    dueDate: toDateInput(formData?.dueDate),
    accrualDate: formData?.accrualDate ?? "",
    paymentMethod: formData?.paymentMethod ?? "transferencia",
    installmentNumber: formData?.installmentNumber ? String(formData.installmentNumber) : "",
    installmentTotal: formData?.installmentTotal ? String(formData.installmentTotal) : "",
    invoiceNumber: formData?.invoiceNumber ?? "",
    invoiceIssuedAt: toDateInput(formData?.invoiceIssuedAt),
    observations: formData?.observations ?? "",
    chartAccountId: formData?.chartAccountId ? String(formData.chartAccountId) : "",
    costCenterId: formData?.costCenterId ? String(formData.costCenterId) : "",
    entityId: formData?.entityId ?? null,
  });
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  const [attaching, setAttaching] = useState(false);
  const attachmentCount = useAttachmentCount("receivable", isEdit ? formData?.id : null);
  const [removeInvoice, setRemoveInvoice] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = (name: string, value: string | number | string[] | null) =>
    setState((prev) => ({ ...prev, [name]: Array.isArray(value) ? value[0] ?? "" : value ?? "" }));

  const { data: customers, isLoading: loadingCustomers } = useQuery<Response | undefined>({
    queryKey: ["optionsCustomers"],
    queryFn: () => get<Response>("customer", "", [
      { key: "limit", value: 100 },
      { key: "order-name", value: "asc" },
    ]),
    enabled: !gatewayOwned,
  });

  const { data: accounts } = useChartAccounts();
  const { data: costCenters } = useCostCenters();

  const validate = () => {
    const found: Record<string, string> = {};
    if (!gatewayOwned) {
      if (!state.customerId && !formData?.traineeId) found.customerId = "Selecione o cliente";
      if (!state.value || state.value <= 0) found.value = "Informe o valor";
      if (!state.dueDate) found.dueDate = "Informe o vencimento";
      const number = Number(state.installmentNumber || 0);
      const total = Number(state.installmentTotal || 0);
      if ((number && !total) || (!number && total)) found.installmentNumber = "Informe a parcela e o total";
      else if (number > total) found.installmentNumber = "Parcela maior que o total";
    }
    if (state.netValue && state.netValue > state.value && state.value > 0) found.netValue = "Líquido maior que o valor da nota";
    if (state.invoiceIssuedAt && !state.invoiceNumber.trim()) found.invoiceNumber = "Informe o número da NF";
    setErrors(found);
    return Object.keys(found).length === 0;
  };

  const payload = () => {
    // "" limpa o campo na API (o FormData não envia null).
    const invoice: Record<string, unknown> = {
      invoiceNumber: state.invoiceNumber.trim(),
      invoiceIssuedAt: state.invoiceIssuedAt,
      netValue: state.netValue > 0 ? state.netValue : "",
      description: state.description.trim(),
      observations: state.observations.trim(),
      chartAccountId: state.chartAccountId,
      costCenterId: state.costCenterId,
    };
    if (invoiceFile) invoice.invoiceFile = invoiceFile;
    else if (removeInvoice) invoice.invoiceUrl = "";
    if (gatewayOwned) return invoice;
    return {
      ...invoice,
      customerId: state.customerId,
      value: state.value,
      dueDate: state.dueDate,
      accrualDate: state.accrualDate || state.dueDate.slice(0, 7),
      paymentMethod: state.paymentMethod,
      installmentNumber: state.installmentNumber,
      installmentTotal: state.installmentTotal,
      // vazio = automático (o banco usa o CNPJ da origem ou o padrão)
      ...(state.entityId ? { entityId: state.entityId } : {}),
    };
  };

  const { mutate, isPending } = useMutation({
    mutationFn: async (data: Record<string, unknown>) => {
      showLoader("Salvando conta a receber...");
      if (isEdit) return put(entity.model, String(formData!.id), data);
      const created = await post<{ id: number }>(entity.model, "", data);
      // os anexos sobem depois que a conta existe
      if (created?.id && pending.length) {
        showLoader("Enviando os anexos...");
        return { failed: await sendPending("receivable", created.id, pending) };
      }
      return created;
    },
    onSuccess: (result) => {
      hideLoader();
      const failed = (result as { failed?: string[] } | undefined)?.failed ?? [];
      if (failed.length) toast({ title: "A conta foi salva, mas alguns anexos não subiram", description: `${failed.join(", ")}. Envie de novo pelo menu ⋯ → Anexos.`, variant: "destructive" });
      toast({ title: `${entity.name} ${isEdit ? "atualizada" : "cadastrada"}!`, variant: "success" });
      queryClient.invalidateQueries({ queryKey: [`list${entity.pluralName}`] });
      setOpenForm(false);
    },
    onError: (error: ApiError) => {
      hideLoader();
      toast({
        title: `Erro ao salvar ${entity.name.toLowerCase()}`,
        description: error.response?.data?.message || "Erro desconhecido.",
        variant: "destructive",
      });
    },
  });

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (validate()) mutate(payload());
  };

  const hint = (name: string) => errors[name] && <p className="text-red-500 text-sm mt-1">{errors[name]}</p>;
  const currentInvoice = !removeInvoice && !invoiceFile ? formData?.invoiceUrl : null;

  const customerName = (customers?.rows ?? []).find((c: { id: number; name: string }) => String(c.id) === state.customerId)?.name;
  const statusLabel = !isEdit ? "Nova" : formData?.inactiveAt ? "Inativa" : settled ? "Recebida" : "Em aberto";
  const net = state.netValue > 0 && state.netValue !== state.value ? state.netValue : null;

  return (
    <>
    {/* fora do <form>: o envio dos diálogos do painel não pode disparar o salvar da conta */}
    {isEdit && <AttachmentsDialog entity="receivable" id={attaching ? formData!.id : null} onClose={() => setAttaching(false)} />}
    <form onSubmit={handleSubmit}>
      <FormPageGrid aside={<>
        <section className="rounded-card border bg-card p-4 flex flex-col gap-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Resumo</p>
          <SummaryRow label="Valor" strong>{formatCurrency(state.value || 0)}</SummaryRow>
          {net !== null && <SummaryRow label="Líquido a receber">{formatCurrency(net)}</SummaryRow>}
          <SummaryRow label="Vencimento">{state.dueDate ? state.dueDate.split("-").reverse().join("/") : "—"}</SummaryRow>
          <SummaryRow label="Cliente">{gatewayOwned ? (formData?.customer?.name || formData?.trainee?.name || "—") : customerName ?? (formData?.trainee?.name || "—")}</SummaryRow>
          {state.installmentNumber && state.installmentTotal && <SummaryRow label="Parcela">{state.installmentNumber} de {state.installmentTotal}</SummaryRow>}
          <SummaryRow label="Situação">{statusLabel}</SummaryRow>
          {gatewayOwned && formData?.entity && <SummaryRow label="Empresa"><EntityBadge entity={formData.entity} /></SummaryRow>}
          {isEdit && <SummaryRow label="Origem">{fromContract
            ? <Link to="/comercial/contratos/$contractId" params={{ contractId: String(formData!.contractId) }} className="underline">Contrato</Link>
            : formData?.gateway === "manual" ? "Manual" : formData?.gateway.toUpperCase()}</SummaryRow>}
        </section>

        <section className="rounded-card border bg-card p-4 flex flex-col gap-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Anexos</p>
          {isEdit ? (
            <div className="flex flex-col gap-2 text-sm">
              <span className="text-muted-foreground">{attachmentCount === undefined ? "Contando os anexos…" : attachmentCount ? `${attachmentCount} ${attachmentCount === 1 ? "anexo" : "anexos"} nesta conta` : "Nenhum anexo nesta conta"}</span>
              <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setAttaching(true)}><Icon name="paperclip" className="w-3.5 h-3.5" /> Abrir anexos</Button>
            </div>
          ) : (
            <PendingAttachments items={pending} onChange={setPending} />
          )}
        </section>

        <div className="flex flex-col gap-2">
          <Button type="submit" disabled={isPending}>{isEdit ? "Salvar alterações" : "Cadastrar conta"}</Button>
          <Button type="button" variant="outline" onClick={() => setOpenForm(false)}>Cancelar</Button>
        </div>
      </>}>
        {gatewayOwned && (
          <p className="text-sm rounded-card border bg-card p-4 text-muted-foreground">
            Cobrança gerada pelo gateway ({formData?.gateway.toUpperCase()}). Valor, vencimento e forma de pagamento
            vêm do provedor; aqui você registra a nota fiscal, a classificação e as anotações.
          </p>
        )}

        {fromContract && (
          <p className="text-sm rounded-card border border-sky-300 bg-sky-50 dark:bg-sky-950 p-3 text-sky-900 dark:text-sky-100">
            Esta conta veio do faturamento de um contrato: cliente e valor vêm da nota registrada lá. Para corrigir, desfaça o faturamento da parcela no{" "}
            <Link to="/comercial/contratos/$contractId" params={{ contractId: String(formData!.contractId) }} className="underline font-medium">contrato</Link> e registre de novo.
          </p>
        )}

        {!gatewayOwned && (
          <FormSection title="Dados da conta" description="De quem, o que é, quanto e quando.">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="customerId">Cliente <span>*</span></Label>
                <Select name="customerId" options={(customers?.rows ?? []) as never[]} state={state.customerId} onChange={set}
                  placeholder="Selecione o cliente" isLoading={loadingCustomers} disabled={fromContract} modal />
                {hint("customerId")}
              </div>
              <div>
                <Label htmlFor="description">Descrição</Label>
                <Input id="description" name="description" value={state.description} maxLength={255}
                  placeholder="Ex.: Turma fechada NR-35 — 20 alunos" onValueChange={set} className="mt-1" />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <Label htmlFor="value">Valor <span>*</span></Label>
                <Input id="value" name="value" format="currency" value={state.value} onValueChange={set} disabled={settled || fromContract} className="mt-1" />
                {settled && !fromContract && <p className="text-xs text-muted-foreground mt-1">Estorne a baixa para alterar o valor.</p>}
                {hint("value")}
              </div>
              <div>
                <Label htmlFor="dueDate">Vencimento <span>*</span></Label>
                <CalendarPicker mode="natural" name="dueDate" value={state.dueDate} onValueChange={set} placeholder="dd/mm/aaaa" className="mt-1" />
                {hint("dueDate")}
              </div>
              <div>
                <Label htmlFor="accrualDate">Competência</Label>
                <CalendarPicker mode="month" name="accrualDate" value={state.accrualDate || null}
                  onValueChange={set} placeholder="Mês do vencimento" fromYear={2020} toYear={2035} className="mt-1 bg-transparent" />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="paymentMethod">Forma de pagamento</Label>
                <Select name="paymentMethod" options={paymentMethodOptions} state={state.paymentMethod} onChange={set} placeholder="Selecione" modal />
              </div>
              <div>
                <Label>Parcela</Label>
                <div className="flex items-center gap-2 mt-1">
                  <Input name="installmentNumber" type="number" min={1} value={state.installmentNumber} onValueChange={set} placeholder="Nº" className="w-24" />
                  <span className="text-muted-foreground text-sm">de</span>
                  <Input name="installmentTotal" type="number" min={1} value={state.installmentTotal} onValueChange={set} placeholder="Total" className="w-24" />
                </div>
                {hint("installmentNumber")}
              </div>
            </div>

            <EntitySelect value={state.entityId} onChange={(id) => setState((prev) => ({ ...prev, entityId: id }))} clearable
              label="Empresa que recebe (CNPJ)" hint="Em branco, o sistema escolhe sozinho pela origem ou pelo CNPJ padrão." />
          </FormSection>
        )}

        <FormSection title="Nota fiscal" description="Preencha o líquido quando a nota tiver retenções (ISS, INSS, IR); em branco, vale o valor cheio.">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <Label htmlFor="invoiceNumber">Número da NF</Label>
              <Input id="invoiceNumber" name="invoiceNumber" value={state.invoiceNumber} maxLength={60} onValueChange={set} placeholder="Ex.: 2026/000123" className="mt-1" />
              {hint("invoiceNumber")}
            </div>
            <div>
              <Label htmlFor="invoiceIssuedAt">Data de emissão</Label>
              <CalendarPicker mode="natural" name="invoiceIssuedAt" value={state.invoiceIssuedAt} onValueChange={set} placeholder="dd/mm/aaaa" className="mt-1" />
            </div>
            <div>
              <Label htmlFor="netValue">Valor líquido a receber</Label>
              <Input id="netValue" name="netValue" format="currency" value={state.netValue} onValueChange={set} className="mt-1" />
              {hint("netValue")}
            </div>
          </div>
          <div>
            <Label htmlFor="invoiceFile">Arquivo da NF (PDF, XML ou imagem)</Label>
            {currentInvoice ? (
              <div className="flex items-center gap-3 mt-1 text-sm">
                <a href={currentInvoice} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><Icon name="paperclip" className="w-3.5 h-3.5" /> Abrir arquivo atual</a>
                <Button type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setRemoveInvoice(true)}>Remover</Button>
              </div>
            ) : (
              <div className="mt-1 flex items-center gap-3 text-sm min-w-0">
                <input id="invoiceFile" type="file" accept={INVOICE_TYPES} className="hidden" onChange={(event) => setInvoiceFile(event.target.files?.[0] ?? null)} />
                <Button type="button" variant="outline" size="sm" onClick={() => document.getElementById("invoiceFile")?.click()}><Icon name="upload" className="w-3.5 h-3.5" /> Escolher arquivo</Button>
                <span className="min-w-0 truncate text-muted-foreground">{invoiceFile?.name ?? "Nenhum arquivo escolhido"}</span>
              </div>
            )}
          </div>
        </FormSection>

        <FormSection title="Classificação" description="Para o DRE e o resultado por área.">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label>Conta (plano de contas)</Label>
              <AccountSelect accounts={accounts ?? []} value={state.chartAccountId} nature="receita" clearable
                onChange={(value) => set("chartAccountId", value)} placeholder="Sem conta" />
            </div>
            <div>
              <Label htmlFor="costCenterId">Centro de custo</Label>
              <Select name="costCenterId" options={(costCenters?.rows ?? []) as never[]} state={state.costCenterId}
                onChange={set} placeholder="Sem centro de custo" clearable modal />
            </div>
          </div>
        </FormSection>

        <FormSection title="Observações">
          <Input id="observations" name="observations" type="textArea" value={state.observations} maxLength={255} onValueChange={set} />
        </FormSection>
      </FormPageGrid>
    </form>
    </>
  );
};

export default FinancialRecordsForm;
