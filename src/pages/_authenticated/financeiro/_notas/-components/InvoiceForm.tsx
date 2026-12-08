import { formatCnpj, useEntities } from "@/components/general-components/EntitySelect";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api, { get } from "@/services/api";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import Input from "@/components/general-components/Input";
import Select from "@/components/general-components/Select";
import CalendarPicker from "@/components/general-components/Calendar";
import Icon from "@/components/general-components/Icon";
import SlideConfirm from "@/components/general-components/SlideConfirm";
import { FormPageGrid, FormSection, SummaryRow } from "@/components/general-components/FormPage";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Response } from "@/general-interfaces/api.interface";
import { cn } from "@/lib/utils";
import { errorMessage, money } from "../../../comercial/-shared/commercial";
import { FiscalReadyBadge } from "../../../empresa/-components/EntityFiscalTab";
import { dateBr, FEDERAL_TAXES, FederalTax, FISCAL_KEYS, formatDoc, Invoice, InvoiceOrigin, OriginArea, OriginDraft, Preview, ServiceCode, todayIso, useFiscalOverview, useFiscalSettings, useServiceCodes } from "../-shared/fiscal";

type TakerMode = "cliente" | "avulso";
interface AddressState { cep: string; street: string; number: string; complement: string; district: string; cityName: string; uf: string }
interface State {
  /** CNPJ do grupo que emite (nulo = o da origem ou o padrão) */
  entityId: number | null;
  takerMode: TakerMode;
  customerId: string;
  editTaker: boolean;
  document: string;
  name: string;
  email: string;
  municipalRegistration: string;
  address: AddressState;
  serviceCodeId: string;
  description: string;
  competence: string;
  otherPlace: boolean;
  placeCity: string;
  placeUf: string;
  grossValue: number;
  discountValue: number;
  issRate: string;
  issWithheld: boolean;
  rates: Record<FederalTax, string>;
  reference: string;
  order: string;
  notes: string;
  createReceivable: boolean;
  dueDate: string;
  paymentMethod: string;
  // nota emitida fora
  number: string;
  issuedAt: string;
  accessKey: string;
}

