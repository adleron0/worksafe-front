import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import useVerify from "@/hooks/use-verify";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input as ShadInput } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Icon from "@/components/general-components/Icon";
import PageHeader from "@/components/general-components/PageHeader";
import Select from "@/components/general-components/Select";
import { Tip, commercialApi, errorMessage } from "../-shared/commercial";
import { STAGES_MANAGE, Stage, useStageRefresh, useStages } from "../-shared/stages";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/comercial/_etapas/etapas")({
  component: StagesPage,
});

/** Cores das etapas (o cabeçalho da coluna no quadro). */
const COLORS = ["#94a3b8", "#3b82f6", "#06b6d4", "#14b8a6", "#22c55e", "#84cc16", "#f59e0b", "#f97316", "#ef4444", "#ec4899", "#8b5cf6", "#64748b"];

interface Row { id: number | null; name: string; color: string; requiresApproval: boolean; approverIds: string[] }
const rowOf = (stage: Stage): Row => ({ id: stage.id, name: stage.name, color: stage.color, requiresApproval: stage.requiresApproval, approverIds: stage.approvers.map((a) => String(a.id)) });
const same = (a: Row, b: Row) => a.name.trim() === b.name.trim() && a.color === b.color && a.requiresApproval === b.requiresApproval && [...a.approverIds].sort().join() === [...b.approverIds].sort().join();

/**
 * Etapas do funil de propostas (CRM). Cada empresa monta o seu: nome, cor,
 * ordem e se a etapa pede aprovação (e de quem). Pede a permissão de criar e
 * editar etapas. Fica na configuração do Comercial (menu lateral).
 */
