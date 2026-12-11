import { useState } from "react";
import useVerify from "@/hooks/use-verify";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Icon from "@/components/general-components/Icon";
import { RowActionsTrigger } from "@/components/general-components/DataTable";
import { COMMERCIAL_ABILITY } from "../-shared/commercial";
import { CancelProposalDialog } from "../-shared/cancel-sale";
import { ProposalRow, ProposalStatus, reviseWarning } from "../-shared/proposals";

/** Situações em que dá para enviar (de novo): enviada e visualizada já estão com o cliente. */
const UNSENT: ProposalStatus[] = ["rascunho", "recusada", "expirada", "cancelada"];

/** Situações em que a proposta já tem link do cliente. */
const LINKED: ProposalStatus[] = ["enviada", "visualizada", "aceita", "recusada", "expirada"];

export type ProposalRowAction = "duplicate" | "revise" | "cancelada" | "inactive" | "active";

export interface ProposalRowHandlers {
  open: (id: number) => void;
  openPanel: (row: ProposalRow) => void;
  pdf: (row: ProposalRow) => void;
  copyLink: (row: ProposalRow) => void;
  send: (row: ProposalRow, notify: boolean) => void;
  decide: (row: ProposalRow, kind: "aceita" | "recusada") => void;
  act: (row: ProposalRow, action: ProposalRowAction) => void;
}

/** Arquivar não tem trava: a janela só lembra o que a situação significa. */
const ARCHIVE_NOTE: Partial<Record<ProposalStatus, string>> = {
  enviada: "O cliente ainda pode abrir e aceitar pelo link. ",
  visualizada: "O cliente ainda pode aceitar pelo link. ",
  aceita: "Ela continua aceita e a venda segue normalmente. ",
};

type Confirm = "link" | "email" | "archive" | "revise";

