import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import Icon from "@/components/general-components/Icon";
import Input from "@/components/general-components/Input";
import CalendarPicker from "@/components/general-components/Calendar";
import PageHeader from "@/components/general-components/PageHeader";
import StatusBadge from "@/components/general-components/StatusBadge";
import TagBadge from "@/components/general-components/TagBadge";
import DataTable, { DataColumn, EmptyState } from "@/components/general-components/DataTable";
import { FormSection } from "@/components/general-components/FormPage";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { errorMessage } from "../../comercial/-shared/commercial";
import { formatCnpj, useEntities } from "@/components/general-components/EntitySelect";
import { EnvironmentSwitch, FiscalReadyBadge } from "../../empresa/-components/EntityFiscalTab";
import { FEDERAL_TAXES, FISCAL_KEYS, FiscalSettings, ServiceCode, useFiscalOverview, useFiscalSettings, useServiceCodes } from "../_notas/-shared/fiscal";

export const Route = createFileRoute("/_authenticated/financeiro/_fiscal/fiscal")({
  component: FiscalPage,
});

interface Prefs { autoSendEmail: boolean; autoEmitTraining: boolean; ibsCbsEnabled: boolean; rentalNfseFrom: string; defaultNotes: string }
const prefsOf = (s: FiscalSettings): Prefs => ({
  autoSendEmail: s.autoSendEmail, autoEmitTraining: s.autoEmitTraining, ibsCbsEnabled: s.ibsCbsEnabled,
  rentalNfseFrom: s.rentalNfseFrom ? s.rentalNfseFrom.slice(0, 10) : "", defaultNotes: s.defaultNotes ?? "",
});

/** Resumo dos padrões do serviço numa linha ("ISS retido · IR 1,5% · CSLL 1%"). */
const defaultsLabel = (s: ServiceCode) => {
  const parts: string[] = [];
  if (s.defaults?.issWithheld) parts.push("ISS retido");
  for (const t of FEDERAL_TAXES) {
    const rate = s.defaults?.retentions?.[t.id];
    if (rate) parts.push(`${t.name} ${String(rate).replace(".", ",")}%`);
  }
  return parts.join(" · ");
};

/**
 * Fiscal: os serviços fiscais (cadastrados uma vez, emitidos pelos CNPJs
 * marcados) e as preferências do grupo. Certificado, regime, série e ambiente
 * de cada CNPJ ficam na aba Fiscal da ficha dele, em Empresas do grupo.
 */
