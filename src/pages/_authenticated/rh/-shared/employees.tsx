import { useRef, useState } from "react";
import { QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { openApiFile, sizeText } from "@/lib/open-file";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import CalendarPicker from "@/components/general-components/Calendar";
import Icon from "@/components/general-components/Icon";
import Select from "@/components/general-components/Select";
import StatusBadge, { StatusTone } from "@/components/general-components/StatusBadge";
import { dateBr, errorMessage, todayIso } from "../../comercial/-shared/commercial";

/** Funcionários (RH): tipos (espelham a API), situação e o lançamento no histórico. */
export type EmployeeStatus = "ativo" | "ferias" | "atestado" | "licenca" | "folga" | "falta" | "afastado" | "suspenso" | "desligado" | "indisponivel";
export interface EmployeeRole { id: number; name: string; isPrimary: boolean }
export interface EmployeeRow {
  id: number; name: string; registration: string | null; phone: string | null; contractType: string;
  roles: EmployeeRole[]; primaryRole: string | null; status: EmployeeStatus; statusLabel: string; statusUntil: string | null;
  admissionDate: string | null; terminationDate: string | null; hasUser: boolean; inactive: boolean;
  /** CNPJ do grupo que registra a pessoa (empregador) */
  entityId?: number | null;
  /** Sinal dos documentos (só vem para quem pode ver documentos). */
  documents?: "em_dia" | "a_vencer" | "vencido" | "sem_validade" | "faltando" | "vazia" | null;
}
export interface EmployeeList { rows: EmployeeRow[]; total: number; summary: Partial<Record<EmployeeStatus, number>> }
export interface EmployeeEvent {
  id: number; type: string; subtype: string | null; typeLabel: string; startDate: string; endDate: string | null; reason: string | null; removable: boolean; createdBy: string | null; createdAt: string;
  /** Anexo (atestado, aviso de férias assinado). */
  file: { name: string; mimeType: string; size: number } | null;
  /** Tem período: as datas podem ser corrigidas. */
  editable: boolean;
}
/** Estimativa das férias pela admissão (só CLT). */
export interface VacationInfo { open: { acquiredOn: string; deadline: string; taken: number; left: number } | null; nextAcquisition: string }
export interface Employee extends EmployeeRow {
  notes: string | null; user: { id: number; name: string; email: string } | null;
  canSeePersonal: boolean; cpf: string | null; rg: string | null; birthDate: string | null; email: string | null; emergencyName: string | null; emergencyPhone: string | null;
  canSeeOccurrences: boolean; canWriteOccurrences: boolean; events: EmployeeEvent[];
  unavailable: Array<{ startDate: string; endDate: string | null; label: string }>;
  vacation: VacationInfo | null;
}
export interface EventType { id: string; name: string; period: boolean; endRequired: boolean; oneDayDefault?: boolean; private?: boolean; reasonRequired?: boolean }
export interface LicenseSubtype { id: string; name: string; days: number | null; basis: string | null }
export interface EmployeeOptions {
  professionals: Array<{ id: number; name: string }>; contractTypes: Array<{ id: string; name: string }>; eventTypes: EventType[]; licenseSubtypes: LicenseSubtype[];
  statuses: Array<{ id: EmployeeStatus; name: string }>; users: Array<{ id: number; name: string; employeeId: number | null }>;
  canSeePersonal: boolean; canSeeOccurrences: boolean; canWriteOccurrences: boolean;
}

export const EMPLOYEES_KEY = "hrEmployees";
export const EMPLOYEE_KEY = "hrEmployee";
export const EMPLOYEE_OPTIONS_KEY = "hrEmployeeOptions";
export const EMPLOYEES_ABILITY = "funcionarios";

/** Rotas de funcionários recebem JSON (o helper padrão envia multipart). */
export const employeesApi = {
  get: async <T,>(path = "", params?: Record<string, unknown>) => (await api.get<T>(`employees${path ? `/${path}` : ""}`, { params })).data,
  post: async <T,>(path: string, body?: unknown) => (await api.post<T>(`employees${path ? `/${path}` : ""}`, body ?? {})).data,
  put: async <T,>(path: string, body?: unknown) => (await api.put<T>(`employees/${path}`, body ?? {})).data,
  patch: async <T,>(path: string, body?: unknown) => (await api.patch<T>(`employees/${path}`, body ?? {})).data,
  delete: async <T,>(path: string) => (await api.delete<T>(`employees/${path}`)).data,
};

const STATUS_TONE: Record<EmployeeStatus, StatusTone> = {
  ativo: "success", ferias: "info", licenca: "info", folga: "info", atestado: "warning", falta: "danger", afastado: "warning", suspenso: "danger", indisponivel: "warning", desligado: "neutral",
};

/** Selo da situação, com "até quando" quando a pessoa está fora por um período. */
export function EmployeeStatusBadge({ status, label, until }: { status: EmployeeStatus; label: string; until?: string | null }) {
  return <StatusBadge tone={STATUS_TONE[status] ?? "neutral"} pulse={status !== "desligado"}>{label}{until ? ` até ${dateBr(until)}` : ""}</StatusBadge>;
}

export const periodText = (start: string, end: string | null, period: boolean) => (!period ? dateBr(start) : end ? `${dateBr(start)} a ${dateBr(end)}` : `desde ${dateBr(start)}, sem data de volta`);

export const ABSENCES_KEY = "hrAbsences";
export const VACATION_DUE_KEY = "hrVacationDue";
export const HOLIDAYS_KEY = "hrHolidays";

/** Depois de lançar ou corrigir uma ausência: a lista, o mapa, as férias e a ficha leem de novo. */
export function refreshAbsences(queryClient: QueryClient) {
  const keys = [EMPLOYEES_KEY, EMPLOYEE_KEY, ABSENCES_KEY, VACATION_DUE_KEY, "hrAllocation", "hrAllocationMap", "hrEmployeeAllocation"];
  return queryClient.invalidateQueries({ predicate: (query) => keys.includes(String(query.queryKey[0])) });
}

const isoAddDays = (date: string, days: number) => new Date(new Date(`${date}T00:00:00.000Z`).getTime() + days * 86400000).toISOString().slice(0, 10);
const EVENT_FILE_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif";

/** O anexo de um registro (atestado, aviso de férias): só sai pela API, com o login da pessoa. */
export async function openEventFile(employeeId: number, event: Pick<EmployeeEvent, "id" | "file">, download = false) {
  try {
    await openApiFile(`employees/${employeeId}/events/${event.id}/file`, event.file?.name ?? "anexo", download);
  } catch (err) {
    toast({ title: "Não foi possível abrir o anexo", description: await fileErrorMessage(err), variant: "destructive" });
  }
}
export const uploadEventFile = async (employeeId: number, eventId: number, file: File) => {
  const form = new FormData();
  form.append("file", file);
  return (await api.post<Employee>(`employees/${employeeId}/events/${eventId}/file`, form)).data;
};

/** O motivo de um download que falhou (a resposta de erro vem como arquivo). */
async function fileErrorMessage(err: unknown): Promise<string> {
  const response = (err as { response?: { status?: number; data?: unknown } })?.response;
  if (!response || (response.status ?? 0) >= 502) return "O sistema não respondeu agora. Tente de novo em um minuto.";
  try {
    if (response.data instanceof Blob) {
      const message = JSON.parse(await response.data.text())?.message;
      if (message) return Array.isArray(message) ? message.join(" ") : String(message);
    }
  } catch { /* sem texto: fica a mensagem padrão */ }
  return errorMessage(err);
}

/** Os campos de um registro do histórico: os mesmos na ficha, na lista de ausências e no mapa. */
export interface EventDraft { type: string; subtype: string; startDate: string; endDate: string; reason: string }

export function eventDraftError(draft: EventDraft, types: EventType[]) {
  const current = types.find((item) => item.id === draft.type);
  if (!current) return "Escolha o tipo.";
  if (!draft.startDate) return "Informe a data.";
  if (draft.type === "licenca" && !draft.subtype) return "Escolha o tipo de licença.";
  if (current.endRequired && !draft.endDate) return "Informe até quando.";
  if (draft.endDate && draft.endDate < draft.startDate) return "O fim não pode ser antes do início.";
  if (current.reasonRequired && !draft.reason.trim()) return "Informe o motivo.";
  return "";
}

/** O que vai para a API (o fim só nos tipos com período; o tipo de licença só na licença). */
export const eventBody = (draft: EventDraft, types: EventType[]) => {
  const current = types.find((item) => item.id === draft.type);
  return {
    type: draft.type, startDate: draft.startDate, endDate: current?.period ? draft.endDate || null : null,
    subtype: draft.type === "licenca" ? draft.subtype : null, reason: draft.reason.trim(),
  };
};

interface EventFieldsProps {
  draft: EventDraft; onChange: (draft: EventDraft) => void; types: EventType[]; licenseSubtypes: LicenseSubtype[];
  /** Na correção o tipo não muda. */
  lockType?: boolean;
}

/** Tipo, tipo de licença (com o fim sugerido pela lei), datas e motivo. */
export function EventFields({ draft, onChange, types, licenseSubtypes, lockType }: EventFieldsProps) {
  const current = types.find((item) => item.id === draft.type);
  const license = licenseSubtypes.find((item) => item.id === draft.subtype);
  // a licença com prazo na lei já sugere o último dia; a pessoa pode mudar
  const suggestEnd = (start: string, subtype: string, type = draft.type) => {
    const days = type === "licenca" ? licenseSubtypes.find((item) => item.id === subtype)?.days : null;
    return start && days ? isoAddDays(start, days - 1) : null;
  };
  const set = (patch: Partial<EventDraft>) => onChange({ ...draft, ...patch });

  return (
    <>
      {lockType ? (
        <p className="text-sm"><span className="text-muted-foreground">Tipo:</span> <span className="font-medium">{current?.name ?? draft.type}</span></p>
      ) : (
        <div>
          <Label>O que aconteceu <span>*</span></Label>
          <Select name="type" options={types.map(({ id, name }) => ({ id, name }))} state={draft.type} modal onChange={(_, value) => set({ type: String(value ?? ""), subtype: "" })} placeholder="Selecione" />
        </div>
      )}
      {draft.type === "licenca" && (
        <div>
          <Label>Tipo de licença <span>*</span></Label>
          <Select name="subtype" options={licenseSubtypes.map((item) => ({ id: item.id, name: item.days ? `${item.name} (${item.days} ${item.days === 1 ? "dia" : "dias"})` : item.name }))} state={draft.subtype} modal
            onChange={(_, value) => { const subtype = String(value ?? ""); set({ subtype, endDate: suggestEnd(draft.startDate, subtype) ?? draft.endDate }); }} placeholder="Selecione" />
          {license?.days && <p className="text-xs text-muted-foreground mt-1">Sugestão de {license.days} {license.days === 1 ? "dia" : "dias"} corridos ({license.basis}). Ajuste o fim se a convenção coletiva ou a empresa der mais.</p>}
        </div>
      )}
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <Label>{current?.period ? "De" : "Data"} <span>*</span></Label>
          <CalendarPicker mode="single" name="startDate" className="mt-1 w-full" value={draft.startDate} placeholder="Escolha" fromYear={2000} toYear={2040}
            onValueChange={(_, value) => { const startDate = String(value ?? ""); set({ startDate, endDate: suggestEnd(startDate, draft.subtype) ?? draft.endDate }); }} />
        </div>
        {current?.period && (
          <div>
            <Label>Até {current.endRequired && <span>*</span>}</Label>
            <CalendarPicker mode="single" name="endDate" className="mt-1 w-full" value={draft.endDate} placeholder={current.oneDayDefault ? "Só o dia" : current.endRequired ? "Escolha" : "Sem data de volta"} fromYear={2000} toYear={2040}
              onValueChange={(_, value) => set({ endDate: String(value ?? "") })} />
          </div>
        )}
      </div>
      <div>
        <Label htmlFor="reason">{draft.type === "atestado" ? "Observação" : "Motivo"} {current?.reasonRequired && <span>*</span>}</Label>
        <Textarea id="reason" className="mt-1" rows={3} maxLength={1000} value={draft.reason} onChange={(event) => set({ reason: event.target.value })} />
        {(draft.type === "atestado" || draft.type === "afastamento") && <p className="text-xs text-muted-foreground mt-1">Não escreva o CID nem detalhe de saúde: o atestado fica no anexo, que só quem tem a permissão do histórico abre.</p>}
        {current?.oneDayDefault && <p className="text-xs text-muted-foreground mt-1">Sem o "até", vale só o dia escolhido.</p>}
        {draft.type === "desligamento" && <p className="text-xs text-muted-foreground mt-1">A pessoa deixa de aparecer para novas equipes a partir desta data. O que ela já fez continua nos registros.</p>}
        {current?.private && draft.type !== "desligamento" && draft.type !== "advertencia" && <p className="text-xs text-muted-foreground mt-1">No mapa e na escala, quem não tem a permissão do histórico vê só "Indisponível".</p>}
      </div>
    </>
  );
}

/** Escolher um arquivo para anexar (PDF ou imagem). */
export function EventFilePicker({ file, onChange, current }: { file: File | null; onChange: (file: File | null) => void; current?: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div>
      <Label>Anexo</Label>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}><Icon name="paperclip" className="w-3.5 h-3.5 mr-1" /> {file || current ? "Trocar arquivo" : "Escolher arquivo"}</Button>
        <span className="min-w-0 truncate text-xs text-muted-foreground">{file ? `${file.name} (${sizeText(file.size)})` : current ?? "PDF ou foto, até 10 MB (opcional)"}</span>
        {file && <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => onChange(null)}>Tirar</Button>}
      </div>
      <input ref={input} type="file" accept={EVENT_FILE_ACCEPT} className="hidden" onChange={(event) => { onChange(event.target.files?.[0] ?? null); event.target.value = ""; }} />
    </div>
  );
}

