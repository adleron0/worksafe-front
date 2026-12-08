import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ReactNode, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import CalendarPicker from "@/components/general-components/Calendar";
import Icon from "@/components/general-components/Icon";
import Select from "@/components/general-components/Select";
import TimelineView, { TimelineRow } from "@/components/general-components/TimelineView";
import { dateBr, errorMessage, todayIso } from "../../comercial/-shared/commercial";
import { ALLOCATION_ABILITY, ALLOCATION_KEY, Allocation, CLASS_COLOR, CLASS_LABEL, PART, PART_LABEL, addDays, overlaps, spanColor, spanText } from "../-shared/allocation";
import { ActivityTypesDialog, SHIFT_OPTIONS, Shift, shiftsClash } from "../-shared/activities";
import { EMPLOYEE_KEY, Employee, EmployeeEventDialog, EmployeeOptions, EmployeeStatusBadge, employeesApi } from "../-shared/employees";
import { AbsenceDialog, HolidaysDialog, useEmployeeOptions } from "../-shared/absences";
import { AllocationMapView } from "../-shared/allocation-map";

export const Route = createFileRoute("/_authenticated/rh/_alocacao/mapa-de-alocacao")({
  component: AllocationPage,
});

const WINDOWS = [{ id: "14", name: "2 semanas" }, { id: "28", name: "4 semanas" }, { id: "56", name: "8 semanas" }, { id: "91", name: "3 meses" }];

