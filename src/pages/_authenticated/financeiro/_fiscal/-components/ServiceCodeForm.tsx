import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import Input from "@/components/general-components/Input";
import Select from "@/components/general-components/Select";
import { FormPageGrid, FormSection, SummaryRow } from "@/components/general-components/FormPage";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { useEntities } from "@/components/general-components/EntitySelect";
import { errorMessage } from "../../../comercial/-shared/commercial";
import { FEDERAL_TAXES, FederalTax, FISCAL_KEYS, isNonIssCode, isRentalCode, ServiceCode } from "../../_notas/-shared/fiscal";

const TAXATION = [{ id: "1", name: "Tributável no município" }, { id: "2", name: "Imunidade" }, { id: "3", name: "Exportação de serviço" }, { id: "4", name: "Não incidência" }];
const pick = (v: string | string[]) => String(Array.isArray(v) ? v[0] ?? "" : v);

/** Busca na tabela oficial (lista nacional de serviços ou NBS) com resultado clicável. */
function CatalogSearch({ kind, value, label, onPick }: { kind: "services" | "nbs"; value: string; label: string | null; onPick: (code: string, label: string) => void }) {
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(q), 300); return () => clearTimeout(t); }, [q]);
  const { data, isFetching } = useQuery({
    queryKey: ["fiscalCatalog", kind, debounced],
    queryFn: async () => (await api.get<Array<{ code: string; item?: string; description: string }>>(`fiscal/catalog/${kind}`, { params: { q: debounced } })).data,
    enabled: debounced.length >= 2,
  });
  return (
    <div className="flex flex-col gap-2">
      {value && <p className="text-sm rounded-lg border bg-muted/40 px-3 py-2"><span className="font-mono">{value}</span>{label ? ` — ${label}` : ""}</p>}
      <Input name={`search-${kind}`} value={q} placeholder={kind === "services" ? "Busque pelo código (0802) ou pela descrição (treinamento)" : "Busque pela descrição ou pelo código"} onValueChange={(_, v) => setQ(String(v))} icon="search" />
      {debounced.length >= 2 && (
        <div className="max-h-64 overflow-auto rounded-lg border divide-y">
          {isFetching && <p className="p-2 text-xs text-muted-foreground">buscando…</p>}
          {(data ?? []).map((row) => (
            <button key={row.code} type="button" className={cn("w-full text-left px-3 py-2 text-sm hover:bg-muted", row.code === value && "bg-primary-soft")}
              onClick={() => { onPick(row.code, row.description); setQ(""); }}>
              <span className="font-mono text-xs mr-2">{row.code}</span>{row.item ? <span className="text-xs text-muted-foreground mr-1">({row.item})</span> : null}{row.description}
            </button>
          ))}
          {data && data.length === 0 && <p className="p-2 text-xs text-muted-foreground">Nada encontrado.</p>}
        </div>
      )}
    </div>
  );
}

