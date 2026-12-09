import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import CalendarPicker from "@/components/general-components/Calendar";
import Icon from "@/components/general-components/Icon";
import Input from "@/components/general-components/Input";
import Select from "@/components/general-components/Select";
import { FormPageGrid, FormSection, SummaryRow } from "@/components/general-components/FormPage";
import { cn } from "@/lib/utils";
import { dateBr, errorMessage, todayIso } from "../../comercial/-shared/commercial";
import { ORDERS_KEY, ORDER_KEY, ORDER_SHEET_KEY, ordersApi } from "../../servicos/-shared/orders";
import { SHIFT_LABEL, Shift, TEAM_OPTIONS_KEY, TeamOptions, Warnings, norm } from "../../servicos/-shared/team";
import { TEAM_DOCUMENTS_KEY } from "./team-documents";
import { ALLOCATION_KEY } from "./allocation";

/**
 * A Escala: o único lugar onde se escala gente nas obras. Uma linha por pessoa,
 * obra, dia e parte do dia; o RDO do dia confirma a mesma linha.
 */
export const SCHEDULE_PERMISSION = "update_escala";
export const OPEN_ORDERS_KEY = "scheduleOpenOrders";
export const ORDER_ASSIGNMENTS_KEY = "serviceOrderAssignments";

export interface OpenOrder {
  id: number; number: string; title: string; status: string; customer: string | null; location: string | null;
  start: string | null; end: string | null;
  /** Pessoas escaladas de hoje em diante. */
  people: number;
}
export interface OrderPerson {
  employeeId: number; name: string; userId: number | null; role: string; professionalId: number | null;
  from: string; to: string; days: number; confirmed: number; absences: number; shifts: string[];
}
export interface ScheduleResult {
  created: number; updated: number;
  skipped: Array<{ employeeId: number; name: string; date: string; reason: string }>;
  warnings: string[];
}

/** Rotas da Escala recebem JSON (o helper padrão envia multipart). */
export const scheduleApi = {
  orders: async () => (await api.get<{ today: string; rows: OpenOrder[] }>("service-assignments/orders")).data,
  ofOrder: async (orderId: number) => (await api.get<{ people: OrderPerson[] }>(`service-orders/${orderId}/assignments`)).data,
  schedule: async (body: unknown) => (await api.post<ScheduleResult>("service-assignments", body)).data,
  remove: async (body: unknown) => (await api.post<{ removed: number; kept: number; note: string | null }>("service-assignments/remove", body)).data,
  quickPerson: async (body: unknown) => (await api.post<{ id: number; name: string }>("service-assignments/quick-person", body)).data,
};