/** Mapa de alocação: quem está em qual obra, quem está livre e quem está indisponível. */
function AllocationPage() {
  const { can } = useVerify();
  const navigate = useNavigate();
  const [from, setFrom] = useState(() => addDays(todayIso(), -3));
  const [size, setSize] = useState("28");
  const [roleId, setRoleId] = useState("");
  // "quem está livre de tal dia a tal dia?"
  const [freeFrom, setFreeFrom] = useState("");
  const [freeTo, setFreeTo] = useState("");
  const [freeShift, setFreeShift] = useState<Shift>("integral");
  const [managingTypes, setManagingTypes] = useState(false);
  const [holidaysOpen, setHolidaysOpen] = useState(false);
  const [absence, setAbsence] = useState<{ employeeIds?: number[]; startDate?: string } | null>(null);
  const [editing, setEditing] = useState<{ employeeId: number; eventId: number } | null>(null);
  // clique num dia vazio de uma pessoa: o menu do que fazer naquele dia
  const [dayMenu, setDayMenu] = useState<{ employeeId: number; date: string; x: number; y: number } | null>(null);
  // linha do tempo (quando) ou mapa (onde); a escolha fica guardada neste navegador
  const [mode, setMode] = useState<"tempo" | "mapa">(() => { try { return localStorage.getItem("worksafe.rh.alocacao.modo") === "mapa" ? "mapa" : "tempo"; } catch { return "tempo"; } });
  const changeMode = (next: "tempo" | "mapa") => { setMode(next); try { localStorage.setItem("worksafe.rh.alocacao.modo", next); } catch { /* sem armazenamento: vale só nesta visita */ } };

  const to = addDays(from, Number(size) - 1);
  const params = { from, to };
  const { data, isLoading, error } = useQuery({ queryKey: [ALLOCATION_KEY, params], queryFn: () => employeesApi.get<Allocation>("allocation", params), placeholderData: (previous) => previous });
  const { data: options } = useEmployeeOptions(can("list_funcionarios"));

  if (!can(`view_${ALLOCATION_ABILITY}`)) return null;
  const canWrite = can(`update_${ALLOCATION_ABILITY}`);
  // ausências: lançar pede a permissão de ocorrências (e as opções, que vêm da lista de funcionários)
  const canAbsence = can("update_ocorrencias_funcionarios") && !!options;
  const canEditAbsence = canAbsence && can("view_funcionarios");
  const openOrder = (orderId: number) => navigate({ to: "/servicos/ordens-de-servico/$orderId", params: { orderId: String(orderId) } });
  const openEmployee = (id: number) => navigate({ to: "/rh/funcionarios/$employeeId", params: { employeeId: String(id) } });
  const openActivity = (id: number) => navigate({ to: "/rh/mapa-de-alocacao/atividades/$activityId", params: { activityId: String(id) } });

  const searching = !!freeFrom;
  const searchTo = freeTo || freeFrom;
  const roles = new Map<number, string>();
  for (const employee of data?.employees ?? []) for (const role of employee.roles) roles.set(role.id, role.name);
  const employees = (data?.employees ?? []).filter((employee) => !roleId || employee.roles.some((role) => String(role.id) === roleId));
  /** Livre no período procurado: sem obra, sem indisponibilidade e ainda na empresa. */
  const isFree = (id: number, terminationDate: string | null) => searching
    && !(data?.spans ?? []).some((span) => span.employeeId === id && span.start && overlaps(span.start, span.end, freeFrom, searchTo) && shiftsClash(span.shift ?? "integral", freeShift))
    && !(data?.activities ?? []).some((item) => item.employeeId === id && item.occupies && overlaps(item.start, item.end, freeFrom, searchTo) && shiftsClash(item.shift, freeShift))
    && !(data?.classes ?? []).some((item) => item.employeeId === id && overlaps(item.start, item.end, freeFrom, searchTo) && shiftsClash(item.shift, freeShift))
    && !(data?.unavailable ?? []).some((item) => item.employeeId === id && overlaps(item.start, item.end, freeFrom, searchTo))
    && !(terminationDate && terminationDate <= searchTo);
  const free = employees.filter((employee) => isFree(employee.id, employee.terminationDate));
  const outside = searching && data && (freeFrom < data.from || searchTo > data.to);

  const rows: TimelineRow[] = employees.map((employee) => ({
    id: employee.id, title: employee.name, subtitle: employee.primaryRole ?? "Sem função", onTitleClick: () => openEmployee(employee.id), highlight: isFree(employee.id, employee.terminationDate),
    bars: [
      ...(data?.spans ?? []).filter((span) => span.employeeId === employee.id && span.start).map((span) => ({
        id: `os${span.orderId}`, start: span.start as string, end: span.end ?? (span.start as string), label: `${span.number}${span.customer ? ` · ${span.customer}` : ""}`, color: spanColor(span), part: PART[span.shift ?? "integral"],
        hint: [span.number, span.title, spanText(span.start, span.end), PART_LABEL[span.shift ?? "integral"]].filter(Boolean).join(" · "), onClick: span.hidden ? undefined : () => openOrder(span.orderId),
      })),
      // turmas em que a pessoa dá aula ou é aluna: vêm do cadastro de turmas, pelo CPF
      ...(data?.classes ?? []).filter((item) => item.employeeId === employee.id).map((item) => ({
        id: `c${item.classId}${item.role}`, start: item.start, end: item.end, label: `${CLASS_LABEL[item.role]}: ${item.className}`, color: CLASS_COLOR[item.role], part: PART[item.shift],
        hint: `${CLASS_LABEL[item.role]} · ${item.className} · ${spanText(item.start, item.end)}`, onClick: item.hidden ? undefined : () => navigate({ to: "/treinamentos/turmas/$turmaId", params: { turmaId: String(item.classId) } }),
      })),
      // atividades fora de OS: aula, treinamento, atividade no CT...
      ...(data?.activities ?? []).filter((item) => item.employeeId === employee.id).map((item) => ({
        id: `a${item.activityId}`, start: item.start, end: item.end, label: `${item.typeName}${item.location ? ` · ${item.location}` : ""}`, color: item.color, part: PART[item.shift],
        hint: `${item.typeName} · ${spanText(item.start, item.end)} · ${PART_LABEL[item.shift]}`, onClick: () => openActivity(item.activityId),
      })),
    ],
    bands: (data?.unavailable ?? []).filter((item) => item.employeeId === employee.id).map((item, index) => ({
      id: item.eventId ?? `u${index}`, start: item.start, end: item.end, label: item.planned ? `${item.label} (programada)` : item.label, planned: item.planned,
      hint: `${item.label} · ${spanText(item.start, item.end)}${canEditAbsence && item.eventId ? " · clique para corrigir" : ""}`,
      onClick: canEditAbsence && item.eventId ? () => setEditing({ employeeId: employee.id, eventId: item.eventId as number }) : undefined,
    })),
    marks: (data?.worked ?? []).filter((row) => row.employeeId === employee.id).map((row) => ({ date: row.date, hint: `Trabalhou ${row.hours} h` })),
  }));
  // hoje: quem está em obra e quem está livre (a visão do celular)
  const todayOf = (id: number) => (data?.spans ?? []).filter((span) => span.employeeId === id && span.start && overlaps(span.start, span.end, data!.today, data!.today));
  const awayToday = (id: number) => (data?.unavailable ?? []).find((item) => item.employeeId === id && overlaps(item.start, item.end, data!.today, data!.today));

  // resumo de hoje, entre as pessoas mostradas
  const todayStatus = (id: number) => {
    if (!data) return "livre";
    if (awayToday(id)) return "ausente";
    if (todayOf(id).length) return "obra";
    const busy = (data.activities ?? []).some((item) => item.employeeId === id && item.occupies && overlaps(item.start, item.end, data.today, data.today))
      || (data.classes ?? []).some((item) => item.employeeId === id && overlaps(item.start, item.end, data.today, data.today));
    return busy ? "atividade" : "livre";
  };
  const counts = { obra: 0, atividade: 0, livre: 0, ausente: 0 };
  for (const employee of employees) counts[todayStatus(employee.id)] += 1;
  const hasAnything = rows.some((row) => row.bars.length || row.bands?.length || row.marks?.length);
  const overlay = !data ? undefined
    : !data.employees.length ? (
      <EmptyHint icon="users" title="Nenhum funcionário cadastrado" text="Cada funcionário vira uma linha desta grade. Cadastre a equipe e escale as pessoas nas ordens de serviço.">
        <Button type="button" size="sm" onClick={() => navigate({ to: "/rh/funcionarios" })}><Icon name="user-plus" className="w-4 h-4 mr-1" /> Ir para Funcionários</Button>
      </EmptyHint>
    ) : !employees.length ? (
      <EmptyHint icon="filter-x" title="Ninguém com essa função" text="Troque a função ou limpe o filtro para ver todo mundo.">
        <Button type="button" size="sm" variant="outline" onClick={() => setRoleId("")}>Limpar filtro</Button>
      </EmptyHint>
    ) : !hasAnything ? (
      <EmptyHint icon="calendar-range" title={`Ninguém escalado de ${dateBr(data.from)} a ${dateBr(data.to)}`}
        text="A grade se preenche sozinha: quem está na equipe de uma ordem de serviço, em turma (aula ou treinamento), numa atividade ou de férias aparece aqui, dia a dia.">
        <Button type="button" size="sm" variant="outline" onClick={() => navigate({ to: "/servicos/ordens-de-servico" })}><Icon name="hard-hat" className="w-4 h-4 mr-1" /> Escalar numa OS</Button>
        {canWrite && <Button type="button" size="sm" onClick={() => navigate({ to: "/rh/mapa-de-alocacao/atividades/nova" })}><Icon name="plus" className="w-4 h-4 mr-1" /> Nova atividade</Button>}
      </EmptyHint>
    ) : undefined;

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
        <h1 className="text-xl font-bold">Mapa de alocação</h1>
        <p className="text-sm text-muted-foreground">Onde cada funcionário está escalado, quem está livre e quem está de férias, de atestado ou de folga. Clique num dia vazio de uma pessoa para escalar, criar uma atividade ou registrar uma ausência.</p>
      </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setHolidaysOpen(true)}><Icon name="calendar-x" className="w-4 h-4 mr-1" /> Feriados e recesso</Button>
          {canWrite && <Button type="button" variant="outline" onClick={() => setManagingTypes(true)}><Icon name="tags" className="w-4 h-4 mr-1" /> Tipos de atividade</Button>}
          {canAbsence && <Button type="button" variant="outline" onClick={() => setAbsence({})}><Icon name="plane" className="w-4 h-4 mr-1" /> Registrar ausência</Button>}
          {canWrite && <Button type="button" onClick={() => navigate({ to: "/rh/mapa-de-alocacao/atividades/nova" })}><Icon name="plus" className="w-4 h-4 mr-1" /> Nova atividade</Button>}
        </div>
      </div>

      <div className="mt-4 flex gap-1 p-1 bg-muted rounded-lg w-fit">
        <Button variant={mode === "tempo" ? "default" : "ghost"} size="sm" onClick={() => changeMode("tempo")} className="gap-2"><Icon name="chart-gantt" className="w-4 h-4" /> Linha do tempo</Button>
        <Button variant={mode === "mapa" ? "default" : "ghost"} size="sm" onClick={() => changeMode("mapa")} className="gap-2"><Icon name="map" className="w-4 h-4" /> Mapa</Button>
      </div>
      {mode === "mapa" && <div className="mt-4"><AllocationMapView /></div>}
      {mode === "tempo" && (<>
      <div className="my-4 flex flex-col gap-3 rounded-card border bg-card p-4 lg:flex-row lg:flex-wrap lg:items-end">
        <div>
          <Label className="text-xs">A partir de</Label>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <Button type="button" variant="outline" size="sm" className="h-9 w-9 p-0" aria-label="Voltar uma semana" onClick={() => setFrom(addDays(from, -7))}><Icon name="chevron-left" className="w-4 h-4" /></Button>
            <CalendarPicker mode="single" name="from" className="w-40" value={from} fromYear={2024} toYear={2040} onValueChange={(_, value) => { if (value) setFrom(String(value)); }} />
            <Button type="button" variant="outline" size="sm" className="h-9 w-9 p-0" aria-label="Avançar uma semana" onClick={() => setFrom(addDays(from, 7))}><Icon name="chevron-right" className="w-4 h-4" /></Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setFrom(addDays(todayIso(), -3))}>Hoje</Button>
          </div>
        </div>
        <div className="w-full lg:w-40">
          <Label className="text-xs">Mostrar</Label>
          <Select name="size" options={WINDOWS} state={size} modal={false} onChange={(_, value) => setSize(String(value ?? "28"))} placeholder="Período" />
        </div>
        <div className="w-full lg:w-auto lg:flex-1 lg:min-w-48 lg:max-w-xs">
          <Label className="text-xs">Função</Label>
          <Select name="roleId" options={[...roles.entries()].map(([id, name]) => ({ id: String(id), name })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))} state={roleId} clearable modal={false} placeholder="Todas as funções"
            onChange={(_, value) => setRoleId(String(value ?? ""))} />
        </div>
        <div>
          <Label className="text-xs">Quem está livre de / até</Label>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <CalendarPicker mode="single" name="freeFrom" className="w-36" value={freeFrom} placeholder="De" fromYear={2024} toYear={2040} onValueChange={(_, value) => setFreeFrom(String(value ?? ""))} />
            <CalendarPicker mode="single" name="freeTo" className="w-36" value={freeTo} placeholder="Até" fromYear={2024} toYear={2040} onValueChange={(_, value) => setFreeTo(String(value ?? ""))} />
            <div className="w-36"><Select name="freeShift" options={SHIFT_OPTIONS} state={freeShift} modal={false} onChange={(_, value) => setFreeShift(String(value ?? "integral") as Shift)} placeholder="Dia inteiro" /></div>
          </div>
        </div>
      </div>

      {data && data.employees.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <TodayCount icon="hard-hat" label="Em obra hoje" value={counts.obra} tone="text-blue-600 dark:text-blue-400" />
          <TodayCount icon="graduation-cap" label="Em turma ou atividade" value={counts.atividade} tone="text-violet-600 dark:text-violet-400" />
          <TodayCount icon="circle-check" label="Livres hoje" value={counts.livre} tone="text-primary" />
          <TodayCount icon="plane" label="Ausentes hoje" value={counts.ausente} tone="text-amber-600 dark:text-amber-400" />
        </div>
      )}
      {error && <p className="p-4 text-destructive font-medium">Erro: {errorMessage(error)}</p>}
      {isLoading && <Skeleton className="h-64 w-full" />}

      {searching && data && (
        <div className="mb-4 rounded-lg border border-primary/40 bg-primary/5 p-4 text-sm">
          <p className="font-semibold">{free.length} {free.length === 1 ? "pessoa livre" : "pessoas livres"} de {spanText(freeFrom, searchTo)}{freeShift !== "integral" ? `, ${PART_LABEL[freeShift]}` : ""}{roleId ? ` na função ${roles.get(Number(roleId))}` : ""}</p>
          {free.length > 0 && <p className="mt-1 text-muted-foreground">{free.map((employee) => `${employee.name}${employee.primaryRole ? ` (${employee.primaryRole})` : ""}`).join(" · ")}</p>}
          {outside && <p className="mt-1 text-amber-700 dark:text-amber-400">As datas procuradas passam do período mostrado ({dateBr(data.from)} a {dateBr(data.to)}): aumente o período ou mude o início para a resposta valer.</p>}
        </div>
      )}

      {data && (
        <>
          {/* telas largas: o mapa */}
          <div className="hidden md:block">
            <TimelineView from={data.from} to={data.to} today={data.today} rows={rows} focus={searching ? { start: freeFrom, end: searchTo } : null}
              minBodyHeight={280} overlay={overlay} holidays={data.holidays}
              onDayClick={canWrite || canAbsence ? (rowId, date, at) => setDayMenu({ employeeId: Number(rowId), date, x: at.x, y: at.y }) : undefined} />
            <Legend />
          </div>
          {/* celular: quem está onde hoje */}
          <div className="md:hidden rounded-lg border">
            <h2 className="border-b px-4 py-3 font-semibold">Hoje, {dateBr(data.today)}</h2>
            {(data.holidays ?? []).filter((day) => day.date === data.today).map((day) => <p key={day.name} className="border-b bg-rose-50 px-4 py-2 text-xs text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">{day.name}</p>)}
            {!employees.length && overlay && <div className="p-5 text-center">{overlay}</div>}
            {employees.map((employee) => {
              const now = todayOf(employee.id);
              const away = awayToday(employee.id);
              const doing = (data.activities ?? []).filter((item) => item.employeeId === employee.id && overlaps(item.start, item.end, data.today, data.today));
              const classes = (data.classes ?? []).filter((item) => item.employeeId === employee.id && overlaps(item.start, item.end, data.today, data.today));
              return (
                <button key={employee.id} type="button" onClick={() => openEmployee(employee.id)} className="flex w-full flex-col gap-1 border-b px-4 py-3 text-left text-sm last:border-b-0">
                  <span className="font-medium">{employee.name}</span>
                  <span className="text-xs text-muted-foreground">{employee.primaryRole ?? "Sem função"}</span>
                  {away ? <span className="text-xs text-amber-700 dark:text-amber-400">{away.label} ({spanText(away.start, away.end)})</span>
                    : now.length || doing.length || classes.length ? <>
                      {now.map((span) => <span key={span.orderId} className="text-xs">Em {span.number}{span.customer ? ` · ${span.customer}` : ""} ({PART_LABEL[span.shift ?? "integral"]})</span>)}
                      {doing.map((item) => <span key={item.activityId} className="text-xs">{item.typeName}{item.location ? ` · ${item.location}` : ""} ({PART_LABEL[item.shift]})</span>)}
                      {classes.map((item) => <span key={`${item.classId}${item.role}`} className="text-xs">{CLASS_LABEL[item.role]}: {item.className}</span>)}
                    </>
                    : <span className="text-xs text-green-700 dark:text-green-400">Livre</span>}
                </button>
              );
            })}
          </div>

          {data.undated.length > 0 && (
            <section className="mt-4 rounded-lg border">
              <h2 className="border-b px-4 py-3 font-semibold">Escalados em obra ainda sem data</h2>
              {data.undated.filter((span) => employees.some((employee) => employee.id === span.employeeId)).map((span) => (
                <button key={`${span.employeeId}-${span.orderId}`} type="button" onClick={() => openOrder(span.orderId)} className="flex w-full flex-wrap items-center gap-2 border-b px-4 py-2 text-left text-sm last:border-b-0 hover:bg-muted/40">
                  <span className="font-medium">{data.employees.find((employee) => employee.id === span.employeeId)?.name}</span>
                  <span className="text-muted-foreground">{span.number} · {span.title}</span>
                </button>
              ))}
            </section>
          )}
          {data.employees.some((employee) => employee.status !== "ativo") && (
            <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">Hoje: {data.employees.filter((employee) => employee.status !== "ativo").map((employee) => <span key={employee.id} className="inline-flex items-center gap-1">{employee.name} <EmployeeStatusBadge status={employee.status} label={employee.statusLabel} until={employee.statusUntil} /></span>)}</p>
          )}
        </>
      )}
      </>)}
      {managingTypes && <ActivityTypesDialog onClose={() => setManagingTypes(false)} />}
      {holidaysOpen && <HolidaysDialog canWrite={canWrite} onClose={() => setHolidaysOpen(false)} />}
      {absence && options && (
        <AbsenceDialog options={options} initial={absence} onClose={() => setAbsence(null)}
          employees={(data?.employees ?? []).filter((employee) => employee.status !== "desligado").map(({ id, name }) => ({ id, name }))} />
      )}
      {editing && options && <EditAbsence {...editing} options={options} onClose={() => setEditing(null)} />}
      {dayMenu && (
        <DayMenu {...dayMenu} name={data?.employees.find((employee) => employee.id === dayMenu.employeeId)?.name ?? ""} onClose={() => setDayMenu(null)}
          onAbsence={canAbsence ? () => { setAbsence({ employeeIds: [dayMenu.employeeId], startDate: dayMenu.date }); setDayMenu(null); } : undefined}
          onActivity={canWrite ? () => navigate({ to: "/rh/mapa-de-alocacao/atividades/nova", search: { pessoa: dayMenu.employeeId, data: dayMenu.date } }) : undefined}
          onOrder={() => navigate({ to: "/servicos/ordens-de-servico" })} onEmployee={() => openEmployee(dayMenu.employeeId)} />
      )}
    </>
  );
}

