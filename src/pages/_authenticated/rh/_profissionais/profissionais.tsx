import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import Icon from "@/components/general-components/Icon";
import PageHeader from "@/components/general-components/PageHeader";
import ListCard from "@/components/general-components/ListCard";
import ListToolbar from "@/components/general-components/ListToolbar";
import DataTable, { DataColumn, EmptyState } from "@/components/general-components/DataTable";
import { errorMessage, money } from "../../comercial/-shared/commercial";
import DocumentTypeRowActions from "../_documentos/-components/DocumentTypeRowActions";
import { EMPLOYEE_OPTIONS_KEY } from "../-shared/employees";
import { HrProfessional, PROFESSIONALS_KEY, ProfessionalDialog, professionalsApi, useProfessionalAccess } from "../-shared/professionals";

export const Route = createFileRoute("/_authenticated/rh/_profissionais/profissionais")({
  component: ProfessionalsPage,
});

const columns: DataColumn<HrProfessional>[] = [
  { id: "name", header: "Profissional", className: "w-[40%] max-w-0", cell: (row) => <p className="font-medium truncate">{row.name}</p> },
  { id: "salary", header: "Salário bruto", className: "text-right whitespace-nowrap", cell: (row) => <span className="tabular-nums">{money(row.salary)}</span> },
  {
    id: "employees", header: "Funcionários", className: "whitespace-nowrap",
    cell: (row) => <span className="text-muted-foreground">{row.employees ? `${row.employees} ${row.employees === 1 ? "exerce" : "exercem"}` : "Ninguém ainda"}</span>,
  },
  { id: "notes", header: "Observação", className: "w-[35%] max-w-0", cell: (row) => <span className="text-muted-foreground truncate block">{row.notes || "—"}</span> },
];

/**
 * Profissionais (funções) no RH: quem cuida de pessoas cadastra as funções e o
 * salário sem precisar entrar na base de cálculo. O custo hora fica no Comercial.
 */
function ProfessionalsPage() {
  const { canList, canCreate, canUpdate, canInactivate } = useProfessionalAccess();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<{ row?: HrProfessional } | null>(null);
  const { data, isLoading, error } = useQuery({ queryKey: [PROFESSIONALS_KEY], queryFn: professionalsApi.list, enabled: canList });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: [PROFESSIONALS_KEY] });
    queryClient.invalidateQueries({ queryKey: [EMPLOYEE_OPTIONS_KEY] });
  };
  const { mutate: inactivate } = useMutation({
    mutationFn: (id: number) => professionalsApi.inactivate(id),
    onSuccess: () => { refresh(); toast({ title: "Profissional inativado", variant: "success" }); },
    onError: (err) => toast({ title: "Não foi possível inativar", description: errorMessage(err), variant: "destructive" }),
  });

  if (!canList) return null;

  return (
    <>
      <PageHeader title="Profissionais" description="As funções que os funcionários exercem e o salário bruto de cada uma. É o mesmo cadastro da base de cálculo do Comercial." />

      <ListCard>
        {canCreate && <ListToolbar><Button onClick={() => setForm({})}><Icon name="plus" className="w-4 h-4" /> <span className="hidden sm:inline">Novo profissional</span></Button></ListToolbar>}
        <DataTable rows={data} columns={columns} getRowId={(row) => row.id} ariaLabel="Profissionais" minWidth={640}
          loading={isLoading} error={error ? errorMessage(error) : null}
          onRowClick={canUpdate ? (row) => setForm({ row }) : undefined}
          actions={canUpdate || canInactivate ? (row) => (
            <DocumentTypeRowActions name={row.name} onEdit={() => setForm({ row })} onInactivate={() => inactivate(row.id)}
              inactivateDescription={row.employees
                ? `${row.employees} ${row.employees === 1 ? "funcionário exerce" : "funcionários exercem"} esta função e continuam com ela. Ela deixa de aparecer para novos cadastros e propostas.`
                : "Deixa de aparecer para novos cadastros e propostas. Propostas já feitas não mudam."} />
          ) : undefined}
          empty={<EmptyState title="Nenhum profissional cadastrado." />} />
      </ListCard>

      {form && <ProfessionalDialog row={form.row} onClose={() => setForm(null)} onSaved={refresh} />}
    </>
  );
}
