import { useState } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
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
import TagBadge from "@/components/general-components/TagBadge";
import { errorMessage } from "../../comercial/-shared/commercial";
import { CHAT_KEY, ContactAvatar, Sector, chatApi, useSectors } from "../-shared/chat";

export const Route = createFileRoute("/_authenticated/conversas/_conversas/setores")({
  component: SectorsPage,
});

/** Conversas → Setores: as filas de atendimento, cada uma com a sua equipe. */
function SectorsPage() {
  const { can } = useVerify();
  const navigate = useNavigate();
  const sectors = useSectors();
  const manage = can("canais_conversas");
  if (!manage) return null;
  const open = (sector: Sector) => navigate({ to: "/conversas/setores/$sectorId", params: { sectorId: String(sector.id) } });

  const columns: DataColumn<Sector>[] = [
    {
      id: "name", header: "Setor", mobile: "title",
      cell: (s) => <span className="inline-flex items-center gap-2 font-medium"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color ?? "#94a3b8" }} />{s.name}</span>,
    },
    {
      id: "team", header: "Equipe",
      cell: (s) => s.members.length ? (
        <span className="flex items-center gap-2">
          <span className="flex -space-x-1.5">{s.members.slice(0, 5).map((m) => <span key={m.userId} className="rounded-full ring-2 ring-card"><ContactAvatar name={m.name} url={m.imageUrl} size={24} /></span>)}</span>
          <span className="text-xs text-muted-foreground">{s.members.length} {s.members.length === 1 ? "pessoa" : "pessoas"}</span>
        </span>
      ) : <span className="text-xs text-amber-700 dark:text-amber-300">Ninguém na equipe</span>,
    },
    {
      id: "lead", header: "Responsável",
      cell: (s) => <span className="truncate text-sm">{s.members.filter((m) => m.role === "responsavel").map((m) => m.name.split(" ")[0]).join(", ") || <span className="text-muted-foreground">—</span>}</span>,
    },
    {
      id: "channels", header: "Números que caem aqui",
      cell: (s) => s.channels.length ? <span className="flex flex-wrap gap-1">{s.channels.map((c) => <TagBadge key={c.id}>{c.name}</TagBadge>)}</span> : <span className="text-muted-foreground">—</span>,
    },
    {
      id: "open", header: "Na fila", align: "right",
      cell: (s) => <span className="tabular-nums">{s.waiting}<span className="text-muted-foreground"> / {s.open} abertas</span></span>,
    },
  ];

  return (
    <>
      <PageHeader title="Setores"
        description="Cada setor é uma fila com a sua equipe. A conversa na fila aparece para a equipe; com alguém atendendo, só para ele e o responsável."
        actions={<Button asChild><Link to="/conversas/setores/novo"><Icon name="plus" className="mr-1.5 h-4 w-4" />Novo setor</Link></Button>} />
      <ListCard>
        <DataTable rows={sectors.data} columns={columns} getRowId={(s) => s.id} ariaLabel="Setores" minWidth={720}
          loading={sectors.isLoading} error={sectors.error ? errorMessage(sectors.error) : null} onRetry={() => sectors.refetch()}
          onRowClick={open}
          actions={(s) => <SectorActions sector={s} list={sectors.data ?? []} onEdit={open} />}
          empty={<EmptyState title="Nenhum setor ainda." action={<Button asChild size="sm"><Link to="/conversas/setores/novo">Novo setor</Link></Button>} />} />
      </ListCard>
    </>
  );
}

function SectorActions({ sector, list, onEdit }: { sector: Sector; list: Sector[]; onEdit: (s: Sector) => void }) {
  const queryClient = useQueryClient();
  const [removing, setRemoving] = useState(false);
  const index = list.findIndex((s) => s.id === sector.id);
  const move = useMutation({
    mutationFn: (delta: number) => {
      const ids = list.map((s) => s.id);
      const [item] = ids.splice(index, 1);
      ids.splice(index + delta, 0, item);
      return chatApi.put("sectors/order", { ids });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [CHAT_KEY] }),
    onError: (err) => toast({ title: "Não deu para mudar a ordem", description: errorMessage(err), variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: () => chatApi.delete(`sectors/${sector.id}`),
    onSuccess: () => { toast({ title: "Setor removido", variant: "success" }); queryClient.invalidateQueries({ queryKey: [CHAT_KEY] }); },
    onError: (err) => toast({ title: "Não deu para remover", description: errorMessage(err), variant: "destructive" }),
  });
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><RowActionsTrigger label={`Ações de ${sector.name}`} /></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onEdit(sector)}><Icon name="pencil" className="mr-2 h-4 w-4" />Editar</DropdownMenuItem>
          {index > 0 && <DropdownMenuItem onSelect={() => move.mutate(-1)}><Icon name="arrow-up" className="mr-2 h-4 w-4" />Subir na lista</DropdownMenuItem>}
          {index < list.length - 1 && <DropdownMenuItem onSelect={() => move.mutate(1)}><Icon name="arrow-down" className="mr-2 h-4 w-4" />Descer na lista</DropdownMenuItem>}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="text-destructive" onSelect={() => setRemoving(true)}><Icon name="trash-2" className="mr-2 h-4 w-4" />Remover</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog open={removing} onOpenChange={setRemoving} title={`Remover o setor ${sector.name}?`}
        description="Ele sai das listas e do Transferir. Só dá para remover sem conversa aberta nele e sem número mandando as conversas novas para ele."
        onConfirm={() => remove.mutate()} />
    </>
  );
}