/** Menu ⋯ de uma proposta: o mesmo na linha da lista e no cartão do kanban. */
export default function ProposalRowActions({ row, handlers, onCard = false }: { row: ProposalRow; handlers: ProposalRowHandlers; onCard?: boolean }) {
  const { can } = useVerify();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  // cancelar, ou recusar a aceita: a venda vai junto, com a escolha das contas em aberto
  const [cancelling, setCancelling] = useState<"cancelada" | "recusada" | null>(null);
  const canCreate = can(`create_${COMMERCIAL_ABILITY}`);
  const canUpdate = can(`update_${COMMERCIAL_ABILITY}`);
  const { open, openPanel, pdf, copyLink, send, decide, act } = handlers;

  const CONFIRMS: Record<Confirm, { title: string; description: string; run: () => void; slide?: string }> = {
    revise: { title: `Criar uma revisão de ${row.number}?`, description: reviseWarning(row.status), run: () => act(row, "revise"), slide: "Deslize para criar a revisão" },
    link: {
      title: `Criar o link de ${row.number}?`,
      description: `O documento é congelado e a proposta ganha um link para o cliente ler e aceitar${row.status !== "rascunho" ? " (o mesmo link de antes, se já tinha)" : ""}. Nenhum e-mail é enviado: o link é copiado para você mandar por onde quiser. Se precisar mudar depois, é só editar: ela volta a rascunho até ser enviada de novo.`,
      run: () => send(row, false),
    },
    email: {
      title: `Enviar ${row.number} por e-mail?`,
      description: "O documento é congelado e o link é enviado para o e-mail do contato do cliente desta proposta. Se precisar mudar depois, é só editar: ela volta a rascunho até ser enviada de novo.",
      run: () => send(row, true),
    },
    archive: {
      title: `Arquivar ${row.number}?`,
      description: `${ARCHIVE_NOTE[row.status] ?? ""}A proposta sai da lista e do kanban. Nada é apagado: marque "Mostrar arquivadas" para vê-la de novo e trazê-la de volta.`,
      run: () => act(row, "inactive"),
    },
  };

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          {onCard
            ? <Button className="h-6 w-6 p-0 shrink-0" variant="ghost" size="sm" aria-label={`Ações de ${row.number}`}><Icon name="ellipsis-vertical" className="w-3 h-3" /></Button>
            : <RowActionsTrigger label={`Ações de ${row.number}`} />}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem className="gap-2" onSelect={() => open(row.id)}>
            <Icon name={row.status === "rascunho" ? "pencil" : "eye"} className="w-3 h-3" /> {row.status === "rascunho" ? "Editar" : "Abrir"}
          </DropdownMenuItem>
          <DropdownMenuItem className="gap-2" onSelect={() => window.open(`/proposta/rascunho/${row.id}`, "_blank", "noopener")}><Icon name="monitor" className="w-3 h-3" /> Ver como o cliente</DropdownMenuItem>
          <DropdownMenuItem className="gap-2" onSelect={() => openPanel(row)}><Icon name="panel-right-open" className="w-3 h-3" /> Painel da proposta</DropdownMenuItem>
          <DropdownMenuItem className="gap-2" onSelect={() => pdf(row)}><Icon name="file-down" className="w-3 h-3" /> Baixar PDF</DropdownMenuItem>
          {LINKED.includes(row.status) && <DropdownMenuItem className="gap-2" onSelect={() => copyLink(row)}><Icon name="link" className="w-3 h-3" /> Copiar link do cliente</DropdownMenuItem>}
          {/* sem trava por situação: o que a mudança implica vem como aviso antes de confirmar */}
          {canUpdate && UNSENT.includes(row.status) && (<>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2" onSelect={() => setConfirm("link")}><Icon name="copy" className="w-3 h-3" /> {row.status === "rascunho" ? "Criar e copiar o link" : "Enviar de novo (copiar o link)"}</DropdownMenuItem>
            <DropdownMenuItem className="gap-2" onSelect={() => setConfirm("email")}><Icon name="send" className="w-3 h-3" /> {row.status === "rascunho" ? "Enviar por e-mail" : "Enviar de novo por e-mail"}</DropdownMenuItem>
          </>)}
          {canUpdate && (<>
            <DropdownMenuSeparator />
            {row.status !== "aceita" && <DropdownMenuItem className="gap-2" onSelect={() => decide(row, "aceita")}><Icon name="check" className="w-3 h-3" /> Registrar aceite</DropdownMenuItem>}
            {row.status !== "recusada" && <DropdownMenuItem className="gap-2" onSelect={() => (row.status === "aceita" ? setCancelling("recusada") : decide(row, "recusada"))}><Icon name="x" className="w-3 h-3" /> Registrar recusa</DropdownMenuItem>}
          </>)}
          <DropdownMenuSeparator />
          {canCreate && <DropdownMenuItem className="gap-2" onSelect={() => act(row, "duplicate")}><Icon name="copy" className="w-3 h-3" /> Duplicar</DropdownMenuItem>}
          {canCreate && row.status !== "rascunho" && (
            <DropdownMenuItem className="gap-2" onSelect={() => setConfirm("revise")}><Icon name="git-branch" className="w-3 h-3" /> Criar revisão</DropdownMenuItem>
          )}
          {/* sem trava: quem pode alterar cancela em qualquer situação (a janela avisa o que a situação implica) */}
          {canUpdate && row.status !== "cancelada" && (
            <DropdownMenuItem className="gap-2" onSelect={() => setCancelling("cancelada")}><Icon name="ban" className="w-3 h-3" /> Cancelar proposta</DropdownMenuItem>
          )}
          {can(`inactive_${COMMERCIAL_ABILITY}`) && !row.inactiveAt && (
            <DropdownMenuItem className="gap-2" onSelect={() => setConfirm("archive")}><Icon name="archive" className="w-3 h-3" /> Arquivar (tirar da lista)</DropdownMenuItem>
          )}
          {can(`activate_${COMMERCIAL_ABILITY}`) && row.inactiveAt && (
            <DropdownMenuItem className="gap-2" onSelect={() => act(row, "active")}><Icon name="archive-restore" className="w-3 h-3" /> Trazer de volta à lista</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {cancelling && <CancelProposalDialog row={row} target={cancelling} onClose={() => setCancelling(null)} />}

      {confirm && (
        <ConfirmDialog open onOpenChange={(isOpen) => { if (!isOpen) setConfirm(null); }} title={CONFIRMS[confirm].title} description={CONFIRMS[confirm].description} slideLabel={CONFIRMS[confirm].slide}
          onConfirm={() => { CONFIRMS[confirm].run(); setConfirm(null); }} />
      )}
    </>
  );
}

