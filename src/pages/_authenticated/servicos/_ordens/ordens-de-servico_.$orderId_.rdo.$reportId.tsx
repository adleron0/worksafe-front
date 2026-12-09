import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { post } from "@/services/api";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input as ShadInput } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import CalendarPicker from "@/components/general-components/Calendar";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Icon from "@/components/general-components/Icon";
import Select from "@/components/general-components/Select";
import { cn } from "@/lib/utils";
import { dateBr, errorMessage } from "../../comercial/-shared/commercial";
import { ORDERS_ABILITY, RDO_PERMISSION, REVIEW_RDO_PERMISSION, ORDERS_KEY, ORDER_KEY, ordersApi } from "../-shared/orders";
import {
  CONDITION_OPTIONS, CrewMember, DIARY_KEY, ReportAbsence, ScheduledPerson, OCCURRENCE_OPTIONS, Occurrence, Photo, RECENT_REPORTS_KEY, REPORT_KEY, Report, ReportStatusBadge, SHIFT_OPTIONS, StepProgress, TimeField, WEATHER_OPTIONS,
  hoursText, isTime, reportsApi, spanMinutes, workedHours,
} from "../-shared/reports";
import { TEAM_OPTIONS_KEY, TeamOptions, TeamPicker } from "../-shared/team";
import { useBotContext } from "@/pages/_authenticated/bots/-shared/bot-chat";

export const Route = createFileRoute("/_authenticated/servicos/_ordens/ordens-de-servico_/$orderId_/rdo/$reportId")({
  // `date`: RDO novo de um dia que ficou sem (vem do calendário da obra)
  validateSearch: (search: Record<string, unknown>): { date?: string } => (/^\d{4}-\d{2}-\d{2}$/.test(String(search.date ?? "")) ? { date: String(search.date) } : {}),
  component: ReportPage,
});

/** O RDO em três momentos do dia, cada um uma tela curta no celular. */
type Moment = "chegada" | "durante" | "saida";
const MOMENTS: Array<{ id: Moment; name: string; icon: string; hint: string }> = [
  { id: "chegada", name: "Chegada", icon: "sunrise", hint: "Hora de entrada, clima, frente de trabalho e equipe" },
  { id: "durante", name: "Durante", icon: "hammer", hint: "O que foi feito, avanço, ocorrências e fotos" },
  { id: "saida", name: "Saída", icon: "sunset", hint: "Hora de saída, clima e como a frente ficou" },
];
/** Em que momento o RDO abre: novo na chegada; com entrada e sem saída, durante; com saída, na saída. */
const momentOf = (report: Report): Moment => (report.id === null || !report.startTime ? "chegada" : report.endTime ? "saida" : "durante");

/** Na tela a pessoa sempre tem os três campos (vazios quando segue a hora do dia); `own` abre o bloco da hora própria. */
interface CrewRow extends CrewMember { in: string; out: string; leaveReason: string; own: boolean }
interface Form {
  date: string; shift: string; weather: string; crew: CrewRow[]; absent: ReportAbsence[]; activities: string; progress: StepProgress[];
  occurrences: Occurrence[]; equipment: string; photos: Photo[]; notes: string;
  startTime: string; endTime: string; breakMinutes: number; weatherEnd: string; startCondition: string; endCondition: string; startNote: string; endNote: string;
}
const crewRow = (member: CrewMember): CrewRow => ({ ...member, in: member.in ?? "", out: member.out ?? "", leaveReason: member.leaveReason ?? "", own: Boolean(member.in || member.out || member.leaveReason) });
const formOf = (report: Report): Form => ({
  date: report.date, shift: report.shift, weather: report.weather, crew: report.crew.map(crewRow),
  // a falta que o fechamento pôs sozinho não é do formulário: reabrir tira
  absent: (report.absent ?? []).filter((item) => !item.auto), activities: report.activities ?? "", progress: report.progress,
  occurrences: report.occurrences, equipment: report.equipment ?? "", photos: report.photos, notes: report.notes ?? "",
  startTime: report.startTime ?? "", endTime: report.endTime ?? "", breakMinutes: report.breakMinutes ?? 60, weatherEnd: report.weatherEnd ?? "",
  startCondition: report.startCondition ?? "", endCondition: report.endCondition ?? "", startNote: report.startNote ?? "", endNote: report.endNote ?? "",
});
const MAX_PHOTOS = 30;
/** Horas digitadas: aceita vírgula e não deixa passar texto. */
const toHours = (value: string) => { const out = Number(value.replace(",", ".")); return Number.isFinite(out) && out >= 0 ? out : 0; };
const hoursField = (value: number) => String(value).replace(".", ",");

/** Campo de horas que aceita vírgula ("1,5"): guarda o texto como foi digitado e repassa só o número.
 *  Quando o número muda por fora (horas recalculadas pela entrada e saída), o texto acompanha. */
function HoursInput({ value, onValue, ...props }: Omit<React.ComponentProps<typeof ShadInput>, "value" | "onChange"> & { value: number; onValue: (hours: number) => void }) {
  const [text, setText] = useState(() => hoursField(value));
  useEffect(() => { setText((current) => (toHours(current) === value ? current : hoursField(value))); }, [value]);
  return (
    <ShadInput {...props} inputMode="decimal" value={text}
      onChange={(event) => { const next = event.target.value.replace(/[^\d.,]/g, ""); setText(next); onValue(toHours(next)); }} />
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-card border bg-card p-4">
      <h2 className="font-semibold">{title}</h2>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      <div className="mt-3 grid gap-3">{children}</div>
    </section>
  );
}