/** Cadastro do serviço fiscal (código nacional, NBS, ISS, quem emite, padrões da nota e texto). */
export default function ServiceCodeForm({ service }: { service: ServiceCode | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [state, setState] = useState({
    name: service?.name ?? "",
    nationalCode: service?.nationalCode ?? "",
    nationalLabel: service?.nationalLabel ?? null,
    nbsCode: service?.nbsCode ?? "",
    nbsLabel: service?.nbsLabel ?? null,
    municipalCode: service?.municipalCode ?? "",
    issRate: service?.issRate !== null && service?.issRate !== undefined ? String(service.issRate) : "",
    issTaxation: String(service?.issTaxation ?? 1),
    description: service?.description ?? "",
    isDefault: service?.isDefault ?? false,
    ibsCbsIndOp: service?.ibsCbsIndOp ?? "",
    ibsCbsClassTrib: service?.ibsCbsClassTrib ?? "",
    active: !service?.inactiveAt,
    entityIds: service?.entityIds ?? ([] as number[]),
    defIssWithheld: service?.defaults?.issWithheld ?? false,
    defRetentions: Object.fromEntries(FEDERAL_TAXES.map((t) => [t.id, service?.defaults?.retentions?.[t.id] ? String(service.defaults.retentions[t.id]).replace(".", ",") : ""])) as Record<FederalTax, string>,
    defNotes: service?.defaults?.notes ?? "",
  });
  const { entities, multi } = useEntities();
  const nonIss = isNonIssCode(state.nationalCode);
  const rental = isRentalCode(state.nationalCode);
  const set = (key: keyof typeof state, value: unknown) => setState((prev) => ({ ...prev, [key]: value }));

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        name: state.name, nationalCode: state.nationalCode, nbsCode: state.nbsCode || null, municipalCode: state.municipalCode || null,
        issRate: state.issRate === "" ? null : Number(state.issRate.replace(",", ".")), issTaxation: Number(state.issTaxation), description: state.description, isDefault: state.isDefault,
        ibsCbsIndOp: state.ibsCbsIndOp || null, ibsCbsClassTrib: state.ibsCbsClassTrib || null, entityIds: state.entityIds,
        defaults: {
          issWithheld: nonIss ? false : state.defIssWithheld,
          retentions: Object.fromEntries(FEDERAL_TAXES.map((t) => [t.id, Number(state.defRetentions[t.id].replace(",", ".")) || 0]).filter(([, v]) => Number(v) > 0)),
          notes: state.defNotes.trim() || undefined,
        },
        ...(service ? { active: state.active } : {}),
      };
      return service ? (await api.put<ServiceCode>(`fiscal/service-codes/${service.id}`, body)).data : (await api.post<ServiceCode>("fiscal/service-codes", body)).data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [FISCAL_KEYS.services] });
      queryClient.invalidateQueries({ queryKey: [FISCAL_KEYS.settings] });
      toast({ title: "Serviço fiscal salvo", variant: "success" });
      navigate({ to: "/financeiro/fiscal" });
    },
    onError: (err) => toast({ title: "Não foi possível salvar", description: errorMessage(err), variant: "destructive" }),
  });

  return (
    <FormPageGrid aside={<>
      <section className="rounded-card border bg-card p-4 flex flex-col gap-2.5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Resumo</p>
        <SummaryRow label="Nome">{state.name || "—"}</SummaryRow>
        <SummaryRow label="Código nacional">{state.nationalCode || "—"}</SummaryRow>
        <SummaryRow label="NBS">{state.nbsCode || "—"}</SummaryRow>
        <SummaryRow label="ISS">{nonIss ? "não incide" : state.issRate ? `${state.issRate}%${state.defIssWithheld ? " · retido" : ""}` : "—"}</SummaryRow>
        {multi && <SummaryRow label="Emitido por">{state.entityIds.length ? entities.filter((e) => state.entityIds.includes(e.id)).map((e) => e.tradeName).join(", ") : "todos os CNPJs"}</SummaryRow>}
      </section>
      <Button type="button" disabled={save.isPending || !state.name || !state.nationalCode || !state.description} onClick={() => save.mutate()}>{service ? "Salvar alterações" : "Cadastrar serviço"}</Button>
      <Button type="button" variant="outline" onClick={() => navigate({ to: "/financeiro/fiscal" })}>Cancelar</Button>
    </>}>
      <FormSection title="Identificação" description="O nome é só para a equipe escolher na hora de emitir.">
        <div><Label>Nome <span>*</span></Label><Input name="name" value={state.name} placeholder="ex.: Treinamento NR-35" onValueChange={(_, v) => set("name", String(v))} className="mt-1" /></div>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={state.isDefault} onCheckedChange={(v) => set("isDefault", v === true)} /> Serviço padrão (vem escolhido na nota nova)</label>
        {service && <label className="flex items-center gap-2 text-sm"><Checkbox checked={state.active} onCheckedChange={(v) => set("active", v === true)} /> Ativo</label>}
      </FormSection>

      {multi && (
        <FormSection title="Emitido por" description="Quais CNPJs do grupo prestam este serviço. Um serviço é cadastrado uma vez e vale para todos os marcados. Nada marcado = todos.">
          <div className="flex flex-col gap-2">
            {entities.map((e) => (
              <label key={e.id} className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox checked={state.entityIds.length === 0 || state.entityIds.includes(e.id)}
                  onCheckedChange={(on) => {
                    const current = state.entityIds.length ? state.entityIds : entities.map((x) => x.id);
                    const next = on ? [...new Set([...current, e.id])] : current.filter((id) => id !== e.id);
                    set("entityIds", next.length === entities.length ? [] : next);
                  }} />
                <span className="size-2.5 rounded-full shrink-0" style={{ background: e.color ?? "hsl(var(--border))" }} />
                {e.tradeName}
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Na nota, a lista de serviços mostra só os do CNPJ escolhido. Se precisar emitir por outro, o sistema avisa mas não bloqueia.</p>
        </FormSection>
      )}

      <FormSection title="Código de tributação nacional" description="Da lista nacional de serviços (LC 116). Confirme com o contador qual código cada serviço usa.">
        <CatalogSearch kind="services" value={state.nationalCode} label={state.nationalLabel} onPick={(code, label) => setState((prev) => ({ ...prev, nationalCode: code, nationalLabel: label }))} />
      </FormSection>

      <FormSection title="NBS (opcional)" description="Nomenclatura Brasileira de Serviços. Passa a ser exigida com o IBS/CBS.">
        <CatalogSearch kind="nbs" value={state.nbsCode} label={state.nbsLabel} onPick={(code, label) => setState((prev) => ({ ...prev, nbsCode: code, nbsLabel: label }))} />
        {state.nbsCode && <Button type="button" variant="link" size="sm" className="px-0 h-auto w-fit" onClick={() => setState((prev) => ({ ...prev, nbsCode: "", nbsLabel: null }))}>Tirar o NBS</Button>}
      </FormSection>

      <FormSection title="Tributação do ISS">
        {nonIss && (
          <div className="rounded-lg border border-sky-200 bg-sky-50 dark:bg-sky-950/30 px-3 py-2 text-[13px]">
            <p className="font-medium">{rental ? "Locação de bens móveis: não tem ISS" : "Código sem ISS"}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{rental
              ? "Locação não é serviço para o ISS (Súmula Vinculante 31 do STF). A nota sai com \"não incidência\", sem alíquota e sem ISS retido, e leva só o IBS/CBS. A NFS-e de locação passa a ser obrigatória em 01/01/2027."
              : "Os códigos 99.02 a 99.05 da reforma não têm ISS: a nota sai com \"não incidência\" e leva só o IBS/CBS."}</p>
          </div>
        )}
        {!nonIss && <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div><Label>Tributação</Label><Select name="issTaxation" options={TAXATION as never[]} state={state.issTaxation} onChange={(_, v) => set("issTaxation", pick(v))} modal /></div>
          <div><Label>Alíquota do ISS (%)</Label><Input name="issRate" value={state.issRate} inputMode="decimal" placeholder="ex.: 5" onValueChange={(_, v) => set("issRate", String(v))} className="mt-1" /></div>
          <div><Label>Código municipal (opcional)</Label><Input name="municipalCode" value={state.municipalCode} onValueChange={(_, v) => set("municipalCode", String(v))} className="mt-1" /></div>
        </div>}
        {!nonIss && <p className="text-xs text-muted-foreground">No Simples, a alíquota só vai na nota quando o cliente retém o ISS; mesmo assim deixe aqui a alíquota do município.</p>}
      </FormSection>

      <FormSection title="Padrões da nota" description="A nota nova com este serviço já vem assim. Dá para mudar em cada nota. Útil para cliente que sempre retém (ex.: indústrias que retêm ISS, IR e CSLL).">
        {!nonIss && <label className="flex items-center gap-2 text-sm"><Checkbox checked={state.defIssWithheld} onCheckedChange={(v) => set("defIssWithheld", v === true)} /> O cliente retém o ISS</label>}
        <div>
          <Label>Retenções federais (%)</Label>
          <div className="mt-1 grid grid-cols-2 sm:grid-cols-5 gap-3">
            {FEDERAL_TAXES.map((t) => (
              <div key={t.id}>
                <span className="text-xs text-muted-foreground">{t.name}</span>
                <Input name={`def-${t.id}`} value={state.defRetentions[t.id]} inputMode="decimal" placeholder="0"
                  onValueChange={(_, v) => setState((prev) => ({ ...prev, defRetentions: { ...prev.defRetentions, [t.id]: String(v) } }))} />
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">Deixe em branco o que não costuma reter. No Simples, quase sempre só há retenção quando o cliente exige.</p>
        </div>
        <div>
          <Label>Observações desta nota</Label>
          <Input type="textArea" name="defNotes" rows={2} value={state.defNotes} onValueChange={(_, v) => set("defNotes", String(v))} className="mt-1"
            placeholder="ex.: Retenção conforme IN RFB 1234/2012." />
          <p className="text-[11px] text-muted-foreground mt-0.5">Se vazio, vale a observação padrão do grupo.</p>
        </div>
      </FormSection>

      <IbsCbsSection nationalCode={state.nationalCode} indOp={state.ibsCbsIndOp} classTrib={state.ibsCbsClassTrib}
        onChange={(indOp, classTrib) => setState((prev) => ({ ...prev, ibsCbsIndOp: indOp, ibsCbsClassTrib: classTrib }))} />

      <FormSection title="Texto padrão da discriminação" description="Vira a descrição do serviço na nota; dá para editar em cada nota.">
        <Input type="textArea" name="description" rows={4} value={state.description} onValueChange={(_, v) => set("description", String(v))}
          placeholder="ex.: Treinamento de trabalho em altura (NR-35) para {cliente}, competência {competencia}." />
        <p className="text-[11px] text-muted-foreground">Variáveis: {"{cliente}"}, {"{competencia}"}, {"{valor}"}, {"{liquido}"}, {"{pedido}"}, {"{referencia}"}.</p>
      </FormSection>
    </FormPageGrid>
  );
}

/** Reforma tributária: indicador da operação (Anexo C) e cClassTrib, com a sugestão da tabela oficial. */
function IbsCbsSection({ nationalCode, indOp, classTrib, onChange }: { nationalCode: string; indOp: string; classTrib: string; onChange: (indOp: string, classTrib: string) => void }) {
  const { data: options } = useQuery({ queryKey: ["fiscalIndOp"], queryFn: async () => (await api.get<Array<{ code: string; description: string; place: string }>>("fiscal/catalog/indop")).data, staleTime: Infinity });
  const { data: suggestion } = useQuery({
    queryKey: ["fiscalIbsSuggestion", nationalCode],
    queryFn: async () => (await api.get<{ indOp?: string; classTrib?: string; name?: string; note?: string }>("fiscal/catalog/ibscbs-suggestion", { params: { code: nationalCode } })).data,
    enabled: nationalCode.length === 6,
  });
  const cst = classTrib.length >= 3 ? classTrib.slice(0, 3) : "";
  return (
    <FormSection title="IBS/CBS (reforma tributária)" description="Só vai na nota quando o IBS/CBS estiver ligado na configuração fiscal. Os valores são calculados pelo ambiente nacional.">
      {suggestion?.indOp && (
        <div className="rounded-lg border bg-muted/40 px-3 py-2 text-[13px] flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
          <span>Sugestão da tabela oficial: indicador <b className="font-mono">{suggestion.indOp}</b> · cClassTrib <b className="font-mono">{suggestion.classTrib}</b> ({suggestion.name}){suggestion.note ? <span className="block text-xs text-amber-700">{suggestion.note}</span> : null}</span>
          <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={() => onChange(suggestion.indOp!, suggestion.classTrib!)}>Usar a sugestão</Button>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="sm:col-span-2">
          <Label>Indicador da operação</Label>
          <Select name="ibsCbsIndOp" modal searchable state={indOp} placeholder="Selecione"
            options={(options ?? []).map((o) => ({ id: o.code, name: `${o.code} — ${o.description}` })) as never[]}
            onChange={(_, v) => onChange(pick(v), classTrib)} />
        </div>
        <div>
          <Label>cClassTrib</Label>
          <Input name="ibsCbsClassTrib" value={classTrib} maxLength={6} inputMode="numeric" placeholder="6 dígitos" onValueChange={(_, v) => onChange(indOp, String(v).replace(/\D/g, "").slice(0, 6))} className="mt-1" />
          {cst && <p className="text-[11px] text-muted-foreground mt-0.5">CST {cst}</p>}
        </div>
      </div>
    </FormSection>
  );
}