/** Depois de mexer na Escala, tudo que lê a equipe se atualiza. */
export function useScheduleRefresh() {
  const queryClient = useQueryClient();
  return () => {
    for (const key of [ALLOCATION_KEY, OPEN_ORDERS_KEY, ORDER_ASSIGNMENTS_KEY, TEAM_OPTIONS_KEY, TEAM_DOCUMENTS_KEY, ORDER_KEY, ORDERS_KEY, ORDER_SHEET_KEY]) {
      queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
}

const SHIFTS: Array<{ id: Shift; name: string }> = [{ id: "integral", name: "Dia inteiro" }, { id: "manha", name: "Só de manhã" }, { id: "tarde", name: "Só à tarde" }, { id: "noite", name: "Só à noite" }];
const period = (from: string, to: string) => (!to || to === from ? dateBr(from) : `${dateBr(from)} a ${dateBr(to)}`);
const later = (a: string, b: string) => (a > b ? a : b);

/** Os dias pulados, agrupados por pessoa e motivo: "José: domingo (2 dias)". */
function skippedText(skipped: ScheduleResult["skipped"]) {
  const groups = new Map<string, number>();
  for (const item of skipped) groups.set(`${item.name}: ${item.reason}`, (groups.get(`${item.name}: ${item.reason}`) ?? 0) + 1);
  return [...groups].map(([text, days]) => `${text} (${days} dia${days === 1 ? "" : "s"})`);
}

/**
 * Escalar: obra, período, parte do dia e as pessoas. Avisos (outra obra, férias,
 * documento) não impedem: só informam. Quem não está no cadastro entra pelo
 * cadastro rápido de terceiro.
 */
export function ScheduleForm({ initialOrderId, initialFrom, initialEmployeeId, close }: { initialOrderId?: number; initialFrom?: string; initialEmployeeId?: number; close: () => void }) {
  const refresh = useScheduleRefresh();
  const today = todayIso();
  const [orderId, setOrderId] = useState(initialOrderId ? String(initialOrderId) : "");
  const [from, setFrom] = useState(initialFrom ?? "");
  const [to, setTo] = useState("");
  const [shift, setShift] = useState<Shift>("integral");
  const [sundays, setSundays] = useState(false);
  // quem vai, e com qual função (vazio: a função principal do cadastro)
  const [chosen, setChosen] = useState<Map<number, string>>(() => new Map(initialEmployeeId ? [[initialEmployeeId, ""]] : []));
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [onlyFree, setOnlyFree] = useState(false);
  const [quick, setQuick] = useState<{ name: string; professionalId: string; phone: string } | null>(null);
  const [result, setResult] = useState<ScheduleResult | null>(null);
  const [error, setError] = useState("");

  const { data: orders } = useQuery({ queryKey: [OPEN_ORDERS_KEY], queryFn: scheduleApi.orders });
  const order = orders?.rows.find((row) => String(row.id) === orderId);
  // escolheu a obra: o período começa no início dela (ou hoje, se já começou) e vai até o fim previsto
  useEffect(() => {
    if (!order) return;
    const start = order.start ? later(order.start, today) : today;
    setFrom((current) => current || start);
    setTo((current) => current || (order.end && order.end >= start ? order.end : ""));
  }, [order?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const end = to || from;
  const params = { from, to: end, shift };
  const { data: options, isFetching } = useQuery({
    queryKey: [TEAM_OPTIONS_KEY, Number(orderId), params], enabled: !!orderId && !!from, staleTime: 30 * 1000,
    queryFn: () => ordersApi.get<TeamOptions>(`${orderId}/team-options`, params),
  });
  const { data: current } = useQuery({ queryKey: [ORDER_ASSIGNMENTS_KEY, Number(orderId)], enabled: !!orderId, queryFn: () => scheduleApi.ofOrder(Number(orderId)) });
  const already = new Map((current?.people ?? []).map((person) => [person.employeeId, person]));

  const term = norm(search);
  const rows = useMemo(() => (options?.employees ?? []).filter((option) =>
    (!term || norm(option.name).includes(term)) && (!roleFilter || option.roles.some((role) => String(role.id) === roleFilter)) && (!onlyFree || option.free || chosen.has(option.id)),
  ), [options, term, roleFilter, onlyFree, chosen]);
  const toggle = (id: number) => setChosen((map) => { const next = new Map(map); if (next.has(id)) next.delete(id); else next.set(id, ""); return next; });
  const setRole = (id: number, professionalId: string) => setChosen((map) => new Map(map).set(id, professionalId));

  const { mutate: submit, isPending } = useMutation({
    mutationFn: () => scheduleApi.schedule({
      orderId: Number(orderId), from, to: end, shift, includeSundays: sundays,
      people: [...chosen].map(([employeeId, professionalId]) => ({ employeeId, ...(professionalId ? { professionalId: Number(professionalId) } : {}) })),
    }),
    onSuccess: (value) => { refresh(); setResult(value); setChosen(new Map()); setError(""); toast({ title: value.created ? "Escala salva" : "Nada novo para escalar", variant: "success" }); },
    onError: (err) => setError(errorMessage(err)),
  });
  const { mutate: createQuick, isPending: creating } = useMutation({
    mutationFn: (value: NonNullable<typeof quick>) => scheduleApi.quickPerson({ name: value.name, professionalId: value.professionalId || null, phone: value.phone }),
    onSuccess: (person, value) => {
      refresh();
      setChosen((map) => new Map(map).set(person.id, value.professionalId));
      setQuick(null);
      setError("");
      toast({ title: `${person.name} cadastrado como terceiro`, description: "Já está marcado para escalar. O RH pode completar o cadastro depois.", variant: "success" });
    },
    onError: (err) => setError(errorMessage(err)),
  });

  const validate = () => {
    if (!orderId) return "Escolha a obra.";
    if (!from) return "Escolha o primeiro dia.";
    if (to && to < from) return "O último dia não pode ser antes do primeiro.";
    if (!chosen.size) return "Marque pelo menos uma pessoa.";
    return "";
  };
  const orderOptions = (orders?.rows ?? []).map((row) => ({ id: String(row.id), name: `${row.number} · ${[row.customer, row.title].filter(Boolean).join(" · ")}` }));
  const professionals = (options?.professionals ?? []).map((item) => ({ id: String(item.id), name: item.name }));

  if (result) return <ScheduleDone result={result} order={order} again={() => setResult(null)} close={close} />;

  return (
    <form onSubmit={(event) => { event.preventDefault(); const message = validate(); if (message) return setError(message); submit(); }}>
      <FormPageGrid aside={<>
        <section className="rounded-card border bg-card p-4 flex flex-col gap-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Resumo</p>
          <SummaryRow label="Obra">{order?.number ?? "—"}</SummaryRow>
          <SummaryRow label="Período">{from ? period(from, end) : "—"}</SummaryRow>
          <SummaryRow label="Parte do dia">{SHIFTS.find((item) => item.id === shift)?.name}</SummaryRow>
          <SummaryRow label="Domingos">{sundays ? "Entram" : "Ficam de fora"}</SummaryRow>
          <SummaryRow label="Pessoas" strong>{chosen.size || "—"}</SummaryRow>
        </section>
        {error && <p role="alert" className="text-red-500 text-sm px-1">{error}</p>}
        <div className="flex flex-col gap-2">
          <Button type="submit" disabled={isPending}>{isPending ? "Escalando..." : chosen.size ? `Escalar ${chosen.size} ${chosen.size === 1 ? "pessoa" : "pessoas"}` : "Escalar"}</Button>
          <Button type="button" variant="outline" onClick={close}>Cancelar</Button>
        </div>
      </>}>
        <FormSection title="Obra e período" description="Um registro por pessoa e por dia: depois dá para tirar ou mudar um dia só. Dia com RDO fechado não muda.">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label>Obra <span>*</span></Label>
              <Select name="scheduleOrder" modal options={orderOptions} state={orderId} placeholder={orders ? (orderOptions.length ? "Escolha a obra" : "Nenhuma obra aberta") : "Carregando..."}
                onChange={(_, value) => { setOrderId(String(value ?? "")); setFrom(""); setTo(""); setError(""); }} />
              {order && <p className="mt-1 text-xs text-muted-foreground">{order.start ? `Obra de ${period(order.start, order.end ?? order.start)}` : "Obra ainda sem data"}{order.location ? ` · ${order.location}` : ""}</p>}
            </div>
            <div>
              <Label>Primeiro dia <span>*</span></Label>
              <CalendarPicker mode="single" name="scheduleFrom" className="mt-1 w-full" value={from} placeholder="Escolha" fromYear={2024} toYear={2040} onValueChange={(_, value) => { setFrom(String(value ?? "")); setError(""); }} />
            </div>
            <div>
              <Label>Último dia</Label>
              <CalendarPicker mode="single" name="scheduleTo" className="mt-1 w-full" value={to} placeholder="Só um dia" fromYear={2024} toYear={2040} onValueChange={(_, value) => { setTo(String(value ?? "")); setError(""); }} />
            </div>
            <div>
              <Label>Parte do dia</Label>
              <Select name="scheduleShift" modal options={SHIFTS} state={shift} placeholder="Dia inteiro" onChange={(_, value) => setShift(String(value ?? "integral") as Shift)} />
            </div>
            <div className="flex items-center gap-2 sm:pt-6">
              <Checkbox id="scheduleSundays" checked={sundays} onCheckedChange={(checked) => setSundays(checked === true)} />
              <Label htmlFor="scheduleSundays" className="font-normal">Escalar também aos domingos</Label>
            </div>
          </div>
        </FormSection>

        <FormSection title="Quem vai" description={from ? `Disponibilidade de ${period(from, end)}${shift !== "integral" ? `, ${SHIFT_LABEL[shift]}` : ""}. Os avisos não impedem de escalar.` : "Escolha a obra e o período para ver quem está livre."}>
          {!orderId || !from ? <p className="text-sm text-muted-foreground">Escolha a obra e o primeiro dia.</p> : (
            <div className="grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Input name="scheduleSearch" value={search} onValueChange={(_, value) => setSearch(String(value))} placeholder="Buscar pelo nome..." icon="search" />
                <Select name="scheduleRoleFilter" state={roleFilter} clearable modal placeholder="Todas as funções" options={professionals} onChange={(_, value) => setRoleFilter(String(value ?? ""))} />
              </div>
              <div className="flex items-center gap-2">
                <Checkbox id="scheduleOnlyFree" checked={onlyFree} onCheckedChange={(checked) => setOnlyFree(checked === true)} />
                <Label htmlFor="scheduleOnlyFree" className="font-normal">Só quem está livre no período</Label>
              </div>
              <div className={cn("@container max-h-[55vh] overflow-y-auto rounded-md border", isFetching && !options && "opacity-60")}>
                {options && !rows.length && <p className="p-4 text-sm text-muted-foreground">{options.employees.length ? "Ninguém com esses filtros." : "Nenhum funcionário cadastrado."}</p>}
                {rows.map((option) => {
                  const checked = chosen.has(option.id);
                  const here = already.get(option.id);
                  const roles = [...option.roles.map((role) => ({ id: String(role.id), name: role.name })), ...professionals.filter((item) => !option.roles.some((role) => String(role.id) === item.id))];
                  const primary = option.roles.find((role) => role.isPrimary) ?? option.roles[0];
                  return (
                    <div key={option.id} className={cn("border-b last:border-b-0", checked && "bg-primary/5")}>
                      <button type="button" role="checkbox" aria-checked={checked} aria-label={option.name} onClick={() => toggle(option.id)} className="flex w-full flex-col gap-1.5 px-3 py-2 text-left hover:bg-muted/40 @lg:flex-row @lg:items-start @lg:gap-3">
                        <span className="flex min-w-0 flex-1 items-start gap-3">
                          <span className={cn("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border", checked ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40")}>{checked && <Icon name="check" className="w-3 h-3" />}</span>
                          <span className="min-w-0">
                            <span className="block text-sm font-medium">{option.name}</span>
                            <span className="block text-xs text-muted-foreground">{option.roles.map((role) => role.name).join(", ") || "Sem função"}</span>
                            {here && <span className="mt-0.5 block text-xs text-primary">Já nesta obra: {period(here.from, here.to)}</span>}
                          </span>
                        </span>
                        <span className="pl-7 @lg:w-60 @lg:shrink-0 @lg:pl-0"><Warnings option={option} shift={shift} /></span>
                      </button>
                      {checked && (
                        <div className="px-3 pb-2 pl-10 @lg:max-w-sm">
                          <Select name={`scheduleRole-${option.id}`} modal options={roles} state={chosen.get(option.id) ?? ""} clearable
                            placeholder={primary ? `Função: ${primary.name}` : "Função nesta obra"} onChange={(_, value) => setRole(option.id, String(value ?? ""))} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {quick ? (
                <div className="@container grid gap-3 rounded-md border p-3">
                  <p className="text-sm font-medium">Cadastro rápido de terceiro</p>
                  <div className="grid gap-3 @lg:grid-cols-3">
                    <Input name="quickName" value={quick.name} onValueChange={(_, value) => setQuick({ ...quick, name: String(value) })} placeholder="Nome completo" />
                    <Select name="quickRole" modal options={professionals} state={quick.professionalId} clearable placeholder="Função" onChange={(_, value) => setQuick({ ...quick, professionalId: String(value ?? "") })} />
                    <Input name="quickPhone" value={quick.phone} onValueChange={(_, value) => setQuick({ ...quick, phone: String(value) })} placeholder="Telefone (opcional)" />
                  </div>
                  <p className="text-xs text-muted-foreground">Entra no cadastro de funcionários como terceiro e já fica marcado aqui. Documentos (ASO, NR) o RH completa depois.</p>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setQuick(null)}>Cancelar</Button>
                    <Button type="button" size="sm" disabled={creating || quick.name.trim().length < 3} onClick={() => createQuick(quick)}>{creating ? "Cadastrando..." : "Cadastrar e marcar"}</Button>
                  </div>
                </div>
              ) : (
                <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => setQuick({ name: search.trim(), professionalId: roleFilter, phone: "" })}>
                  <Icon name="user-plus" className="w-4 h-4 mr-1" /> Não está na lista? Cadastro rápido de terceiro
                </Button>
              )}
            </div>
          )}
        </FormSection>
      </FormPageGrid>
    </form>
  );
}

/** Depois de escalar: quantos dias entraram, o que ficou de fora e os avisos para conferir. */
function ScheduleDone({ result, order, again, close }: { result: ScheduleResult; order?: OpenOrder; again: () => void; close: () => void }) {
  const skipped = skippedText(result.skipped);
  const days = result.created + result.updated;
  return (
    <div className="mx-auto grid max-w-2xl gap-4">
      <section className="rounded-card border bg-card p-5">
        <p className="flex items-center gap-2 text-lg font-semibold"><Icon name="circle-check" className="h-5 w-5 text-primary" /> {days ? `${days} ${days === 1 ? "diária escalada" : "diárias escaladas"}` : "Nada novo para escalar"}{order ? ` na ${order.number}` : ""}</p>
        <p className="mt-1 text-sm text-muted-foreground">Uma diária é uma pessoa num dia. O RDO de cada dia confirma quem foi.</p>
        {result.updated > 0 && <p className="mt-1 text-sm text-muted-foreground">{result.updated} {result.updated === 1 ? "diária já existia e teve" : "diárias já existiam e tiveram"} a função atualizada.</p>}
        {skipped.length > 0 && (
          <div className="mt-3">
            <p className="text-sm font-medium">Ficaram de fora</p>
            <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">{skipped.map((text) => <li key={text}>{text}</li>)}</ul>
          </div>
        )}
        {result.warnings.length > 0 && (
          <div className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <p className="flex items-center gap-1.5 font-medium"><Icon name="triangle-alert" className="h-4 w-4" /> Confira</p>
            <ul className="mt-1 list-disc pl-5">{result.warnings.map((text) => <li key={text}>{text}</li>)}</ul>
          </div>
        )}
      </section>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={again}><Icon name="user-plus" className="w-4 h-4 mr-1" /> Escalar mais</Button>
        <Button type="button" onClick={close}>Voltar para a Escala</Button>
      </div>
    </div>
  );
}

/** As obras abertas sem ninguém escalado daqui para frente: o que falta planejar. */
export function UnstaffedOrders({ onSchedule, canSchedule }: { onSchedule: (orderId: number) => void; canSchedule: boolean }) {
  const { data } = useQuery({ queryKey: [OPEN_ORDERS_KEY], queryFn: scheduleApi.orders });
  const rows = (data?.rows ?? []).filter((row) => row.people === 0);
  if (!rows.length) return null;
  return (
    <section className="mb-4 rounded-card border border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/30">
      <h2 className="flex items-center gap-2 border-b border-amber-200 px-4 py-3 font-semibold dark:border-amber-900"><Icon name="hard-hat" className="h-4 w-4 text-amber-600" /> Obras a escalar ({rows.length})</h2>
      {rows.map((row) => (
        <div key={row.id} className="flex flex-col gap-2 border-b border-amber-200/70 px-4 py-2.5 text-sm last:border-b-0 dark:border-amber-900/60 sm:flex-row sm:items-center">
          <span className="min-w-0 flex-1"><span className="font-medium tabular-nums">{row.number}</span> <span className="text-muted-foreground">{[row.customer, row.title].filter(Boolean).join(" · ")}</span></span>
          <span className="text-muted-foreground sm:w-52">{row.start ? period(row.start, row.end ?? row.start) : "sem data"}</span>
          {canSchedule && <Button type="button" size="sm" variant="outline" className="w-fit" onClick={() => onSchedule(row.id)}><Icon name="user-plus" className="w-4 h-4 mr-1" /> Escalar</Button>}
        </div>
      ))}
    </section>
  );
}