const EMPTY_ADDRESS: AddressState = { cep: "", street: "", number: "", complement: "", district: "", cityName: "", uf: "" };
const UFS = ["AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"].map((uf) => ({ id: uf, name: uf }));
const PAYMENT = [{ id: "boleto", name: "Boleto" }, { id: "pix", name: "Pix" }, { id: "transferencia", name: "Transferência" }, { id: "dinheiro", name: "Dinheiro" }, { id: "outro", name: "Outro" }];
const addDays = (iso: string, days: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const num = (value: string) => (value === "" ? null : Number(String(value).replace(",", ".")));
const pick = (v: string | string[]) => String(Array.isArray(v) ? v[0] ?? "" : v);
const rateText = (n?: number | null) => (n ? String(n).replace(".", ",") : "");

/** O que o serviço fiscal sugere para a nota, no formato dos campos da tela. */
function suggestionsOf(service: ServiceCode) {
  const d = service.defaults ?? {};
  return {
    issRate: service.nonIss ? "" : rateText(service.issRate),
    issWithheld: !service.nonIss && !!d.issWithheld,
    rates: Object.fromEntries(FEDERAL_TAXES.map((t) => [t.id, rateText(d.retentions?.[t.id])])) as Record<FederalTax, string>,
    notes: d.notes ?? "",
  };
}

/** Normaliza para comparar texto digitado (sem acento, minúsculo). */
const fold = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Como a nota ligada a uma origem aparece: OS/serviço, treinamento ou locação. */
const AREA_INFO: Record<OriginArea, { title: string; icon: string; box: string; iconBox: string }> = {
  servico: { title: "Ordem de serviço", icon: "hard-hat", box: "border-primary/40 bg-primary-soft", iconBox: "bg-primary text-primary-foreground" },
  treinamento: { title: "Treinamento", icon: "graduation-cap", box: "border-sky-300 bg-sky-50 dark:bg-sky-950/40", iconBox: "bg-sky-600 text-white" },
  locacao: { title: "Locação", icon: "truck", box: "border-amber-300 bg-amber-50 dark:bg-amber-950/40", iconBox: "bg-amber-500 text-white" },
};
const KIND_TITLE: Record<InvoiceOrigin["kind"], string> = {
  installments: "Parcela do contrato", measurement: "Medição de obra", rental: "Ordem de locação", contract: "Nota do contrato", subscriptions: "Inscrição paga",
};

const STEPS = [
  { id: "quem", title: "Quem", hint: "emitente e tomador" },
  { id: "servico", title: "Serviço", hint: "o que foi prestado" },
  { id: "valores", title: "Valores", hint: "retenções e cobrança" },
  { id: "revisao", title: "Revisão", hint: "conferir e emitir" },
] as const;

/** Estado do formulário a partir do rascunho sugerido pela origem (parcela, boletim, OL). */
function stateFromDraft(draft: OriginDraft): State {
  const base = stateFrom(null);
  const t = draft.taker;
  return {
    ...base,
    // inscrição de pessoa física: tomador digitado a partir da inscrição (dá para corrigir)
    takerMode: draft.takerKind === "avulso" ? "avulso" : "cliente",
    document: t?.document ?? "",
    name: t?.name ?? "",
    email: t?.email ?? "",
    address: t?.address ? { cep: t.address.cep ?? "", street: t.address.street ?? "", number: t.address.number ?? "", complement: t.address.complement ?? "", district: t.address.district ?? "", cityName: t.address.cityName ?? "", uf: t.address.uf ?? "" } : base.address,
    customerId: draft.customerId ? String(draft.customerId) : "",
    serviceCodeId: draft.serviceCodeId ? String(draft.serviceCodeId) : "",
    description: draft.description,
    competence: draft.competence,
    grossValue: draft.grossValue,
    issRate: draft.issRate !== null ? String(draft.issRate) : "",
    issWithheld: draft.issWithheld,
    rates: Object.fromEntries(FEDERAL_TAXES.map((t) => [t.id, draft.retentions?.[t.id]?.rate != null ? String(draft.retentions[t.id]!.rate) : ""])) as Record<FederalTax, string>,
    reference: draft.reference ?? "",
    order: draft.order ?? "",
    createReceivable: false,
    dueDate: "",
    // local da prestação: a cidade da obra que a origem sugeriu (sem ela, a sede)
    ...(draft.place ? { otherPlace: true, placeCity: draft.place.city, placeUf: draft.place.uf } : {}),
  };
}

function stateFrom(invoice: Invoice | null): State {
  const t = invoice?.taker;
  const custom = !!invoice && invoice.takerKind !== "cliente";
  return {
    entityId: invoice?.entityId ?? null,
    takerMode: invoice ? (invoice.takerKind === "cliente" ? "cliente" : "avulso") : "cliente",
    customerId: invoice?.customerId ? String(invoice.customerId) : "",
    editTaker: false,
    document: custom ? t?.document ?? "" : "",
    name: custom ? t?.name ?? "" : "",
    email: custom ? t?.email ?? "" : "",
    municipalRegistration: custom ? t?.municipalRegistration ?? "" : "",
    address: custom && t?.address ? { cep: t.address.cep ?? "", street: t.address.street ?? "", number: t.address.number ?? "", complement: t.address.complement ?? "", district: t.address.district ?? "", cityName: t.address.cityName ?? "", uf: t.address.uf ?? "" } : EMPTY_ADDRESS,
    serviceCodeId: invoice?.serviceCodeId ? String(invoice.serviceCodeId) : "",
    description: invoice?.description ?? "",
    competence: invoice?.competence ?? todayIso(),
    otherPlace: false,
    placeCity: "",
    placeUf: "",
    grossValue: invoice?.grossValue ?? 0,
    discountValue: invoice?.discountValue ?? 0,
    issRate: invoice?.issRate !== null && invoice?.issRate !== undefined ? String(invoice.issRate) : "",
    issWithheld: invoice?.issWithheld ?? false,
    rates: Object.fromEntries(FEDERAL_TAXES.map((t) => [t.id, invoice?.retentions?.[t.id]?.rate != null ? String(invoice.retentions[t.id]!.rate) : ""])) as Record<FederalTax, string>,
    reference: invoice?.reference ?? "",
    order: invoice?.order ?? "",
    notes: invoice?.notes ?? "",
    createReceivable: invoice ? !!invoice.receivable : true,
    dueDate: invoice?.origin ? invoice.origin.dueDate ?? "" : invoice?.receivable?.dueDate ?? addDays(todayIso(), 30),
    paymentMethod: invoice?.origin?.paymentMethod ?? invoice?.receivable?.paymentMethod ?? "boleto",
    number: "",
    issuedAt: todayIso(),
    accessKey: "",
  };
}

/**
 * Formulário da nota (nova, rascunho ou rejeitada) e do registro de nota emitida fora,
 * em quatro passos: quem (emitente e tomador), serviço (aplica os padrões do serviço
 * fiscal), valores e revisão. A coluna da direita é a prévia calculada pela API.
 * A nota ligada a uma origem (OS, treinamento, locação) mostra o vínculo em destaque.
 */
export default function InvoiceForm({ invoice, external = false, draft }: { invoice: Invoice | null; external?: boolean; draft?: OriginDraft | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [state, setState] = useState<State>(() => (draft ? stateFromDraft(draft) : stateFrom(invoice)));
  const touchedDescription = useRef(!!invoice?.description || !!draft?.description);
  // de onde a nota nasceu: ao autorizar, o sistema fatura essa origem com o número da nota
  const origin: (InvoiceOrigin & { label?: string }) | null = draft ? { ...draft.origin, label: draft.originLabel, area: draft.originArea ?? null } : invoice?.origin && !invoice.originBilledAt ? invoice.origin : null;
  // nota nova começa no primeiro passo; rascunho e rejeitada abrem na revisão (onde estão os erros)
  const [step, setStep] = useState(invoice ? STEPS.length - 1 : 0);
  const [showAllServices, setShowAllServices] = useState(false);
  // CNPJ emissor: o escolhido, senão o que a prévia resolveu (origem ou padrão)
  const { defaultFor, multi, entities } = useEntities();
  const { data: overview } = useFiscalOverview(multi);
  const [resolvedEntity, setResolvedEntity] = useState<number | null>(invoice?.entityId ?? null);
  const emitterId = state.entityId ?? resolvedEntity ?? defaultFor()?.id ?? null;
  const { data: settings } = useFiscalSettings(true, emitterId);
  // serviços do CNPJ emitente; "ver todos" mostra os outros (a API avisa, não bloqueia)
  const { data: emitterServices } = useServiceCodes(false, emitterId);
  const { data: allServices } = useServiceCodes(false);
  const services = showAllServices ? allServices : emitterServices;
  // com muitos serviços, a escolha ganha busca e cartões menores
  const [serviceSearch, setServiceSearch] = useState("");
  const manyServices = (services?.length ?? 0) > 4;
  const shownServices = useMemo(() => {
    const list = services ?? [];
    const q = fold(serviceSearch.trim());
    const qDigits = serviceSearch.replace(/\D/g, "");
    const hit = (s: ServiceCode) => !q || fold(s.name).includes(q) || (!!qDigits && s.nationalCode.includes(qDigits)) || fold(s.nationalLabel ?? "").includes(q);
    return list.filter(hit);
  }, [services, serviceSearch]);
  const { can } = useVerify();
  const canListCustomers = can("list_clientes");
  const { data: customers, isLoading: loadingCustomers } = useQuery<Response | undefined>({
    queryKey: ["optionsCustomersFiscal"],
    queryFn: () => get<Response>("customer", "", [{ key: "limit", value: 1000 }, { key: "order-name", value: "asc" }]),
    enabled: canListCustomers,
  });

  // serviço padrão na nota nova (o padrão do próprio CNPJ vale mais que o de "todos");
  // trocou o CNPJ e o serviço escolhido não vale para ele: volta para o padrão
  const set = <K extends keyof State>(key: K, value: State[K]) => setState((prev) => ({ ...prev, [key]: value }));

  /**
   * Escolhe o serviço fiscal. Com `withDefaults`, a nota recebe as sugestões
   * salvas no serviço (alíquota do ISS, ISS retido, retenções e observação),
   * que continuam editáveis na emissão. Na nota que veio de uma origem, o que
   * o contrato já trouxe vale mais: a sugestão só completa o que veio vazio.
   */
  const chooseService = (service: ServiceCode | undefined, withDefaults: boolean) => {
    if (!service) return;
    touchedDescription.current = false;
    setState((prev) => {
      const next: State = { ...prev, serviceCodeId: String(service.id) };
      if (service.nonIss) { next.issWithheld = false; next.issRate = ""; }
      if (withDefaults) {
        const s = suggestionsOf(service);
        if (draft) {
          if (!service.nonIss) {
            if (!prev.issRate) next.issRate = s.issRate;
            next.issWithheld = prev.issWithheld || s.issWithheld;
          }
          next.rates = Object.fromEntries(FEDERAL_TAXES.map((t) => [t.id, prev.rates[t.id] || s.rates[t.id]])) as Record<FederalTax, string>;
        } else {
          if (!service.nonIss) { next.issRate = s.issRate; next.issWithheld = s.issWithheld; }
          next.rates = s.rates;
        }
        if (s.notes && !prev.notes.trim()) next.notes = s.notes;
      }
      return next;
    });
  };

  /** Volta os impostos da nota para as sugestões do serviço escolhido. */
  const resetToSuggestions = (service: ServiceCode) => {
    const s = suggestionsOf(service);
    setState((prev) => ({ ...prev, issRate: service.nonIss ? "" : s.issRate, issWithheld: service.nonIss ? false : s.issWithheld, rates: s.rates }));
  };

  // serviço padrão na nota nova (o padrão marcado só para o CNPJ vale mais que o de "todos");
  // trocou o CNPJ e o serviço escolhido não vale para ele: volta para o padrão
  useEffect(() => {
    if (!services?.length) return;
    const valid = services.some((s) => String(s.id) === state.serviceCodeId);
    if ((!invoice && !state.serviceCodeId) || (state.serviceCodeId && !valid)) {
      const preferred = services.find((s) => s.isDefault && s.entityIds.length) ?? services.find((s) => s.isDefault) ?? services[0];
      chooseService(preferred, !invoice);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services, invoice, state.serviceCodeId]);
  const setAddress = (key: keyof AddressState, value: string) => setState((prev) => ({ ...prev, address: { ...prev.address, [key]: value } }));

  const body = useMemo(() => {
    const customTaker = state.takerMode === "avulso" || state.editTaker;
    const takerOverrides = customTaker ? {
      document: state.document.replace(/\D/g, ""),
      name: state.name,
      email: state.email,
      municipalRegistration: state.municipalRegistration,
      address: state.address.street || state.address.cep ? { ...state.address, cep: state.address.cep.replace(/\D/g, "") } : null,
    } : undefined;
    return {
      entityId: state.entityId ?? undefined,
      takerKind: state.takerMode,
      customerId: state.takerMode === "cliente" ? Number(state.customerId) || undefined : undefined,
      taker: takerOverrides,
      serviceCodeId: Number(state.serviceCodeId) || undefined,
      description: touchedDescription.current ? state.description : "",
      competence: state.competence,
      placeCity: state.otherPlace ? state.placeCity : undefined,
      placeUf: state.otherPlace ? state.placeUf : undefined,
      grossValue: state.grossValue,
      discountValue: state.discountValue,
      issRate: state.issRate === "" ? undefined : num(state.issRate),
      issWithheld: state.issWithheld,
      retentions: Object.fromEntries(FEDERAL_TAXES.filter((t) => state.rates[t.id] !== "").map((t) => [t.id, { rate: num(state.rates[t.id]) }])),
      reference: state.reference,
      order: state.order,
      notes: state.notes,
      receivable: origin
        ? { dueDate: state.dueDate || undefined, paymentMethod: state.paymentMethod }
        : state.createReceivable ? { create: true, dueDate: state.dueDate, paymentMethod: state.paymentMethod } : undefined,
      origin: origin ? { kind: origin.kind, contractId: origin.contractId, installmentIds: origin.installmentIds, measurementId: origin.measurementId, rentalId: origin.rentalId, mode: origin.mode, subscriptionIds: origin.subscriptionIds } : undefined,
    };
  }, [state, origin]);

  // prévia calculada pela API (com uma pausa enquanto digita)
  const [debounced, setDebounced] = useState(body);
  useEffect(() => { const t = setTimeout(() => setDebounced(body), 400); return () => clearTimeout(t); }, [body]);
  const ready = state.takerMode === "avulso" ? state.document.replace(/\D/g, "").length >= 11 : !!state.customerId;
  const { data: preview, isFetching: previewing, error: previewError } = useQuery({
    queryKey: ["fiscalPreview", debounced],
    queryFn: async () => (await api.post<Preview & { placeLabel?: string | null }>("fiscal/invoices/preview", debounced)).data,
    enabled: ready && !!debounced.serviceCodeId && debounced.grossValue > 0,
    placeholderData: (previous) => previous,
  });
  useEffect(() => { if (preview?.emitter?.entityId) setResolvedEntity(preview.emitter.entityId); }, [preview?.emitter?.entityId]);

  // descrição sugerida pelo modelo do serviço até a pessoa mexer nela
  useEffect(() => {
    if (preview && !touchedDescription.current) setState((prev) => ({ ...prev, description: preview.description }));
  }, [preview]);

  const afterSave = (saved: Invoice, emitted: boolean) => {
    queryClient.invalidateQueries({ queryKey: [FISCAL_KEYS.invoices] });
    queryClient.setQueryData([FISCAL_KEYS.invoice, saved.id], saved);
    if (emitted) {
      const ok = saved.status === "autorizada";
      toast({
        title: ok ? `Nota ${saved.number ?? ""} autorizada` : saved.status === "rejeitada" ? "A nota foi rejeitada" : "Nota enviada, sem resposta ainda",
        description: ok ? (saved.environment === "restrita" ? "Ambiente de testes: sem valor fiscal." : "PDF e XML disponíveis na ficha.") : saved.messages[0]?.message,
        variant: ok ? "success" : "destructive",
      });
    } else toast({ title: "Rascunho salvo", variant: "success" });
    navigate({ to: "/financeiro/notas/$invoiceId", params: { invoiceId: String(saved.id) } });
  };

  const { mutate: save, isPending: saving } = useMutation({
    mutationFn: async (emit: boolean) => {
      const payload = { ...body, description: state.description, emit };
      const res = invoice ? await api.put<Invoice>(`fiscal/invoices/${invoice.id}`, payload) : await api.post<Invoice>("fiscal/invoices", payload);
      return { saved: res.data, emit };
    },
    onSuccess: ({ saved, emit }) => afterSave(saved, emit),
    onError: (err) => toast({ title: "Não foi possível salvar a nota", description: errorMessage(err), variant: "destructive" }),
  });

  const { mutate: register, isPending: registering } = useMutation({
    mutationFn: async () => (await api.post<Invoice>("fiscal/invoices/external", { ...body, description: state.description, number: state.number, issuedAt: state.issuedAt, accessKey: state.accessKey })).data,
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: [FISCAL_KEYS.invoices] });
      toast({ title: `Nota ${saved.number} registrada`, variant: "success" });
      navigate({ to: "/financeiro/notas/$invoiceId", params: { invoiceId: String(saved.id) } });
    },
    onError: (err) => toast({ title: "Não foi possível registrar a nota", description: errorMessage(err), variant: "destructive" }),
  });

  const customer = (customers?.rows ?? []).find((c: { id: number }) => String(c.id) === state.customerId) as { id: number; name: string } | undefined;
  const calc = preview?.calc;
  const blocking = preview?.errors ?? [];
  const canEmitNow = !!preview?.canEmit && !!settings?.ready && !previewing;
  const environment = settings?.environment ?? "restrita";
  const testing = environment === "restrita";
  // em Testes a nota não tem valor fiscal: não gera conta a receber
  useEffect(() => { if (testing && !external && state.createReceivable) set("createReceivable", false); }, [testing, external, state.createReceivable]);
  const service = (allServices ?? []).find((s) => String(s.id) === state.serviceCodeId);
  const emitter = entities.find((e) => e.id === emitterId);
  // a cidade sugerida pela origem é a da sede do CNPJ: não é "outra cidade"
  const placeChecked = useRef(false);
  useEffect(() => {
    if (placeChecked.current || !draft?.place || !emitter?.cityName) return;
    placeChecked.current = true;
    if (fold(emitter.cityName) === fold(draft.place.city) && (emitter.uf ?? "").toUpperCase() === draft.place.uf) setState((prev) => ({ ...prev, otherPlace: false }));
  }, [draft, emitter]);
  // a cidade da prestação é duvidosa quando veio do cadastro do cliente ou o local da OS não diz a cidade
  const placeDoubt = !!draft && (draft.place?.source === "cliente" || !!draft.placeUnparsed);
  // obra (07.02): o ISS é devido no local da obra, então a cidade é confirmada na revisão
  const isWork = !!service?.nationalCode && service.nationalCode.replace(/\D/g, "").startsWith("0702");
  const placeText = state.otherPlace && state.placeCity ? `${state.placeCity}/${state.placeUf}` : emitter?.cityName ? `${emitter.cityName}/${emitter.uf ?? ""} (sede)` : "a sede do CNPJ";
  const [placeConfirmed, setPlaceConfirmed] = useState(false);
  useEffect(() => { setPlaceConfirmed(false); }, [state.otherPlace, state.placeCity, state.placeUf, state.serviceCodeId]);
  const needsPlaceConfirm = isWork && !external && !!origin;
  const lockedEmitter = !!invoice?.dpsNumber && invoice.status !== "rascunho" && invoice.status !== "rejeitada";
  const area: OriginArea | null = origin?.area ?? (service?.rental ? "locacao" : null);
  const stepOk = [
    ready && !!emitterId,
    !!state.serviceCodeId && state.description.trim().length > 0,
    state.grossValue > 0,
    canEmitNow || external,
  ];
  // o que o serviço sugere (alíquota, ISS retido, retenções) e se a nota está diferente disso
  const suggested = service ? suggestionsOf(service) : null;
  const suggestionText = service && suggested ? [
    !service.nonIss && suggested.issRate ? `ISS ${suggested.issRate}%` : null,
    suggested.issWithheld ? "retido" : null,
    ...FEDERAL_TAXES.filter((t) => suggested.rates[t.id]).map((t) => `${t.name} ${suggested.rates[t.id]}%`),
  ].filter(Boolean) as string[] : [];
  const sameNumber = (a: string, b: string) => (Number(a.replace(",", ".")) || 0) === (Number(b.replace(",", ".")) || 0);
  const differsFromSuggestion = !!service && !!suggested && (
    (!service.nonIss && ((state.issRate !== "" && !sameNumber(state.issRate, suggested.issRate)) || state.issWithheld !== suggested.issWithheld))
    || FEDERAL_TAXES.some((t) => !sameNumber(state.rates[t.id], suggested.rates[t.id]))
  );

  const aside = (
    <>
      <section className="rounded-card border bg-card p-4 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Prévia da nota</p>
          {!external && <span className={cn("text-[11px] rounded-full px-2 py-0.5 font-medium", testing ? "bg-sky-100 text-sky-800 dark:bg-sky-900 dark:text-sky-100" : "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100")}>{testing ? "Testes" : "Produção"}</span>}
        </div>
        {multi && <SummaryRow label="Emitente">{preview?.emitter?.tradeName ?? emitter?.tradeName ?? "—"}</SummaryRow>}
        <SummaryRow label="Tomador">{preview?.taker.name || customer?.name || "—"}</SummaryRow>
        {service && <SummaryRow label="Serviço">{service.name}</SummaryRow>}
        <SummaryRow label="Valor do serviço" strong>{money(calc?.gross ?? state.grossValue)}</SummaryRow>
        {!!calc?.discount && <SummaryRow label="Desconto">− {money(calc.discount)}</SummaryRow>}
        {service?.nonIss && <SummaryRow label="ISS">não incide</SummaryRow>}
        {calc && calc.issValue > 0 && <SummaryRow label={calc.issWithheld ? "ISS retido" : "ISS (no Simples)"}>{calc.issWithheld ? "− " : ""}{money(calc.issValue)}</SummaryRow>}
        {calc && FEDERAL_TAXES.filter((t) => calc.federal[t.id].value > 0).map((t) => <SummaryRow key={t.id} label={`${t.name} retido`}>− {money(calc.federal[t.id].value)}</SummaryRow>)}
        <div className="border-t pt-2"><SummaryRow label="Líquido a receber" strong>{money(calc?.net ?? state.grossValue)}</SummaryRow></div>
        {preview?.placeLabel && <SummaryRow label="Prestado em">{preview.placeLabel}</SummaryRow>}
        {previewing && <p className="text-xs text-muted-foreground flex items-center gap-1"><Icon name="loader-circle" className="w-3 h-3 animate-spin" /> calculando…</p>}
        {previewError && <p className="text-xs text-destructive">{errorMessage(previewError)}</p>}
      </section>

      {!external && settings && !settings.ready && (
        <section className="rounded-card border border-amber-300 bg-amber-50 dark:bg-amber-950 p-3 text-xs text-amber-900 dark:text-amber-100">
          <p className="font-semibold mb-1">{multi && emitter ? `${emitter.tradeName} ainda não emite pelo sistema` : "Ainda não dá para emitir pelo sistema"}</p>
          <ul className="list-disc pl-4">{settings.pending.map((p) => <li key={p}>{p}</li>)}</ul>
          {emitterId && <Link to="/empresa/cnpjs/$entityId" params={{ entityId: String(emitterId) }} search={{ aba: "fiscal" }} className="underline mt-1 inline-block">Abrir a aba Fiscal do CNPJ</Link>}
        </section>
      )}

      <div className="flex flex-col gap-2">
        {step === STEPS.length - 1 && (external ? (
          <Button type="button" disabled={registering || !state.number || !ready} onClick={() => register()}>Registrar nota emitida fora</Button>
        ) : (
          <SlideConfirm label={testing ? "Deslize para emitir (teste)" : "Deslize para emitir a nota"} pending={saving} disabled={!canEmitNow || (needsPlaceConfirm && !placeConfirmed)} onConfirm={() => { save(true); }} />
        ))}
        {step < STEPS.length - 1 && <Button type="button" onClick={() => setStep(step + 1)}>Continuar <Icon name="arrow-right" className="w-4 h-4" /></Button>}
        {!external && <Button type="button" variant="outline" disabled={saving || !ready} onClick={() => save(false)}>Salvar rascunho</Button>}
        <Button type="button" variant="ghost" onClick={() => navigate({ to: "/financeiro/notas" })}>Cancelar</Button>
      </div>
    </>
  );

  const issues = (
    <>
      {blocking.length > 0 && (
        <section className="rounded-card border border-red-300 bg-red-50 dark:bg-red-950 p-3 text-sm text-red-900 dark:text-red-100">
          <p className="font-semibold mb-1">Corrija antes de emitir</p>
          <ul className="list-disc pl-4 text-[13px]">{blocking.map((e) => <li key={e}>{e}</li>)}</ul>
        </section>
      )}
      {(preview?.warnings ?? []).length > 0 && (
        <section className="rounded-card border border-amber-300 bg-amber-50 dark:bg-amber-950 p-3 text-[13px] text-amber-900 dark:text-amber-100">
          <ul className="list-disc pl-4">{preview!.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </section>
      )}
      {invoice?.status === "rejeitada" && invoice.messages.length > 0 && (
        <section className="rounded-card border border-red-300 bg-red-50 dark:bg-red-950 p-3 text-[13px] text-red-900 dark:text-red-100">
          <p className="font-semibold mb-1">Por que o ambiente nacional rejeitou</p>
          <ul className="list-disc pl-4">{invoice.messages.map((m) => <li key={m.code + m.message}>{m.code ? <b>{m.code}: </b> : null}{m.message}</li>)}</ul>
        </section>
      )}
    </>
  );

  const areaInfo = area ? AREA_INFO[area] : null;

  return (
    <FormPageGrid aside={aside}>
      {/* origem em destaque: de onde a nota nasceu (OS, treinamento, locação) */}
      {origin && (
        <div className={cn("rounded-card border p-4 flex gap-3", areaInfo?.box ?? "border-primary/40 bg-primary-soft")}>
          <span className={cn("size-10 shrink-0 rounded-lg grid place-items-center", areaInfo?.iconBox ?? "bg-primary text-primary-foreground")}><Icon name={areaInfo?.icon ?? "link"} className="w-5 h-5" /></span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Nota de {areaInfo ? areaInfo.title.toLowerCase() : "uma origem"} · {KIND_TITLE[origin.kind]}</p>
            <p className="font-semibold truncate">{origin.label ?? "Origem do contrato"}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{origin.kind === "subscriptions"
              ? "A inscrição já foi paga: a nota se liga ao pagamento, sem criar outra cobrança. Confira o CPF e o nome do tomador."
              : origin.kind === "contract"
              ? "Esta nota cobre o contrato e não gera cobrança agora. Ao faturar cada parcela ou boletim, escolha \"Usar nota já emitida\": a conta a receber sai com o número desta nota e o saldo dela diminui."
              : "Quando a nota for autorizada, o sistema fatura essa origem com o número da nota: conta a receber, caução, comissão e retenções. O cliente e o valor vêm da origem."}</p>
          </div>
        </div>
      )}
      {!origin && area === "locacao" && (
        <div className={cn("rounded-card border p-3 flex gap-3 items-center", AREA_INFO.locacao.box)}>
          <span className={cn("size-8 shrink-0 rounded-lg grid place-items-center", AREA_INFO.locacao.iconBox)}><Icon name="truck" className="w-4 h-4" /></span>
          <p className="text-sm"><b>Nota de locação.</b> <span className="text-muted-foreground">Sem ISS e com IBS/CBS. Veja o passo Valores.</span></p>
        </div>
      )}

      {/* passos */}
      <nav aria-label="Passos da nota" className="grid grid-cols-4 gap-1.5">
        {STEPS.map((s, idx) => {
          const current = idx === step;
          const done = idx < step && stepOk[idx];
          return (
            <button key={s.id} type="button" onClick={() => setStep(idx)} aria-current={current ? "step" : undefined}
              className={cn("rounded-lg border px-2.5 py-2 text-left transition-colors", current ? "border-primary bg-primary-soft" : "bg-card hover:bg-muted")}>
              <span className="flex items-center gap-1.5">
                <span className={cn("size-5 shrink-0 rounded-full grid place-items-center text-[11px] font-bold", current ? "bg-primary text-primary-foreground" : done ? "bg-green-600 text-white" : "bg-muted text-muted-foreground")}>
                  {done ? <Icon name="check" className="w-3 h-3" /> : idx + 1}
                </span>
                <span className="text-sm font-semibold truncate">{s.title}</span>
              </span>
              <span className="hidden sm:block text-[11px] text-muted-foreground mt-0.5 truncate">{s.hint}</span>
            </button>
          );
        })}
      </nav>

      {/* passo 1: quem emite e para quem */}
      {step === 0 && <>
        {external && (
          <FormSection title="Nota emitida fora do sistema" description="Registre a nota que já existe (emitida no portal, em outro sistema ou no Omie) para ela entrar no financeiro e no saldo dos contratos.">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div><Label>Número da nota <span>*</span></Label><Input name="number" value={state.number} onValueChange={(_, v) => set("number", String(v))} className="mt-1" /></div>
              <div><Label>Data de emissão</Label><CalendarPicker mode="natural" name="issuedAt" value={state.issuedAt} onValueChange={(_, v) => set("issuedAt", v ?? todayIso())} className="mt-1" /></div>
              <div><Label>Chave de acesso (opcional)</Label><Input name="accessKey" value={state.accessKey} onValueChange={(_, v) => set("accessKey", String(v))} className="mt-1" placeholder="50 dígitos" /></div>
            </div>
          </FormSection>
        )}

        {multi && (
          <FormSection title="Emitir por" description="Qualquer CNPJ do grupo pode emitir, conforme a ocasião. O certificado, a série e o regime são os dele. Vem escolhido o da origem ou o sugerido.">
            <div className="grid gap-2 sm:grid-cols-2">
              {entities.map((e) => {
                const o = overview?.find((x) => x.entityId === e.id);
                const selected = e.id === emitterId;
                return (
                  <button key={e.id} type="button" disabled={lockedEmitter} onClick={() => set("entityId", e.id)}
                    className={cn("rounded-lg border p-3 text-left flex flex-col gap-1.5 transition-colors disabled:opacity-60", selected ? "border-primary ring-1 ring-primary bg-primary-soft" : "bg-card hover:bg-muted")}>
                    <span className="flex items-center gap-2 min-w-0">
                      <span className={cn("size-4 shrink-0 rounded-full border-2 grid place-items-center", selected ? "border-primary" : "border-muted-foreground/40")}>{selected && <span className="size-2 rounded-full bg-primary" />}</span>
                      <span className="size-2.5 rounded-full shrink-0" style={{ background: e.color ?? "hsl(var(--border))" }} />
                      <span className="font-semibold truncate">{e.tradeName}</span>
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums pl-6">{formatCnpj(e.cnpj)}</span>
                    {o && <span className="pl-6"><FiscalReadyBadge {...o} /></span>}
                  </button>
                );
              })}
            </div>
            {lockedEmitter && <p className="text-xs text-muted-foreground">A nota já tem número neste CNPJ: o emitente não muda mais.</p>}
          </FormSection>
        )}

        <FormSection title="Tomador" description="Quem recebe a nota. Os dados vêm do cadastro; dá para corrigir só nesta nota.">
          {!origin && <div className="flex gap-2">
            {(["cliente", "avulso"] as TakerMode[]).map((mode) => (
              <Button key={mode} type="button" size="sm" variant={state.takerMode === mode ? "default" : "outline"} onClick={() => set("takerMode", mode)}>
                {mode === "cliente" ? "Cliente cadastrado" : "Digitar os dados"}
              </Button>
            ))}
          </div>}
          {state.takerMode === "cliente" && !canListCustomers && (
            <p className="text-sm text-amber-700">Seu perfil não pode ver a lista de clientes. Use "Digitar os dados" ou peça a permissão de clientes.</p>
          )}
          {state.takerMode === "cliente" && canListCustomers && (
            <div>
              <Label>Cliente <span>*</span></Label>
              <Select name="customerId" options={(customers?.rows ?? []) as never[]} state={state.customerId} onChange={(_, v) => set("customerId", pick(v))}
                placeholder="Selecione o cliente" isLoading={loadingCustomers} disabled={!!origin} searchable modal />
            </div>
          )}
          {state.takerMode === "cliente" && preview && !state.editTaker && (
            <div className="rounded-lg border bg-muted/40 px-3 py-2 text-[13px]">
              <p><b>{preview.taker.name}</b> · {formatDoc(preview.taker.document)}</p>
              <p className="text-muted-foreground">{preview.taker.address ? [preview.taker.address.street, preview.taker.address.number, preview.taker.address.district, preview.taker.address.cityName && `${preview.taker.address.cityName}/${preview.taker.address.uf ?? ""}`].filter(Boolean).join(", ") : "Sem endereço no cadastro"}</p>
              <p className="text-muted-foreground">A nota vai para: {preview.taker.email || "sem e-mail (cadastre um contato fiscal no cliente)"}</p>
              <Button type="button" variant="link" size="sm" className="px-0 h-auto" onClick={() => setState((prev) => ({
                ...prev, editTaker: true, document: preview.taker.document, name: preview.taker.name, email: preview.taker.email ?? "", municipalRegistration: preview.taker.municipalRegistration ?? "",
                address: preview.taker.address ? { cep: preview.taker.address.cep, street: preview.taker.address.street, number: preview.taker.address.number, complement: preview.taker.address.complement ?? "", district: preview.taker.address.district, cityName: preview.taker.address.cityName ?? "", uf: preview.taker.address.uf ?? "" } : EMPTY_ADDRESS,
              }))}>Corrigir os dados só nesta nota</Button>
            </div>
          )}
          {(state.takerMode === "avulso" || state.editTaker) && (
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
              <div className="sm:col-span-2"><Label>CPF ou CNPJ <span>*</span></Label><Input name="document" format="cpfcnpj" value={state.document} onValueChange={(_, v) => set("document", String(v))} className="mt-1" /></div>
              <div className="sm:col-span-4"><Label>Nome ou razão social <span>*</span></Label><Input name="name" value={state.name} onValueChange={(_, v) => set("name", String(v))} className="mt-1" /></div>
              <div className="sm:col-span-4"><Label>E-mail para a nota</Label><Input name="email" value={state.email} onValueChange={(_, v) => set("email", String(v))} className="mt-1" /></div>
              <div className="sm:col-span-2"><Label>Inscrição municipal</Label><Input name="im" value={state.municipalRegistration} onValueChange={(_, v) => set("municipalRegistration", String(v))} className="mt-1" /></div>
              <div className="sm:col-span-2"><Label>CEP</Label><Input name="cep" format="cep" value={state.address.cep} onValueChange={(_, v) => setAddress("cep", String(v))} className="mt-1" /></div>
              <div className="sm:col-span-4"><Label>Rua</Label><Input name="street" value={state.address.street} onValueChange={(_, v) => setAddress("street", String(v))} className="mt-1" /></div>
              <div className="sm:col-span-1"><Label>Número</Label><Input name="addressNumber" value={state.address.number} onValueChange={(_, v) => setAddress("number", String(v))} className="mt-1" /></div>
              <div className="sm:col-span-2"><Label>Bairro</Label><Input name="district" value={state.address.district} onValueChange={(_, v) => setAddress("district", String(v))} className="mt-1" /></div>
              <div className="sm:col-span-2"><Label>Cidade</Label><Input name="city" value={state.address.cityName} onValueChange={(_, v) => setAddress("cityName", String(v))} className="mt-1" /></div>
              <div className="sm:col-span-1"><Label>UF</Label><Select name="uf" options={UFS as never[]} state={state.address.uf} onChange={(_, v) => setAddress("uf", pick(v))} placeholder="UF" modal /></div>
              <p className="sm:col-span-6 text-xs text-muted-foreground">Tomador com CNPJ precisa de endereço completo. Pessoa física só precisa quando o ISS é retido.</p>
            </div>
          )}
        </FormSection>
      </>}

      {/* passo 2: serviço */}
      {step === 1 && <>
        <FormSection title="Serviço fiscal" description={multi && emitter && !showAllServices ? `Os serviços que ${emitter.tradeName} emite. Escolher um serviço já aplica os padrões dele.` : "Escolher um serviço já aplica os padrões dele (ISS retido, retenções, observação)."}>
          {manyServices && (
            <Input name="serviceSearch" icon="search" value={serviceSearch} placeholder="Buscar pelo nome ou código (ex.: obra, 1705)" onValueChange={(_, v) => setServiceSearch(String(v))} />
          )}
          <div className={cn("grid gap-2 sm:grid-cols-2", manyServices && "lg:grid-cols-3 max-h-[26rem] overflow-y-auto pr-1")}>
            {shownServices.map((s) => {
              const selected = String(s.id) === state.serviceCodeId;
              const sug = suggestionsOf(s);
              const pads = [sug.issWithheld ? "ISS retido" : null, ...FEDERAL_TAXES.filter((t) => sug.rates[t.id]).map((t) => `${t.name} ${sug.rates[t.id]}%`)].filter(Boolean);
              return (
                <button key={s.id} type="button" onClick={() => chooseService(s, true)}
                  className={cn("rounded-lg border text-left flex flex-col gap-1 transition-colors", manyServices ? "p-2.5" : "p-3", selected ? "border-primary ring-1 ring-primary bg-primary-soft" : "bg-card hover:bg-muted")}>
                  <span className="flex items-center gap-1.5 flex-wrap">
                    <span className={cn("font-semibold", manyServices && "text-sm")}>{s.name}</span>
                    {s.rental && <span className="text-[10px] rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-100 px-1.5 py-0.5 font-medium">locação · sem ISS</span>}
                    {s.isDefault && <span className="text-[10px] rounded-full bg-muted px-1.5 py-0.5">padrão</span>}
                  </span>
                  <span className="font-mono text-[11px] text-muted-foreground">{s.nationalCode}{!s.nonIss && s.issRate !== null ? ` · ISS ${rateText(s.issRate)}%` : ""}</span>
                  {pads.length > 0 && <span className="text-[11px] text-muted-foreground">Sugere: {pads.join(" · ")}</span>}
                </button>
              );
            })}
          </div>
          {manyServices && shownServices.length === 0 && <p className="text-xs text-muted-foreground">Nenhum serviço com “{serviceSearch}”.</p>}
          {services && services.length === 0 && <p className="text-xs text-amber-700">Nenhum serviço fiscal para este CNPJ. <Link to="/financeiro/fiscal" className="underline">Cadastrar ou marcar em Fiscal</Link></p>}
          {multi && (
            <Button type="button" variant="link" size="sm" className="px-0 h-auto w-fit" onClick={() => setShowAllServices(!showAllServices)}>
              {showAllServices ? "Mostrar só os serviços deste CNPJ" : "Ver serviços marcados para outros CNPJs"}
            </Button>
          )}
        </FormSection>

        <FormSection title="O que foi prestado" description="A discriminação vem do texto padrão do serviço fiscal; edite à vontade.">
          <div className="max-w-xs"><Label>Competência</Label><CalendarPicker mode="natural" name="competence" value={state.competence} onValueChange={(_, v) => set("competence", v ?? todayIso())} className="mt-1" /></div>
          <div>
            <Label>Discriminação do serviço <span>*</span></Label>
            <Input type="textArea" name="description" value={state.description} rows={5} maxLength={2000}
              onValueChange={(_, v) => { touchedDescription.current = true; set("description", String(v)); }} className="mt-1" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={state.otherPlace} onCheckedChange={(v) => set("otherPlace", v === true)} /> Serviço prestado em outra cidade (não na sede)
          </label>
          {state.otherPlace && (
            <div className="grid grid-cols-3 gap-4">
              <div className="col-span-2"><Label>Cidade da prestação</Label><Input name="placeCity" value={state.placeCity} onValueChange={(_, v) => set("placeCity", String(v))} className="mt-1" /></div>
              <div><Label>UF</Label><Select name="placeUf" options={UFS as never[]} state={state.placeUf} onChange={(_, v) => set("placeUf", pick(v))} placeholder="UF" modal /></div>
              {draft?.place?.source === "os" && fold(state.placeCity) === fold(draft.place.city) && (
                <p className="col-span-3 text-[11px] text-muted-foreground -mt-2">Cidade do local da OS (onde o serviço foi prestado).</p>
              )}
            </div>
          )}
          {placeDoubt && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-[13px] text-amber-900 dark:text-amber-100">
              <Icon name="triangle-alert" className="w-4 h-4 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="font-semibold">Confira a cidade da obra. O local da OS não diz a cidade.</p>
                <p>
                  {draft?.placeLocation ? <>Local da OS: “{draft.placeLocation}”. </> : null}
                  {draft?.place?.source === "cliente" ? `Por isso veio a cidade do cadastro do cliente (${draft.place.city}/${draft.place.uf}).` : "Por isso a nota está com a sede do CNPJ."}
                  {isWork ? " Na obra (07.02) o ISS é devido no município da obra." : ""}
                </p>
              </div>
            </div>
          )}
        </FormSection>
      </>}

      {/* passo 3: valores, retenções e cobrança */}
      {step === 2 && <>
        <FormSection title="Valores" description={suggestionText.length ? `Sugestão do serviço: ${suggestionText.join(" · ")}. Os campos vêm preenchidos com ela; mude o que precisar só nesta nota.` : "Informe as alíquotas que o cliente retém; o sistema calcula os valores e o líquido."}>
          {service && differsFromSuggestion && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-[13px]">
              <Icon name="pencil" className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="text-muted-foreground">Os impostos desta nota estão diferentes da sugestão do serviço.</span>
              <Button type="button" variant="link" size="sm" className="px-0 h-auto" onClick={() => resetToSuggestions(service)}>Voltar à sugestão</Button>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div><Label>Valor do serviço <span>*</span></Label><Input name="grossValue" format="currency" value={state.grossValue} disabled={!!origin && origin.mode !== "livre"} onValueChange={(_, v) => set("grossValue", Number(v) || 0)} className="mt-1" />
              {origin && origin.mode !== "livre" && <p className="text-[11px] text-muted-foreground mt-0.5">O valor da origem (antes da caução).</p>}
              {origin?.mode === "livre" && <p className="text-[11px] text-muted-foreground mt-0.5">Valor livre: adiantamento, aditivo ou parte do contrato.</p>}</div>
            <div><Label>Desconto incondicionado</Label><Input name="discountValue" format="currency" value={state.discountValue} onValueChange={(_, v) => set("discountValue", Number(v) || 0)} className="mt-1" /></div>
            {!service?.nonIss && <div><Label>Alíquota do ISS (%)</Label><Input name="issRate" value={state.issRate} inputMode="decimal" placeholder={suggested?.issRate || "a do município"} onValueChange={(_, v) => set("issRate", String(v))} className="mt-1" /></div>}
          </div>
          {service?.nonIss ? (
            <div className={cn("rounded-lg border p-3 text-[13px]", AREA_INFO.locacao.box)}>
              <p className="font-semibold">{service.rental ? "Locação de bens móveis: não tem ISS" : "Este código não tem ISS"}</p>
              <p className="text-muted-foreground mt-0.5">{service.rental
                ? "Locação não é serviço para o ISS (Súmula Vinculante 31 do STF). A nota vai como \"não incidência\" (código 99.04.01), sem alíquota e sem ISS retido, e leva o IBS/CBS calculado pelo ambiente nacional. Obrigatória a partir de 01/01/2027."
                : "Código da reforma (99.02 a 99.05): a nota vai como \"não incidência\" e leva só o IBS/CBS."}</p>
              {settings && !settings.ibsCbsEnabled && <p className="text-amber-800 dark:text-amber-200 mt-1">O IBS/CBS está desligado em Fiscal → Preferências. Ligue antes de emitir notas de locação.</p>}
            </div>
          ) : (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={state.issWithheld} onCheckedChange={(v) => set("issWithheld", v === true)} /> ISS retido pelo cliente
            </label>
          )}
          <div>
            <Label>Retenções federais (%)</Label>
            <div className="mt-1 grid grid-cols-2 sm:grid-cols-5 gap-3">
              {FEDERAL_TAXES.map((tax) => (
                <div key={tax.id}>
                  <span className="text-xs text-muted-foreground">{tax.name}</span>
                  <Input name={tax.id} value={state.rates[tax.id]} inputMode="decimal" placeholder="0" onValueChange={(_, v) => set("rates", { ...state.rates, [tax.id]: String(v) })} />
                  <p className="text-[11px] text-muted-foreground mt-0.5 leading-tight">{tax.hint}</p>
                </div>
              ))}
            </div>
          </div>
        </FormSection>

        <FormSection title="Informações complementares" description="Saem na nota. O pedido do cliente costuma ser exigido pelo financeiro dele.">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div><Label>Documento de referência</Label><Input name="reference" value={state.reference} placeholder="ex.: Proposta PC-2026-0042" onValueChange={(_, v) => set("reference", String(v))} className="mt-1" /></div>
            <div><Label>Pedido do cliente</Label><Input name="order" value={state.order} onValueChange={(_, v) => set("order", String(v))} className="mt-1" /></div>
          </div>
          <div><Label>Observações da nota</Label><Input type="textArea" name="notes" rows={2} value={state.notes} placeholder={settings?.defaultNotes ?? ""} onValueChange={(_, v) => set("notes", String(v))} className="mt-1" /></div>
        </FormSection>

        {origin && origin.kind !== "contract" && origin.kind !== "subscriptions" && (
          <FormSection title="Cobrança" description={testing ? "Nota de testes: a origem não é faturada e nenhuma conta a receber é criada." : "A conta a receber sai do faturamento da origem quando a nota for autorizada."}>
            <div className={cn("grid grid-cols-1 sm:grid-cols-2 gap-4", testing && "opacity-50 pointer-events-none")}>
              <div>
                <Label>Vencimento</Label>
                <CalendarPicker mode="natural" name="dueDate" value={state.dueDate || null} placeholder="pela regra da origem" onValueChange={(_, v) => set("dueDate", v ?? "")} className="mt-1" />
                <p className="text-[11px] text-muted-foreground mt-0.5">Vazio: segue a regra combinada (dias após a nota, % da obra...).</p>
              </div>
              <div><Label>Forma de pagamento</Label><Select name="paymentMethod" options={PAYMENT as never[]} state={state.paymentMethod} onChange={(_, v) => set("paymentMethod", pick(v))} modal /></div>
            </div>
          </FormSection>
        )}

        {!invoice?.replacesId && !origin && (
          <FormSection title="Cobrança" description={testing && !external ? "Nota de testes não tem valor fiscal: não gera conta a receber." : "A nota pode já gerar a conta a receber, com o líquido e as retenções no relatório de impostos retidos."}>
            <label className={cn("flex items-center gap-2 text-sm", testing && !external && "opacity-60")}>
              <Checkbox checked={state.createReceivable} disabled={testing && !external} onCheckedChange={(v) => set("createReceivable", v === true)} /> {external ? "Gerar a conta a receber agora" : "Gerar a conta a receber quando a nota for autorizada"}
            </label>
            <div className={cn("grid grid-cols-1 sm:grid-cols-2 gap-4", !state.createReceivable && "opacity-50 pointer-events-none")}>
              <div><Label>Vencimento</Label><CalendarPicker mode="natural" name="dueDate" value={state.dueDate} onValueChange={(_, v) => set("dueDate", v ?? state.dueDate)} className="mt-1" /></div>
              <div><Label>Forma de pagamento</Label><Select name="paymentMethod" options={PAYMENT as never[]} state={state.paymentMethod} onChange={(_, v) => set("paymentMethod", pick(v))} modal /></div>
            </div>
          </FormSection>
        )}
      </>}

      {/* passo 4: revisão */}
      {step === 3 && <>
        {issues}
        <FormSection title="Confira a nota" description={external ? "Confira e registre." : testing ? "Ambiente de testes: a nota vai para a produção restrita, sem valor fiscal, sem cobrança e sem envio ao cliente." : "Depois de autorizada, a nota só se desfaz por cancelamento ou substituição."}>
          <div className="divide-y rounded-lg border">
            {[
              { idx: 0, label: "Emitente", value: preview?.emitter ? `${preview.emitter.name}${multi ? ` (${preview.emitter.tradeName})` : ""} · ${formatDoc(preview.emitter.cnpj)}` : emitter?.tradeName ?? "—" },
              { idx: 0, label: "Tomador", value: preview ? `${preview.taker.name} · ${formatDoc(preview.taker.document)}${preview.taker.email ? ` · ${preview.taker.email}` : ""}` : customer?.name ?? "—" },
              { idx: 1, label: "Serviço", value: service ? `${service.name} (${service.nationalCode})` : "—" },
              { idx: 1, label: "Competência", value: dateBr(state.competence) },
              { idx: 1, label: "Discriminação", value: state.description || "—", long: true },
              { idx: 2, label: "Valores", value: calc ? `${money(calc.gross)} · líquido ${money(calc.net)}${calc.retainedTotal ? ` (retido ${money(calc.retainedTotal)})` : ""}` : money(state.grossValue) },
              { idx: 1, label: "Prestado em", value: preview?.placeLabel ?? placeText },
              { idx: 2, label: "ISS", value: service?.nonIss ? "não incide (locação / reforma)" : calc?.issWithheld ? `retido pelo cliente · ${rateText(calc.issRate)}%` : "pelo Simples (sem destaque)" },
              { idx: 2, label: "Cobrança", value: testing && !external ? "nenhuma (testes)" : origin ? (origin.kind === "contract" ? "pelo saldo do contrato" : origin.kind === "subscriptions" ? "já paga" : "pelo faturamento da origem") : state.createReceivable ? `conta a receber · vence ${dateBr(state.dueDate)}` : "sem conta a receber" },
            ].map((row) => (
              <div key={row.label} className="flex items-start gap-3 px-3 py-2 text-[13px]">
                <span className="w-28 shrink-0 text-muted-foreground">{row.label}</span>
                <span className={cn("min-w-0 flex-1", row.long ? "whitespace-pre-wrap line-clamp-4" : "truncate")}>{row.value}</span>
                <button type="button" className="text-xs text-primary hover:underline shrink-0" onClick={() => setStep(row.idx)}>alterar</button>
              </div>
            ))}
          </div>
          {needsPlaceConfirm && (
            <label className={cn("flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px]", placeDoubt ? "border-amber-300 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-100" : "bg-muted/40")}>
              <Checkbox checked={placeConfirmed} onCheckedChange={(v) => setPlaceConfirmed(v === true)} className="mt-0.5" aria-label="Confirmar a cidade da obra" />
              <span>Confirmo que a obra foi em <b>{preview?.placeLabel ?? placeText}</b>. Serviço de obra (07.02): o ISS é devido no município da obra.</span>
            </label>
          )}
        </FormSection>
      </>}

      {step < 3 && issues}

      <div className="flex justify-between gap-2">
        <Button type="button" variant="outline" disabled={step === 0} onClick={() => setStep(step - 1)}><Icon name="arrow-left" className="w-4 h-4" /> Voltar</Button>
        {step < STEPS.length - 1 && <Button type="button" onClick={() => setStep(step + 1)}>Continuar <Icon name="arrow-right" className="w-4 h-4" /></Button>}
      </div>
    </FormPageGrid>
  );
}