function FiscalPage() {
  const { can } = useVerify();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canConfig = can("config_fiscal");
  const canEntities = can("config_empresas_grupo");
  const { entities, multi, byId } = useEntities();
  const { data: overview } = useFiscalOverview(can("view_nfse"));
  const { data: settings } = useFiscalSettings(can("view_nfse"));
  const { data: services, isLoading: loadingServices } = useServiceCodes(true);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  useEffect(() => { if (settings && !prefs) setPrefs(prefsOf(settings)); }, [settings, prefs]);
  const set = <K extends keyof Prefs>(key: K, value: Prefs[K]) => setPrefs((prev) => (prev ? { ...prev, [key]: value } : prev));

  const save = useMutation({
    mutationFn: async () => (await api.put<FiscalSettings>("fiscal/settings/preferences", { ...prefs, rentalNfseFrom: prefs!.rentalNfseFrom || null })).data,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: [FISCAL_KEYS.settings] });
      setPrefs(prefsOf(data));
      toast({ title: "Preferências salvas", description: multi ? "Valem para todos os CNPJs do grupo." : undefined, variant: "success" });
    },
    onError: (err) => toast({ title: "Não foi possível salvar", description: errorMessage(err), variant: "destructive" }),
  });

  if (!can("view_nfse")) return null;
  const emittedBy = (s: ServiceCode) => {
    if (!s.entityIds?.length) return <span className="text-xs text-muted-foreground whitespace-nowrap">todos os CNPJs</span>;
    return (
      <div className="flex flex-wrap gap-1">
        {s.entityIds.map((id) => { const e = byId.get(id); return e ? <TagBadge key={id} color={e.color ?? undefined}>{e.tradeName}</TagBadge> : null; })}
      </div>
    );
  };
  const serviceColumns: DataColumn<ServiceCode>[] = [
    {
      id: "name", header: "Serviço", className: "min-w-[200px]",
      cell: (s) => (
        <div className="min-w-0">
          <p className="font-medium flex items-center gap-1.5 flex-wrap">{s.name}{s.isDefault && <TagBadge>padrão</TagBadge>}{s.rental && <TagBadge icon="truck">locação</TagBadge>}</p>
          {defaultsLabel(s) && <p className="text-xs text-muted-foreground">{defaultsLabel(s)}</p>}
        </div>
      ),
    },
    { id: "code", header: "Código nacional", className: "min-w-[240px]", cell: (s) => <div className="max-w-[24rem]"><p className="font-mono text-xs">{s.nationalCode}</p><p className="text-xs text-muted-foreground truncate">{s.nationalLabel}</p></div> },
    ...(multi ? [{ id: "entities", header: "Emitido por", cell: emittedBy }] : []),
    { id: "iss", header: "ISS", align: "right", cell: (s) => (s.nonIss ? <span className="text-xs text-muted-foreground whitespace-nowrap">não incide</span> : <span className="tabular-nums">{s.issRate !== null ? `${String(s.issRate).replace(".", ",")}%` : "—"}</span>) },
    { id: "ibs", header: "IBS/CBS", cell: (s) => (s.ibsCbsClassTrib ? <span className="font-mono text-xs">{s.ibsCbsIndOp} · {s.ibsCbsClassTrib}</span> : <span className="text-xs text-muted-foreground">—</span>) },
    { id: "status", header: "Situação", cell: (s) => <StatusBadge tone={s.inactiveAt ? "neutral" : "success"} pulse={false}>{s.inactiveAt ? "Inativo" : "Ativo"}</StatusBadge> },
  ];

  return (
    <>
      <PageHeader title="Fiscal" description="Serviços fiscais e preferências da emissão de NFS-e (padrão nacional). O interruptor de cada CNPJ troca entre Testes e Produção; certificado, regime e numeração ficam em Empresa → CNPJs." />

      <section className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {entities.map((e) => {
          const o = overview?.find((x) => x.entityId === e.id);
          return (
            <div key={e.id} className="rounded-card border bg-card p-4 flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold truncate flex items-center gap-2"><span className="size-2.5 rounded-full shrink-0" style={{ background: e.color ?? "hsl(var(--border))" }} />{e.tradeName}</p>
                  <p className="text-xs text-muted-foreground tabular-nums mt-0.5">{formatCnpj(e.cnpj)}</p>
                </div>
                {o && <EnvironmentSwitch entityId={e.id} environment={o.environment} ready={o.ready} disabled={!canConfig} />}
              </div>
              <div className="flex items-center justify-between gap-2 mt-auto">
                {o ? <FiscalReadyBadge {...o} /> : <span />}
                {canEntities && <Link to="/empresa/cnpjs/$entityId" params={{ entityId: String(e.id) }} search={{ aba: "fiscal" }} className="text-xs text-primary flex items-center gap-1 hover:underline">Configurar <Icon name="arrow-right" className="w-3 h-3" /></Link>}
              </div>
            </div>
          );
        })}
      </section>

      <Link to="/financeiro/fiscal/impostos" className="mb-4 flex items-center gap-3 rounded-card border bg-card p-4 hover:bg-muted/40 transition-colors">
        <Icon name="landmark" className="w-5 h-5 text-primary shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">Impostos e guias</span>
          <span className="block text-xs text-muted-foreground">Faturamento dos 12 meses (Simples), o % de ISS das notas com retenção e as guias conferidas pela Helena.</span>
        </span>
        <Icon name="arrow-right" className="w-4 h-4 text-muted-foreground" />
      </Link>

      <div className="flex flex-col gap-4">
        <FormSection title="Serviços fiscais" description="O que vai no campo serviço da nota: código nacional, alíquota, quem emite, padrões (retenções) e o texto. Uma nota leva um serviço.">
          <DataTable rows={services} columns={serviceColumns} getRowId={(s) => s.id} ariaLabel="Serviços fiscais" minWidth={760} loading={loadingServices}
            onRowClick={canConfig ? (s) => navigate({ to: "/financeiro/fiscal/servicos/$serviceId", params: { serviceId: String(s.id) } }) : undefined}
            rowClassName={(s) => (s.inactiveAt ? "opacity-60" : undefined)}
            empty={<EmptyState title="Nenhum serviço fiscal." description="Cadastre os serviços que vocês faturam: treinamento, serviço em altura, locação..." />} />
          {canConfig && <Button type="button" variant="outline" className="w-fit" onClick={() => navigate({ to: "/financeiro/fiscal/servicos/novo" })}><Icon name="plus" className="w-4 h-4" /> Novo serviço fiscal</Button>}
        </FormSection>

        {prefs && (
          <FormSection title="Preferências" description={multi ? "Valem para todos os CNPJs do grupo." : "O que acontece depois que a nota é autorizada."}>
            <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={prefs.autoSendEmail} disabled={!canConfig} onCheckedChange={(v) => set("autoSendEmail", v === true)} />
              <span>Enviar o PDF e o XML ao contato fiscal do cliente quando a nota for autorizada<span className="block text-xs text-muted-foreground">Nota de testes nunca é enviada ao cliente.</span></span></label>
            <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={prefs.autoEmitTraining} disabled={!canConfig} onCheckedChange={(v) => set("autoEmitTraining", v === true)} />
              <span>Emitir sozinho a nota da inscrição paga em turma aberta<span className="block text-xs text-muted-foreground">Só para os pagamentos de depois de ligar. Inscrição com dado faltando fica como rascunho em Notas a emitir. Vaga paga por contrato tem a nota pelo contrato.</span></span></label>
            <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={prefs.ibsCbsEnabled} disabled={!canConfig} onCheckedChange={(v) => set("ibsCbsEnabled", v === true)} />
              <span>Informar o grupo IBS/CBS na nota (reforma tributária)<span className="block text-xs text-muted-foreground">Vai o indicador da operação e o cClassTrib de cada serviço; os valores são calculados pelo ambiente nacional. Para o Simples, as regras valem a partir de 01/01/2027. Ligue depois de confirmar os códigos com o contador.</span></span></label>
            <div className="max-w-xs">
              <Label>NFS-e de locação de bens móveis a partir de</Label>
              <CalendarPicker mode="natural" name="rentalNfseFrom" value={prefs.rentalNfseFrom || null} placeholder="ainda opcional" disabled={!canConfig} onValueChange={(_, v) => set("rentalNfseFrom", v ?? "")} className="mt-1" />
              <p className="text-[11px] text-muted-foreground mt-0.5">Obrigatória a partir de 01/01/2027 (Ato Conjunto RFB/CGIBS nº 7/2026). Código 99.04.01, sem ISS.</p>
            </div>
            <div>
              <Label>Observações padrão da nota</Label>
              <Input type="textArea" name="defaultNotes" rows={3} value={prefs.defaultNotes} onValueChange={(_, v) => set("defaultNotes", String(v))} disabled={!canConfig} className="mt-1"
                placeholder="ex.: Valor líquido a pagar: {liquido}. Pedido {pedido}." />
              <p className="text-[11px] text-muted-foreground mt-0.5">Variáveis: {"{cliente}"}, {"{competencia}"}, {"{valor}"}, {"{liquido}"}, {"{pedido}"}, {"{referencia}"}. O serviço fiscal pode ter observação própria.</p>
            </div>
            {canConfig && <Button type="button" className="w-fit" disabled={save.isPending} onClick={() => save.mutate()}><Icon name="save" className="w-4 h-4" /> Salvar preferências</Button>}
          </FormSection>
        )}
      </div>
    </>
  );
}