/** Condição da frente de trabalho (normal, com restrição, sem condição) e a observação que a explica. */
function ConditionField({ label, value, note, disabled, placeholder, onValue, onNote }: {
  label: string; value: string; note: string; disabled: boolean; placeholder: string; onValue: (value: string) => void; onNote: (value: string) => void;
}) {
  return (
    <div>
      <Label className="text-xs">{label}</Label>
      <div className="mt-1 grid grid-cols-1 sm:grid-cols-3 gap-2" role="radiogroup" aria-label={label}>
        {CONDITION_OPTIONS.map((option) => (
          <Button key={option.id} type="button" role="radio" aria-checked={value === option.id} variant={value === option.id ? "default" : "outline"} disabled={disabled}
            className="h-11 gap-2" onClick={() => onValue(value === option.id ? "" : option.id)}>
            <Icon name={option.icon} className="w-4 h-4" /> {option.name}
          </Button>
        ))}
      </div>
      <Textarea aria-label={`Observação: ${label}`} className="mt-2" rows={2} maxLength={500} value={note} disabled={disabled} placeholder={placeholder} onChange={(event) => onNote(event.target.value)} />
    </div>
  );
}

const FINDINGS_KEY = "serviceReportFindings";

/** O que conferir neste RDO. Só avisa: quem preenche corrige, quem revisa decide. */
function Findings({ items }: { items: string[] }) {
  const [all, setAll] = useState(false);
  // gente em duas obras ao mesmo tempo vem primeiro: é o que mais pesa na revisão
  const sorted = [...items.filter((text) => text.includes("no mesmo dia")), ...items.filter((text) => !text.includes("no mesmo dia"))];
  const shown = all ? sorted : sorted.slice(0, 3);
  return (
    <div role="status" className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
      <p className="flex items-center gap-1.5 font-medium"><Icon name="list-checks" className="w-4 h-4 shrink-0" /> {items.length === 1 ? "1 ponto para conferir" : `${items.length} pontos para conferir`}</p>
      <ul className="mt-1 list-disc pl-5 text-xs grid gap-0.5">{shown.map((text, index) => <li key={index}>{text}</li>)}</ul>
      {sorted.length > 3 && (
        <button type="button" className="mt-1 text-xs underline" onClick={() => setAll((current) => !current)}>{all ? "Mostrar menos" : `Ver todos (${sorted.length})`}</button>
      )}
    </div>
  );
}

