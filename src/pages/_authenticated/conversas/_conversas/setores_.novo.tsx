import { createFileRoute } from "@tanstack/react-router";
import useVerify from "@/hooks/use-verify";
import { FormPageHeader, FormPageSkeleton } from "@/components/general-components/FormPage";
import { useBackToList } from "@/hooks/use-back-to-list";
import { PAGES, useChatMeta } from "../-shared/chat";
import SectorForm from "./-components/SectorForm";

export const Route = createFileRoute("/_authenticated/conversas/_conversas/setores_/novo")({
  component: NewSector,
});

/** Novo setor: nome, cor e equipe. */
function NewSector() {
  const { can } = useVerify();
  const back = useBackToList(PAGES.sectors);
  const meta = useChatMeta();
  if (!can("canais_conversas")) return null;
  return (
    <>
      <FormPageHeader backTo={PAGES.sectors} backLabel="Setores" title="Novo setor"
        description="Dê um nome e escolha quem atende. Depois aponte os números para ele, ou transfira conversas para cá." />
      {meta.data ? <SectorForm meta={meta.data} close={back} /> : <FormPageSkeleton />}
    </>
  );
}