function StagesPage() {
  const { can } = useVerify();
  const { data, isLoading, error } = useStages();
  const refresh = useStageRefresh();
  const allowed = can(STAGES_MANAGE);
  const { data: approvers } = useQuery({ queryKey: ["commercial-stage-approvers"], queryFn: () => commercialApi.get<Array<{ id: number; name: string }>>("stages/approvers"), enabled: allowed });
  const [rows, setRows] = useState<Row[]>([]);
  const [draft, setDraft] = useState("");
  const [removing, setRemoving] = useState<Stage | null>(null);
  const [moveTo, setMoveTo] = useState("");
  useEffect(() => { if (data) setRows(data.rows.map(rowOf)); }, [data]);

  const done = (title: string) => { refresh(); toast({ title, variant: "success" }); };
  const fail = (title: string) => (err: unknown) => toast({ title, description: errorMessage(err), variant: "destructive" });
  const create = useMutation({
    mutationFn: () => commercialApi.post("stages", { name: draft.trim() }),
    onSuccess: () => { setDraft(""); done("Etapa criada"); },
    onError: fail("Não foi possível criar a etapa"),
  });
  const save = useMutation({
    mutationFn: (row: Row) => commercialApi.put(`stages/${row.id}`, { name: row.name.trim(), color: row.color, requiresApproval: row.requiresApproval, approverIds: row.approverIds.map(Number) }),
    onSuccess: () => done("Etapa salva"),
    onError: fail("Não foi possível salvar a etapa"),
  });
  const reorder = useMutation({
    mutationFn: (ids: number[]) => commercialApi.put("stages/order", { ids }),
    onSuccess: () => refresh(),
    onError: fail("Não foi possível mudar a ordem"),
  });
  const remove = useMutation({
    mutationFn: ({ id, target }: { id: number; target: string }) => commercialApi.delete<{ moved: number }>(`stages/${id}${target ? `?moveTo=${target}` : ""}`),
    onSuccess: (result) => { setRemoving(null); setMoveTo(""); done(result.moved ? `Etapa excluída: ${result.moved} proposta(s) mudaram de etapa` : "Etapa excluída"); },
    onError: fail("Não foi possível excluir a etapa"),
  });

  if (!allowed) {
    return (
      <div className="p-6 text-sm text-muted-foreground">
        Criar e editar as etapas do funil pede a permissão “Criar e editar as etapas do funil” no seu perfil. <Link to="/comercial/propostas" className="underline">Ver as propostas</Link>
      </div>
    );
  }
  const stages = data?.rows ?? [];
  const patch = (index: number, change: Partial<Row>) => setRows((current) => current.map((row, i) => (i === index ? { ...row, ...change } : row)));
  const swap = (index: number, delta: number) => {
    const ids = stages.map((stage) => stage.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    reorder.mutate(ids);
  };

  return (
    <>
      <PageHeader title="Etapas do funil" className="mb-4"
        description="As colunas do quadro de propostas. A proposta anda entre elas à vontade; a situação (enviada, aceita...) continua automática."
        actions={<Button asChild variant="outline" size="sm"><Link to="/comercial/propostas"><Icon name="kanban" className="w-4 h-4 mr-1" /> Ver o quadro</Link></Button>} />

      {error && <p className="text-sm text-destructive">Erro: {errorMessage(error)}</p>}
      {isLoading && <p className="text-sm text-muted-foreground">Carregando...</p>}

      <div className="grid gap-3 max-w-4xl">
        {rows.map((row, index) => {
          const stage = stages[index];
          if (!stage) return null;
          const dirty = !same(row, rowOf(stage));
          return (
            <section key={stage.id} className={cn("rounded-card border bg-card p-3 sm:p-4 grid gap-3 min-w-0", dirty && "border-primary/60")}
              style={{ borderLeftWidth: 4, borderLeftColor: row.color }}>
              {/* ordem, nome e excluir: sempre numa linha, também no celular */}
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <div className="flex items-center shrink-0">
                  <Tip text="Subir"><Button type="button" variant="ghost" size="icon" className="h-9 w-9 sm:h-8 sm:w-8" aria-label={`Subir ${stage.name}`} disabled={index === 0 || reorder.isPending} onClick={() => swap(index, -1)}><Icon name="arrow-up" className="w-4 h-4" /></Button></Tip>
                  <Tip text="Descer"><Button type="button" variant="ghost" size="icon" className="h-9 w-9 sm:h-8 sm:w-8" aria-label={`Descer ${stage.name}`} disabled={index === stages.length - 1 || reorder.isPending} onClick={() => swap(index, 1)}><Icon name="arrow-down" className="w-4 h-4" /></Button></Tip>
                  <span className="hidden sm:inline text-xs tabular-nums text-muted-foreground w-5 text-center">{index + 1}</span>
                </div>
                <ShadInput value={row.name} maxLength={60} aria-label="Nome da etapa" className="flex-1 min-w-0 sm:max-w-sm" onChange={(event) => patch(index, { name: event.target.value })} />
                <span className="hidden sm:inline text-xs text-muted-foreground ml-auto whitespace-nowrap">{stage.count} {stage.count === 1 ? "proposta" : "propostas"}</span>
                <Tip text="Excluir a etapa"><Button type="button" variant="ghost" size="icon" className="h-9 w-9 sm:h-8 sm:w-8 shrink-0" aria-label={`Excluir ${stage.name}`} onClick={() => { setRemoving(stage); setMoveTo(""); }}><Icon name="trash-2" className="w-4 h-4" /></Button></Tip>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:gap-1.5" role="radiogroup" aria-label="Cor da etapa">
                {COLORS.map((color) => (
                  <button key={color} type="button" role="radio" aria-checked={row.color === color} aria-label={`Cor ${color}`} onClick={() => patch(index, { color })}
                    className={cn("h-7 w-7 sm:h-6 sm:w-6 rounded-full border-2 transition", row.color === color ? "border-foreground scale-110" : "border-transparent")} style={{ background: color }} />
                ))}
                <span className="sm:hidden ml-auto text-xs text-muted-foreground whitespace-nowrap">{stage.count} {stage.count === 1 ? "proposta" : "propostas"}</span>
              </div>

              <div className="grid lg:grid-cols-[auto_minmax(0,1fr)] items-start gap-2 lg:gap-4">
                <label className="flex items-center gap-2 text-sm cursor-pointer lg:pt-2">
                  <Switch checked={row.requiresApproval} aria-label="Pede aprovação" onCheckedChange={(checked) => patch(index, { requiresApproval: checked, approverIds: checked ? row.approverIds : [] })} />
                  Pede aprovação
                </label>
                {row.requiresApproval && (
                  <div className="min-w-0">
                    <Select name={`approvers-${stage.id}`} multiple state={row.approverIds} modal={false} placeholder="Qualquer um com a permissão de aprovar etapas"
                      options={(approvers ?? []).map((user) => ({ id: user.id, name: user.name }))}
                      onChange={(_, value) => patch(index, { approverIds: (Array.isArray(value) ? value : value ? [value] : []).map(String) })} />
                    <p className="mt-1 text-xs text-muted-foreground">
                      A proposta fica esperando até um aprovador liberar. Quem vende ou criou a proposta nunca aprova a própria.
                      {!approvers?.length && " Ninguém tem a permissão de aprovar etapas ainda: dê a permissão no perfil (Equipe → Perfis)."}
                    </p>
                  </div>
                )}
              </div>

              {dirty && (
                <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 border-t pt-3">
                  <Button type="button" variant="outline" size="sm" onClick={() => patch(index, rowOf(stage))}>Desfazer</Button>
                  <Button type="button" size="sm" disabled={save.isPending || row.name.trim().length < 2} onClick={() => save.mutate(row)}>Salvar</Button>
                </div>
              )}
            </section>
          );
        })}

        <form className="rounded-card border border-dashed p-3 sm:p-4 flex flex-col sm:flex-row gap-2" onSubmit={(event) => { event.preventDefault(); if (draft.trim().length >= 2) create.mutate(); }}>
          <ShadInput value={draft} maxLength={60} placeholder="Nome da nova etapa (ex.: Visita técnica)" aria-label="Nome da nova etapa" className="min-w-0" onChange={(event) => setDraft(event.target.value)} />
          <Button type="submit" className="shrink-0" disabled={create.isPending || draft.trim().length < 2}><Icon name="plus" className="w-4 h-4 mr-1" /> Adicionar etapa</Button>
        </form>
        {!!data?.withoutStage && <p className="text-xs text-muted-foreground">{data.withoutStage} proposta(s) estão sem etapa: elas aparecem na coluna “Sem etapa” do quadro.</p>}
      </div>

      <Dialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <DialogContent className="max-w-md w-[calc(100vw-2rem)]">
          <DialogHeader>
            <DialogTitle>Excluir a etapa “{removing?.name}”?</DialogTitle>
            <DialogDescription>
              {removing?.count ? `As ${removing.count} proposta(s) que estão nela vão para a etapa escolhida abaixo.` : "Nenhuma proposta está nesta etapa."} As propostas não são apagadas.
            </DialogDescription>
          </DialogHeader>
          {!!removing?.count && (
            <Select name="moveTo" state={moveTo} modal={false} placeholder="Deixar sem etapa"
              options={stages.filter((stage) => stage.id !== removing.id).map((stage) => ({ id: stage.id, name: stage.name }))}
              onChange={(_, value) => setMoveTo(String(value ?? ""))} />
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setRemoving(null)}>Voltar</Button>
            <Button type="button" variant="destructive" disabled={remove.isPending} onClick={() => removing && remove.mutate({ id: removing.id, target: moveTo })}>Excluir a etapa</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
