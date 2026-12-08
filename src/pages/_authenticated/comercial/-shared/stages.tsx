import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import useVerify from "@/hooks/use-verify";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import Icon from "@/components/general-components/Icon";
import Select from "@/components/general-components/Select";
import { cn } from "@/lib/utils";
import { commercialApi, errorMessage } from "./commercial";
import { PROPOSALS_KEY, PROPOSAL_KEY } from "./proposals";

/** chave da "Minha esteira" (a mesma do painel da Home) */
const PIPELINE_KEY = "myPipeline";

/**
 * CRM: etapas do funil de propostas. A equipe cria as etapas e move a proposta
 * entre elas à vontade; a situação (enviada, visualizada, aceita...) continua
 * automática e separada. Etapa com aprovação: a proposta fica esperando até
 * alguém autorizado aprovar (nunca o dono da proposta).
 */
export const STAGES_KEY = "commercial-stages";
export const STAGES_MANAGE = "manage_etapas_comercial";
export const STAGES_APPROVE = "approve_etapas_comercial";

export interface Stage { id: number; name: string; color: string; order: number; requiresApproval: boolean; approvers: Array<{ id: number; name: string }>; count: number }
export interface StageList { canManage: boolean; canApprove: boolean; rows: Stage[]; withoutStage: number }
/** A etapa como vem na ficha da proposta. */
export interface ProposalStage {
  id: number; name: string; color: string; requiresApproval: boolean; approval: "pendente" | "aprovada" | null; approvers: string[];
  movedAt: string | null; movedBy: string | null; approvedAt: string | null; approvedBy: string | null;
  /** quem está vendo pode decidir (não é o dono e, se a etapa tem lista, está nela) */
  youMayDecide?: boolean;
}

export const useStages = () => useQuery({ queryKey: [STAGES_KEY], queryFn: () => commercialApi.get<StageList>("stages"), staleTime: 60_000 });

/** Atualiza tudo o que mostra etapa: quadro, lista, ficha e a esteira. */
export function useStageRefresh() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: [STAGES_KEY] });
    queryClient.invalidateQueries({ queryKey: [PROPOSALS_KEY] });
    queryClient.invalidateQueries({ queryKey: [PROPOSAL_KEY] });
    queryClient.invalidateQueries({ queryKey: [PIPELINE_KEY] });
  };
}

/** Mover de etapa, aprovar e negar: as mesmas chamadas no quadro, no painel e na proposta. */
export function useStageActions() {
  const refresh = useStageRefresh();
  const move = useMutation({
    mutationFn: ({ id, stageId }: { id: number; stageId: number | null }) => commercialApi.patch<{ stageApproval: string | null; stage: { name: string } | null }>(`proposals/${id}/stage`, { stageId }),
    onSuccess: (result) => {
      refresh();
      toast({
        title: result.stage ? `Proposta em "${result.stage.name}"` : "Proposta sem etapa",
        description: result.stageApproval === "pendente" ? "Esta etapa pede aprovação: a proposta fica esperando um aprovador." : undefined,
        variant: "success",
      });
    },
    onError: (err) => { refresh(); toast({ title: "Não foi possível mudar a etapa", description: errorMessage(err), variant: "destructive" }); },
  });
  const decide = useMutation({
    mutationFn: ({ id, approve, note }: { id: number; approve: boolean; note?: string }) => commercialApi.patch(`proposals/${id}/stage/${approve ? "approve" : "reject"}`, { note }),
    onSuccess: (_, { approve }) => { refresh(); toast({ title: approve ? "Etapa aprovada" : "Aprovação negada: a proposta voltou para a etapa de antes", variant: "success" }); },
    onError: (err) => { refresh(); toast({ title: "Não foi possível registrar a decisão", description: errorMessage(err), variant: "destructive" }); },
  });
  return { move, decide };
}