/** Corrigir uma ausência a partir do mapa: lê a ficha da pessoa e abre o registro. */
function EditAbsence({ employeeId, eventId, options, onClose }: { employeeId: number; eventId: number; options: EmployeeOptions; onClose: () => void }) {
  const { data: employee, error } = useQuery({ queryKey: [EMPLOYEE_KEY, String(employeeId)], queryFn: () => employeesApi.get<Employee>(String(employeeId)) });
  const event = employee?.events.find((item) => item.id === eventId);
  if (error) return null;
  if (!employee || !event) return null;
  return <EmployeeEventDialog employee={employee} types={options.eventTypes} licenseSubtypes={options.licenseSubtypes} event={event} onClose={onClose} />;
}

/** O que fazer num dia vazio de uma pessoa: aparece onde o clique foi. */
function DayMenu({ x, y, date, name, onClose, onAbsence, onActivity, onOrder, onEmployee }: {
  x: number; y: number; date: string; name: string; onClose: () => void; onAbsence?: () => void; onActivity?: () => void; onOrder: () => void; onEmployee: () => void;
}) {
  const left = Math.min(x, window.innerWidth - 240);
  const top = Math.min(y, window.innerHeight - 220);
  const item = "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted";
  return (
    <>
      <button type="button" aria-label="Fechar o menu" className="fixed inset-0 z-40 cursor-default" onClick={onClose} />
      <div role="menu" className="fixed z-50 w-56 rounded-lg border bg-popover p-1 shadow-lg" style={{ left, top }} onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
        <p className="truncate px-2 py-1 text-xs text-muted-foreground">{name} · {dateBr(date)}</p>
        {onAbsence && <button type="button" role="menuitem" autoFocus className={item} onClick={onAbsence}><Icon name="plane" className="h-4 w-4" /> Registrar ausência</button>}
        {onActivity && <button type="button" role="menuitem" className={item} onClick={onActivity}><Icon name="plus" className="h-4 w-4" /> Nova atividade</button>}
        <button type="button" role="menuitem" className={item} onClick={onOrder}><Icon name="hard-hat" className="h-4 w-4" /> Escalar numa OS</button>
        <button type="button" role="menuitem" className={item} onClick={onEmployee}><Icon name="user" className="h-4 w-4" /> Abrir a ficha</button>
      </div>
    </>
  );
}

