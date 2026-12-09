import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import DataTable, { DataColumn, EmptyState, RowActionsTrigger } from "@/components/general-components/DataTable";
import Icon from "@/components/general-components/Icon";
import ListCard from "@/components/general-components/ListCard";
import PageHeader from "@/components/general-components/PageHeader";
import StatusBadge from "@/components/general-components/StatusBadge";
import TagBadge from "@/components/general-components/TagBadge";
import { errorMessage } from "../../comercial/-shared/commercial";
import { CHAT_KEY, FlowDetail, FlowListItem, chatApi, useFlows } from "../-shared/chat";

export const Route = createFileRoute("/_authenticated/conversas/_conversas/trilhas")({
  component: FlowsPage,
});

/** Conversas → Trilhas: o menu de entrada que pergunta o assunto e manda para o setor certo. */
function FlowsPage() {
  const { can } = useVerify();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const flows = useFlows();
  const open = (flow: { id: number }) => navigate({ to: "/conversas/trilhas/$flowId", params: { flowId: String(flow.id) } });
  const create = useMutation({
    mutationFn: () => chatApi.post<FlowDetail>("flows", { name: flows.data?.length ? `Trilha ${flows.data.length + 1}` : "Atendimento geral" }),
    onSuccess: (flow) => { queryClient.invalidateQueries({ queryKey: [CHAT_KEY] }); open(flow); },
    onError: (err) => toast({ title: "Não deu para criar a trilha", description: errorMessage(err), variant: "destructive" }),
  });
  if (!can("canais_conversas")) return null;

  const columns: DataColumn<FlowListItem>[] = [
    { id: "name", header: "Trilha", mobile: "title", cell: (f) => <span className="font-medium">{f.name}</span> },
    {
      id: "status", header: "Situação",
      cell: (f) => !f.publishedAt ? <StatusBadge tone="neutral">Rascunho</StatusBadge>
        : f.changed ? <StatusBadge tone="warning">Mudanças não publicadas</StatusBadge>
          : <StatusBadge tone="success">Publicada</StatusBadge>,
    },
    {
      id: "channels", header: "Números que usam",
      cell: (f) => f.channels.length ? <span className="flex flex-wrap gap-1">{f.channels.map((c) => <TagBadge key={c.id}>{c.name}</TagBadge>)}</span> : <span className="text-muted-foreground">—</span>,
    },
    {
      id: "last30", header: "Últimos 30 dias", align: "right",
      cell: (f) => f.last30.total ? (
        <span className="tabular-nums">{f.last30.total} {f.last30.total === 1 ? "conversa" : "conversas"}
          <span className="text-muted-foreground"> · {Math.round((f.last30.alone / f.last30.total) * 100)}% pelo menu</span>
        </span>
      ) : <span className="text-muted-foreground">—</span>,
    },
  ];

  return (
    <>
      <PageHeader title="Trilhas de entrada"
        description="O primeiro contato do cliente: um menu curto pergunta o assunto e manda a conversa para o setor certo. Quem não se encontra no menu digita 0 e fala com uma pessoa."
        actions={<Button onClick={() => create.mutate()} disabled={create.isPending}><Icon name="plus" className="mr-1.5 h-4 w-4" />{create.isPending ? "Criando..." : "Nova trilha"}</Button>} />
      <ListCard>
        <DataTable rows={flows.data} columns={columns} getRowId={(f) => f.id} ariaLabel="Trilhas" minWidth={680}
          loading={flows.isLoading} error={flows.error ? errorMessage(flows.error) : null} onRetry={() => flows.refetch()}
          onRowClick={open}
          actions={(f) => <FlowActions flow={f} onEdit={open} />}
          empty={<EmptyState title="Nenhuma trilha ainda." description="A trilha nova já vem com um menu montado a partir dos seus setores." action={<Button size="sm" onClick={() => create.mutate()}>Nova trilha</Button>} />} />
      </ListCard>
    </>
  );
}

function FlowActions({ flow, onEdit }: { flow: FlowListItem; onEdit: (f: FlowListItem) => void }) {
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState(false);
  const remove = useMutation({
    mutationFn: () => chatApi.delete(`flows/${flow.id}`),
    onSuccess: () => { toast({ title: "Trilha removida", variant: "success" }); queryClient.invalidateQueries({ queryKey: [CHAT_KEY] }); },
    onError: (err) => toast({ title: "Não deu para remover", description: errorMessage(err), variant: "destructive" }),
  });
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><RowActionsTrigger label={`Ações de ${flow.name}`} /></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onEdit(flow)}><Icon name="pencil" className="mr-2 h-4 w-4" />Editar e testar</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-destructive" onSelect={() => setRemoving(true)}><Icon name="trash-2" className="mr-2 h-4 w-4" />Remover</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog open={removing} onOpenChange={setRemoving} title={`Remover a trilha ${flow.name}?`}
        description={flow.channels.length ? "Algum número usa esta trilha. Troque a entrada do número antes de remover." : "Quem estiver no meio da trilha agora vai direto para a fila."}
        onConfirm={() => remove.mutate()} />
    </>
  );
}
