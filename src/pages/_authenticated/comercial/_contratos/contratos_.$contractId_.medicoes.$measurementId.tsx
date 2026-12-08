import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input as ShadInput } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import CalendarPicker from "@/components/general-components/Calendar";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Icon from "@/components/general-components/Icon";
import TagBadge from "@/components/general-components/TagBadge";
import { FormPageGrid, FormPageHeader, FormPageSkeleton, FormSection, SummaryRow } from "@/components/general-components/FormPage";
import { NumField, commercialApi, dateBr, errorMessage, money } from "../-shared/commercial";
import { CONTRACT_KEY, Contract, pctBr } from "../-shared/contracts";
import { WorkReport, WorkReportPaper, printWorkReport } from "../-shared/measurement-report";
import {
  PROGRESS_KEY, ProgressList, ProgressMeasurement, ProgressStatus, ProgressStatusBadge, ProgressSuggestion, progressPath, weightedPercent,
} from "../-shared/progress-measurement";

export const Route = createFileRoute("/_authenticated/comercial/_contratos/contratos_/$contractId_/medicoes/$measurementId")({
  component: ProgressMeasurementPage,
});

interface Form { periodStart: string | null; periodEnd: string | null; steps: Record<number, number>; installmentIds: number[]; value: number | null; notes: string }

