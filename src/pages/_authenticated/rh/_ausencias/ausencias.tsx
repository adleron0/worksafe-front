import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import Icon from "@/components/general-components/Icon";
import Select from "@/components/general-components/Select";
import PageHeader from "@/components/general-components/PageHeader";
import ListCard from "@/components/general-components/ListCard";
import ListToolbar from "@/components/general-components/ListToolbar";
import ListFooter from "@/components/general-components/ListFooter";
import StatusChips from "@/components/general-components/StatusChips";
import StatusBadge, { StatusTone } from "@/components/general-components/StatusBadge";
import DataTable, { DataColumn, EmptyState } from "@/components/general-components/DataTable";
import { Tip, dateBr, errorMessage } from "../../comercial/-shared/commercial";
import { ABSENCES_KEY, EMPLOYEES_KEY, EmployeeEvent, EmployeeEventDialog, EmployeeList, VACATION_DUE_KEY, employeesApi, openEventFile } from "../-shared/employees";
import { AbsenceDialog, AbsenceList, AbsenceRow, AbsenceStatus, HolidaysDialog, VacationDueRow, useEmployeeOptions } from "../-shared/absences";

export const Route = createFileRoute("/_authenticated/rh/_ausencias/ausencias")({
  component: AbsencesPage,
});

const LIMIT = 30;
const STATUS_TONE: Record<AbsenceStatus, StatusTone> = { programada: "info", em_andamento: "warning", encerrada: "neutral" };
const STATUS_OPTIONS = [
  { value: "", label: "Todas" },
  { value: "em_andamento", label: "Em andamento", color: "#f59e0b" },
  { value: "programada", label: "Programadas", color: "#3b82f6" },
  { value: "encerrada", label: "Encerradas", color: "#6b7280" },
];

/** O registro da lista no formato que o diálogo de correção espera. */
const asEvent = (row: AbsenceRow): EmployeeEvent => ({
  id: row.id, type: row.type, subtype: row.subtype, typeLabel: row.typeLabel, startDate: row.startDate, endDate: row.endDate, reason: row.reason,
  removable: true, createdBy: row.createdBy, createdAt: "", file: row.hasFile ? { name: "anexo", mimeType: "", size: 0 } : null, editable: true,
});

/**
 * Ausências: férias, atestados, licenças, folgas e faltas de todo mundo numa lista,
 * com quem precisa ter férias programadas e os feriados do ano.
 */