/** Pede o motivo da negativa (vai para o histórico da proposta). */
export function RejectStageDialog({ open, onClose, onConfirm, pending }: { open: boolean; onClose: () => void; onConfirm: (note: string) => void; pending: boolean }) {
  const [note, setNote] = useState("");
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) { setNote(""); onClose(); } }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Negar a aprovação?</DialogTitle>
          <DialogDescription>A proposta volta para a etapa em que estava. O motivo fica no histórico para o vendedor ver.</DialogDescription>
        </DialogHeader>
        <Textarea value={note} rows={3} autoFocus aria-label="Motivo" placeholder="Ex.: desconto acima do permitido, falta o escopo da segunda frente..." onChange={(event) => setNote(event.target.value)} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => { setNote(""); onClose(); }}>Voltar</Button>
          <Button type="button" variant="destructive" disabled={pending || note.trim().length < 3} onClick={() => { onConfirm(note.trim()); setNote(""); }}>Negar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Bloco da etapa na proposta (painel e página): em que etapa ela está, a
 * aprovação e, para quem pode, mover, aprovar e negar.
 */
export function ProposalStageBox({ proposal, className }: {
  proposal: { id: number; status: string; inactiveAt: string | null; stage?: ProposalStage | null; createdBy?: string | null };
  className?: string;
}) {
  const { can } = useVerify();
  const { data } = useStages();
  const { move, decide } = useStageActions();
  const [rejecting, setRejecting] = useState(false);
  const stages = data?.rows ?? [];
  if (!stages.length && !proposal.stage) {
    if (!data?.canManage) return null;
    return (
      <p className={cn("text-xs text-muted-foreground", className)}>
        Funil sem etapas. <Link to="/comercial/propostas/etapas" className="underline">Criar as etapas do funil</Link>
      </p>
    );
  }
  const stage = proposal.stage;
  const pending = stage?.approval === "pendente";
  const movable = can("update_comercial") && proposal.status !== "substituida" && !proposal.inactiveAt;
  const current = stages.find((row) => row.id === stage?.id);
  return (
    <div className={cn("rounded-lg border px-3 py-2 text-sm", pending ? "border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40" : "bg-muted/30", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Etapa do funil</span>
        {movable ? (
          <div className="min-w-44 flex-1 sm:flex-none">
            <Select name="stageId" state={stage ? String(stage.id) : ""} modal={false} placeholder="Sem etapa" disabled={move.isPending}
              // esperando aprovação, só dá para voltar
              options={stages.filter((row) => !(pending && current && row.order > current.order))
                .map((row) => ({ id: row.id, name: `${row.name}${row.requiresApproval ? " · pede aprovação" : ""}` }))}
              onChange={(_, value) => { const next = Number(value) || null; if (next !== (stage?.id ?? null)) move.mutate({ id: proposal.id, stageId: next }); }} />
          </div>
        ) : (
          <span className="inline-flex items-center gap-1.5 font-medium"><span className="h-2.5 w-2.5 rounded-full" style={{ background: stage?.color ?? "#94a3b8" }} />{stage?.name ?? "Sem etapa"}</span>
        )}
        {pending && <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-300"><Icon name="hourglass" className="w-3.5 h-3.5" /> Aguardando aprovação</span>}
        {stage?.approval === "aprovada" && (
          <span className="inline-flex items-center gap-1 text-xs text-green-700 dark:text-green-400"><Icon name="badge-check" className="w-3.5 h-3.5" /> Aprovada{stage.approvedBy ? ` por ${stage.approvedBy}` : ""}</span>
        )}
      </div>
      {pending && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground flex-1 min-w-40">
            {stage!.approvers.length ? `Quem aprova: ${stage!.approvers.join(", ")}.` : "Quem tem a permissão de aprovar etapas aprova."} A proposta só segue adiante depois de aprovada.
            {can(STAGES_APPROVE) && stage!.youMayDecide === false && " Você não decide esta: quem vendeu ou criou a proposta não aprova a própria, e a etapa pode ter uma lista de aprovadores."}
          </span>
          {can(STAGES_APPROVE) && stage!.youMayDecide !== false && (<>
            <Button type="button" size="sm" variant="outline" disabled={decide.isPending} onClick={() => setRejecting(true)}>Negar</Button>
            <Button type="button" size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: proposal.id, approve: true })}><Icon name="check" className="w-4 h-4 mr-1" /> Aprovar</Button>
          </>)}
        </div>
      )}
      <RejectStageDialog open={rejecting} pending={decide.isPending} onClose={() => setRejecting(false)}
        onConfirm={(note) => decide.mutate({ id: proposal.id, approve: false, note }, { onSuccess: () => setRejecting(false) })} />
    </div>
  );
}
