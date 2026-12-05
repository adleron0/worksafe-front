import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import Icon from "@/components/general-components/Icon";
import Input from "@/components/general-components/Input";
import Select from "@/components/general-components/Select";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import StatusBadge from "@/components/general-components/StatusBadge";
import { FormPageGrid, FormPageSkeleton, FormSection, SummaryRow } from "@/components/general-components/FormPage";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { errorMessage } from "../../comercial/-shared/commercial";
import { dateBr, FISCAL_KEYS, FiscalSettings, formatDoc, useFiscalSettings } from "../../financeiro/_notas/-shared/fiscal";

const SIMPLES = [{ id: "3", name: "Optante do Simples (ME/EPP)" }, { id: "2", name: "MEI" }, { id: "1", name: "Não optante" }];
const SIMPLES_REGIME = [
  { id: "1", name: "Federais e ISS pelo Simples" },
  { id: "2", name: "Federais pelo Simples, ISS por fora" },
  { id: "3", name: "Federais e ISS por fora" },
];
const SPECIAL = [{ id: "0", name: "Nenhum" }, { id: "1", name: "Ato cooperado" }, { id: "2", name: "Estimativa" }, { id: "3", name: "Microempresa municipal" }, { id: "4", name: "Notário ou registrador" }, { id: "5", name: "Profissional autônomo" }, { id: "6", name: "Sociedade de profissionais" }, { id: "9", name: "Outros" }];
const pick = (v: string | string[]) => String(Array.isArray(v) ? v[0] ?? "" : v);

interface FormState {
  municipalRegistration: string; simplesNacional: string; simplesRegime: string; specialRegime: string;
  simplesTotalRate: string; pisCofinsCst: string; dpsSeries: string; nextDpsNumber: string; nextDpsNumberTest: string;
}
const formOf = (s: FiscalSettings): FormState => ({
  municipalRegistration: s.municipalRegistration ?? "", simplesNacional: String(s.simplesNacional), simplesRegime: s.simplesRegime ? String(s.simplesRegime) : "1",
  specialRegime: String(s.specialRegime), simplesTotalRate: s.simplesTotalRate !== null ? String(s.simplesTotalRate).replace(".", ",") : "", pisCofinsCst: s.pisCofinsCst,
  dpsSeries: s.dpsSeries, nextDpsNumber: String(s.nextDpsNumber), nextDpsNumberTest: String(s.nextDpsNumberTest),
});

/** Selo da situação fiscal de um CNPJ, usado na ficha e na lista de CNPJs da Empresa. */
export function FiscalReadyBadge({ ready, environment, hasCertificate, certificateDaysLeft, pending }: { ready: boolean; environment: "restrita" | "producao"; hasCertificate: boolean; certificateDaysLeft: number | null; pending: string[] }) {
  if (!hasCertificate) return <StatusBadge tone="warning" pulse={false}>Falta o certificado</StatusBadge>;
  if (certificateDaysLeft !== null && certificateDaysLeft < 0) return <StatusBadge tone="danger" pulse={false}>Certificado vencido</StatusBadge>;
  if (!ready) return <StatusBadge tone="warning" pulse={false}>{pending.length === 1 ? `Falta: ${pending[0].replace(/\.$/, "").toLowerCase()}` : `Faltam ${pending.length} itens`}</StatusBadge>;
  if (certificateDaysLeft !== null && certificateDaysLeft <= 30) return <StatusBadge tone="warning" pulse={false}>Certificado vence em {certificateDaysLeft} dias</StatusBadge>;
  return environment === "producao"
    ? <StatusBadge tone="success" pulse={false}>Pronto para emitir</StatusBadge>
    : <StatusBadge tone="info" pulse={false}>Pronto · em testes</StatusBadge>;
}

/**
 * Interruptor Testes/Produção da emissão de um CNPJ. Ligar a produção pede o
 * deslize de confirmação (as notas passam a valer); voltar para testes é direto.
 */
