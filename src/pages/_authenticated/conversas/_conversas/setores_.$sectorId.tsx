import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import useVerify from "@/hooks/use-verify";
import { FormPageHeader, FormPageSkeleton } from "@/components/general-components/FormPage";
import { useBackToList } from "@/hooks/use-back-to-list";
import { errorMessage } from "../../comercial/-shared/commercial";
import { CHAT_KEY, PAGES, Sector, chatApi, useChatMeta } from "../-shared/chat";
import SectorForm from "./-components/SectorForm";

export const Route = createFileRoute("/_authenticated/conversas/_conversas/setores_/$sectorId")({
  component: EditSector,
});

/** Configurar um setor: nome, cor, equipe e privacidade. */
function EditSector() {
  const { can } = useVerify();
  const { sectorId } = Route.useParams();
  const back = useBackToList(PAGES.sectors);
  const meta = useChatMeta();
  const sector = useQuery({ queryKey: [CHAT_KEY, "sector", sectorId], queryFn: () => chatApi.get<Sector>(`sectors/${sectorId}`) });
  if (!can("canais_conversas")) return null;
  const waiting = sector.data ? `${sector.data.waiting} na fila · ${sector.data.open} abertas` : undefined;
  return (
    <>
      <FormPageHeader backTo={PAGES.sectors} backLabel="Setores" title={sector.data?.name ?? "Setor"} description={waiting} />
      {sector.error && <p className="text-sm text-destructive">{errorMessage(sector.error)}</p>}
      {meta.data && sector.data ? <SectorForm key={sector.data.id} sector={sector.data} meta={meta.data} close={back} /> : !sector.error && <FormPageSkeleton />}
    </>
  );
}
