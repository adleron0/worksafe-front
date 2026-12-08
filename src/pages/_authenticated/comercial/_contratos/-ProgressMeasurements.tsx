import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import CalendarPicker from "@/components/general-components/Calendar";
import Icon from "@/components/general-components/Icon";
import TagBadge from "@/components/general-components/TagBadge";
import { commercialApi, dateBr, errorMessage, money } from "../-shared/commercial";
import { Contract, pctBr } from "../-shared/contracts";
import { PROGRESS_KEY, ProgressList, ProgressMeasurement, ProgressStatusBadge, progressPath } from "../-shared/progress-measurement";

/**
 * Boletins de medição de uma venda de serviço por parcelas: a lista, a medição
 * combinada com o cliente e "Nova medição". É ajuda: o faturamento das
 * parcelas, logo acima, não depende de nada daqui.
 */
export function ProgressMeasurementsSection({ contract, canUpdate }: { contract: Contract; canUpdate: boolean }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const key = [PROGRESS_KEY, contract.id];
  const { data, isLoading } = useQuery({ queryKey: key, queryFn: () => commercialApi.get<ProgressList>(progressPath(contract.id)) });
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => { setNext(data?.nextMeasurementAt ?? null); }, [data?.nextMeasurementAt]);

  const { mutate: create, isPending: creating } = useMutation({
    mutationFn: () => commercialApi.post<ProgressMeasurement>(progressPath(contract.id), {}),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: key });
      navigate({ to: "/comercial/contratos/$contractId/medicoes/$measurementId", params: { contractId: String(contract.id), measurementId: String(created.id) } });
    },
    onError: (err) => toast({ title: "Não foi possível criar o boletim", description: errorMessage(err), variant: "destructive" }),
  });
  const { mutate: saveNext, isPending: savingNext } = useMutation({
    mutationFn: (date: string | null) => commercialApi.put<{ nextMeasurementAt: string | null }>(`${progressPath(contract.id)}/next`, { date: date ?? "" }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: key });
      toast({ title: result.nextMeasurementAt ? `Medição combinada para ${dateBr(result.nextMeasurementAt)}` : "Medição combinada removida", description: result.nextMeasurementAt ? "O aviso e o rascunho aparecem 2 dias antes." : undefined, variant: "success" });
    },
    onError: (err) => toast({ title: "Não foi possível salvar a data", description: errorMessage(err), variant: "destructive" }),
  });

  const rows = data?.measurements ?? [];
  const nextDirty = (next ?? null) !== (data?.nextMeasurementAt ?? null);
  return (
    <section className="rounded-card border bg-card p-4 grid gap-3" aria-label="Boletins de medição">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">Boletins de medição</h2>
          <p className="text-xs text-muted-foreground">Para medir com o cliente quando for combinado. O sistema avisa quando a obra chega ao % de uma parcela ou a data se aproxima, e deixa um rascunho pronto para você revisar. Nada aqui trava o faturamento das parcelas.</p>
        </div>
        {canUpdate && contract.status !== "cancelado" && (
          <Button type="button" variant="outline" size="sm" className="shrink-0" disabled={creating} onClick={() => create()}>
            <Icon name="plus" className="w-4 h-4 mr-1" /> {creating ? "Montando..." : "Nova medição"}
          </Button>
        )}
      </div>

      {canUpdate && contract.status === "vigente" && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-full sm:w-60">
            <Label className="text-xs">Próxima medição combinada</Label>
            <CalendarPicker mode="single" name="nextMeasurementAt" className="mt-1 w-full" value={next} placeholder="Nenhuma" fromYear={2024} toYear={2040}
              onValueChange={(_, value) => setNext(value)} />
          </div>
          {nextDirty && <Button type="button" size="sm" disabled={savingNext} onClick={() => saveNext(next)}>{savingNext ? "Salvando..." : "Salvar data"}</Button>}
          {!nextDirty && data?.nextMeasurementAt && <Button type="button" size="sm" variant="ghost" disabled={savingNext} onClick={() => { setNext(null); saveNext(null); }}>Remover</Button>}
        </div>
      )}

      {data && !data.hasOrder && <p className="text-xs text-muted-foreground">Sem OS ligada: o boletim sai sem as etapas e sem o relatório dos RDOs.</p>}
      {isLoading && <Skeleton className="h-12 w-full" />}
      {!isLoading && rows.length === 0 && <p className="text-sm text-muted-foreground">Nenhum boletim ainda.</p>}
      {rows.length > 0 && (
        <div className="grid divide-y rounded-md border">
          {rows.map((m) => (
            <Link key={m.id} to="/comercial/contratos/$contractId/medicoes/$measurementId" params={{ contractId: String(contract.id), measurementId: String(m.id) }}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm hover:bg-muted/50">
              <b className="tabular-nums">{m.label}</b>
              <span className="text-muted-foreground">{dateBr(m.periodStart)} a {dateBr(m.periodEnd)}</span>
              {m.workPercent !== null && <span className="tabular-nums">obra em {pctBr(m.workPercent)}</span>}
              <span className="tabular-nums font-medium">{money(m.value)}</span>
              <span className="ml-auto flex items-center gap-2">
                {m.auto && <TagBadge>Montado pelo sistema</TagBadge>}
                <ProgressStatusBadge status={m.status} />
                <Icon name="chevron-right" className="w-4 h-4 text-muted-foreground" />
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
