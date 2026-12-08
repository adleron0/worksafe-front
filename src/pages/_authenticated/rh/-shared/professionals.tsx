import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input as ShadInput } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NumField, errorMessage } from "../../comercial/-shared/commercial";

/**
 * Profissionais (funções) vistos pelo RH: o mesmo cadastro da base de cálculo do
 * Comercial, sem o custo hora (que é dado do Comercial). Criar aqui aparece lá.
 */
export interface HrProfessional { id: number; name: string; salary: number; notes: string | null; employees: number }

export const PROFESSIONALS_KEY = "hrProfessionals";

/** Quem pode ver e mexer: as permissões de Profissionais (RH) ou as do Comercial. */
export function useProfessionalAccess() {
  const { can } = useVerify();
  const any = (op: string) => can(`${op}_profissionais`) || can(`${op}_comercial`);
  return { canList: any("list"), canCreate: any("create"), canUpdate: any("update"), canInactivate: any("inactive") };
}

export const professionalsApi = {
  list: async () => (await api.get<HrProfessional[]>("employees/professionals")).data,
  save: async (id: number | null, body: { name: string; salary: number; notes: string | null }) =>
    (id ? await api.put<{ id: number }>(`commercial-professionals/${id}`, body) : await api.post<{ id: number }>("commercial-professionals", body)).data,
  inactivate: async (id: number) => (await api.patch(`commercial-professionals/inactive/${id}`, {})).data,
};

/** Formulário curto (nome, salário bruto e observação) de um profissional. */
export function ProfessionalDialog({ row, onClose, onSaved }: { row?: HrProfessional; onClose: () => void; onSaved: (saved: { id: number; name: string }) => void }) {
  const [name, setName] = useState(row?.name ?? "");
  const [salary, setSalary] = useState<number>(row?.salary ?? 0);
  const [notes, setNotes] = useState(row?.notes ?? "");
  const [error, setError] = useState("");
  const { mutate, isPending } = useMutation({
    mutationFn: () => professionalsApi.save(row?.id ?? null, { name: name.trim(), salary, notes: notes.trim() || null }),
    onSuccess: (saved) => {
      toast({ title: row ? "Profissional atualizado!" : "Profissional cadastrado!", variant: "success" });
      onSaved({ id: Number(saved?.id ?? row?.id), name: name.trim() });
      onClose();
    },
    onError: (err) => setError(errorMessage(err)),
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{row ? `Editar ${row.name}` : "Novo profissional"}</DialogTitle>
          <DialogDescription>A função que o funcionário exerce. É o mesmo cadastro da base de cálculo do Comercial.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={(event) => {
          event.preventDefault();
          if (name.trim().length < 2) return setError("Informe o nome do profissional");
          if (!(salary > 0)) return setError("Informe o salário bruto");
          setError(""); mutate();
        }}>
          <div>
            <Label htmlFor="hrProfessionalName">Nome <span>*</span></Label>
            <ShadInput id="hrProfessionalName" value={name} maxLength={120} autoFocus className="mt-1" placeholder="Ex.: Alpinista N2" onChange={(event) => setName(event.target.value)} />
          </div>
          <div>
            <Label htmlFor="hrProfessionalSalary">Salário bruto <span>*</span></Label>
            <NumField id="hrProfessionalSalary" kind="money" value={salary} onChange={setSalary} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="hrProfessionalNotes">Observação</Label>
            <ShadInput id="hrProfessionalNotes" value={notes} maxLength={255} className="mt-1" onChange={(event) => setNotes(event.target.value)} />
          </div>
          {error && <p className="text-red-500 text-sm">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>{row ? "Salvar" : "Cadastrar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