export function EnvironmentSwitch({ entityId, environment, ready, disabled }: { entityId: number; environment: "restrita" | "producao"; ready: boolean; disabled?: boolean }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const live = environment === "producao";
  const change = useMutation({
    mutationFn: async (value: "restrita" | "producao") => (await api.put<FiscalSettings>("fiscal/settings", { entityId, environment: value })).data,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: [FISCAL_KEYS.settings] });
      toast({ title: data.environment === "producao" ? "Emissão em produção" : "Emissão em testes", description: data.environment === "producao" ? "As próximas notas deste CNPJ valem de verdade." : "As próximas notas vão para a produção restrita, sem valor fiscal.", variant: "success" });
    },
    onError: (err) => toast({ title: "Não foi possível trocar o ambiente", description: errorMessage(err), variant: "destructive" }),
  });
  return (
    <>
      <label className={cn("flex items-center gap-2 text-sm select-none", disabled || change.isPending ? "opacity-60" : "cursor-pointer")}>
        <Switch checked={live} disabled={disabled || change.isPending || (!live && !ready)}
          onCheckedChange={(on) => (on ? setConfirming(true) : change.mutate("restrita"))} />
        <span className={cn("font-medium", live ? "text-green-700 dark:text-green-400" : "text-sky-700 dark:text-sky-300")}>{live ? "Produção" : "Testes"}</span>
      </label>
      <ConfirmDialog open={confirming} onOpenChange={setConfirming} title="Emitir em produção?"
        description="As notas deste CNPJ passam a ter valor fiscal (cancelar tem prazo e regras), geram a conta a receber e, se ligado, vão ao cliente. Dá para voltar para testes depois."
        slideLabel="Deslize para emitir em produção" onConfirm={() => change.mutate("producao")} />
    </>
  );
}

/**
 * Aba Fiscal da ficha do CNPJ: tudo o que deixa este CNPJ pronto para emitir
 * (certificado A1, como emite, numeração e ambiente). Os serviços fiscais e as
 * preferências do grupo ficam em Fiscal → Serviços fiscais.
 */
