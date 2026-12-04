import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import api from "@/services/api";
import useVerify from "@/hooks/use-verify";
import { FormPageHeader } from "@/components/general-components/FormPage";
import TagBadge from "@/components/general-components/TagBadge";
import { CompanyEntity, ENTITIES_KEY, formatCnpj } from "@/components/general-components/EntitySelect";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import EntityForm from "./-components/EntityForm";
import EntityFiscalTab, { FiscalReadyBadge } from "./-components/EntityFiscalTab";
import { useFiscalOverview } from "../financeiro/_notas/-shared/fiscal";

type Search = { aba?: "dados" | "fiscal" };

export const Route = createFileRoute("/_authenticated/empresa/cnpjs_/$entityId")({
  component: EditEntity,
  validateSearch: (search: Record<string, unknown>): Search => (search.aba === "fiscal" ? { aba: "fiscal" } : {}),
});

/** Ficha do CNPJ: dados cadastrais e, na aba Fiscal, o que o deixa pronto para emitir nota. */
function EditEntity() {
  const { can } = useVerify();
  const { entityId } = Route.useParams();
  const { aba } = Route.useSearch();
  const navigate = Route.useNavigate();
  const canFiscal = can("view_nfse");
  const { data } = useQuery({
    queryKey: [ENTITIES_KEY, "one", entityId],
    queryFn: async () => (await api.get<CompanyEntity>(`company-entities/${entityId}`)).data,
  });
  const { data: overview } = useFiscalOverview(canFiscal);
  const fiscal = overview?.find((o) => o.entityId === Number(entityId));
  if (!can("config_empresas_grupo")) return null;
  return (
    <>
      <FormPageHeader backTo="/empresa/cnpjs" backLabel="Empresas do grupo" title={data?.tradeName ?? "CNPJ"}
        description={data ? formatCnpj(data.cnpj) : undefined}
        badge={<span className="flex items-center gap-1.5">{data?.isDefault && <TagBadge icon="star">padrão</TagBadge>}{fiscal && <FiscalReadyBadge {...fiscal} />}</span>} />
      {!data ? <Skeleton className="h-96 w-full" /> : (
        <Tabs value={canFiscal ? aba ?? "dados" : "dados"} onValueChange={(v) => navigate({ search: v === "fiscal" ? { aba: "fiscal" } : {}, replace: true })} className="mt-2">
          {canFiscal && (
            <TabsList>
              <TabsTrigger value="dados">Dados</TabsTrigger>
              <TabsTrigger value="fiscal">Fiscal</TabsTrigger>
            </TabsList>
          )}
          <TabsContent value="dados" className="mt-4"><EntityForm entity={data} /></TabsContent>
          {canFiscal && <TabsContent value="fiscal" className="mt-4"><EntityFiscalTab entityId={data.id} /></TabsContent>}
        </Tabs>
      )}
    </>
  );
}
