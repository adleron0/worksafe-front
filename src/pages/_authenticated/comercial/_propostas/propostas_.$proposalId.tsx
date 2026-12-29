import { Link, createFileRoute, useBlocker, useNavigate } from "@tanstack/react-router";
import UiStatusBadge from "@/components/general-components/StatusBadge";
import { EntityBadge, EntitySelect } from "@/components/general-components/EntitySelect";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Icon from "@/components/general-components/Icon";
import { cn } from "@/lib/utils";
import { NewDealDialog } from "../_negociacoes/negociacoes";
import { COMMERCIAL_ABILITY, NumField, Tip, commercialApi, dateBr, errorMessage, money, newUid, percent, MARGIN_ZONES, marginZoneOf } from "../-shared/commercial";
import {
  CustomerOption, DraftSection, KIND_ITEMS, KIND_LABEL, isBlankItem, isFollowUp, reviseWarning, PROPOSALS_KEY, PROPOSAL_KEY, Proposal, ProposalCalc, ProposalDraft, ProposalOptions, ProposalRow, ProposalStatus, STATUS_LABEL, StatusBadge,
} from "../-shared/proposals";
import { CancelProposalDialog } from "../-shared/cancel-sale";
import { WarningsConfirm, confirmWarnings } from "../-shared/status-confirm";
import { ProposalStageBox } from "../-shared/stages";
import { ACTIVITY_PERMISSION, ActivityPanel } from "../-shared/activities";
import { downloadProposalPdf } from "../-shared/pdf";
import CustomerStep from "./-CustomerStep";
import DecisionDialog from "./-DecisionDialog";
import { CustomerOrderCard } from "../-shared/billing";
import { OrderStageBadge, OrderStatus } from "../../servicos/-shared/orders";
import ProposalDocumentTab, { LinkPanel, ProposalHistory } from "./-ProposalDocumentTab";
import ProposalItemsTab, { ClientValuesToggle } from "./-ProposalItemsTab";
import { EMAIL_RE, ProposalInfoStep, ProposalPaymentTab } from "./-ProposalTabs";
import { RecordFilesPanel } from "../../arquivos/-shared/record-files";
import WizardSteps, { STEPS, StepKey, StepState } from "./-WizardSteps";
import { RentalConditionsPanel, RentalPeriodPanel } from "./-RentalTerms";
import { MeasurementPlanEditor, defaultPlan } from "../-shared/measurement";
import { useBotContext } from "@/pages/_authenticated/bots/-shared/bot-chat";

/** Já com o cliente: editar volta a rascunho, e o cliente só vê a mudança quando for enviada de novo. */
const SENT_STATUSES: ProposalStatus[] = ["enviada", "visualizada"];
/** Salvar faz voltar a rascunho (a aceita continua aceita: a venda não muda). */
const REOPENS: ProposalStatus[] = [...SENT_STATUSES, "recusada", "expirada", "cancelada"];
/** Dá para enviar (de novo) daqui. */
const SENDABLE: ProposalStatus[] = ["rascunho", "recusada", "expirada", "cancelada"];

/** Título provisório de quem acabou de escolher o cliente e ainda não deu nome à proposta. */
const PLACEHOLDER_TITLE = "Nova proposta";

export const Route = createFileRoute("/_authenticated/comercial/_propostas/propostas_/$proposalId")({
  component: ProposalEditorPage,
});

const toDraft = (proposal: Proposal): ProposalDraft => ({
  ...proposal.draft,
  sections: proposal.draft.sections.map((section) => ({ ...section, uid: newUid(), items: section.items.map((item) => ({ ...item, uid: newUid() })) })),
  installments: proposal.draft.installments.map((item) => ({ ...item, uid: newUid() })),
});
/** O que vai para a API (e o que conta para saber se há alteração): sem os ids de tela. */
const strip = <T extends { uid: string }>(row: T) => { const copy: Partial<T> = { ...row }; delete copy.uid; return copy; };
const payloadOf = (draft: ProposalDraft) => ({
  ...draft,
  // o título pode ficar em branco enquanto se preenche: a API exige um, então segue o provisório
  title: draft.title.trim().length >= 2 ? draft.title : PLACEHOLDER_TITLE,
  commission: { rate: draft.commissionRate, base: draft.commissionBase, inPrice: draft.commissionInPrice },
  // etapa do cronograma ainda sem nome fica só na tela
  schedule: { unit: draft.schedule?.unit ?? "dia", steps: (draft.schedule?.steps ?? []).filter((step) => step.title.trim()) },
  // linhas em branco ficam só na tela
  sections: draft.sections.map((section) => ({ ...strip(section), items: section.items.filter((item) => !isBlankItem(item)).map(strip) })),
  installments: draft.installments.map(strip),
});

