import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import CalendarPicker from "@/components/general-components/Calendar";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Icon from "@/components/general-components/Icon";
import Input from "@/components/general-components/Input";
import Select from "@/components/general-components/Select";
import { dateBr, errorMessage, todayIso } from "../../comercial/-shared/commercial";
import {
  EMPLOYEE_OPTIONS_KEY, EmployeeOptions, EventDraft, EventFields, HOLIDAYS_KEY, eventBody, eventDraftError, employeesApi, refreshAbsences,
} from "./employees";

/** Ausências (férias, atestado, licença, folga, falta...): tipos que espelham a API. */
export type AbsenceStatus = "programada" | "em_andamento" | "encerrada";
export interface AbsenceRow {
  id: number; employeeId: number; employeeName: string; role: string | null; type: string; typeLabel: string; subtype: string | null;
  startDate: string; endDate: string | null; days: number | null; status: AbsenceStatus; statusLabel: string;
  reason: string | null; hasFile: boolean; editable: boolean; createdBy: string | null;
}
export interface AbsenceList {
  total: number; today: string; summary: { awayToday: number; upcoming: number }; rows: AbsenceRow[]; types: Array<{ id: string; name: string }>;
}
export interface VacationDueRow { employeeId: number; name: string; acquiredOn: string; deadline: string; taken: number; left: number }
export interface HolidayList {
  from: string; to: string; days: Array<{ date: string; name: string; kind: string; id?: number }>;
  own: Array<{ id: number; name: string; kind: string; startDate: string; endDate: string }>; kinds: Array<{ id: string; name: string }>;
}

/** As opções do RH (tipos, licenças): só para quem pode listar funcionários. */
export const useEmployeeOptions = (enabled = true) => useQuery({ queryKey: [EMPLOYEE_OPTIONS_KEY], enabled, staleTime: 5 * 60 * 1000, queryFn: () => employeesApi.get<EmployeeOptions>("options") });

interface AbsenceDialogProps {
  options: EmployeeOptions;
  /** Quem pode ser escolhido. */
  employees: Array<{ id: number; name: string }>;
  initial?: { employeeIds?: number[]; startDate?: string; type?: string };
  onClose: () => void;
}

/**
 * A mesma ausência para uma ou várias pessoas (férias coletivas, recesso, folga do
 * feriado). Quem não passa nas regras (já tem férias no período, foi desligado)
 * fica de fora com o motivo; os outros são lançados.
 */