export default function EntityFiscalTab({ entityId }: { entityId: number }) {
  const { can } = useVerify();
  const queryClient = useQueryClient();
  const canConfig = can("config_fiscal");
  const { data: settings, isLoading, error } = useFiscalSettings(true, entityId);
  const [form, setForm] = useState<FormState | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const params = { entityId };
  useEffect(() => { if (settings && !form) setForm(formOf(settings)); }, [settings, form]);
  const set = (key: keyof FormState, value: string) => setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  const onSaved = (data: FiscalSettings) => {
    queryClient.setQueryData([FISCAL_KEYS.settings, entityId], data);
    queryClient.invalidateQueries({ queryKey: [FISCAL_KEYS.settings] });
    setForm(formOf(data));
  };

  const save = useMutation({
    mutationFn: async () => (await api.put<FiscalSettings>("fiscal/settings", {
      entityId, ...form,
      simplesNacional: Number(form!.simplesNacional), simplesRegime: form!.simplesNacional === "3" ? Number(form!.simplesRegime) : null, specialRegime: Number(form!.specialRegime),
      simplesTotalRate: form!.simplesTotalRate === "" ? null : Number(form!.simplesTotalRate.replace(",", ".")),
      nextDpsNumber: Number(form!.nextDpsNumber), nextDpsNumberTest: Number(form!.nextDpsNumberTest),
    })).data,
    onSuccess: (data) => { onSaved(data); toast({ title: "Dados fiscais salvos", variant: "success" }); },
    onError: (err) => toast({ title: "Não foi possível salvar", description: errorMessage(err), variant: "destructive" }),
  });
  const upload = useMutation({
    mutationFn: async () => {
      const data = new FormData();
      data.append("file", file!);
      data.append("password", password);
      return (await api.post<FiscalSettings>("fiscal/settings/certificate", data, { params, headers: { "Content-Type": "multipart/form-data" } })).data;
    },
    onSuccess: (data) => { onSaved(data); setFile(null); setPassword(""); if (fileRef.current) fileRef.current.value = ""; toast({ title: "Certificado guardado", description: data.certificateSubject ?? undefined, variant: "success" }); },
    onError: (err) => toast({ title: "Certificado não aceito", description: errorMessage(err), variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: async () => (await api.delete<FiscalSettings>("fiscal/settings/certificate", { params })).data,
    onSuccess: (data) => { onSaved(data); toast({ title: "Certificado removido", variant: "success" }); },
    onError: (err) => toast({ title: "Não foi possível remover", description: errorMessage(err), variant: "destructive" }),
  });
  const test = useMutation({
    mutationFn: async () => (await api.post<{ ok: boolean; message: string }>("fiscal/settings/test", null, { params })).data,
    onSuccess: (data) => toast({ title: data.ok ? "Conexão funcionando" : "Falha na conexão", description: data.message, variant: data.ok ? "success" : "destructive" }),
    onError: (err) => toast({ title: "Não foi possível testar", description: errorMessage(err), variant: "destructive" }),
  });

  if (isLoading) return <FormPageSkeleton />;
  if (error) return <p className="text-destructive">{errorMessage(error)}</p>;
  if (!settings || !form) return null;
  const live = settings.environment === "producao";

  return (
    <FormPageGrid aside={<>
      <section className="rounded-card border bg-card p-4 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Situação</p>
          <FiscalReadyBadge {...settings} />
        </div>
        {!settings.ready && <ul className="list-disc pl-4 text-xs text-amber-800 dark:text-amber-200 flex flex-col gap-1">{settings.pending.map((p) => <li key={p}>{p}</li>)}</ul>}
        <div className="border-t pt-2 flex flex-col gap-2">
          <SummaryRow label="Emite como">{settings.emitter.name}</SummaryRow>
          <SummaryRow label="Município">{settings.emitter.cityName ? `${settings.emitter.cityName}/${settings.emitter.uf}` : "—"}</SummaryRow>
          <SummaryRow label="Código IBGE">{settings.emitter.ibge ?? "falta a cidade na aba Dados"}</SummaryRow>
          <SummaryRow label="Serviços fiscais">{settings.serviceCodes}</SummaryRow>
        </div>
        <Link to="/financeiro/fiscal" className="text-xs text-primary hover:underline">Serviços fiscais e preferências do grupo</Link>
      </section>
      {canConfig && <Button type="button" disabled={save.isPending} onClick={() => save.mutate()}><Icon name="save" className="w-4 h-4" /> Salvar dados fiscais</Button>}
      {settings.hasCertificate && <Button type="button" variant="outline" disabled={test.isPending} onClick={() => test.mutate()}><Icon name="plug-zap" className="w-4 h-4" /> {test.isPending ? "Testando…" : "Testar conexão"}</Button>}
    </>}>

      <FormSection title="Certificado digital (e-CNPJ A1)" description="O arquivo .pfx deste CNPJ. Fica cifrado no servidor e nunca volta para a tela: serve para assinar as notas e entrar no ambiente nacional.">
        {settings.hasCertificate ? (
          <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
            <div className="min-w-0">
              <p className="font-medium truncate">{settings.certificateSubject}</p>
              <p className="text-xs text-muted-foreground">CNPJ {formatDoc(settings.certificateDocument)} · válido até {dateBr(settings.certificateValidTo)}
                {settings.certificateDaysLeft !== null && <> · {settings.certificateDaysLeft < 0 ? "vencido" : `faltam ${settings.certificateDaysLeft} dias`}</>}</p>
            </div>
            {canConfig && (
              <ConfirmDialog title="Remover o certificado?" description="Sem certificado este CNPJ não emite nem cancela notas pelo sistema." onConfirm={() => remove.mutate()}>
                <Button type="button" variant="ghost" size="sm" className="text-destructive">Remover</Button>
              </ConfirmDialog>
            )}
          </div>
        ) : <p className="text-sm text-muted-foreground">Nenhum certificado enviado.</p>}
        {settings.certificateDaysLeft !== null && settings.certificateDaysLeft <= 30 && <p className="text-sm text-amber-700">O certificado vence em breve: providencie o novo para não parar a emissão.</p>}
        {canConfig && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <div className="sm:col-span-2">
              <Label>{settings.hasCertificate ? "Trocar o certificado" : "Arquivo do certificado"} (.pfx ou .p12)</Label>
              <input ref={fileRef} type="file" accept=".pfx,.p12,application/x-pkcs12" className="mt-1 block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1.5"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </div>
            <div><Label>Senha do certificado</Label><Input name="certPassword" type="password" autoComplete="new-password" value={password} onValueChange={(_, v) => setPassword(String(v))} className="mt-1" /></div>
            <Button type="button" className="sm:col-span-3 sm:w-fit" disabled={!file || !password || upload.isPending} onClick={() => upload.mutate()}>
              <Icon name="upload" className="w-4 h-4" /> {upload.isPending ? "Enviando…" : "Enviar certificado"}
            </Button>
          </div>
        )}
      </FormSection>

      <FormSection title="Ambiente" description="Comece em Testes: as notas vão para a produção restrita, sem valor fiscal, não geram cobrança e não são enviadas ao cliente.">
        <EnvironmentSwitch entityId={entityId} environment={settings.environment} ready={settings.ready} disabled={!canConfig} />
        {!live && !settings.ready && canConfig && <p className="text-xs text-muted-foreground">Termine o que falta (ao lado) para poder ligar a produção.</p>}
        {!live && <p className="text-xs text-muted-foreground">Em produção, a numeração começa no número {settings.nextDpsNumber} da série {settings.dpsSeries}.</p>}
      </FormSection>

      <FormSection title="Como emite" description="Como este CNPJ aparece para a prefeitura. Na dúvida, confirme com o contador.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div><Label>Situação no Simples Nacional</Label><Select name="simplesNacional" options={SIMPLES as never[]} state={form.simplesNacional} onChange={(_, v) => set("simplesNacional", pick(v))} disabled={!canConfig} modal /></div>
          {form.simplesNacional === "3" && <div><Label>Regime de apuração</Label><Select name="simplesRegime" options={SIMPLES_REGIME as never[]} state={form.simplesRegime} onChange={(_, v) => set("simplesRegime", pick(v))} disabled={!canConfig} modal /></div>}
          {form.simplesNacional === "3" && (
            <div>
              <Label>% aproximado dos tributos (Simples)</Label>
              <Input name="simplesTotalRate" value={form.simplesTotalRate} inputMode="decimal" placeholder="ex.: 6" onValueChange={(_, v) => set("simplesTotalRate", String(v))} disabled={!canConfig} className="mt-1" />
              <p className="text-[11px] text-muted-foreground mt-0.5">Vai na nota (pTotTribSN). Use a alíquota efetiva do DAS.</p>
            </div>
          )}
          <div><Label>Regime especial de tributação</Label><Select name="specialRegime" options={SPECIAL as never[]} state={form.specialRegime} onChange={(_, v) => set("specialRegime", pick(v))} disabled={!canConfig} modal /></div>
          <div>
            <Label>Inscrição municipal</Label>
            <Input name="municipalRegistration" value={form.municipalRegistration} onValueChange={(_, v) => set("municipalRegistration", String(v))} disabled={!canConfig} className="mt-1" />
            <p className="text-[11px] text-muted-foreground mt-0.5">Só se o município exigir. Se a nota for rejeitada com E0120, deixe em branco.</p>
          </div>
          <div>
            <Label>CST do PIS/COFINS (quando o cliente retém)</Label>
            <Input name="pisCofinsCst" value={form.pisCofinsCst} maxLength={2} onValueChange={(_, v) => set("pisCofinsCst", String(v))} disabled={!canConfig} className="mt-1" />
          </div>
        </div>
      </FormSection>

      <FormSection title="Numeração" description="Série própria do WorkSafe, diferente da de outro emissor, para os dois conviverem sem colidir (de 1 a 49999).">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div><Label>Série</Label><Input name="dpsSeries" value={form.dpsSeries} inputMode="numeric" onValueChange={(_, v) => set("dpsSeries", String(v))} disabled={!canConfig} className="mt-1" /></div>
          <div><Label>Próximo número (produção)</Label><Input name="nextDpsNumber" value={form.nextDpsNumber} inputMode="numeric" onValueChange={(_, v) => set("nextDpsNumber", String(v))} disabled={!canConfig} className="mt-1" /></div>
          <div><Label>Próximo número (testes)</Label><Input name="nextDpsNumberTest" value={form.nextDpsNumberTest} inputMode="numeric" onValueChange={(_, v) => set("nextDpsNumberTest", String(v))} disabled={!canConfig} className="mt-1" /></div>
        </div>
      </FormSection>
    </FormPageGrid>
  );
}