interface EmployeeEventDialogProps {
  employee: Pick<Employee, "id" | "name">; types: EventType[]; licenseSubtypes?: LicenseSubtype[];
  /** Corrigir um registro que já existe (datas, tipo de licença, motivo, anexo). */
  event?: EmployeeEvent;
  /** Começar com um tipo e uma data (o clique num dia do mapa). */
  initial?: Partial<EventDraft>;
  onClose: () => void; onSaved?: (employee: Employee) => void;
}

/** Lançar (ou corrigir) férias, atestado, licença, folga, falta, afastamento, suspensão, advertência ou desligamento. */
export function EmployeeEventDialog({ employee, types, licenseSubtypes = [], event, initial, onClose, onSaved }: EmployeeEventDialogProps) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<EventDraft>(() => event
    ? { type: event.type, subtype: event.subtype ?? "", startDate: event.startDate, endDate: event.endDate ?? "", reason: event.reason ?? "" }
    : { type: "ferias", subtype: "", startDate: todayIso(), endDate: "", reason: "", ...initial });
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const current = types.find((item) => item.id === draft.type);

  const { mutate, isPending } = useMutation({
    mutationFn: async () => {
      const body = eventBody(draft, types);
      let result = event
        ? await employeesApi.patch<Employee>(`${employee.id}/events/${event.id}`, { startDate: body.startDate, endDate: body.endDate, subtype: body.subtype, reason: body.reason })
        : await employeesApi.post<Employee>(`${employee.id}/events`, body);
      if (file) {
        // o registro novo é o de maior id daquele tipo e data
        const target = event?.id ?? Math.max(0, ...result.events.filter((item) => item.type === draft.type && item.startDate === draft.startDate).map((item) => item.id));
        if (target) result = await uploadEventFile(employee.id, target, file);
      }
      return result;
    },
    onSuccess: (result) => {
      queryClient.setQueryData([EMPLOYEE_KEY, String(result.id)], result);
      refreshAbsences(queryClient);
      toast({ title: event ? "Registro corrigido" : `${current?.name ?? "Registro"} lançado`, variant: "success" });
      onSaved?.(result);
      onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });
  const submit = (formEvent: React.FormEvent) => {
    formEvent.preventDefault();
    const problem = eventDraftError(draft, types);
    if (problem) return setError(problem);
    setError(""); mutate();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{event ? "Corrigir registro" : "Lançar no histórico"}</DialogTitle>
          <DialogDescription>{employee.name}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <EventFields draft={draft} onChange={(next) => { setDraft(next); setError(""); }} types={types} licenseSubtypes={licenseSubtypes} lockType={!!event} />
          {(current?.period || event?.file) && <EventFilePicker file={file} onChange={setFile} current={event?.file?.name} />}
          {error && <p className="text-red-500 text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>{isPending ? "Salvando..." : event ? "Salvar" : "Lançar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