function ProposalEditorPage() {
  const { proposalId } = Route.useParams();
  const { can } = useVerify();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<ProposalDraft | null>(null);
  const [saved, setSaved] = useState("");
  const [calc, setCalc] = useState<ProposalCalc | null>(null);
  const [calcError, setCalcError] = useState("");
  const [customer, setCustomer] = useState<CustomerOption | null>(null);
  // troca de tipo que tira itens já lançados: espera a confirmação
  const [kindChange, setKindChange] = useState<ProposalDraft["kind"] | null>(null);
  const [tab, setTab] = useState<StepKey>("proposta");
  // proposta em que a tela já escolheu o passo inicial (a revisão nova abre de novo no começo)
  const landedRef = useRef<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [decision, setDecision] = useState<"aceita" | "recusada" | null>(null);
  // cancelar, ou recusar a aceita: a venda vai junto, com a escolha das contas em aberto
  const [cancelling, setCancelling] = useState<"cancelada" | "recusada" | null>(null);
  const [newDeal, setNewDeal] = useState(false);

  const { data: proposal, isLoading, error } = useQuery({
    queryKey: [PROPOSAL_KEY, proposalId],
    queryFn: () => commercialApi.get<Proposal>(`proposals/${proposalId}`),
    // o rascunho da tela nasce desta resposta: não recarregar sozinho por cima do que está sendo editado.
    // Enviada é só acompanhamento: aí atualiza ao voltar para a aba e a cada 30 s (o cliente pode abrir ou aceitar)
    refetchOnWindowFocus: (query) => isFollowUp(query.state.data),
    refetchInterval: (query) => (isFollowUp(query.state.data) ? 30_000 : false),
    staleTime: Infinity,
  });
  // bots nas páginas: o bot sabe qual registro está aberto ("este", "esta")
  useBotContext({ entity: "proposta", id: Number(proposalId) || undefined, label: "Proposta", title: proposal ? `${proposal.number} · ${proposal.customer?.name ?? ""}` : undefined });
  const { data: options } = useQuery({
    queryKey: ["commercialProposalOptions", proposal?.draft.referenceDate, proposal?.draft.taxRegime],
    queryFn: () => commercialApi.get<ProposalOptions>("proposals/options", {
      date: proposal!.draft.referenceDate, ...(proposal!.draft.taxRegime ? { regime: proposal!.draft.taxRegime } : {}),
    }),
    enabled: Boolean(proposal),
  });

  // Salvamento em andamento: o que foi enviado. Se a pessoa digitou enquanto a
  // resposta não chegava, a resposta não pode refazer o rascunho por cima.
  const sentRef = useRef<string | null>(null);
  const serializedRef = useRef("");
  useEffect(() => {
    if (!proposal) return;
    const sent = sentRef.current;
    sentRef.current = null;
    if (sent && serializedRef.current && serializedRef.current !== sent) {
      // fica o que está na tela (ainda com alteração); o salvo passa a ser o que foi enviado
      setSaved(sent);
      return;
    }
    const next = toDraft(proposal);
    setDraft(next);
    setSaved(JSON.stringify(payloadOf(next)));
    setCalc(proposal.calc);
    setCalcError("");
    setCustomer(proposal.customer);
    // proposta que já saiu do rascunho abre direto no acompanhamento
    if (landedRef.current !== proposalId) { landedRef.current = proposalId; setTab(proposal.status !== "rascunho" ? "envio" : "proposta"); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proposal]);

  const payload = useMemo(() => (draft ? payloadOf(draft) : null), [draft]);
  const serialized = useMemo(() => (payload ? JSON.stringify(payload) : ""), [payload]);
  const dirty = Boolean(draft) && serialized !== saved;
  serializedRef.current = serialized;
  // PDF: monta a folha e abre "Salvar como PDF" do navegador
  const [printing, setPrinting] = useState(false);
  const pdf = () => {
    if (!proposal) return;
    setPrinting(true);
    downloadProposalPdf(proposal.id, proposal.customer.name)
      .catch((err) => toast({ title: "Não foi possível gerar o PDF", description: errorMessage(err), variant: "destructive" }))
      .finally(() => setPrinting(false));
  };
  const canUpdate = can(`update_${COMMERCIAL_ABILITY}`);
  const canCreate = can(`create_${COMMERCIAL_ABILITY}`);
  const readOnly = !proposal?.editable || !canUpdate;

  // Totais ao vivo: a API calcula o rascunho com a mesma base guardada na proposta.
  const ticket = useRef(0);
  const [calculating, setCalculating] = useState(false);
  useEffect(() => {
    if (!payload || !proposal) return;
    const current = ++ticket.current;
    // voltou ao que está salvo (ex.: marcou e desmarcou um adicional): vale o cálculo salvo,
    // e qualquer resposta que ainda esteja a caminho é descartada
    if (!dirty) { setCalc(proposal.calc); setCalcError(""); setCalculating(false); return; }
    setCalculating(true);
    const timer = setTimeout(async () => {
      try {
        const result = await commercialApi.post<ProposalCalc>("proposals/preview", { ...payload, id: proposal.id });
        if (current === ticket.current) { setCalc(result); setCalcError(""); }
      } catch (err) {
        if (current === ticket.current) setCalcError(errorMessage(err));
      } finally {
        if (current === ticket.current) setCalculating(false);
      }
    }, 150);
    return () => clearTimeout(timer);
  // serialized cobre o rascunho inteiro
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serialized]);

  const apply = (result: Proposal) => {
    queryClient.setQueryData([PROPOSAL_KEY, String(result.id)], result);
    queryClient.invalidateQueries({ queryKey: [PROPOSALS_KEY] });
  };
  const fail = (title: string) => (err: unknown) => toast({ title, description: errorMessage(err), variant: "destructive" });

  const { mutate: saveNow, isPending: saving } = useMutation({
    mutationFn: (extra: { refreshBase?: boolean; goTo?: StepKey; openClientView?: boolean; pdf?: boolean; leaving?: boolean } | void) => {
      // recalcular com a base troca valores no servidor: aí a resposta vale por cima da tela
      sentRef.current = extra?.refreshBase ? null : serialized;
      return commercialApi.put<Proposal>(`proposals/${proposalId}`, { ...payload, ...(extra?.refreshBase ? { refreshBase: true } : {}) });
    },
    onSuccess: (result, extra) => {
      apply(result);
      if (extra?.goTo) setTab(extra.goTo);
      if (extra?.openClientView) window.open(`/proposta/rascunho/${proposalId}`, "_blank", "noopener");
      if (extra?.pdf) pdf();
      // avançar de passo já salva: não precisa avisar a cada clique
      if (!extra?.goTo && !extra?.openClientView && !extra?.pdf && !extra?.leaving) toast({ title: extra?.refreshBase ? "Recalculada com a base atual" : "Proposta salva", variant: "success" });
    },
    onError: (err) => { sentRef.current = null; fail("Não foi possível salvar")(err); },
  });
  // Sem trava: a proposta enviada (ou encerrada sem venda) também é editada, mas salvar a faz voltar a
  // rascunho. Isso nunca acontece sem a pessoa saber: o primeiro salvamento pede confirmação.
  type SaveArgs = Parameters<typeof saveNow>;
  const [reopenAsk, setReopenAsk] = useState<SaveArgs | null>(null);
  const reopenConfirmed = useRef(false);
  const reopens = !!proposal && REOPENS.includes(proposal.status);
  const save = (...args: SaveArgs) => { if (reopens) setReopenAsk(args); else saveNow(...args); };
  /** Copia o link público do cliente. Em silêncio quando faz parte de outra ação. */
  const copyLink = async (source: Proposal, quiet = false) => {
    const url = source.publicUrl ?? (source.publicKey ? `${window.location.origin}/proposta/${source.publicKey}` : "");
    if (!url) return false;
    try {
      await navigator.clipboard.writeText(url);
      if (!quiet) toast({ title: "Link copiado", description: "Cole no e-mail ou no WhatsApp para o cliente.", variant: "success" });
      return true;
    } catch {
      if (!quiet) toast({ title: "Não foi possível copiar", description: "Abra o passo Enviar e copie o link de lá.", variant: "destructive" });
      return false;
    }
  };
  // a situação não trava: o que a API pede para conferir aparece numa janela, e confirmando vai com force
  type StatusBody = { status: string; note?: string; notify?: boolean; customerOrderNumber?: string; customerOrderDate?: string; force?: boolean };
  const [forceAsk, setForceAsk] = useState<{ body: StatusBody; warnings: string[] } | null>(null);
  const { mutate: setStatus, isPending: changing } = useMutation({
    mutationFn: (body: StatusBody) => commercialApi.patch<Proposal>(`proposals/status/${proposalId}`, body),
    onSuccess: async (result, body) => {
      apply(result); setDecision(null); setForceAsk(null);
      if (result.status !== "enviada") { toast({ title: `Proposta ${STATUS_LABEL[result.status].toLowerCase()}`, variant: "success" }); return; }
      setTab("envio");
      // o link já vai para a área de transferência: é só colar no e-mail ou no WhatsApp
      const copied = await copyLink(result, true);
      const to = result.draft.contactEmail;
      if (result.emailError) toast({ title: "Proposta enviada, mas o e-mail falhou", description: `${result.emailError} ${copied ? "O link foi copiado: mande por outro canal." : "Copie o link e mande por outro canal."}`, variant: "destructive" });
      else if (body.notify) toast({ title: "Proposta enviada", description: `O link foi enviado para ${to}${copied ? " e também copiado" : ""}.`, variant: "success" });
      else toast({ title: "Link criado", description: copied ? "O link foi copiado: cole no e-mail ou no WhatsApp para o cliente." : "Copie o link abaixo e mande para o cliente.", variant: "success" });
    },
    onError: (err, body) => {
      const warnings = confirmWarnings(err);
      if (warnings && !body.force) { setDecision(null); setForceAsk({ body, warnings }); return; }
      fail("Não foi possível mudar a situação")(err);
    },
  });
  const { mutate: copy, isPending: copying } = useMutation({
    mutationFn: (action: "duplicate" | "revise") => commercialApi.post<Proposal>(`proposals/${proposalId}/${action}`),
    onSuccess: (result, action) => {
      apply(result);
      queryClient.invalidateQueries({ queryKey: [PROPOSAL_KEY, proposalId] });
      toast({ title: action === "revise" ? `Revisão ${result.number} criada` : `Proposta ${result.number} criada`, variant: "success" });
      navigate({ to: "/comercial/propostas/$proposalId", params: { proposalId: String(result.id) } });
    },
    onError: fail("Não foi possível concluir"),
  });

  // Sair da proposta (menu, Voltar, outro link) com alteração não salva pede confirmação no
  // diálogo do sistema. Recarregar ou fechar a aba usa o aviso do navegador, só com alteração.
  const guard = !readOnly && dirty;
  const blocker = useBlocker({ shouldBlockFn: () => guard, enableBeforeUnload: () => guard, withResolver: true });
  // "Salvar e sair" em andamento: ref porque o fechamento do diálogo roda antes do novo render
  const leavingRef = useRef(false);
  const [leaving, setLeaving] = useState(false);
  // troca de passo que não dá para salvar (erro de cálculo): espera a confirmação
  const [unsavedStep, setUnsavedStep] = useState<StepKey | null>(null);

  if (!can(`view_${COMMERCIAL_ABILITY}`)) return null;
  if (error) return <div className="p-4"><p className="text-destructive font-medium">Erro: {errorMessage(error)}</p><Link to="/comercial/propostas" className="underline text-sm">Voltar para as propostas</Link></div>;
  if (isLoading || !proposal || !draft || !options || !customer) return <div className="grid gap-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-96 w-full" /></div>;

  const setDraftSafe = (updater: (d: ProposalDraft) => ProposalDraft) => setDraft((prev) => (prev ? updater(prev) : prev));
  const setSections = (updater: (sections: DraftSection[]) => DraftSection[]) => setDraftSafe((d) => ({ ...d, sections: updater(d.sections) }));
  const titled = draft.title.trim().length >= 2 && draft.title !== PLACEHOLDER_TITLE;
  // Trocar o tipo troca as seções sugeridas. Com itens lançados, fica o que o
  // tipo novo aceita (material e avulso, por exemplo) e sai o resto: antes,
  // pede confirmação dizendo quantos itens saem.
  const presetsOf = (kind: ProposalDraft["kind"]) => options.presets[kind].map((preset) => ({ uid: newUid(), title: preset.title, kind: preset.kind, margin: preset.margin ?? options.defaults.margins?.[preset.kind] ?? 0, showInDocument: true, items: [] }));
  const applyKind = (kind: ProposalDraft["kind"]) => setDraftSafe((d) => {
    if (d.kind === kind) return d;
    const allowed = KIND_ITEMS[kind];
    const kept = d.sections
      .filter((section) => allowed.includes(section.kind))
      .map((section) => ({ ...section, items: section.items.filter((item) => allowed.includes(item.type)) }))
      .filter((section) => section.items.some((item) => !isBlankItem(item)));
    // o CNPJ volta a ser o automático do novo tipo
    return { ...d, kind, entityId: null, sections: kept.length ? kept : presetsOf(kind) };
  });
  const droppedBy = (kind: ProposalDraft["kind"]) => draft.sections.reduce((sum, section) => sum + section.items.filter((item) => !isBlankItem(item) && (!KIND_ITEMS[kind].includes(section.kind) || !KIND_ITEMS[kind].includes(item.type))).length, 0);
  const changeKind = (kind: ProposalDraft["kind"]) => {
    if (kind === draft.kind) return;
    if (droppedBy(kind) > 0) setKindChange(kind);
    else applyKind(kind);
  };
  const sent = proposal.status === "enviada" || proposal.status === "visualizada";
  const itemCount = draft.sections.reduce((sum, section) => sum + section.items.filter((item) => !isBlankItem(item)).length, 0);

  // O que falta em cada passo: alimenta o indicador do passo a passo e a revisão final.
  const total = calc?.totals.total ?? 0;
  const paymentDiff = Math.abs(calc?.installmentsDiff ?? 0);
  const rentalKind = draft.kind === "locacao";
  const byMeasurement = draft.kind === "servico" && draft.measurement?.mode === "medicao";
  // disponibilidade: a do cálculo ao vivo enquanto há alteração; senão a da proposta salva
  const availability = dirty ? calc?.availability ?? null : proposal.availability ?? null;
  const contactEmail = (draft.contactEmail ?? "").trim();
  const emailOk = EMAIL_RE.test(contactEmail);
  // margem real no pior cenário (reserva toda gasta); só para quem vê custos
  const margin = proposal.canSeeCosts ? calc?.margin ?? null : null;
  const marginRate = margin ? margin.usedRate : null;
  const negativeMargin = marginRate !== null && marginRate < 0;
  // level: "block" impede o envio; "advice" só recomenda; "email" impede só o envio por e-mail
  const checks: Array<{ step: StepKey; ok: boolean; label: string; fix: string; level?: "block" | "advice" | "email" }> = [
    { step: "proposta", ok: titled, label: "Título da proposta", fix: "Dê um título à proposta" },
    { step: "proposta", ok: Boolean(draft.validUntil), label: "Validade da proposta", fix: "Defina até quando a proposta vale (dá urgência ao cliente e evita preço antigo)", level: "advice" },
    ...(draft.validUntil && draft.validUntil < new Date().toISOString().slice(0, 10)
      ? [{ step: "proposta" as StepKey, ok: false, label: "Validade em dia", fix: "A validade já venceu: ajuste a data no passo Proposta" }] : []),
    { step: "proposta", ok: emailOk, label: "E-mail do contato válido", level: "email",
      fix: contactEmail ? `"${contactEmail}" não é um e-mail válido: corrija no passo Proposta para enviar por e-mail` : "Informe o e-mail do contato para enviar por e-mail (o link pode ser criado sem ele)" },
    { step: "itens", ok: itemCount > 0 && total > 0, label: "Itens e valores", fix: itemCount === 0 ? "Adicione ao menos um item" : "O total está zerado: informe os valores" },
    ...(rentalKind ? [
      { step: "itens" as StepKey, ok: !availability || availability.ok, label: "Disponibilidade dos equipamentos", fix: "Falta equipamento no período: confira antes de prometer ao cliente", level: "advice" as const },
    ] : byMeasurement ? [{ step: "pagamento" as StepKey, ok: !calc?.measurementPlan?.problem, label: "Plano de medição", fix: calc?.measurementPlan?.problem ?? "Revise o plano de medição" }]
      : [{ step: "pagamento" as StepKey, ok: draft.installments.length > 0 && paymentDiff < 0.005 && !calc?.installmentsProblem, label: "Condições de pagamento",
      fix: draft.installments.length === 0 ? "Defina as parcelas" : paymentDiff >= 0.005 ? "As parcelas não fecham o total da proposta" : calc?.installmentsProblem ?? "Revise as parcelas" }]),
    ...(marginRate !== null && total > 0 ? [{ step: "itens" as StepKey, ok: marginRate >= 0.05, level: "advice" as const,
      label: negativeMargin ? "Margem real negativa" : "Margem real",
      fix: negativeMargin
        ? `A margem real fica em ${percent(marginRate, 1)} se a reserva for toda gasta: prejuízo de ${money(Math.abs(margin!.used))}. Confira custos, preços e desconto.`
        : `A margem real fica em ${percent(marginRate, 1)} se a reserva for toda gasta, abaixo de 5%: risco de prejuízo.` }] : []),
  ];
  // validade, disponibilidade e margem são recomendação; o e-mail só segura o envio por e-mail; o resto impede o envio
  const blocking = checks.filter((check) => !check.ok && (check.level ?? "block") === "block");
  const stepIndex = STEPS.findIndex((item) => item.key === tab);
  const isDraft = proposal.status === "rascunho";
  const canEmail = proposal.emailConfigured && emailOk;
  const states = Object.fromEntries(STEPS.map((step, i): [StepKey, StepState] => {
    const missing = step.key === "envio" ? blocking.length > 0 : blocking.some((check) => check.step === step.key);
    // só cobra o que ficou para trás; o que está à frente ainda é "a fazer"
    return [step.key, !isDraft ? "done" : i >= stepIndex ? "todo" : missing ? "attention" : "done"];
  })) as Record<StepKey, StepState>;
  const goTo = (key: StepKey) => {
    if (key === tab) return;
    // trocar de passo salva o rascunho (quando dá para calcular): nada se perde no caminho
    if (!readOnly && dirty && !calcError) save({ goTo: key });
    // com erro de cálculo não dá para salvar: avisa antes de trocar
    else if (!readOnly && dirty) setUnsavedStep(key);
    else setTab(key);
  };
  const downloadPdf = () => {
    // o PDF sai do que está salvo: com alteração pendente, salva antes
    if (!readOnly && dirty && !calcError) save({ pdf: true });
    else pdf();
  };
  const openClientView = () => {
    if (!readOnly && dirty && !calcError) save({ openClientView: true });
    else window.open(`/proposta/rascunho/${proposalId}`, "_blank", "noopener");
  };
  // o que falta vai como aviso na confirmação do envio (não trava)
  const pendingNote = blocking.length ? `Ainda falta: ${blocking.map((check) => check.fix).join("; ")}. ` : "";
  const marginWarning = negativeMargin && margin
    ? `Atenção: a margem real está em ${percent(marginRate!, 1)}. Se a reserva for toda gasta, a proposta dá prejuízo de ${money(Math.abs(margin.used))}. `
    : "";
  const activity = <ActivityPanel proposalId={proposal.id} canEdit={can(ACTIVITY_PERMISSION)} defaultContact={draft.contactName} compact />;

  return (
    <>
      <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to="/comercial/propostas" className="text-xs text-muted-foreground hover:underline inline-flex items-center gap-1"><Icon name="arrow-left" className="w-3 h-3" /> Propostas</Link>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <h1 className="text-xl font-bold tabular-nums">{proposal.number}</h1>
            <StatusBadge status={proposal.status} expired={proposal.expired} />
            {proposal.inactiveAt && <UiStatusBadge tone="neutral" pulse={false}>Arquivada</UiStatusBadge>}
            <EntityBadge id={proposal.draft.entityId} />
            {!readOnly && <span className="text-xs text-muted-foreground">{saving ? "Salvando..." : calculating ? "Calculando..." : dirty ? "Alterações não salvas" : "Tudo salvo"}</span>}
          </div>
          <p className="text-sm text-muted-foreground truncate">{[customer.name, titled ? draft.title : null, KIND_LABEL[draft.kind]].filter(Boolean).join(" · ")}</p>
          <ProposalStageBox proposal={proposal} className="mt-2 max-w-2xl" />
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* atalhos em ícone; a ação principal da situação em destaque; o resto no menu */}
          <Tip text="Ver como o cliente vai ver">
            <Button type="button" variant="outline" size="icon" aria-label="Ver como o cliente" onClick={openClientView} disabled={saving}><Icon name="eye" className="w-4 h-4" /></Button>
          </Tip>
          <Tip text="Baixar PDF">
            <Button type="button" variant="outline" size="icon" aria-label="Baixar PDF" onClick={downloadPdf} disabled={saving || printing}><Icon name="file-down" className="w-4 h-4" /></Button>
          </Tip>
          {proposal.publicKey && (
            <Tip text="Copiar o link do cliente">
              <Button type="button" variant="outline" size="icon" aria-label="Copiar link do cliente" onClick={() => copyLink(proposal)}><Icon name="link" className="w-4 h-4" /></Button>
            </Tip>
          )}
          {sent && canUpdate && <Button type="button" onClick={() => setDecision("aceita")}><Icon name="check" className="w-4 h-4 mr-1" /> Registrar aceite</Button>}
          {/* key: ao ir para a revisão nova (mesma tela, outra proposta) o menu fecha */}
          <DropdownMenu key={proposalId} modal={false}>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" className="gap-1">Mais ações <Icon name="chevron-down" className="w-4 h-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {/* sem trava por situação: o que a mudança implica vem como aviso antes de confirmar */}
              {!sent && canUpdate && !["aceita", "substituida"].includes(proposal.status) && <DropdownMenuItem className="gap-2" onSelect={() => setDecision("aceita")}><Icon name="check" className="w-3 h-3" /> Registrar aceite</DropdownMenuItem>}
              {canUpdate && !["recusada", "substituida"].includes(proposal.status) && <DropdownMenuItem className="gap-2" onSelect={() => (proposal.status === "aceita" ? setCancelling("recusada") : setDecision("recusada"))}><Icon name="x" className="w-3 h-3" /> Registrar recusa</DropdownMenuItem>}
              {canCreate && !["rascunho", "substituida"].includes(proposal.status) && (
                <DropdownMenuItem className="p-0" disabled={copying} onSelect={(event) => event.preventDefault()}>
                  <ConfirmDialog title={`Criar uma revisão de ${proposal.number}?`} description={reviseWarning(proposal.status)} slideLabel="Deslize para criar a revisão"
                    onConfirm={() => copy("revise")} titleBttn="Criar revisão" iconBttn="git-branch" />
                </DropdownMenuItem>
              )}
              {!readOnly && dirty && (
                <DropdownMenuItem className="p-0" onSelect={(event) => event.preventDefault()}>
                  <ConfirmDialog title="Descartar as alterações?" description="Tudo o que foi mudado desde o último salvamento volta a ser como estava. Não dá para desfazer."
                    confirmLabel="Descartar" onConfirm={() => { const next = toDraft(proposal); setDraft(next); setCalc(proposal.calc); setCalcError(""); setCustomer(proposal.customer); }}
                    titleBttn="Descartar alterações" iconBttn="undo-2" />
                </DropdownMenuItem>
              )}
              {canCreate && <DropdownMenuItem className="gap-2" disabled={copying || dirty} onSelect={() => copy("duplicate")}><Icon name="copy" className="w-3 h-3" /> Duplicar proposta</DropdownMenuItem>}
              {canCreate && !proposal.deal && proposal.status !== "substituida" && !proposal.inactiveAt && (
                <DropdownMenuItem className="gap-2" onSelect={() => setNewDeal(true)}><Icon name="handshake" className="w-3 h-3" /> Juntar numa negociação</DropdownMenuItem>
              )}
              {canUpdate && !["cancelada", "substituida"].includes(proposal.status) && (
                <DropdownMenuItem className="gap-2" onSelect={() => setCancelling("cancelada")}><Icon name="ban" className="w-3 h-3" /> Cancelar proposta</DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <WizardSteps current={tab} states={states} titles={isDraft ? undefined : { envio: "Acompanhar" }} onGo={goTo} />

      <div className="grid gap-2 mb-4">
        {proposal.deal ? (
          <p className="rounded-md border px-3 py-2 text-sm text-muted-foreground flex flex-wrap items-center gap-1">
            <Icon name="handshake" className="w-4 h-4" /> Na negociação
            <Link to="/comercial/negociacoes/$dealId" params={{ dealId: String(proposal.deal.id) }} className="underline font-medium text-foreground">{proposal.deal.number}</Link>
            <span>· {proposal.deal.title}</span>
            {(proposal.calc.totals.dealDiscount ?? 0) > 0 && <span>· desconto pelo fechamento conjunto de {money(proposal.calc.totals.dealDiscount ?? 0)}, já no total</span>}
          </p>
        ) : null}
        {proposal.status !== "rascunho" && (
          <p className="rounded-md border px-3 py-2 text-sm text-muted-foreground">
            {proposal.status === "substituida" ? "Esta versão foi substituída por uma revisão mais nova."
              : proposal.status === "aceita" ? "Proposta aceita. Dá para editar, mas a venda já tem o documento e as parcelas do aceite e não muda com isso."
              : `Proposta ${STATUS_LABEL[proposal.status].toLowerCase()}. Dá para editar: ao salvar, ela volta a rascunho${SENT_STATUSES.includes(proposal.status) ? " e o cliente só vê a mudança quando você enviar de novo (o link continua o mesmo)" : " e pode ser enviada de novo"}.`}
            {proposal.sentAt && ` Enviada em ${dateBr(proposal.sentAt)}.`}
            {proposal.decidedAt && ` Decisão em ${dateBr(proposal.decidedAt)}.`}
            {proposal.statusNote && ` Observação: ${proposal.statusNote}${/[.!?]$/.test(proposal.statusNote.trim()) ? "" : "."}`}
            {proposal.contract && (
              <> Venda fechada <Link to="/comercial/contratos/$contractId" params={{ contractId: String(proposal.contract.id) }} className="underline font-medium text-foreground">{proposal.contract.number}</Link>: {draft.kind === "locacao" ? "ordem de locação, medições e notas fiscais" : draft.kind === "treinamento" ? "parcelas, notas fiscais e turmas" : "parcelas, notas fiscais e ordem de serviço"}.</>
            )}
          </p>
        )}
        {proposal.contract?.serviceOrder && (
          <p className="rounded-md border px-3 py-2 text-sm text-muted-foreground flex flex-wrap items-center gap-2">
            <Icon name="hard-hat" className="w-4 h-4 shrink-0" /> Ordem de serviço
            {can("view_ordens_de_servico")
              ? <Link to="/servicos/ordens-de-servico/$orderId" params={{ orderId: String(proposal.contract.serviceOrder.id) }} className="underline font-medium text-foreground">{proposal.contract.serviceOrder.number}</Link>
              : <b className="text-foreground">{proposal.contract.serviceOrder.number}</b>}
            <OrderStageBadge status={proposal.contract.serviceOrder.status as OrderStatus} />
          </p>
        )}
        {proposal.contract && (
          <CustomerOrderCard contractId={proposal.contract.id} order={proposal.contract.customerOrder} canEdit={canUpdate}
            onSaved={() => queryClient.invalidateQueries({ queryKey: [PROPOSAL_KEY] })} />
        )}
        {(proposal.overlap?.length ?? 0) > 0 && (
          <div className="rounded-md border border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200 px-3 py-2 text-sm">
            O mesmo cliente tem {proposal.overlap![0].kind === "servico" ? "proposta de serviço" : "proposta de locação"} perto desta data:{" "}
            {proposal.overlap!.map((other, index) => (
              <span key={other.id}>{index > 0 && ", "}<Link to="/comercial/propostas/$proposalId" params={{ proposalId: String(other.id) }} className="underline">{other.number}</Link> ({other.title})</span>
            ))}. Locação e serviço em notas separadas só valem se o equipamento for operado pela equipe do cliente; se a nossa equipe usa o equipamento no serviço, ele é insumo do serviço. Confirme antes de enviar.
          </div>
        )}
        {proposal.baseOutdated && !readOnly && (
          <div className="rounded-md border border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200 px-3 py-2 text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>A base de cálculo ou o imposto mudaram depois que esta proposta foi calculada (em {dateBr(proposal.baseCapturedAt)}). Os valores sugeridos aqui ainda são os de antes.</span>
            <ConfirmDialog title="Recalcular com a base atual?" description="Custos e valores sugeridos passam a usar a configuração de hoje. Valores finais digitados não mudam." onConfirm={() => save({ refreshBase: true })}>
              <Button type="button" size="sm" variant="outline" className="shrink-0">Recalcular com a base atual</Button>
            </ConfirmDialog>
          </div>
        )}
        {proposal.versions.length > 1 && (
          <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1">
            Versões:
            {proposal.versions.map((version) => version.id === proposal.id
              ? <b key={version.id} className="text-foreground">{version.number}</b>
              : <Link key={version.id} to="/comercial/propostas/$proposalId" params={{ proposalId: String(version.id) }} className="underline">{version.number} ({STATUS_LABEL[version.status].toLowerCase()})</Link>)}
          </p>
        )}
        {calcError && <p className="rounded-md border border-destructive text-destructive px-3 py-2 text-sm">Não dá para calcular: {calcError}</p>}
      </div>

      {/* No passo de itens a área de trabalho precisa de largura: o resumo só vai para o lado em tela bem larga */}
      <div className={cn("grid gap-4 items-start", tab === "itens" ? "2xl:grid-cols-[minmax(0,1fr)_320px]" : "lg:grid-cols-[minmax(0,1fr)_320px]")}>
        <div className="min-w-0 grid gap-4">
          <section className="rounded-lg border bg-background p-4 sm:p-5 grid gap-4">
          <div>
            <h2 className="text-lg font-semibold">{rentalKind && tab === "pagamento" ? "Condições da locação" : STEPS[stepIndex].heading}</h2>
            <p className="text-sm text-muted-foreground">{rentalKind && tab === "pagamento" ? "Como a locação é cobrada, a caução e a entrega. Cada período vencido vira uma medição no A Faturar." : STEPS[stepIndex].description}</p>
          </div>

          <ConfirmDialog open={Boolean(unsavedStep)} onOpenChange={(open) => { if (!open) setUnsavedStep(null); }}
            title={`Ir para ${unsavedStep ? STEPS.find((step) => step.key === unsavedStep)?.title ?? "o passo" : "o passo"} sem salvar?`}
            description={`A proposta não pode ser salva agora porque não dá para calcular: ${calcError || "erro no cálculo"}. O que você alterou continua na tela, mas ainda não está salvo: corrija e salve antes de sair da proposta.`}
            confirmLabel="Trocar sem salvar" cancelLabel="Ficar e corrigir"
            onConfirm={() => { if (unsavedStep) setTab(unsavedStep); setUnsavedStep(null); }} />
          <ConfirmDialog open={Boolean(kindChange)} onOpenChange={(open) => { if (!open) setKindChange(null); }}
            title={`Trocar para proposta de ${kindChange ? KIND_LABEL[kindChange].toLowerCase() : ""}?`}
            description={kindChange ? `${droppedBy(kindChange) === 1 ? "1 item sai" : `${droppedBy(kindChange)} itens saem`} da proposta, porque esse tipo não os aceita. Para vender os dois, faça uma proposta de cada tipo.` : ""}
            onConfirm={() => { if (kindChange) applyKind(kindChange); setKindChange(null); }} />
          {tab === "cliente" && (
            <CustomerStep kind={draft.kind} onKind={changeKind} selected={customer} readOnly={readOnly}
              onSelect={(picked) => { setCustomer(picked); setDraftSafe((d) => ({ ...d, customerId: picked.id })); }} />
          )}
          {tab === "cliente" && (
            <EntitySelect kind={draft.kind} clearable value={draft.entityId ?? null} disabled={readOnly} className="sm:max-w-md"
              hint="Sem escolha, vale o CNPJ do tipo da proposta."
              onChange={(id) => setDraftSafe((d) => ({ ...d, entityId: id }))} />
          )}
          {tab === "proposta" && <ProposalInfoStep draft={draft} setDraft={setDraftSafe} options={options} readOnly={readOnly} canSeeCosts={proposal.canSeeCosts} customer={customer} />}
          {tab === "itens" && rentalKind && <RentalPeriodPanel draft={draft} setDraft={setDraftSafe} readOnly={readOnly} availability={availability} />}
          {tab === "itens" && <ClientValuesToggle draft={draft} setDraft={setDraftSafe} readOnly={readOnly} />}
          {tab === "itens" && <ProposalItemsTab draft={draft} setSections={setSections} calc={calc ?? undefined} options={options} readOnly={readOnly} canSeeCosts={proposal.canSeeCosts} />}
          {tab === "pagamento" && rentalKind && <RentalConditionsPanel draft={draft} setDraft={setDraftSafe} readOnly={readOnly} total={total}
            rentTotal={(calc?.sections ?? []).reduce((sum, section, index) => sum + (draft.sections[index]?.kind === "locacao_cliente" ? section.value : 0), 0)} />}
          {/* "Medição de obra" saiu (plano 12): o editor antigo só aparece para rascunho que já era de medição */}
          {tab === "pagamento" && byMeasurement && (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Como a venda é faturada">
              <span className="text-sm text-muted-foreground mr-1">Faturamento:</span>
              <div className="flex gap-1 p-1 bg-muted rounded-lg w-fit">
                <Button type="button" size="sm" className="h-7" variant={byMeasurement ? "ghost" : "default"} disabled={readOnly} onClick={() => setDraftSafe((d) => ({ ...d, measurement: null }))}>Parcelas</Button>
                <Button type="button" size="sm" className="h-7" variant={byMeasurement ? "default" : "ghost"} disabled={readOnly}
                  onClick={() => setDraftSafe((d) => ({ ...d, measurement: d.measurement ?? defaultPlan(d.schedule?.steps ?? []), installments: [] }))}>Medição de obra</Button>
              </div>
              {byMeasurement && <span className="text-xs text-muted-foreground">Cada boletim de medição aprovado pelo cliente vira uma nota fiscal.</span>}
            </div>
          )}
          {tab === "pagamento" && byMeasurement && draft.measurement && (
            <MeasurementPlanEditor plan={draft.measurement} steps={draft.schedule?.steps ?? []} values={calc?.measurementPlan} readOnly={readOnly}
              onChange={(measurement) => setDraftSafe((d) => ({ ...d, measurement }))} />
          )}
          {tab === "pagamento" && !rentalKind && !byMeasurement && <ProposalPaymentTab draft={draft} setDraft={setDraftSafe} calc={calc ?? undefined} readOnly={readOnly} />}
          {tab === "documento" && <ProposalDocumentTab proposal={proposal} draft={draft} setDraft={setDraftSafe} options={options} readOnly={readOnly} payload={payload} />}
          {tab === "envio" && (
            <div className="grid gap-4">
              {proposal.publicKey && <LinkPanel proposal={proposal} />}
              {SENDABLE.includes(proposal.status) && (
                <section className="rounded-card border bg-card p-4 grid gap-3">
                  <h3 className="font-semibold">{proposal.status === "rascunho" ? "Antes de enviar" : `Proposta ${STATUS_LABEL[proposal.status].toLowerCase()}: enviar de novo`}</h3>
                  <ul className="grid gap-2">
                    {checks.map((check) => (
                      <li key={check.label} className="flex items-start gap-3 text-sm">
                        <span className={cn("mt-0.5 shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold",
                          check.ok ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200" : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200")}>
                          {check.ok ? <Icon name="check" className="w-3 h-3" /> : "!"}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="font-medium">{check.label}</span>
                          {!check.ok && (check.level ?? "block") !== "email" && <span className="ml-1.5 text-xs text-muted-foreground">aviso, não impede o envio</span>}
                          {!check.ok && check.level === "email" && <span className="ml-1.5 text-xs text-muted-foreground">impede só o envio por e-mail</span>}
                          {!check.ok && <span className="block text-muted-foreground">{check.fix}</span>}
                        </span>
                        {!check.ok && <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => goTo(check.step)}>Resolver</Button>}
                      </li>
                    ))}
                    <li className="flex items-start gap-3 text-sm">
                      <span className="mt-0.5 shrink-0 w-5 h-5 rounded-full flex items-center justify-center bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200"><Icon name="check" className="w-3 h-3" /></span>
                      <span className="flex-1"><span className="font-medium">Documento</span>
                        <span className="block text-muted-foreground">{draft.documentBody ? "Texto próprio desta proposta" : "Modelo padrão, com a sua identidade"}{draft.images.length ? ` · ${draft.images.length} imagem(ns)` : ""}</span></span>
                    </li>
                  </ul>
                  <div className="rounded-md bg-muted/50 p-3 text-sm grid sm:grid-cols-3 gap-2">
                    <div><p className="text-xs text-muted-foreground">Cliente</p><p className="font-medium truncate">{customer.name}</p></div>
                    <div><p className="text-xs text-muted-foreground">Total da proposta</p><p className="font-semibold tabular-nums">{money(total)}</p></div>
                    <div><p className="text-xs text-muted-foreground">Válida até</p><p className="font-medium">{draft.validUntil ? dateBr(draft.validUntil) : "sem validade"}</p></div>
                  </div>
                  {!readOnly && (<>
                    <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
                      <Button type="button" variant="outline" onClick={openClientView} disabled={saving}><Icon name="eye" className="w-4 h-4 mr-1" /> Ver como o cliente vai ver</Button>
                      {/* o que falta não trava: vira aviso na confirmação, e confirmar já vale como "enviar mesmo assim" */}
                      <ConfirmDialog title={negativeMargin || blocking.length ? `Criar o link de ${proposal.number} mesmo assim?` : `Criar o link de ${proposal.number}?`}
                        description={`${pendingNote}${marginWarning}O documento é congelado e a proposta ganha um link para o cliente ler e aceitar${proposal.publicKey ? " (o mesmo link de antes)" : ""}. Nenhum e-mail é enviado: o link é copiado para você mandar por onde quiser. Se precisar mudar depois, é só editar: ela volta a rascunho até ser enviada de novo.`}
                        slideLabel={negativeMargin || blocking.length ? "Deslize para criar mesmo assim" : undefined}
                        onConfirm={() => setStatus({ status: "enviada", ...(blocking.length ? { force: true } : {}) })}>
                        <Button type="button" variant="outline" disabled={changing || saving || dirty}><Icon name="copy" className="w-4 h-4 mr-1" /> {proposal.status === "rascunho" ? "Criar e copiar o link" : "Enviar de novo e copiar o link"}</Button>
                      </ConfirmDialog>
                      <ConfirmDialog title={negativeMargin || blocking.length ? `Enviar ${proposal.number} mesmo assim?` : `Enviar ${proposal.number} por e-mail?`}
                        description={`${pendingNote}${marginWarning}O documento é congelado e o link da proposta é enviado para ${draft.contactEmail || "o contato do cliente"}. Se precisar mudar depois, é só editar: ela volta a rascunho até ser enviada de novo.`}
                        slideLabel={negativeMargin || blocking.length ? "Deslize para enviar mesmo assim" : undefined}
                        onConfirm={() => setStatus({ status: "enviada", notify: true, ...(blocking.length ? { force: true } : {}) })}>
                        <Button type="button" disabled={changing || saving || dirty || !canEmail}><Icon name="send" className="w-4 h-4 mr-1" /> Enviar por e-mail</Button>
                      </ConfirmDialog>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {!proposal.emailConfigured ? "O envio de e-mail pelo sistema não está configurado: crie o link e mande pelo seu e-mail ou WhatsApp."
                        : !contactEmail ? "Para enviar por e-mail, informe o e-mail do contato do cliente no passo Proposta."
                          : !emailOk ? <>O e-mail <b className="text-foreground">{contactEmail}</b> não é válido: corrija no passo Proposta para enviar por e-mail.</>
                          : <>O e-mail vai para <b className="text-foreground">{contactEmail}</b>, o contato do cliente desta proposta. Para mandar para outro endereço, troque no passo Proposta.</>}
                    </p>
                  </>)}
                  {!readOnly && (dirty || blocking.length > 0) && (
                    <p className="text-xs text-muted-foreground">
                      {dirty ? "Salve as alterações para liberar o envio." : "Os itens marcados ficam como aviso: dá para enviar mesmo assim, confirmando."}
                    </p>
                  )}
                </section>
              )}
              <ProposalHistory proposal={proposal} />
            </div>
          )}

          </section>

          {/* fixa no rodapé: Avançar/Voltar sempre à mão, sem rolar até o fim */}
          <div className="sticky bottom-0 z-20 -mx-1 border-t bg-background/95 px-1 py-2.5 backdrop-blur supports-[backdrop-filter]:bg-background/80 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => (stepIndex === 0 ? navigate({ to: "/comercial/propostas" }) : goTo(STEPS[stepIndex - 1].key))}>
              <Icon name="arrow-left" className="w-4 h-4 mr-1" /> {stepIndex === 0 ? "Propostas" : "Voltar"}
            </Button>
            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2">
              {!readOnly && dirty && !saving && <span className="hidden sm:inline text-xs text-amber-700 dark:text-amber-400">Alterações não salvas</span>}
              {!readOnly && (
                <Button type="button" variant="ghost" className={cn(stepIndex === STEPS.length - 1 && "col-span-2")} onClick={() => save()} disabled={!dirty || saving || Boolean(calcError)}>
                  {saving ? "Salvando..." : proposal.status === "rascunho" ? "Salvar rascunho" : "Salvar"}
                </Button>
              )}
              {stepIndex < STEPS.length - 1 && (
                <Button type="button" className={cn(readOnly && "col-span-2")} disabled={saving} onClick={() => goTo(STEPS[stepIndex + 1].key)}>
                  Avançar <Icon name="arrow-right" className="w-4 h-4 ml-1" />
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* coluna lateral: resumo e acompanhamento, em qualquer passo. No celular a coluna
            some (display: contents): o resumo sobe para o topo e o acompanhamento fica no fim. */}
        <div className={cn("contents", tab === "itens"
          ? "2xl:flex 2xl:flex-col 2xl:gap-4 2xl:sticky 2xl:top-4 2xl:max-h-[calc(100vh-2rem)] 2xl:overflow-y-auto"
          : "lg:flex lg:flex-col lg:gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto")}>
          {/* enviada, aceita...: o acompanhamento vem primeiro; no rascunho, o resumo */}
          {readOnly && activity}
          <TotalsPanel calc={calc} draft={draft} readOnly={readOnly} canSeeCosts={proposal.canSeeCosts} stale={calculating || (dirty && Boolean(calcError))}
            customer={customer.name} wide={tab === "itens"} open={summaryOpen} onToggle={() => setSummaryOpen(!summaryOpen)}
            onDiscount={(discount) => setDraftSafe((d) => ({ ...d, discount }))} />
          {!readOnly && activity}
        </div>
      </div>

      <RecordFilesPanel entity="proposal" entityId={proposal.id} className="mt-4" title="Arquivos da proposta" hint="Pedido do cliente, memoriais, fotos da visita e o que mais for desta proposta. Não vão no documento: só a equipe vê, a não ser os que tiverem “Cliente vê” ligado, que aparecem como anexos na página do cliente." />

      <ConfirmDialog
        open={blocker.status === "blocked" && !leaving}
        onOpenChange={(open) => { if (!open && !leavingRef.current && blocker.status === "blocked") blocker.reset(); }}
        title="Sair sem salvar a proposta?"
        description={calcError
          ? `Há alterações que ainda não foram salvas, e agora não dá para salvar porque o cálculo falhou: ${calcError}. Se sair, elas são descartadas.`
          : "Há alterações nesta proposta que ainda não foram salvas. Se sair sem salvar, elas são descartadas."}
        cancelLabel="Continuar editando"
        secondaryLabel={calcError ? undefined : "Sair sem salvar"}
        onSecondary={() => { if (blocker.status === "blocked") { leavingRef.current = true; blocker.proceed(); } }}
        confirmLabel={calcError ? "Sair sem salvar" : "Salvar e sair"}
        onConfirm={() => {
          if (blocker.status !== "blocked") return;
          leavingRef.current = true;
          if (calcError) { blocker.proceed(); return; }
          setLeaving(true);
          const done = (go: boolean) => { leavingRef.current = false; setLeaving(false); if (go) blocker.proceed(); else blocker.reset(); };
          save({ leaving: true }, { onSuccess: () => done(true), onError: () => done(false) });
        }}
      />
      {newDeal && <NewDealDialog proposalIds={[proposal.id]} onClose={() => setNewDeal(false)} onCreated={(deal) => navigate({ to: "/comercial/negociacoes/$dealId", params: { dealId: String(deal.id) } })} />}
      {decision && (
        <DecisionDialog decision={decision} number={proposal.number} pending={changing} onClose={() => setDecision(null)}
          onConfirm={(note, extra) => setStatus({ status: decision, note, ...extra })} />
      )}
      {forceAsk && (
        <WarningsConfirm title={`${forceAsk.body.status === "enviada" ? "Enviar" : forceAsk.body.status === "aceita" ? "Registrar o aceite de" : "Registrar a recusa de"} ${proposal.number}?`}
          warnings={forceAsk.warnings} pending={changing} onClose={() => setForceAsk(null)} onConfirm={() => setStatus({ ...forceAsk.body, force: true })} />
      )}
      {cancelling && (
        <CancelProposalDialog target={cancelling} onClose={() => { setCancelling(null); queryClient.invalidateQueries({ queryKey: [PROPOSAL_KEY, proposalId] }); }}
          row={{ id: proposal.id, number: proposal.number, status: proposal.status, contract: proposal.contract ? { id: proposal.contract.id, status: proposal.contract.status as NonNullable<ProposalRow["contract"]>["status"] } : null } as ProposalRow} />
      )}
      {reopenAsk && (
        <ConfirmDialog open onOpenChange={(open) => {
          // o diálogo também fecha depois de confirmar: aí não é desistência
          if (open || reopenConfirmed.current) { reopenConfirmed.current = false; return; }
          // desistiu: quem esperava o salvamento (o "Salvar e sair") é liberado
          (reopenAsk[1] as { onError?: (err: unknown) => void } | undefined)?.onError?.(new Error("cancelado"));
          setReopenAsk(null);
        }} title={`Salvar e voltar ${proposal.number} a rascunho?`}
          description={SENT_STATUSES.includes(proposal.status)
            ? `A proposta está ${STATUS_LABEL[proposal.status].toLowerCase()}. Ao salvar, ela volta a rascunho: o link do cliente para de mostrá-la até você enviar de novo (o link continua o mesmo).`
            : `A proposta está ${STATUS_LABEL[proposal.status].toLowerCase()}. Ao salvar, ela volta a rascunho e pode ser enviada de novo.`}
          slideLabel="Deslize para salvar" onConfirm={() => { reopenConfirmed.current = true; const args = reopenAsk; setReopenAsk(null); saveNow(...args); }} />
      )}
    </>
  );
}

/** Rótulo à esquerda (pode quebrar), valor à direita sempre em uma linha só. */
const Line = ({ label, value, strong, muted, negative, hint, small, bold }: { label: React.ReactNode; value: string; strong?: boolean; muted?: boolean; negative?: boolean; hint?: string; small?: boolean; bold?: boolean }) => (
  <Tip text={hint}>
    <div className={cn("flex items-baseline justify-between gap-3", small ? "py-0.5 text-xs" : "py-1 text-sm", strong && "font-semibold text-base", bold && "font-semibold", muted && "text-muted-foreground")}>
      <span className="min-w-0">{label}</span><span className={cn("shrink-0 whitespace-nowrap tabular-nums", negative && "text-destructive")}>{value}</span>
    </div>
  </Tip>
);
const SCALE_MIN = -0.05, SCALE_MAX = 0.45;
const zoneOf = marginZoneOf;
const scaleAt = (rate: number) => Math.min(100, Math.max(0, ((rate - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * 100));

/**
 * Escala de cores da margem real: vermelho, amarelo, verde e azul. A faixa marcada vai do pior
 * cenário (reserva toda gasta) ao melhor (reserva não gasta); a palavra ao lado diz em que zona
 * a proposta está, para não depender só da cor.
 */
function MarginScale({ low, high }: { low: number; high: number }) {
  const worst = zoneOf(low), best = zoneOf(high);
  const from = scaleAt(Math.min(low, high)), to = scaleAt(Math.max(low, high));
  let start = SCALE_MIN;
  return (
    <div className="mt-2.5" role="img" aria-label={`Margem real entre ${percent(low, 1)} e ${percent(high, 1)}: ${worst.label}${best !== worst ? ` a ${best.label}` : ""}`}>
      <p className="text-sm font-semibold leading-tight">
        <span className={worst.text}>{worst.label}</span>
        {best !== worst && <><span className="text-muted-foreground font-normal"> a </span><span className={best.text}>{best.label}</span></>}
        <span className="ml-1.5 text-xs font-normal text-muted-foreground tabular-nums">{percent(low, 1)} a {percent(high, 1)}</span>
      </p>
      <div className="relative mt-3 mb-1 h-2.5">
        <div className="absolute inset-0 flex overflow-hidden rounded-full">
          {MARGIN_ZONES.map((zone) => {
            const end = Math.min(zone.upTo, SCALE_MAX);
            const width = ((end - start) / (SCALE_MAX - SCALE_MIN)) * 100;
            start = end;
            return <div key={zone.label} className={zone.bar} style={{ width: `${width}%` }} />;
          })}
        </div>
        {/* do pior ao melhor cenário */}
        <div className="absolute -top-1 -bottom-1 rounded-sm border-2 border-foreground bg-background/40" style={{ left: `${from}%`, width: `${Math.max(to - from, 1.5)}%` }} />
      </div>
      {/* os números ficam embaixo de onde cada cor troca */}
      <div className="relative h-3.5 text-[10px] text-muted-foreground tabular-nums">
        {[0.05, 0.15, 0.3].map((edge) => <span key={edge} className="absolute -translate-x-1/2" style={{ left: `${scaleAt(edge)}%` }}>{percent(edge, 0)}</span>)}
      </div>
    </div>
  );
}

/** Percentual discreto ao lado do rótulo, para o valor ficar sozinho na coluna da direita. */
const Rate = ({ children }: { children: React.ReactNode }) => <span className="ml-1 text-xs text-muted-foreground whitespace-nowrap tabular-nums">{children}</span>;

/**
 * Resumo da proposta. Em tela estreita fica em cima, recolhido (cliente e total),
 * e abre com um toque; com espaço vai para o lado e acompanha a rolagem.
 * A parte de custo e margem só aparece para quem tem a permissão.
 */
function TotalsPanel({ calc, draft, readOnly, canSeeCosts, stale, onDiscount, customer, wide, open, onToggle }: {
  calc: ProposalCalc | null; draft: ProposalDraft; readOnly: boolean; canSeeCosts: boolean; stale: boolean; onDiscount: (value: number) => void;
  customer: string; wide: boolean; open: boolean; onToggle: () => void;
}) {
  const t = calc?.totals;
  const m = calc?.margin;
  // Desconto em R$ ou em %: o que fica guardado é sempre o valor em reais.
  // Em %, o valor acompanha os itens enquanto a tela estiver aberta.
  const [discountMode, setDiscountMode] = useState<"money" | "percent">("money");
  const [discountRate, setDiscountRate] = useState(0);
  const discountBase = t ? Math.round((t.subtotal + t.contingency) * 100) / 100 : 0;
  const switchDiscount = (mode: "money" | "percent") => {
    if (mode === "percent") setDiscountRate(discountBase > 0 ? Math.round((draft.discount / discountBase) * 1e4) / 1e4 : 0);
    setDiscountMode(mode);
  };
  useEffect(() => {
    if (discountMode !== "percent" || readOnly || !discountBase) return;
    const value = Math.round(discountBase * discountRate * 100) / 100;
    if (Math.abs(value - draft.discount) > 0.005) onDiscount(value);
  // só quando a base muda: digitar o percentual já atualiza o valor na hora
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discountBase]);
  // classes escritas por extenso: o Tailwind só gera as que encontra no código
  const side = wide ? "2xl:order-none 2xl:sticky 2xl:top-4" : "lg:order-none lg:sticky lg:top-4";
  const onlyNarrow = wide ? "2xl:hidden" : "lg:hidden";
  const body = wide ? "2xl:grid" : "lg:grid";
  return (
    <aside className={cn("order-first rounded-lg border bg-background", side, stale && "opacity-50")} aria-live="polite">
      <button type="button" onClick={onToggle} aria-expanded={open} className={cn("w-full flex items-center gap-3 px-4 py-2.5 text-left", onlyNarrow)}>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-muted-foreground truncate">{customer}</span>
          <span className="block font-semibold tabular-nums">{money(t?.total)}</span>
        </span>
        <span className="text-xs text-muted-foreground">{open ? "Fechar" : "Ver resumo"}</span>
        <Icon name={open ? "chevron-up" : "chevron-down"} className="w-4 h-4 text-muted-foreground" />
      </button>
      <div className={cn("gap-3 p-4", open ? "grid border-t" : "hidden", body, wide ? "2xl:border-t-0" : "lg:border-t-0")}>
      <div>
        <h2 className="font-semibold">Resumo</h2>
        <p className="text-sm text-muted-foreground truncate mb-1">{customer}</p>
        <Line label="Prazo" value={draft.workDays ? `${draft.workDays} dia(s) útil(eis)` : "—"} muted />
        <Line label="Válida até" value={draft.validUntil ? dateBr(draft.validUntil) : "sem validade"} muted />
        <div className="border-t my-1" />
        <Line label="Itens" value={money(t?.subtotal)} />
        {t && Math.abs(t.subtotal - t.suggested) > 0.005 && <Line label="Itens pelo sugerido" value={money(t.suggested)} muted />}
        <Line label={`Imprevisibilidade (${percent(draft.contingencyRate, 0)})`} value={money(t?.contingency)} />
        <div className="flex items-center justify-between gap-2 py-1 text-sm">
          <Label htmlFor="discount" className="font-normal">Desconto</Label>
          <div className="flex items-center gap-1.5">
            {!readOnly && (
              <div className="inline-flex rounded-md border overflow-hidden text-xs" role="radiogroup" aria-label="Desconto em reais ou em percentual">
                {(["money", "percent"] as const).map((mode) => (
                  <button key={mode} type="button" role="radio" aria-checked={discountMode === mode} onClick={() => switchDiscount(mode)}
                    className={cn("h-9 w-8 border-l first:border-l-0", discountMode === mode ? "bg-primary text-inverse-foreground" : "text-muted-foreground hover:bg-muted")}>
                    {mode === "money" ? "R$" : "%"}
                  </button>
                ))}
              </div>
            )}
            {discountMode === "percent"
              ? <NumField id="discount" kind="percent" className="w-28" value={discountRate} disabled={readOnly}
                  onChange={(rate) => { setDiscountRate(rate); onDiscount(Math.round(discountBase * rate * 100) / 100); }} onEmpty={() => { setDiscountRate(0); onDiscount(0); }} />
              : <NumField id="discount" kind="money" className="w-28" value={draft.discount} disabled={readOnly} onChange={onDiscount} onEmpty={() => onDiscount(0)} />}
          </div>
        </div>
        {draft.discount > 0 && discountBase > 0 && (
          <p className="text-xs text-muted-foreground text-right -mt-0.5 mb-1 tabular-nums">
            {discountMode === "percent" ? `= ${money(draft.discount)}` : `= ${percent(draft.discount / discountBase, 1)}`} sobre itens + imprevisibilidade
          </p>
        )}
        {(t?.dealDiscount ?? 0) > 0 && <Line label="Desconto pelo fechamento conjunto" value={`− ${money(t?.dealDiscount)}`} />}
        {t && t.taxOutside > 0 && <>
          <Line label="Valor líquido" value={money(t.net)} />
          <Line label={`Tributos destacados (${percent(calc?.tax.outside)})`} value={money(t.taxOutside)} />
        </>}
        <div className="border-t mt-1 pt-1"><Line label="Total da proposta" value={money(t?.total)} strong /></div>
      </div>

      {canSeeCosts && t && m && (
        <div className="border-t pt-3">
          <h3 className="text-sm font-semibold">Custos e margem</h3>
          <p className="text-xs text-muted-foreground mb-1">Uso interno: não vai para o cliente.</p>
          <Line label="Custo" value={money(t.cost)} />
          <Line label={<>Imposto{calc?.tax.inside != null && <Rate>{percent(calc.tax.inside)}</Rate>}</>} value={money(t.tax)} />
          <Line label="Comissão" value={money(t.commission)} />
          <div className="border-t mt-1 pt-1">
            <Line label={<>Lucro estimado<Rate>{percent(t.profitRate, 1)}</Rate></>} value={money(t.profit)} negative={(t.profit ?? 0) < 0} bold />
          </div>

          <div className="mt-3 rounded-md bg-muted/50 px-3 py-2.5">
            <p className="text-xs font-semibold">Margem real</p>
            <p className="text-[11px] leading-snug text-muted-foreground">
              Quanto sobra de lucro depois do imposto efetivo e da comissão. A imprevisibilidade ({money(t.contingency)}) é uma reserva cobrada do cliente para imprevistos da obra: se não for gasta, vira lucro.
            </p>
            <MarginScale low={m.usedRate} high={m.unusedRate} />
            <div className="mt-2 grid gap-0.5 text-xs tabular-nums">
              {([
                ["Se a reserva for toda gasta", m.usedRate, m.used, "Cenário em que os imprevistos consumiram toda a imprevisibilidade cobrada."],
                ["Se a reserva não for gasta", m.unusedRate, m.unused, "Cenário em que a obra não teve imprevistos: a imprevisibilidade cobrada fica inteira como lucro."],
              ] as const).map(([label, rate, value, hint]) => (
                <Tip key={label} text={hint}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 text-muted-foreground">{label}</span>
                    <span className={cn("shrink-0 whitespace-nowrap", value < 0 && "text-destructive")}><b className="font-semibold">{percent(rate, 1)}</b> · {money(value)}</span>
                  </div>
                </Tip>
              ))}
            </div>
            <div className="mt-2 border-t pt-1.5 text-xs">
              <p className="font-medium text-muted-foreground mb-0.5">Até onde dá para negociar</p>
              <Line small label="Preço mínimo" value={money(m.minTotal)} muted hint="Total em que a margem real chega a zero." />
              <Line small label="Mínimo sem a dívida" value={money(m.minTotalOperational)} muted hint="Preço mínimo sem contar a parcela de dívida que entra no custo." />
              <Line small label="Desconto máximo" value={percent(m.maxDiscountRate, 1)} muted hint="Quanto dá para descontar do total antes de dar prejuízo." />
            </div>
          </div>
          <p className="text-[11px] leading-snug text-muted-foreground mt-2">{[calc?.tax.name, calc?.costBase].filter(Boolean).join(" · ")}</p>
        </div>
      )}
      </div>
    </aside>
  );
}