/** Número do resumo de hoje. */
function TodayCount({ icon, label, value, tone }: { icon: string; label: string; value: number; tone: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5">
      <Icon name={icon} className={`h-5 w-5 shrink-0 ${tone}`} />
      <div className="min-w-0">
        <p className="text-xl font-bold leading-none tabular-nums">{value}</p>
        <p className="mt-1 truncate text-xs text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

/** Aviso da grade vazia: o que é a tela e como ela se preenche. */
function EmptyHint({ icon, title, text, children }: { icon: string; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary"><Icon name={icon} className="h-5 w-5" /></span>
      <p className="font-semibold">{title}</p>
      <p className="text-sm text-muted-foreground">{text}</p>
      {children && <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

const STRIPES = "repeating-linear-gradient(135deg, color-mix(in oklab, currentColor 22%, transparent) 0 4px, transparent 4px 8px)";

/** Legenda desenhada: cada amostra igual ao que aparece na grade. */
function Legend() {
  const item = "inline-flex items-center gap-1.5";
  const bar = "inline-block h-3 w-6 rounded-sm";
  return (
    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
      <span className={item}><span className={bar} style={{ backgroundColor: "#2563eb" }} /> Obra em andamento</span>
      <span className={item}><span className={bar} style={{ backgroundColor: "color-mix(in oklab, #2563eb 62%, white)" }} /> Obra que ainda não começou</span>
      <span className={item}><span className={bar} style={{ backgroundColor: CLASS_COLOR.instrutor }} /> Dando aula</span>
      <span className={item}><span className={bar} style={{ backgroundColor: CLASS_COLOR.aluno }} /> Em treinamento</span>
      <span className={item}><span className={bar} style={{ backgroundColor: "#0f766e" }} /> Atividade (cor do tipo)</span>
      <span className={item}><span className="inline-flex h-3 w-6 flex-col justify-between"><span className="h-[5px] rounded-sm bg-muted-foreground" /><span className="h-[5px] rounded-sm border border-dashed border-muted-foreground" /></span> Manhã (em cima) / tarde (embaixo)</span>
      <span className={item}><span className={bar} style={{ backgroundColor: "#475569", backgroundImage: "repeating-linear-gradient(90deg, rgba(0,0,0,.35) 0 3px, transparent 3px 6px)" }} /> Noite</span>
      <span className={item}><span className={`${bar} border border-dashed border-muted-foreground/50`} style={{ backgroundImage: STRIPES }} /> Ausente (férias, atestado, licença, folga...)</span>
      <span className={item}><span className={`${bar} border border-dotted border-muted-foreground/50 opacity-70`} style={{ backgroundImage: STRIPES }} /> Ausência programada</span>
      <span className={item}><span className="inline-flex h-4 w-5 items-center justify-center rounded-sm bg-rose-100 text-[9px] font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300">F</span> Feriado ou recesso</span>
      <span className={item}><span className="inline-block h-1.5 w-1.5 rounded-full bg-foreground" /> RDO lançado no dia</span>
      <span className={item}><span className="inline-block h-3 w-0.5 bg-primary" /> Hoje</span>
      <span className={item}><span className="inline-flex flex-col gap-px"><span className="h-1.5 w-6 rounded-sm bg-red-500" /><span className="h-1.5 w-6 rounded-sm bg-red-500" /></span> Duas barras no mesmo dia: conflito de escala</span>
    </div>
  );
}