function AbsencesPage() {
  const { can } = useVerify();
  const navigate = useNavigate();
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [registering, setRegistering] = useState<{ employeeIds?: number[]; type?: string } | null>(null);
  const [editing, setEditing] = useState<AbsenceRow | null>(null);
  const [holidays, setHolidays] = useState(false);

  const canView = can("view_funcionarios") || can("view_alocacao");
  const canRegister = can("update_ocorrencias_funcionarios") && can("list_funcionarios");
  const params = { page, limit: LIMIT, ...(status ? { status } : {}), ...(type ? { type } : {}), ...(search.trim() ? { search: search.trim() } : {}) };
  const { data, isLoading, error } = useQuery({ queryKey: [ABSENCES_KEY, params], enabled: canView, queryFn: () => employeesApi.get<AbsenceList>("absences", params), placeholderData: (previous) => previous });
  const { data: due } = useQuery({ queryKey: [VACATION_DUE_KEY, 60], enabled: canView, queryFn: () => employeesApi.get<{ days: number; rows: VacationDueRow[] }>("vacation-due", { days: 60 }) });
  const { data: options } = useEmployeeOptions(can("list_funcionarios"));
  const { data: people } = useQuery({ queryKey: [EMPLOYEES_KEY, "todos"], enabled: canRegister && !!registering, queryFn: () => employeesApi.get<EmployeeList>("", { limit: 200 }) });

  if (!canView) return null;
  const openEmployee = (id: number) => navigate({ to: "/rh/funcionarios/$employeeId", params: { employeeId: String(id) } });
  const filtered = Boolean(status || type || search);

  const columns: DataColumn<AbsenceRow>[] = [
    {
      id: "employee", header: "Pessoa", className: "w-[28%] max-w-0",
      cell: (row) => (
        <div className="min-w-0">
          <button type="button" className="block max-w-full truncate text-left font-medium hover:underline" onClick={() => openEmployee(row.employeeId)}>{row.employeeName}</button>
          <p className="truncate text-xs text-muted-foreground">{row.role ?? "Sem função"}</p>
        </div>
      ),
    },
    {
      id: "type", header: "Ausência", className: "w-[24%] max-w-0",
      cell: (row) => (
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">{row.typeLabel}</span>
          {row.hasFile && (
            <Tip text="Abrir o anexo"><Button type="button" variant="ghost" size="sm" className="h-6 w-6 shrink-0 p-0" aria-label="Abrir o anexo" onClick={() => openEventFile(row.employeeId, asEvent(row))}><Icon name="paperclip" className="w-3 h-3" /></Button></Tip>
          )}
        </div>
      ),
    },
    {
      id: "period", header: "Período", className: "whitespace-nowrap",
      cell: (row) => (
        <span className="tabular-nums">{row.endDate && row.endDate !== row.startDate ? `${dateBr(row.startDate)} a ${dateBr(row.endDate)}` : row.endDate ? dateBr(row.startDate) : `desde ${dateBr(row.startDate)}`}
          {row.days ? <span className="text-muted-foreground"> · {row.days} {row.days === 1 ? "dia" : "dias"}</span> : null}</span>
      ),
    },
    { id: "status", header: "Situação", className: "whitespace-nowrap", cell: (row) => <StatusBadge tone={STATUS_TONE[row.status]}>{row.statusLabel}</StatusBadge> },
    { id: "createdBy", header: "Lançado por", className: "w-[16%] max-w-0", cell: (row) => <span className="block truncate text-muted-foreground">{row.createdBy ?? "—"}</span> },
  ];

  return (
    <>
      <PageHeader title="Ausências" description="Férias, atestados, licenças, folgas e faltas de toda a equipe. O que é lançado aqui aparece no mapa de alocação e trava a escala nas obras." />

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Count icon="plane" label="Fora hoje" value={data?.summary.awayToday} tone="text-amber-600 dark:text-amber-400" />
        <Count icon="calendar-clock" label="Começam nos próximos 30 dias" value={data?.summary.upcoming} tone="text-blue-600 dark:text-blue-400" />
        <Count icon="alarm-clock" label="Férias a programar (60 dias)" value={due?.rows.length} tone={due?.rows.length ? "text-red-600 dark:text-red-400" : "text-primary"} />
      </div>

      {!!due?.rows.length && (
        <section className="mb-4 rounded-card border bg-card">
          <div className="border-b px-4 py-3">
            <h2 className="font-semibold">Férias a programar</h2>
            <p className="text-xs text-muted-foreground">CLT com dias por tirar e o prazo vencendo nos próximos {due.days} dias (ou já vencido). Estimativa pela admissão e pelas férias lançadas.</p>
          </div>
          <ul className="divide-y">
            {due.rows.map((row) => {
              const late = data && row.deadline < data.today;
              return (
                <li key={row.employeeId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                  <div className="min-w-0">
                    <button type="button" className="font-medium hover:underline" onClick={() => openEmployee(row.employeeId)}>{row.name}</button>
                    <p className={late ? "text-xs font-medium text-red-600 dark:text-red-400" : "text-xs text-muted-foreground"}>
                      {row.left} {row.left === 1 ? "dia" : "dias"} por tirar · {late ? "prazo vencido em" : "tirar até"} {dateBr(row.deadline)}
                    </p>
                  </div>
                  {canRegister && <Button type="button" variant="outline" size="sm" onClick={() => setRegistering({ employeeIds: [row.employeeId], type: "ferias" })}><Icon name="plane" className="w-3.5 h-3.5 mr-1" /> Programar</Button>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <ListCard>
        <StatusChips value={status} onChange={(value) => { setStatus(value); setPage(0); }} options={STATUS_OPTIONS} />
        <ListToolbar search={{ value: search, onChange: (text) => { setSearch(text); setPage(0); }, placeholder: "Buscar pelo nome..." }}>
          <div className="w-48 sm:w-56">
            <Select name="absenceType" state={type} clearable placeholder="Todos os tipos" modal={false} options={data?.types ?? []} onChange={(_, value) => { setType(String(value ?? "")); setPage(0); }} />
          </div>
          <Button type="button" variant="outline" onClick={() => setHolidays(true)}><Icon name="calendar-x" className="w-4 h-4" /> <span className="hidden sm:inline">Feriados e recesso</span></Button>
          {canRegister && options && <Button type="button" onClick={() => setRegistering({})}><Icon name="plus" className="w-4 h-4" /> <span className="hidden sm:inline">Registrar ausência</span></Button>}
        </ListToolbar>

        <DataTable rows={data?.rows} columns={columns} getRowId={(row) => row.id} ariaLabel="Ausências" minWidth={820}
          loading={isLoading} error={error ? errorMessage(error) : null}
          onRowClick={(row) => (row.editable && options ? setEditing(row) : openEmployee(row.employeeId))}
          empty={filtered
            ? <EmptyState icon="search-x" title="Nenhuma ausência com esses filtros." />
            : <EmptyState icon="plane" title="Nenhuma ausência lançada ainda." description="Férias, atestados e licenças lançados aqui ou na ficha do funcionário aparecem nesta lista."
              action={canRegister && options && <Button size="sm" onClick={() => setRegistering({})}><Icon name="plus" className="w-4 h-4" /> Registrar ausência</Button>} />} />

        <ListFooter total={data?.total ?? 0} page={page} limit={LIMIT} limits={[LIMIT]} onPageChange={setPage} />
      </ListCard>

      {registering && options && (people || registering.employeeIds) && (
        <AbsenceDialog options={options} employees={(people?.rows ?? []).map(({ id, name }) => ({ id, name }))
          .concat((due?.rows ?? []).filter((row) => registering.employeeIds?.includes(row.employeeId) && !people?.rows.some((item) => item.id === row.employeeId)).map((row) => ({ id: row.employeeId, name: row.name })))}
          initial={registering} onClose={() => setRegistering(null)} />
      )}
      {editing && options && (
        <EmployeeEventDialog employee={{ id: editing.employeeId, name: editing.employeeName }} types={options.eventTypes} licenseSubtypes={options.licenseSubtypes} event={asEvent(editing)} onClose={() => setEditing(null)} />
      )}
      {holidays && <HolidaysDialog canWrite={can("update_alocacao")} onClose={() => setHolidays(false)} />}
    </>
  );
}

/** Número do resumo. */
function Count({ icon, label, value, tone }: { icon: string; label: string; value: number | undefined; tone: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-card px-3 py-2.5">
      <Icon name={icon} className={`h-5 w-5 shrink-0 ${tone}`} />
      <div className="min-w-0">
        <p className="text-xl font-bold leading-none tabular-nums">{value ?? "–"}</p>
        <p className="mt-1 truncate text-xs text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}