export function AbsenceDialog({ options, employees, initial, onClose }: AbsenceDialogProps) {
  const queryClient = useQueryClient();
  const types = options.eventTypes.filter((type) => type.period);
  const [people, setPeople] = useState<string[]>(() => (initial?.employeeIds ?? []).map(String));
  const [draft, setDraft] = useState<EventDraft>({ type: initial?.type ?? "ferias", subtype: "", startDate: initial?.startDate ?? todayIso(), endDate: "", reason: "" });
  const [error, setError] = useState("");
  const [refused, setRefused] = useState<Array<{ employeeId: number; name: string; reason: string }> | null>(null);

  const { mutate, isPending } = useMutation({
    mutationFn: () => employeesApi.post<{ created: Array<{ employeeId: number; name: string }>; refused: Array<{ employeeId: number; name: string; reason: string }> }>("absences", {
      employeeIds: people.map(Number), ...eventBody(draft, types),
    }),
    onSuccess: (result) => {
      refreshAbsences(queryClient);
      const name = types.find((type) => type.id === draft.type)?.name ?? "Ausência";
      if (result.created.length) toast({ title: result.created.length === 1 ? `${name} lançada para ${result.created[0].name}` : `${name} lançada para ${result.created.length} pessoas`, variant: "success" });
      if (result.refused.length) { setRefused(result.refused); setPeople(result.refused.map((item) => String(item.employeeId))); }
      else onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!people.length) return setError("Escolha pelo menos uma pessoa.");
    const problem = eventDraftError(draft, types);
    if (problem) return setError(problem);
    setError(""); setRefused(null); mutate();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Registrar ausência</DialogTitle>
          <DialogDescription>Férias, atestado, licença, folga ou falta de uma ou mais pessoas. Aparece no mapa e trava a escala nas obras.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div>
            <Label>Quem <span>*</span></Label>
            <Select name="people" multiple modal searchable options={employees.map(({ id, name }) => ({ id: String(id), name }))} state={people} placeholder="Escolha uma ou mais pessoas"
              onChange={(_, value) => { setPeople(Array.isArray(value) ? value.map(String) : value ? [String(value)] : []); setError(""); }} />
          </div>
          <EventFields draft={draft} onChange={(next) => { setDraft(next); setError(""); }} types={types} licenseSubtypes={options.licenseSubtypes} />
          {refused && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/40">
              <p className="font-medium">{refused.length === 1 ? "Uma pessoa ficou de fora" : `${refused.length} pessoas ficaram de fora`}:</p>
              <ul className="mt-1 grid gap-0.5 text-xs">{refused.map((item) => <li key={item.employeeId}><span className="font-medium">{item.name}</span>: {item.reason}</li>)}</ul>
              <p className="mt-1 text-xs text-muted-foreground">Ajuste as datas e lance de novo para elas, ou feche.</p>
            </div>
          )}
          {error && <p className="text-red-500 text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{refused ? "Fechar" : "Cancelar"}</Button>
            <Button type="submit" disabled={isPending}>{isPending ? "Lançando..." : people.length > 1 ? `Lançar para ${people.length} pessoas` : "Lançar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface HolidayDraft { id?: number; name: string; kind: string; startDate: string; endDate: string }

/**
 * Feriados e recesso do ano: os nacionais vêm calculados (não precisam de cadastro);
 * a empresa acrescenta os municipais, estaduais e o recesso de fim de ano.
 * Só mostram o dia no mapa: não lançam ausência para ninguém.
 */
export function HolidaysDialog({ canWrite, onClose }: { canWrite: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [year, setYear] = useState(() => Number(todayIso().slice(0, 4)));
  const [form, setForm] = useState<HolidayDraft | null>(null);
  const [error, setError] = useState("");
  const params = { from: `${year}-01-01`, to: `${year}-12-31` };
  const { data, isLoading, error: loadError } = useQuery({ queryKey: [HOLIDAYS_KEY, params], queryFn: () => employeesApi.get<HolidayList>("holidays", params), placeholderData: (previous) => previous });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: [HOLIDAYS_KEY] });
    queryClient.invalidateQueries({ queryKey: ["hrAllocation"] });
  };
  const { mutate: save, isPending } = useMutation({
    mutationFn: (draft: HolidayDraft) => {
      const body = { name: draft.name.trim(), kind: draft.kind, startDate: draft.startDate, endDate: draft.endDate || null };
      return draft.id ? employeesApi.put<HolidayList>(`holidays/${draft.id}`, body) : employeesApi.post<HolidayList>("holidays", body);
    },
    onSuccess: (_, draft) => { refresh(); setForm(null); setYear(Number(draft.startDate.slice(0, 4))); toast({ title: draft.id ? "Feriado alterado" : "Feriado cadastrado", variant: "success" }); },
    onError: (err) => setError(errorMessage(err)),
  });
  const { mutate: remove } = useMutation({
    mutationFn: (id: number) => employeesApi.delete(`holidays/${id}`),
    onSuccess: () => { refresh(); toast({ title: "Feriado retirado", variant: "success" }); },
    onError: (err) => toast({ title: "Não foi possível retirar", description: errorMessage(err), variant: "destructive" }),
  });
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!form) return;
    if (form.name.trim().length < 2) return setError("Informe o nome (ex.: São João, Recesso de fim de ano).");
    if (!form.startDate) return setError("Informe a data.");
    if (form.endDate && form.endDate < form.startDate) return setError("O fim não pode ser antes do início.");
    setError(""); save(form);
  };
  const kindName = (kind: string) => data?.kinds.find((item) => item.id === kind)?.name ?? (kind === "nacional" ? "Nacional" : kind === "facultativo" ? "Ponto facultativo" : kind);
  // nacionais (um por dia) e os da empresa (um por registro), em ordem de data
  const national = (data?.days ?? []).filter((day) => !day.id);
  const lines = [
    ...national.map((day) => ({ key: `n${day.date}${day.name}`, start: day.date, end: day.date, name: day.name, kind: day.kind, own: null as HolidayList["own"][number] | null })),
    ...(data?.own ?? []).map((row) => ({ key: `o${row.id}`, start: row.startDate, end: row.endDate, name: row.name, kind: row.kind, own: row })),
  ].sort((a, b) => a.start.localeCompare(b.start));

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Feriados e recesso</DialogTitle>
          <DialogDescription>Os nacionais já vêm prontos. Cadastre os da cidade, do estado e o recesso da empresa: o dia fica marcado no mapa de alocação.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button type="button" variant="outline" size="sm" className="h-8 w-8 p-0" aria-label="Ano anterior" onClick={() => setYear(year - 1)}><Icon name="chevron-left" className="w-4 h-4" /></Button>
            <span className="w-14 text-center font-semibold tabular-nums">{year}</span>
            <Button type="button" variant="outline" size="sm" className="h-8 w-8 p-0" aria-label="Ano seguinte" onClick={() => setYear(year + 1)}><Icon name="chevron-right" className="w-4 h-4" /></Button>
          </div>
          {canWrite && !form && <Button type="button" size="sm" onClick={() => { setForm({ name: "", kind: "municipal", startDate: "", endDate: "" }); setError(""); }}><Icon name="plus" className="w-4 h-4 mr-1" /> Cadastrar</Button>}
        </div>

        {form && (
          <form onSubmit={submit} className="grid gap-3 rounded-lg border bg-muted/30 p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="holidayName">Nome <span>*</span></Label>
                <Input id="holidayName" name="holidayName" className="mt-1" value={form.name} maxLength={120} placeholder="Ex.: São João" onValueChange={(_, value) => setForm({ ...form, name: String(value ?? "") })} />
              </div>
              <div>
                <Label>Tipo</Label>
                <Select name="holidayKind" options={data?.kinds ?? []} state={form.kind} modal onChange={(_, value) => setForm({ ...form, kind: String(value ?? "municipal") })} placeholder="Tipo" />
              </div>
              <div>
                <Label>Dia <span>*</span></Label>
                <CalendarPicker mode="single" name="holidayStart" className="mt-1 w-full" value={form.startDate} placeholder="Escolha" fromYear={2024} toYear={2040} onValueChange={(_, value) => setForm({ ...form, startDate: String(value ?? "") })} />
              </div>
              <div>
                <Label>Até (recesso)</Label>
                <CalendarPicker mode="single" name="holidayEnd" className="mt-1 w-full" value={form.endDate} placeholder="Só o dia" fromYear={2024} toYear={2040} onValueChange={(_, value) => setForm({ ...form, endDate: String(value ?? "") })} />
              </div>
            </div>
            {error && <p className="text-red-500 text-sm">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => { setForm(null); setError(""); }}>Cancelar</Button>
              <Button type="submit" size="sm" disabled={isPending}>{isPending ? "Salvando..." : "Salvar"}</Button>
            </div>
          </form>
        )}

        {loadError && <p className="text-destructive text-sm">Erro: {errorMessage(loadError)}</p>}
        {isLoading && <Skeleton className="h-48 w-full" />}
        {data && (
          <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-lg border text-sm">
            {lines.map((line) => (
              <li key={line.key} className="flex items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <p className="font-medium">{line.name}</p>
                  <p className="text-xs text-muted-foreground">{line.end !== line.start ? `${dateBr(line.start)} a ${dateBr(line.end)}` : dateBr(line.start)} · {kindName(line.kind)}</p>
                </div>
                {canWrite && line.own && (
                  <div className="flex shrink-0 items-center">
                    <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" aria-label={`Alterar ${line.name}`}
                      onClick={() => { const own = line.own!; setForm({ id: own.id, name: own.name, kind: own.kind, startDate: own.startDate, endDate: own.endDate === own.startDate ? "" : own.endDate }); setError(""); }}>
                      <Icon name="pencil" className="w-3 h-3" />
                    </Button>
                    <ConfirmDialog title={`Retirar "${line.name}"?`} description="O dia deixa de aparecer marcado no mapa." onConfirm={() => remove(line.own!.id)}>
                      <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" aria-label={`Retirar ${line.name}`}><Icon name="trash-2" className="w-3 h-3" /></Button>
                    </ConfirmDialog>
                  </div>
                )}
              </li>
            ))}
            {!lines.length && <li className="px-3 py-4 text-muted-foreground">Nada neste ano.</li>}
          </ul>
        )}
        <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Fechar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
