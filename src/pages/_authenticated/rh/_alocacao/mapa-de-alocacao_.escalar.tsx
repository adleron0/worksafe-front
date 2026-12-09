import { createFileRoute } from "@tanstack/react-router";
import useVerify from "@/hooks/use-verify";
import { FormPageHeader } from "@/components/general-components/FormPage";
import { useBackToList } from "@/hooks/use-back-to-list";
import { SCHEDULE_PERMISSION, ScheduleForm } from "../-shared/schedule";

interface Search { os?: number; de?: string; funcionario?: number }

export const Route = createFileRoute("/_authenticated/rh/_alocacao/mapa-de-alocacao_/escalar")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    os: Number(search.os) > 0 ? Number(search.os) : undefined,
    de: typeof search.de === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.de) ? search.de : undefined,
    funcionario: Number(search.funcionario) > 0 ? Number(search.funcionario) : undefined,
  }),
  component: SchedulePage,
});

/** Escalar pessoas numa obra: o único lugar onde a equipe é lançada. */
function SchedulePage() {
  const { can } = useVerify();
  const search = Route.useSearch();
  const back = useBackToList("/rh/mapa-de-alocacao");
  if (!can(SCHEDULE_PERMISSION)) return <p className="p-4 text-sm text-muted-foreground">Você não tem permissão para escalar pessoas nas obras.</p>;
  return (
    <>
      <FormPageHeader backTo="/rh/mapa-de-alocacao" backLabel="Escala" title="Escalar"
        description="Quem vai para qual obra, em que dias e em que parte do dia. O RDO de cada dia confirma quem foi." />
      <ScheduleForm initialOrderId={search.os} initialFrom={search.de} initialEmployeeId={search.funcionario} close={back} />
    </>
  );
}