const dateTime = (value?: string | null) => (value ? new Date(value).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const brToday = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

function formOf(m: ProgressMeasurement): Form {
  const steps: Record<number, number> = {};
  for (const line of m.lines) if (line.kind === "etapa" && line.step !== undefined) steps[line.step] = line.accPercent ?? 0;
  const sum = round2(m.lines.filter((l) => l.kind === "parcela").reduce((acc, l) => acc + l.value, 0));
  return { periodStart: m.periodStart, periodEnd: m.periodEnd, steps, installmentIds: [...m.installmentIds], value: Math.abs(m.value - sum) > 0.005 ? m.value : null, notes: m.notes ?? "" };
}

/**
 * Um boletim de medição por avanço: período, % de cada etapa (sugerido pelos
 * RDOs fechados, editável), parcelas medidas e valor. Ao lado, o resumo e o
 * que o usuário decide fazer: salvar, ver o PDF, copiar o link de leitura,
 * marcar enviado e registrar a aprovação do cliente. Nada sai sozinho e nada
 * aqui muda o faturamento das parcelas.
 */
function ProgressMeasurementPage() {
  const { contractId, measurementId } = Route.useParams();
  const cid = Number(contractId);
  const id = Number(measurementId);
  const { can } = useVerify();
  const canUpdate = can("update_comercial");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const listKey = [PROGRESS_KEY, cid];
  const base = progressPath(cid);

  const { data: list, isLoading, error } = useQuery({ queryKey: listKey, queryFn: () => commercialApi.get<ProgressList>(base) });
  const { data: contract } = useQuery({ queryKey: [CONTRACT_KEY, contractId], queryFn: () => commercialApi.get<Contract>(`contracts/${contractId}`) });
  const m = list?.measurements.find((row) => row.id === id) ?? null;

  const [form, setForm] = useState<Form | null>(null);
  const initial = useMemo(() => (m ? formOf(m) : null), [m]);
  useEffect(() => { if (initial) setForm(initial); }, [initial]);

  const { data: suggestion } = useQuery({
    queryKey: [PROGRESS_KEY, cid, "suggestion", id, form?.periodEnd ?? null],
    queryFn: () => commercialApi.get<ProgressSuggestion>(`${base}/suggestion`, { measurementId: id, periodEnd: form?.periodEnd ?? undefined }),
    enabled: Boolean(m && form?.periodEnd),
  });
  const { data: report } = useQuery({
    queryKey: [PROGRESS_KEY, cid, "report", id, m?.updatedAt ?? null],
    queryFn: () => commercialApi.get<WorkReport>(`${base}/${id}/report`),
    enabled: Boolean(m),
  });

  const editable = canUpdate && m?.status === "rascunho";
  const steps = (suggestion?.steps ?? []).map((s) => ({ ...s, accPercent: form?.steps[s.step] ?? s.accPercent }));
  const workPercent = weightedPercent(steps);
  const candidates = suggestion?.installments ?? [];
  const chosen = candidates.filter((c) => form?.installmentIds.includes(c.id));
  const sum = round2(chosen.reduce((acc, c) => acc + c.value, 0));
  const value = form?.value ?? sum;
  const dirty = Boolean(form && initial && JSON.stringify(form) !== JSON.stringify(initial));

  const refresh = (saved?: ProgressMeasurement) => {
    if (saved) queryClient.setQueryData<ProgressList>(listKey, (old) => (old ? { ...old, measurements: old.measurements.map((row) => (row.id === saved.id ? saved : row)) } : old));
    queryClient.invalidateQueries({ queryKey: listKey });
  };
  const fail = (title: string) => (err: unknown) => toast({ title, description: errorMessage(err), variant: "destructive" });

  const { mutate: save, isPending: saving } = useMutation({
    mutationFn: () => commercialApi.put<ProgressMeasurement>(`${base}/${id}`, {
      periodStart: form!.periodStart, periodEnd: form!.periodEnd, notes: form!.notes,
      steps: Object.entries(form!.steps).map(([step, percent]) => ({ step: Number(step), percent })),
      installmentIds: form!.installmentIds, value: form!.value ?? "",
    }),
    onSuccess: (saved) => { refresh(saved); toast({ title: `${saved.label} salvo`, variant: "success" }); },
    onError: fail("Não foi possível salvar"),
  });
  const { mutate: setStatus, isPending: changing } = useMutation({
    mutationFn: (body: { status: ProgressStatus; name?: string; role?: string; note?: string; at?: string | null }) => commercialApi.patch<ProgressMeasurement & { agreedDone?: string | null }>(`${base}/${id}/status`, body),
    onSuccess: (saved) => {
      refresh(saved); setApproving(false);
      toast({
        title: saved.status === "aprovada" ? "Aprovação registrada" : saved.status === "enviada" ? "Marcado como enviado" : "Voltou para rascunho",
        description: saved.agreedDone ? `A medição combinada de ${dateBr(saved.agreedDone)} foi dada como feita e saiu da venda.` : undefined,
        variant: "success",
      });
    },
    onError: fail("Não foi possível mudar a situação"),
  });
  const { mutate: copyLink, isPending: linking } = useMutation({
    mutationFn: () => commercialApi.post<{ publicKey: string }>(`${base}/${id}/link`),
    onSuccess: async ({ publicKey }) => {
      refresh();
      const url = `${window.location.origin}/medicao/${publicKey}`;
      try { await navigator.clipboard.writeText(url); toast({ title: "Link copiado", description: "Mande ao cliente pelo canal combinado. A página é só para leitura.", variant: "success" }); }
      catch { toast({ title: "Link do boletim", description: url }); }
    },
    onError: fail("Não foi possível gerar o link"),
  });
  const { mutate: remove } = useMutation({
    mutationFn: () => commercialApi.delete(`${base}/${id}`),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: listKey }); toast({ title: "Boletim excluído", variant: "success" }); navigate({ to: "/comercial/contratos/$contractId", params: { contractId } }); },
    onError: fail("Não foi possível excluir"),
  });
  const [printing, setPrinting] = useState(false);
  const print = async () => {
    setPrinting(true);
    try { await printWorkReport(await commercialApi.get<WorkReport>(`${base}/${id}/report`)); }
    catch (err) { fail("Não foi possível abrir o PDF")(err); }
    finally { setPrinting(false); }
  };

  const [approving, setApproving] = useState(false);
  const [approval, setApproval] = useState<{ name: string; role: string; at: string | null; note: string }>({ name: "", role: "", at: brToday(), note: "" });

  const backTo = `/comercial/contratos/${contractId}`;
  if (isLoading || (m && !form)) return <div className="p-4"><FormPageSkeleton /></div>;
  if (error || !m || !form) {
    return (
      <div className="p-4">
        <FormPageHeader backTo={backTo} backLabel="Voltar à venda" title="Boletim não encontrado" />
        <p className="text-sm text-muted-foreground">{error ? errorMessage(error) : "Ele pode ter sido excluído."}</p>
      </div>
    );
  }
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));
  const toggle = (installmentId: number, on: boolean) => set({ installmentIds: on ? [...form.installmentIds, installmentId] : form.installmentIds.filter((x) => x !== installmentId) });

  return (
    <div className="p-4">
      <FormPageHeader backTo={backTo} backLabel={contract ? `${contract.number} · ${contract.title}` : "Voltar à venda"}
        title={`Boletim de medição ${m.label}`} badge={<ProgressStatusBadge status={m.status} />}
        description={contract ? `${contract.customer.name} · venda de ${money(contract.value)}` : undefined} />

      {m.auto && m.status === "rascunho" && (
        <p className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          <Icon name="sparkles" className="w-4 h-4 inline mr-1" /> Rascunho montado pelo sistema em {dateTime(m.createdAt)}. Confira as etapas, as parcelas e o valor antes de mandar ao cliente.
        </p>
      )}
      {m.status !== "rascunho" && (
        <p className="mb-4 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          {m.status === "aprovada" && m.decision
            ? <>Aprovado por <b>{m.decision.name}</b>{m.decision.role ? ` (${m.decision.role})` : ""} em {dateBr(m.decision.at.slice(0, 10))}{m.decision.note ? ` · "${m.decision.note}"` : ""}. </>
            : <>Marcado como enviado em {dateTime(m.sentAt)}. </>}
          {canUpdate && "Para alterar, volte para rascunho."}
        </p>
      )}

      <FormPageGrid aside={
        <div className="flex flex-col gap-4 lg:sticky lg:top-4">
          <section className="rounded-card border bg-card p-4 grid gap-2">
            <h2 className="text-[15px] font-semibold">Resumo</h2>
            <SummaryRow label="Período">{dateBr(form.periodStart)} a {dateBr(form.periodEnd)}</SummaryRow>
            <SummaryRow label="Obra">{steps.length ? `${pctBr(suggestion?.prevWorkPercent ?? 0)} → ${pctBr(workPercent)}` : "sem etapas"}</SummaryRow>
            <SummaryRow label="Parcelas">{chosen.length}</SummaryRow>
            <SummaryRow label="Valor da medição" strong>{money(value)}</SummaryRow>
            {form.value !== null && <p className="text-xs text-muted-foreground">Valor combinado (as parcelas somam {money(sum)}).</p>}
            <p className="text-xs text-muted-foreground">O boletim não fatura: as parcelas continuam sendo faturadas na venda, quando você quiser.</p>
          </section>
          <section className="rounded-card border bg-card p-4 grid gap-2">
            {editable && <Button type="button" disabled={!dirty || saving} onClick={() => save()}>{saving ? "Salvando..." : dirty ? "Salvar" : "Salvo"}</Button>}
            <Button type="button" variant="outline" disabled={printing || dirty} onClick={print}><Icon name="printer" className="w-4 h-4 mr-1" /> {printing ? "Abrindo..." : "Ver / salvar PDF"}</Button>
            {canUpdate && <Button type="button" variant="outline" disabled={linking || dirty} onClick={() => copyLink()}><Icon name="link" className="w-4 h-4 mr-1" /> {linking ? "Gerando..." : "Copiar link para o cliente"}</Button>}
            {dirty && <p className="text-xs text-muted-foreground">Salve antes de gerar o PDF ou o link.</p>}
            {canUpdate && m.status === "rascunho" && <Button type="button" variant="outline" disabled={changing || dirty} onClick={() => setStatus({ status: "enviada" })}><Icon name="send" className="w-4 h-4 mr-1" /> Marcar como enviado</Button>}
            {canUpdate && m.status !== "aprovada" && <Button type="button" variant="outline" disabled={changing || dirty} onClick={() => setApproving(true)}><Icon name="check" className="w-4 h-4 mr-1" /> Registrar aprovação do cliente</Button>}
            {canUpdate && m.status !== "rascunho" && <Button type="button" variant="ghost" disabled={changing} onClick={() => setStatus({ status: "rascunho" })}>Voltar para rascunho</Button>}
            {canUpdate && (
              <ConfirmDialog title={`Excluir o ${m.label}?`} description="O boletim sai da venda. As parcelas e o faturamento não mudam." confirmLabel="Excluir" onConfirm={() => remove()}>
                <Button type="button" variant="ghost" className="text-destructive">Excluir boletim</Button>
              </ConfirmDialog>
            )}
          </section>
        </div>
      }>
        <FormSection title="Período" description="Do fim do boletim anterior até a data da medição. Os % das etapas vêm dos RDOs fechados até o fim do período.">
          <div className="grid sm:grid-cols-2 gap-3">
            <div><Label className="text-xs">Início</Label>
              <CalendarPicker mode="single" name="periodStart" className="mt-1 w-full" value={form.periodStart} disabled={!editable} fromYear={2024} toYear={2040} onValueChange={(_, v) => set({ periodStart: v })} /></div>
            <div><Label className="text-xs">Fim</Label>
              <CalendarPicker mode="single" name="periodEnd" className="mt-1 w-full" value={form.periodEnd} disabled={!editable} fromYear={2024} toYear={2040} onValueChange={(_, v) => set({ periodEnd: v })} /></div>
          </div>
        </FormSection>

        <FormSection title="Avanço por etapa" description={suggestion?.rdoDate ? `Sugerido pelo último RDO fechado no período (${dateBr(suggestion.rdoDate)}). Ajuste se o combinado com o cliente for outro.` : "Sem RDO fechado no período: informe o % combinado."}>
          {!suggestion && <Skeleton className="h-16 w-full" />}
          {suggestion && steps.length === 0 && <p className="text-sm text-muted-foreground">A OS desta venda não tem cronograma de etapas.</p>}
          {steps.length > 0 && (
            <div className="grid gap-2">
              {steps.map((s) => (
                <div key={s.step} className="grid grid-cols-[minmax(0,1fr)_110px] items-center gap-2">
                  <div className="min-w-0">
                    <p className="text-sm break-words">{s.title}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">anterior {pctBr(s.prevPercent)}{s.reportedPercent !== null ? ` · RDO ${pctBr(s.reportedPercent)}` : ""} · no período {pctBr(Math.max(0, s.accPercent - s.prevPercent))}</p>
                  </div>
                  <NumField ariaLabel={`% acumulado de ${s.title}`} kind="number" suffix="%" value={s.accPercent} disabled={!editable}
                    onChange={(v) => set({ steps: { ...form.steps, [s.step]: Math.min(100, Math.max(0, v)) } })} />
                </div>
              ))}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm">
                <span>Avanço físico da obra: <b className="tabular-nums">{pctBr(workPercent)}</b></span>
                {editable && suggestion && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => set({ steps: Object.fromEntries(suggestion.steps.map((s) => [s.step, s.accPercent])) })}>Usar os % dos RDOs</Button>
                )}
              </div>
            </div>
          )}
        </FormSection>

        <FormSection title="Parcelas medidas" description="Marcadas: as que o avanço ou a data alcançaram. Escolha as que entram nesta medição; a parcela continua sendo faturada na venda.">
          {!suggestion && <Skeleton className="h-16 w-full" />}
          {suggestion && candidates.length === 0 && <p className="text-sm text-muted-foreground">Todas as parcelas já entraram em boletins anteriores.</p>}
          <div className="grid gap-2">
            {candidates.map((c) => (
              <label key={c.id} className="flex items-start gap-2 rounded-md border px-3 py-2 text-sm cursor-pointer has-[:disabled]:cursor-default">
                <Checkbox className="mt-0.5" checked={form.installmentIds.includes(c.id)} disabled={!editable} onCheckedChange={(on) => toggle(c.id, on === true)} />
                <span className="min-w-0 flex-1">
                  <span className="block">{c.label}</span>
                  <span className="block text-xs text-muted-foreground">{c.reason ?? "ainda não alcançada"}</span>
                </span>
                <span className="flex flex-col items-end gap-1 shrink-0">
                  <span className="tabular-nums font-medium">{money(c.value)}</span>
                  {c.billed && <TagBadge>já faturada</TagBadge>}
                </span>
              </label>
            ))}
          </div>
        </FormSection>

        <FormSection title="Valor e observações">
          <div className="grid sm:grid-cols-2 gap-3">
            <div><Label htmlFor="bmValue" className="text-xs">Valor da medição</Label>
              <NumField id="bmValue" className="mt-1" kind="money" value={form.value ?? sum} disabled={!editable} onChange={(v) => set({ value: round2(v) })} onEmpty={() => set({ value: null })} />
              <p className="text-xs text-muted-foreground mt-1">{form.value === null ? "Soma das parcelas marcadas." : <>Valor combinado. <button type="button" className="underline" disabled={!editable} onClick={() => set({ value: null })}>Usar a soma ({money(sum)})</button></>}</p></div>
          </div>
          <div><Label htmlFor="bmNotes" className="text-xs">Observações (saem no boletim)</Label>
            <Textarea id="bmNotes" className="mt-1" rows={3} maxLength={2000} value={form.notes} disabled={!editable} onChange={(e) => set({ notes: e.target.value })} /></div>
        </FormSection>

        <section className="rounded-card border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="text-[15px] font-semibold">Prévia do boletim</h2>
            {dirty && <span className="text-xs text-muted-foreground">Salve para atualizar a prévia.</span>}
          </div>
          {!report ? <Skeleton className="h-64 w-full" /> : <div className="rounded-md border bg-white text-black p-3 sm:p-5 overflow-hidden"><WorkReportPaper report={report} /></div>}
        </section>
      </FormPageGrid>

      <Dialog open={approving} onOpenChange={setApproving}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Registrar aprovação do cliente</DialogTitle>
            <DialogDescription>Fica no boletim como registro (quem aprovou, quando e como). Não muda nada nas parcelas.</DialogDescription>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={(event) => {
            event.preventDefault();
            if (approval.name.trim().length < 2) return toast({ title: "Informe quem aprovou", variant: "destructive" });
            setStatus({ status: "aprovada", name: approval.name, role: approval.role, note: approval.note, at: approval.at });
          }}>
            <div className="grid sm:grid-cols-2 gap-3">
              <div><Label htmlFor="apName" className="text-xs">Quem aprovou *</Label><ShadInput id="apName" className="mt-1" maxLength={160} autoFocus value={approval.name} onChange={(e) => setApproval((a) => ({ ...a, name: e.target.value }))} /></div>
              <div><Label htmlFor="apRole" className="text-xs">Cargo</Label><ShadInput id="apRole" className="mt-1" maxLength={120} placeholder="Ex.: fiscal do contrato" value={approval.role} onChange={(e) => setApproval((a) => ({ ...a, role: e.target.value }))} /></div>
            </div>
            <div><Label className="text-xs">Data</Label>
              <CalendarPicker mode="single" name="approvedAt" className="mt-1 w-full" value={approval.at} fromYear={2024} toYear={2040} onValueChange={(_, v) => setApproval((a) => ({ ...a, at: v }))} /></div>
            <div><Label htmlFor="apNote" className="text-xs">Como (opcional)</Label><ShadInput id="apNote" className="mt-1" maxLength={1000} placeholder="Ex.: aprovado por e-mail" value={approval.note} onChange={(e) => setApproval((a) => ({ ...a, note: e.target.value }))} /></div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setApproving(false)}>Cancelar</Button>
              <Button type="submit" disabled={changing}>{changing ? "Registrando..." : "Registrar"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