/** RDO de um dia de obra, pensado para o celular: uma coluna, campos grandes, botões fixos embaixo. */
function ReportPage() {
  const { orderId, reportId } = Route.useParams();
  const search = Route.useSearch();
  const { can } = useVerify();
  const { user } = useAuth();
  const [moment, setMoment] = useState<Moment | null>(null);
  const [otherSteps, setOtherSteps] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [picking, setPicking] = useState(false);
  // funções do cadastro de quem foi incluído pela lista: [nome, id]
  const [extraRoles, setExtraRoles] = useState<Array<[string, number | null]>>([]);
  const isNew = reportId === "novo";
  const input = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [uploading, setUploading] = useState(false);
  const [noting, setNoting] = useState<"reopen" | "return" | null>(null);
  // RDO novo com algo digitado e outro dia escolhido: pergunta antes de trocar pelo modelo daquele dia
  const [askDate, setAskDate] = useState<string | null>(null);
  // o calendário guarda o dia clicado por dentro: cancelar a troca o remonta com a data que ficou
  const [dateKey, setDateKey] = useState(0);

  // quem pode entrar na equipe do dia: os funcionários, com a disponibilidade na data do RDO
  const pickDate = form?.date ?? "";
  // a parte do dia do RDO: quem está só de manhã em outra obra está livre para o RDO da tarde
  const pickShift = (form?.shift || "integral") as "integral" | "manha" | "tarde" | "noite";
  const { data: teamOptions } = useQuery({
    queryKey: [TEAM_OPTIONS_KEY, Number(orderId), { from: pickDate, to: pickDate, shift: pickShift }], enabled: picking && !!pickDate, staleTime: 60 * 1000,
    queryFn: () => ordersApi.get<TeamOptions>(`${orderId}/team-options`, { from: pickDate, to: pickDate, shift: pickShift }),
  });
  const { data: report, isLoading, error } = useQuery({
    queryKey: [REPORT_KEY, orderId, reportId, search.date ?? null],
    queryFn: () => reportsApi.get<Report>(isNew ? `service-orders/${orderId}/reports/template` : `service-reports/${reportId}`, isNew && search.date ? { date: search.date } : undefined),
    // o modelo em branco não é guardado: abrir de novo traz a equipe e o avanço atuais
    gcTime: isNew ? 0 : undefined,
  });
  // pontos para conferir, calculados pela API (o mesmo que o bot lê): falta preencher, horas fora do comum, gente em duas obras no mesmo dia...
  const { data: findings } = useQuery({
    queryKey: [FINDINGS_KEY, reportId], enabled: !isNew && !!report, staleTime: 30 * 1000,
    queryFn: () => reportsApi.get<string[]>(`service-reports/${reportId}/findings`),
  });
  // bots nas páginas: o bot sabe qual registro está aberto ("este", "esta")
  useBotContext({ entity: "rdo", id: Number(reportId) || undefined, label: "RDO", title: report ? `RDO de ${report.date.slice(0, 10).split("-").reverse().join("/")} · OS ${report.order?.number ?? orderId}` : undefined });
  useEffect(() => { if (report) { setForm(formOf(report)); setMoment((current) => current ?? momentOf(report)); } }, [report]);

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: [DIARY_KEY, orderId] });
    queryClient.invalidateQueries({ queryKey: [RECENT_REPORTS_KEY] });
    queryClient.invalidateQueries({ queryKey: [ORDERS_KEY] });
    queryClient.invalidateQueries({ queryKey: [ORDER_KEY, orderId] });
    queryClient.invalidateQueries({ queryKey: [FINDINGS_KEY] });
  };
  const fail = (title: string) => (err: unknown) => toast({ title, description: errorMessage(err), variant: "destructive" });
  /** Salva (criando no primeiro salvamento) e, se pedido, fecha em seguida. */
  const { mutate: save, isPending: saving } = useMutation({
    mutationFn: async ({ value, close }: { value: Form; close: boolean }) => {
      const saved = isNew ? await reportsApi.post<Report>(`service-orders/${orderId}/reports`, value) : await reportsApi.put<Report>(`service-reports/${reportId}`, value);
      return close ? reportsApi.patch<Report>(`service-reports/${saved.id}/close`) : saved;
    },
    onSuccess: (result, { close }) => {
      refreshAll();
      queryClient.setQueryData([REPORT_KEY, orderId, String(result.id)], result);
      toast({ title: close ? "RDO fechado" : "RDO salvo", variant: "success" });
      if (close) navigate({ to: "/servicos/ordens-de-servico/$orderId", params: { orderId } });
      else if (isNew) navigate({ to: "/servicos/ordens-de-servico/$orderId/rdo/$reportId", params: { orderId, reportId: String(result.id) }, replace: true });
      else setForm(formOf(result));
    },
    onError: fail("Não foi possível salvar o RDO"),
  });
  const { mutate: remove } = useMutation({
    mutationFn: () => reportsApi.delete(`service-reports/${reportId}`),
    onSuccess: () => { refreshAll(); toast({ title: "Rascunho apagado", variant: "success" }); navigate({ to: "/servicos/ordens-de-servico/$orderId", params: { orderId } }); },
    onError: fail("Não foi possível apagar"),
  });

  if (!can(`view_${ORDERS_ABILITY}`)) return null;
  const back = <Link to="/servicos/ordens-de-servico/$orderId" params={{ orderId }} className="text-xs text-muted-foreground hover:underline inline-flex items-center gap-1"><Icon name="arrow-left" className="w-3 h-3" /> Voltar para a ordem de serviço</Link>;
  if (error) return <div className="p-4"><p className="text-destructive font-medium">Erro: {errorMessage(error)}</p>{back}</div>;
  if (isLoading || !report || !form) return <div className="grid gap-3"><Skeleton className="h-16 w-full" /><Skeleton className="h-40 w-full" /><Skeleton className="h-40 w-full" /></div>;

  const editable = report.editable && can(RDO_PERMISSION);
  // devolver para quem preencheu é do coordenador (quem altera a OS)
  // devolver e reabrir o RDO de outra pessoa é conferência (conferir_rdo); o próprio, quem lança reabre
  const canReturn = !isNew && can(REVIEW_RDO_PERMISSION) && !report.returned;
  const canReopen = report.status === "fechado" && can(RDO_PERMISSION) && (can(REVIEW_RDO_PERMISSION) || (!!user?.sub && report.createdByUserId === user.sub));
  const dirty = isNew || JSON.stringify(form) !== JSON.stringify(formOf(report));
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((current) => (current ? { ...current, [key]: value } : current));
  /** Recarrega o modelo do RDO novo para outro dia: a equipe e as etapas previstas são as daquele dia, não as de hoje. */
  const loadDate = (date: string) => navigate({ to: "/servicos/ordens-de-servico/$orderId/rdo/$reportId", params: { orderId, reportId }, search: { date }, replace: true });
  const changeDate = (date: string) => {
    if (!date || date === form.date) return;
    if (!isNew) return set("date", date);
    const typed = JSON.stringify({ ...form, date: report.date }) !== JSON.stringify(formOf(report));
    if (typed) setAskDate(date); else loadDate(date);
  };
  const hoursPerDay = report.hoursPerDay ?? 8;
  /** Horas de cada pessoa pela entrada e saída (a dela, ou a do dia); sem as duas horas, fica o que estava digitado. */
  const timed = (value: Form): Form => ({
    ...value,
    crew: value.crew.map((member) => {
      const worked = workedHours(member.in || value.startTime, member.out || value.endTime, value.breakMinutes, hoursPerDay, value.shift === "noite");
      return worked ? { ...member, ...worked } : member;
    }),
  });
  /** Mudou hora, intervalo ou turno: as horas da equipe são refeitas. */
  const setTimes = (patch: Partial<Form>) => setForm((current) => (current ? timed({ ...current, ...patch }) : current));
  const setCrew = (index: number, patch: Partial<CrewRow>) => set("crew", form.crew.map((member, i) => (i === index ? { ...member, ...patch } : member)));
  const setCrewTimes = (index: number, patch: Partial<CrewRow>) => setForm((current) => (current ? timed({ ...current, crew: current.crew.map((member, i) => (i === index ? { ...member, ...patch } : member)) }) : current));
  const overnight = form.shift === "noite";
  const leftEarly = (member: CrewRow) => isTime(member.out) && isTime(form.startTime) && isTime(form.endTime)
    && spanMinutes(form.startTime, member.out, overnight) < spanMinutes(form.startTime, form.endTime, overnight);
  const daySpan = isTime(form.startTime) && isTime(form.endTime) ? spanMinutes(form.startTime, form.endTime, overnight) : null;
  const setOccurrence = (index: number, patch: Partial<Occurrence>) => set("occurrences", form.occurrences.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  // funções: as vendidas na proposta e as que já estão na equipe do dia
  // funções orçadas na proposta, as do cadastro de quem foi incluído e as que já estão lançadas
  const roleIds = new Map<string, number | null>([...(report.roleOptions ?? []).map((role): [string, number | null] => [role.name, role.professionalId]), ...extraRoles]);
  const roles = [...new Set([...report.roles, ...roleIds.keys(), ...form.crew.map((member) => member.role).filter(Boolean)])];
  /** O id da função no cadastro: é por ele que o custo de mão de obra casa com o orçado. */
  const roleIdOf = (role: string) => roleIds.get(role) ?? null;
  const linkedIds = new Set(form.crew.map((member) => member.employeeId).filter((id): id is number => !!id));
  const totalHours = form.crew.reduce((sum, member) => sum + member.hours, 0);
  const totalOvertime = form.crew.reduce((sum, member) => sum + member.overtime, 0);
  // lendo (fechado ou sem permissão), tudo de uma vez; preenchendo, um momento por vez
  const showAll = !editable;
  const current = moment ?? "chegada";
  const shows = (which: Moment) => showAll || current === which;
  const nextMoment = MOMENTS[MOMENTS.findIndex((item) => item.id === current) + 1];
  // à vista: as previstas para hoje e as que já começaram e não terminaram; o resto fica em "outra etapa"
  const inFocus = (step: StepProgress) => !!step.today || (step.percent > 0 && step.percent < 100);
  const todaySteps = form.progress.filter(inFocus);
  const restSteps = form.progress.filter((step) => !inFocus(step));
  const progressSlider = (step: StepProgress) => {
    const index = form.progress.findIndex((item) => item.step === step.step);
    return (
      <div key={step.step}>
        <div className="flex items-baseline justify-between gap-3 text-sm"><span className="min-w-0 break-words">{step.title}</span><b className="tabular-nums shrink-0">{step.percent}%</b></div>
        <Slider className="mt-2" min={0} max={100} step={5} value={[step.percent]} disabled={!editable} aria-label={`Avanço de ${step.title}`}
          onValueChange={([value]) => set("progress", form.progress.map((item, i) => (i === index ? { ...item, percent: value } : item)))} />
      </div>
    );
  };

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_PHOTOS - form.photos.length;
    if (room <= 0) return toast({ title: `No máximo ${MAX_PHOTOS} fotos por RDO`, variant: "destructive" });
    setUploading(true);
    try {
      for (const file of Array.from(files).slice(0, room)) {
        if (!file.type.startsWith("image/")) { toast({ title: `${file.name} não é uma imagem`, variant: "destructive" }); continue; }
        const response = await post<{ imageUrl: string }, { image: File }>("images", "s3", { image: file });
        if (!response?.imageUrl) throw new Error("sem endereço");
        const url = response.imageUrl;
        setForm((current) => (current ? { ...current, photos: [...current.photos, { url, caption: "" }] } : current));
      }
    } catch {
      toast({ title: "Não foi possível enviar a foto", description: "Tente de novo. Se continuar, confira o sinal e o tamanho do arquivo.", variant: "destructive" });
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="pb-24">
      <ConfirmDialog open={!!askDate} onOpenChange={(open) => { if (!open) { setAskDate(null); setDateKey((key) => key + 1); } }}
        title={`Trocar o RDO para ${dateBr(askDate)}?`}
        description={`A equipe, o avanço e as etapas previstas passam a ser as de ${dateBr(askDate)}, e o que já foi digitado aqui se perde. Para manter o que digitou, cancele, salve o rascunho e troque a data depois: o RDO salvo acompanha a data escolhida.`}
        onConfirm={() => { const date = askDate; setAskDate(null); if (date) loadDate(date); }} />
      {back}
      <div className="flex flex-wrap items-center gap-2 mt-1">
        <h1 className="text-xl font-bold">RDO de {dateBr(form.date)}</h1>
        {!isNew && <ReportStatusBadge status={report.status} returned={!!report.returned} />}
      </div>
      <p className="text-sm text-muted-foreground truncate">{report.order.customer?.name} · {report.order.number} · {report.order.title}</p>
      {report.returned && (
        <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100">
          <p className="font-medium flex items-center gap-1.5"><Icon name="undo-2" className="w-4 h-4" /> Devolvido para correção{report.returned.by ? ` por ${report.returned.by}` : ""} em {new Date(report.returned.at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</p>
          {report.returned.note && <p className="mt-1 whitespace-pre-line">{report.returned.note}</p>}
          <p className="mt-1 text-xs opacity-80">Corrija e feche o RDO de novo.</p>
        </div>
      )}
      {report.status === "fechado" && (
        <p className="mt-3 rounded-md border px-3 py-2 text-sm text-muted-foreground">
          RDO fechado{report.closedBy ? ` por ${report.closedBy}` : ""}{report.closedAt ? ` em ${new Date(report.closedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : ""}: somente leitura.
        </p>
      )}

      {!isNew && !!findings?.length && <Findings items={findings} />}

      {editable && (
        <nav className="sticky top-0 z-10 -mx-1 mt-3 bg-background/95 backdrop-blur px-1 py-2" aria-label="Momentos do RDO">
          <div className="grid grid-cols-3 gap-1 rounded-lg border p-1">
            {MOMENTS.map((item, index) => (
              <button key={item.id} type="button" onClick={() => { setMoment(item.id); window.scrollTo({ top: 0 }); }} aria-current={current === item.id ? "step" : undefined}
                className={cn("rounded-md px-2 py-2 text-sm font-medium flex items-center justify-center gap-1.5", current === item.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
                <span className="tabular-nums text-xs opacity-80">{index + 1}</span> {item.name}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-muted-foreground text-center">{MOMENTS.find((item) => item.id === current)?.hint}</p>
        </nav>
      )}
      {editable && isNew && current === "chegada" && form.crew.length > 0 && (
        <p className="mt-2 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">A equipe veio da Escala do dia (sem escala, do último RDO); a hora de entrada e os equipamentos, do último RDO. Confira e ajuste só o que mudou.</p>
      )}

      <div className="mt-4 grid gap-4">
        {shows("chegada") && <>
        <Section title="O dia">
          <div className="grid grid-cols-2 gap-3">
            <div><Label className="text-xs">Data</Label>
              <CalendarPicker key={dateKey} mode="single" name="reportDate" className="mt-1 w-full" value={form.date} disabled={!editable} fromYear={2024} toYear={2040}
                onValueChange={(_, value) => changeDate(String(value ?? ""))} /></div>
            <div><Label className="text-xs">Turno</Label>
              <Select name="shift" state={form.shift} disabled={!editable} modal={false} options={SHIFT_OPTIONS} onChange={(_, value) => setTimes({ shift: String(value || "integral") })} /></div>
          </div>
        </Section>

        <Section title="Entrada na atividade" hint="A hora em que a equipe começou, o clima e como estava a frente de trabalho.">
          <div><Label htmlFor="startTime" className="text-xs">Hora de entrada</Label>
            <TimeField id="startTime" className="mt-1" value={form.startTime} disabled={!editable} onChange={(value) => setTimes({ startTime: value })} /></div>
          <div>
            <Label className="text-xs">Clima na entrada</Label>
            <div className="mt-1 grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup" aria-label="Clima na entrada">
              {WEATHER_OPTIONS.map((option) => (
                <Button key={option.id} type="button" role="radio" aria-checked={form.weather === option.id} variant={form.weather === option.id ? "default" : "outline"} disabled={!editable}
                  className="h-11 gap-2" onClick={() => set("weather", option.id)}>
                  <Icon name={option.icon} className="w-4 h-4" /> {option.name}
                </Button>
              ))}
            </div>
            {form.weather === "impraticavel" && <p className="mt-1 text-xs text-muted-foreground">Dia sem condição de trabalho: conta como dia parado.</p>}
          </div>
          <ConditionField label="Condição da frente de trabalho na entrada" value={form.startCondition} note={form.startNote} disabled={!editable}
            placeholder="Ex.: área liberada, PT emitida; piso molhado no lado norte" onValue={(value) => set("startCondition", value)} onNote={(value) => set("startNote", value)} />
        </Section>

        <Section title="Equipe do dia" hint={`Quem trabalhou e quantas horas. Total: ${hoursText(totalHours)}${totalOvertime > 0 ? ` + ${hoursText(totalOvertime)} extras` : ""}.`}>
          {form.crew.length === 0 && <p className="text-sm text-muted-foreground">Ninguém lançado. Inclua as pessoas que trabalharam hoje.</p>}
          {form.crew.map((member, index) => (
            <div key={index} className="rounded-md border p-3 grid gap-2">
              <div className="flex gap-2">
                {member.employeeId
                  ? <p className="flex h-9 min-w-0 flex-1 items-center gap-1.5 text-sm font-medium"><Icon name="id-card" className="w-4 h-4 shrink-0 text-muted-foreground" /> <span className="truncate">{member.name}</span></p>
                  : <ShadInput aria-label="Nome" placeholder="Nome" maxLength={120} value={member.name} disabled={!editable} onChange={(event) => setCrew(index, { name: event.target.value })} />}
                {editable && <Button type="button" variant="ghost" size="sm" className="h-9 w-9 p-0 shrink-0" aria-label={`Tirar ${member.name || "pessoa"} da equipe do dia`} onClick={() => set("crew", form.crew.filter((_, i) => i !== index))}><Icon name="x" className="w-4 h-4" /></Button>}
              </div>
              {/* quem entrou depois ou saiu antes tem a hora própria; os demais seguem a do dia */}
              {member.own ? (
                <div className="grid gap-2 rounded-md bg-muted/40 p-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div><Label htmlFor={`in-${index}`} className="text-xs">Entrou às</Label>
                      <TimeField id={`in-${index}`} className="mt-1" now={false} value={member.in} disabled={!editable} onChange={(value) => setCrewTimes(index, { in: value })} /></div>
                    <div><Label htmlFor={`out-${index}`} className="text-xs">Saiu às</Label>
                      <TimeField id={`out-${index}`} className="mt-1" now={false} value={member.out} disabled={!editable} onChange={(value) => setCrewTimes(index, { out: value })} /></div>
                  </div>
                  <div><Label htmlFor={`reason-${index}`} className="text-xs">Motivo{leftEarly(member) ? " da saída antecipada *" : ""}</Label>
                    <ShadInput id={`reason-${index}`} className="mt-1" maxLength={200} value={member.leaveReason} disabled={!editable} placeholder="Ex.: consulta médica; chamado para outra obra"
                      onChange={(event) => setCrew(index, { leaveReason: event.target.value })} /></div>
                  {editable && <Button type="button" variant="ghost" size="sm" className="w-fit h-7 px-2 text-xs" onClick={() => setCrewTimes(index, { in: "", out: "", leaveReason: "", own: false })}>Voltar a seguir a hora do dia</Button>}
                </div>
              ) : editable && (
                <Button type="button" variant="ghost" size="sm" className="w-fit h-7 px-2 text-xs text-muted-foreground"
                  onClick={() => setCrew(index, { own: true })}>
                  <Icon name="clock" className="w-3 h-3 mr-1" /> Entrou depois ou saiu antes
                </Button>
              )}
              <div className="grid grid-cols-[minmax(0,1fr)_5rem_5rem] gap-2 items-end">
                <div><Label className="text-xs">Função</Label>
                  <Select name={`role-${index}`} state={member.role} clearable disabled={!editable} modal={false} placeholder="Escolha" options={roles.map((role) => ({ id: role, name: role }))}
                    onChange={(_, value) => { const role = String(value ?? ""); setCrew(index, { role, professionalId: roleIdOf(role) }); }} /></div>
                <div><Label htmlFor={`hours-${index}`} className="text-xs">Horas</Label>
                  <HoursInput id={`hours-${index}`} className="mt-1 text-center" value={member.hours} disabled={!editable}
                    onValue={(hours) => setCrew(index, { hours })} /></div>
                <div><Label htmlFor={`overtime-${index}`} className="text-xs">Extras</Label>
                  <HoursInput id={`overtime-${index}`} className="mt-1 text-center" value={member.overtime} disabled={!editable}
                    onValue={(overtime) => setCrew(index, { overtime })} /></div>
              </div>
            </div>
          ))}
          <Attendance report={report} form={form} editable={editable}
            onCame={(person) => setForm((current) => (current ? timed({
              ...current, absent: current.absent.filter((item) => item.employeeId !== person.employeeId),
              crew: [...current.crew, { name: person.name, role: person.role, employeeId: person.employeeId, professionalId: roleIdOf(person.role), hours: hoursPerDay, overtime: 0, in: "", out: "", leaveReason: "", own: false }],
            }) : current))}
            onAbsent={(person, status) => set("absent", [...form.absent.filter((item) => item.employeeId !== person.employeeId), { employeeId: person.employeeId, name: person.name, role: person.role, status, reason: form.absent.find((item) => item.employeeId === person.employeeId)?.reason ?? null }])}
            onReason={(employeeId, reason) => set("absent", form.absent.map((item) => (item.employeeId === employeeId ? { ...item, reason } : item)))} />
          {editable && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Button type="button" variant="outline" className="h-11" onClick={() => setPicking(true)}>
                <Icon name="user-plus" className="w-4 h-4 mr-1" /> Incluir funcionário
              </Button>
              <Button type="button" variant="ghost" className="h-11" onClick={() => setForm((current) => (current ? timed({ ...current, crew: [...current.crew, { name: "", role: report.roles[0] ?? "", professionalId: roleIdOf(report.roles[0] ?? ""), hours: hoursPerDay, overtime: 0, in: "", out: "", leaveReason: "", own: false }] }) : current))}>
                <Icon name="plus" className="w-4 h-4 mr-1" /> Terceiro fora do cadastro
              </Button>
              <p className="text-xs text-muted-foreground sm:col-span-2">O terceiro digitado entra no cadastro de funcionários ao salvar; o RH completa os documentos depois.</p>
            </div>
          )}
        </Section>

        </>}

        {shows("durante") && <>
        <Section title="O que foi feito">
          <Textarea aria-label="O que foi feito" rows={4} maxLength={5000} value={form.activities} disabled={!editable} placeholder="Ex.: jateamento do costado, lado norte; primeira demão de primer"
            onChange={(event) => set("activities", event.target.value)} />
        </Section>

        {form.progress.length > 0 && (
          <Section title="Avanço das etapas" hint="Quanto de cada etapa do cronograma está pronto até hoje (acumulado).">
            {todaySteps.length > 0 && <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground -mb-1">Previstas para hoje e em andamento</p>}
            {(todaySteps.length > 0 ? todaySteps : form.progress).map(progressSlider)}
            {todaySteps.length > 0 && restSteps.length > 0 && (
              showAll || otherSteps
                ? <>{!showAll && <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground -mb-1 mt-2">Outras etapas</p>}{restSteps.map(progressSlider)}</>
                : <Button type="button" variant="ghost" size="sm" className="w-fit h-8 px-2 text-xs" onClick={() => setOtherSteps(true)}>
                    <Icon name="plus" className="w-3 h-3 mr-1" /> Outra etapa ({restSteps.length})
                  </Button>
            )}
          </Section>
        )}

        <Section title="Ocorrências" hint="Paralisação, pendência do cliente, acidente ou quase acidente.">
          {form.occurrences.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma ocorrência no dia.</p>}
          {form.occurrences.map((item, index) => (
            <div key={index} className="rounded-md border p-3 grid gap-2">
              <div className="grid grid-cols-[minmax(0,1fr)_6rem_auto] gap-2 items-end">
                <div><Label className="text-xs">Tipo</Label>
                  <Select name={`occurrence-${index}`} state={item.type} disabled={!editable} modal={false} options={OCCURRENCE_OPTIONS} onChange={(_, value) => setOccurrence(index, { type: String(value || "outro") })} /></div>
                <div><Label htmlFor={`lost-${index}`} className="text-xs">Horas paradas</Label>
                  <HoursInput id={`lost-${index}`} className="mt-1 text-center" value={item.hoursLost} disabled={!editable}
                    onValue={(hoursLost) => setOccurrence(index, { hoursLost })} /></div>
                {editable && <Button type="button" variant="ghost" size="sm" className="h-9 w-9 p-0" aria-label="Remover ocorrência" onClick={() => set("occurrences", form.occurrences.filter((_, i) => i !== index))}><Icon name="x" className="w-4 h-4" /></Button>}
              </div>
              <Textarea aria-label="O que aconteceu" rows={2} maxLength={1000} value={item.description} disabled={!editable} placeholder="O que aconteceu" onChange={(event) => setOccurrence(index, { description: event.target.value })} />
            </div>
          ))}
          {editable && (
            <Button type="button" variant="outline" className="h-11" onClick={() => set("occurrences", [...form.occurrences, { type: "paralisacao", description: "", hoursLost: 0 }])}>
              <Icon name="triangle-alert" className="w-4 h-4 mr-1" /> Registrar ocorrência
            </Button>
          )}
        </Section>

        {editable && can("create_pedidos_de_compra") && (
          <a href={`/suprimentos/pedidos-de-compra/novo?os=${orderId}`} target="_blank" rel="noopener noreferrer"
            className="rounded-card border border-dashed bg-card p-3 text-sm flex items-center gap-3 hover:bg-muted/40">
            <Icon name="package-plus" className="w-5 h-5 text-muted-foreground shrink-0" />
            <span className="flex-1"><b>Faltou material?</b> <span className="text-muted-foreground">Peça a compra para esta obra. Abre em outra aba; o RDO continua aqui.</span></span>
            <Icon name="external-link" className="w-4 h-4 text-muted-foreground" />
          </a>
        )}
        </>}

        {shows("saida") && <>
        <Section title="Saída" hint="Preencha no fim do dia: a hora em que a equipe saiu, o clima e como a frente de trabalho ficou.">
          <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3 items-end">
            <div><Label htmlFor="endTime" className="text-xs">Hora de saída</Label>
              <TimeField id="endTime" className="mt-1" value={form.endTime} disabled={!editable} onChange={(value) => setTimes({ endTime: value })} /></div>
            <div><Label htmlFor="breakMinutes" className="text-xs">Intervalo (min)</Label>
              <ShadInput id="breakMinutes" className="mt-1 text-center" inputMode="numeric" maxLength={3} value={String(form.breakMinutes)} disabled={!editable}
                onChange={(event) => setTimes({ breakMinutes: Math.min(240, Number(event.target.value.replace(/\D/g, "")) || 0) })} /></div>
          </div>
          {daySpan !== null && daySpan > 0 && (
            <p className="text-xs text-muted-foreground">Jornada de {hoursText(daySpan / 60)}{daySpan > 360 && form.breakMinutes > 0 ? `, com ${form.breakMinutes} min de intervalo` : ""}. As horas de cada pessoa foram calculadas por ela; ajuste na equipe se precisar.</p>
          )}
          {isTime(form.startTime) && isTime(form.endTime) && daySpan !== null && daySpan <= 0 && <p className="text-xs text-red-600 dark:text-red-400">A hora de saída precisa ser depois da entrada.</p>}
          <div>
            <Label className="text-xs">Clima na saída</Label>
            <div className="mt-1 grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup" aria-label="Clima na saída">
              {WEATHER_OPTIONS.map((option) => (
                <Button key={option.id} type="button" role="radio" aria-checked={form.weatherEnd === option.id} variant={form.weatherEnd === option.id ? "default" : "outline"} disabled={!editable}
                  className="h-11 gap-2" onClick={() => set("weatherEnd", form.weatherEnd === option.id ? "" : option.id)}>
                  <Icon name={option.icon} className="w-4 h-4" /> {option.name}
                </Button>
              ))}
            </div>
          </div>
          <ConditionField label="Condição da frente de trabalho na saída" value={form.endCondition} note={form.endNote} disabled={!editable}
            placeholder="Ex.: área limpa e isolada; andaime travado" onValue={(value) => set("endCondition", value)} onNote={(value) => set("endNote", value)} />
        </Section>

        <Section title="Equipamentos e observações">
          <div><Label htmlFor="reportEquipment" className="text-xs">Equipamentos usados</Label>
            <Textarea id="reportEquipment" className="mt-1" rows={2} maxLength={2000} value={form.equipment} disabled={!editable} onChange={(event) => set("equipment", event.target.value)} /></div>
          <div><Label htmlFor="reportNotes" className="text-xs">Observações</Label>
            <Textarea id="reportNotes" className="mt-1" rows={2} maxLength={5000} value={form.notes} disabled={!editable} onChange={(event) => set("notes", event.target.value)} /></div>
        </Section>

        </>}

        {shows("durante") && (
        <Section title="Fotos" hint={`Até ${MAX_PHOTOS} fotos. A legenda ajuda quem lê depois.`}>
          {form.photos.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {form.photos.map((photo, index) => (
                <figure key={photo.url} className="grid gap-1">
                  <div className="relative">
                    <a href={photo.url} target="_blank" rel="noopener noreferrer"><img src={photo.url} alt={photo.caption || `Foto ${index + 1}`} className="aspect-square w-full rounded-md border object-cover" /></a>
                    {editable && <Button type="button" variant="secondary" size="sm" className="absolute top-1 right-1 h-7 w-7 p-0" aria-label="Remover foto" onClick={() => set("photos", form.photos.filter((_, i) => i !== index))}><Icon name="x" className="w-3.5 h-3.5" /></Button>}
                  </div>
                  <ShadInput aria-label={`Legenda da foto ${index + 1}`} placeholder="Legenda" maxLength={200} value={photo.caption} disabled={!editable}
                    onChange={(event) => set("photos", form.photos.map((item, i) => (i === index ? { ...item, caption: event.target.value } : item)))} />
                </figure>
              ))}
            </div>
          )}
          {editable && (
            <>
              <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={(event) => upload(event.target.files)} />
              <Button type="button" variant="outline" className="h-11" disabled={uploading || form.photos.length >= MAX_PHOTOS} onClick={() => input.current?.click()}>
                <Icon name="camera" className="w-4 h-4 mr-1" /> {uploading ? "Enviando..." : "Adicionar fotos"}
              </Button>
            </>
          )}
          {!editable && form.photos.length === 0 && <p className="text-sm text-muted-foreground">Sem fotos.</p>}
        </Section>
        )}

        {editable && nextMoment && (
          <Button type="button" variant="outline" className="h-11" onClick={() => { setMoment(nextMoment.id); window.scrollTo({ top: 0 }); }}>
            Próximo: {nextMoment.name} <Icon name="arrow-right" className="w-4 h-4 ml-1" />
          </Button>
        )}
      </div>

      {/* ações sempre à mão, no rodapé */}
      {(can(RDO_PERMISSION) || canReturn) && (
        <div className={cn("fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 backdrop-blur px-4 py-3")}>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {editable && !isNew && (
              <ConfirmDialog title="Apagar este rascunho?" description="O RDO deste dia é apagado. Não dá para desfazer." onConfirm={() => remove()}>
                <Button type="button" variant="ghost" className="mr-auto text-destructive">Apagar</Button>
              </ConfirmDialog>
            )}
            {editable && <Button type="button" variant="outline" disabled={saving || uploading || !dirty} onClick={() => save({ value: form, close: false })}>{saving ? "Salvando..." : "Salvar rascunho"}</Button>}
            {editable && (
              <ConfirmDialog title="Fechar o RDO?" description="Depois de fechado ele não é mais editado. Para corrigir, é preciso reabrir informando o motivo." slideLabel="Deslize para fechar o RDO" onConfirm={() => save({ value: form, close: true })}>
                <Button type="button" disabled={saving || uploading}><Icon name="check" className="w-4 h-4 mr-1" /> Fechar o RDO</Button>
              </ConfirmDialog>
            )}
            {canReturn && <Button type="button" variant="outline" onClick={() => setNoting("return")}><Icon name="undo-2" className="w-4 h-4 mr-1" /> Devolver para correção</Button>}
            {canReopen && <Button type="button" variant="outline" onClick={() => setNoting("reopen")}><Icon name="lock-open" className="w-4 h-4 mr-1" /> Reabrir para corrigir</Button>}
          </div>
        </div>
      )}

      {picking && teamOptions && (
        <TeamPicker options={teamOptions} taken={linkedIds} shift={pickShift} onClose={() => setPicking(false)}
          onPick={(chosen) => {
            setExtraRoles((current) => [...current, ...chosen.flatMap((option) => option.roles.map((role): [string, number | null] => [role.name, role.id]))]);
            setForm((current) => (current ? timed({ ...current, crew: [...current.crew, ...chosen.map((option): CrewRow => {
              // a função do dia: a orçada que a pessoa exerce, se houver; senão a principal dela
              const budgeted = option.roles.find((role) => (report.roleOptions ?? []).some((item) => item.professionalId === role.id));
              const role = budgeted ?? option.roles.find((item) => item.isPrimary) ?? option.roles[0];
              const budgetName = role ? (report.roleOptions ?? []).find((item) => item.professionalId === role.id)?.name : undefined;
              return { name: option.name, role: budgetName ?? role?.name ?? "", employeeId: option.id, professionalId: role?.id ?? null, hours: hoursPerDay, overtime: 0, in: "", out: "", leaveReason: "", own: false };
            })] }) : current));
          }} />
      )}
      {noting && <NoteDialog mode={noting} reportId={Number(reportId)} filledBy={report.createdBy} onClose={() => setNoting(null)} onDone={(result) => { refreshAll(); queryClient.setQueryData([REPORT_KEY, orderId, reportId], result); }} />}
    </div>
  );
}

/**
 * O RDO confirma a Escala: quem estava escalado e não está na equipe do dia
 * (ao fechar, conta como falta, a menos que seja marcado) e quem não veio, com
 * falta ou dispensa e o motivo. Fechado, só mostra.
 */
function Attendance({ report, form, editable, onCame, onAbsent, onReason }: {
  report: Report; form: Form; editable: boolean;
  onCame: (person: ScheduledPerson) => void; onAbsent: (person: ScheduledPerson, status: ReportAbsence["status"]) => void; onReason: (employeeId: number, reason: string) => void;
}) {
  const inCrew = new Set(form.crew.map((member) => member.employeeId).filter(Boolean));
  const marked = new Set(form.absent.map((item) => item.employeeId));
  const outside = editable ? (report.scheduled ?? []).filter((person) => !inCrew.has(person.employeeId) && !marked.has(person.employeeId)) : [];
  const absent = editable ? form.absent : report.absent ?? [];
  if (!outside.length && !absent.length) return null;
  const STATUS: Array<{ id: ReportAbsence["status"]; name: string }> = [{ id: "falta", name: "Faltou" }, { id: "dispensado", name: "Dispensado" }];
  return (
    <div className="grid gap-3">
      {outside.length > 0 && (
        <div className="rounded-md border border-amber-300 bg-amber-50/70 p-3 dark:border-amber-800 dark:bg-amber-950/30">
          <p className="flex items-center gap-1.5 text-sm font-medium"><Icon name="calendar-x" className="h-4 w-4 text-amber-600" /> Escalados que não estão no RDO</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Ao fechar, contam como falta. Marque o que aconteceu.</p>
          <div className="mt-2 grid gap-2">
            {outside.map((person) => (
              <div key={person.employeeId} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 text-sm"><span className="font-medium">{person.name}</span>{person.role && <span className="text-muted-foreground"> · {person.role}</span>}</span>
                <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => onCame(person)}><Icon name="check" className="w-3.5 h-3.5 mr-1" /> Veio</Button>
                {STATUS.map((option) => <Button key={option.id} type="button" size="sm" variant="ghost" className="h-8" onClick={() => onAbsent(person, option.id)}>{option.name}</Button>)}
              </div>
            ))}
          </div>
        </div>
      )}
      {absent.length > 0 && (
        <div className="rounded-md border p-3">
          <p className="text-sm font-medium">Não vieram</p>
          <div className="mt-2 grid gap-3">
            {absent.map((item) => (
              <div key={item.employeeId} className="grid gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1 text-sm"><span className="font-medium">{item.name}</span>{item.role && <span className="text-muted-foreground"> · {item.role}</span>}</span>
                  {editable ? (
                    <>
                      <div className="flex rounded-md border p-0.5" role="radiogroup" aria-label={`Situação de ${item.name}`}>
                        {STATUS.map((option) => (
                          <Button key={option.id} type="button" size="sm" role="radio" aria-checked={item.status === option.id} variant={item.status === option.id ? "default" : "ghost"} className="h-7 px-2 text-xs"
                            onClick={() => onAbsent(item, option.id)}>{option.name}</Button>
                        ))}
                      </div>
                      <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => onCame(item)}>Veio</Button>
                    </>
                  ) : (
                    <span className="text-xs text-muted-foreground">{item.status === "falta" ? "Faltou" : "Dispensado"}{item.auto ? " (estava escalado e não entrou no RDO)" : ""}</span>
                  )}
                </div>
                {editable
                  ? <ShadInput aria-label={`Motivo de ${item.name}`} maxLength={200} value={item.reason ?? ""} placeholder="Motivo (opcional). Ex.: atestado; dispensado por chuva" onChange={(event) => onReason(item.employeeId, event.target.value)} />
                  : item.reason && <p className="text-xs text-muted-foreground">{item.reason}</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Reabrir (quem preencheu corrige o próprio RDO) ou devolver (o coordenador manda
 * de volta para quem preencheu): os dois pedem o motivo, que fica no histórico;
 * o da devolução aparece para quem preencheu até fechar de novo.
 */
function NoteDialog({ mode, reportId, filledBy, onClose, onDone }: { mode: "reopen" | "return"; reportId: number; filledBy: string | null; onClose: () => void; onDone: (report: Report) => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const returning = mode === "return";
  const { mutate, isPending } = useMutation({
    mutationFn: () => reportsApi.patch<Report>(`service-reports/${reportId}/${returning ? "return" : "reopen"}`, { note }),
    onSuccess: (result) => { onDone(result); toast({ title: returning ? "RDO devolvido para correção" : "RDO reaberto", variant: "success" }); onClose(); },
    onError: (err) => setError(errorMessage(err)),
  });
  return (
    <Dialog open onOpenChange={(isOpen) => { if (!isOpen) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{returning ? "Devolver para correção" : "Reabrir o RDO"}</DialogTitle>
          <DialogDescription>{returning
            ? `O RDO volta a ser rascunho para ${filledBy ?? "quem preencheu"} corrigir. O motivo aparece na tela e na esteira da pessoa até ela fechar de novo.`
            : "O RDO volta a ser rascunho para você corrigir. O motivo fica guardado."}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); if (!note.trim()) return setError("Informe o motivo da correção."); setError(""); mutate(); }}>
          <div><Label htmlFor="reopenNote">{returning ? "O que corrigir" : "Motivo"} <span>*</span></Label>
            <Textarea id="reopenNote" className="mt-1" rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder={returning ? "Ex.: faltam as fotos do dia e a descrição do que foi jateado" : "Ex.: faltou lançar as horas extras do João"} /></div>
          {error && <p className="text-red-500 text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Voltar</Button>
            <Button type="submit" disabled={isPending}>{isPending ? (returning ? "Devolvendo..." : "Reabrindo...") : (returning ? "Devolver" : "Reabrir")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
