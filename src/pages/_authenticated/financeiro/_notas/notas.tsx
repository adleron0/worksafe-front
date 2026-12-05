import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import api from "@/services/api";
import useVerify from "@/hooks/use-verify";
import Icon from "@/components/general-components/Icon";
import PageHeader from "@/components/general-components/PageHeader";
import ListCard from "@/components/general-components/ListCard";
import ListToolbar from "@/components/general-components/ListToolbar";
import StatusChips from "@/components/general-components/StatusChips";
import StatusBadge from "@/components/general-components/StatusBadge";
import TagBadge from "@/components/general-components/TagBadge";
import ActionsMenu from "@/components/general-components/ActionsMenu";
import ListFooter from "@/components/general-components/ListFooter";
import MonthRangePicker from "@/components/general-components/MonthRangePicker";
import DataTable, { DataColumn, EmptyState } from "@/components/general-components/DataTable";
import KanbanView, { KanbanColumn } from "@/components/general-components/KanbanView";
import ViewToggle, { useStoredView } from "@/components/general-components/ViewToggle";
import { Button } from "@/components/ui/button";
import { errorMessage, money } from "../../comercial/-shared/commercial";
import AccountantExport from "./-components/AccountantExport";
import { EntityBadge, EntityFilter, useEntities } from "@/components/general-components/EntitySelect";
import { dateBr, FISCAL_KEYS, formatDoc, Invoice, InvoiceList, InvoiceStatus, STATUS_INFO, useFiscalOverview, useFiscalSettings, usePendingTraining } from "./-shared/fiscal";

export const Route = createFileRoute("/_authenticated/financeiro/_notas/notas")({
  component: InvoicesPage,
});

type View = "todas" | InvoiceStatus;
const LIMITS = [20, 50, 100];
/** No kanban, cada coluna traz as notas mais recentes da situação (o total vem do resumo da API). */
const KANBAN_LIMIT = 50;
/** Colunas do kanban, na ordem do caminho da nota. Sem arrastar: a situação muda pelo envio, cancelamento ou substituição. */
const KANBAN_COLUMNS: KanbanColumn[] = [
  { id: "rascunho", value: "rascunho", name: "Rascunhos", color: "#94a3b8" },
  { id: "emitindo", value: "emitindo", name: "Enviando", color: "#0284c7" },
  { id: "rejeitada", value: "rejeitada", name: "Rejeitadas", color: "#dc2626" },
  { id: "autorizada", value: "autorizada", name: "Autorizadas", color: "#16a34a" },
  { id: "cancelada", value: "cancelada", name: "Canceladas", color: "#64748b" },
  { id: "substituida", value: "substituida", name: "Substituídas", color: "#a855f7" },
];
const lastDay = (month: string) => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

/** Notas fiscais de serviço (NFS-e Nacional): emitidas pelo sistema e registradas de fora. */
function InvoicesPage() {
  const { can } = useVerify();
  const navigate = useNavigate();
  const [view, setView] = useState<View>("todas");
  const [display, changeDisplay] = useStoredView("worksafe.fiscal.notas.view", "lista");
  const kanban = display === "kanban";
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [exportOpen, setExportOpen] = useState(false);
  const [entityId, setEntityId] = useState<number | null>(null);
  const { multi } = useEntities();
  // com vários CNPJs, o aviso mostra o que falta em cada um
  const { data: overview } = useFiscalOverview(can("view_nfse") && multi);
  const canEmit = can("emitir_nfse");
  const { data: settings } = useFiscalSettings(can("view_nfse"));
  const { data: pendingTraining } = usePendingTraining(can("view_nfse"));
  const toEmit = (pendingTraining ?? []).filter((p) => !p.invoice).length;

  const filters = { entityId: entityId ?? undefined, q: q || undefined, from: from ? `${from}-01` : undefined, to: to ? lastDay(to) : undefined };
  const params = { ...filters, status: view === "todas" ? undefined : view, page, limit };
  const list = useQuery({
    queryKey: [FISCAL_KEYS.invoices, params],
    queryFn: async () => (await api.get<InvoiceList>("fiscal/invoices", { params })).data,
    placeholderData: (previous) => previous,
    enabled: can("view_nfse") && !kanban,
  });
  // kanban: uma consulta por coluna, para uma situação cheia não esconder as outras
  const board = useQueries({
    queries: KANBAN_COLUMNS.map((column) => {
      const columnParams = { ...filters, status: String(column.value), page: 1, limit: KANBAN_LIMIT };
      return {
        queryKey: [FISCAL_KEYS.invoices, columnParams],
        queryFn: async () => (await api.get<InvoiceList>("fiscal/invoices", { params: columnParams })).data,
        placeholderData: (previous: InvoiceList | undefined) => previous,
        enabled: can("view_nfse") && kanban,
      };
    }),
  });
  const boardRows = board.flatMap((query) => query.data?.data ?? []);
  const boardError = board.find((query) => query.error)?.error;
  // o resumo (contagem por situação e somas das autorizadas) é o mesmo em qualquer coluna
  const data = kanban ? board.find((query) => query.data)?.data : list.data;
  const { isLoading, isFetching, error, refetch } = list;

  if (!can("view_nfse")) return null;
  const by = data?.summary.byStatus ?? {};
  const all = Object.values(by).reduce((s, n) => s + (n ?? 0), 0);
  const chips: Array<{ value: View; label: string; count?: number; color?: string }> = [
    { value: "todas", label: "Todas", count: all },
    { value: "autorizada", label: "Autorizadas", count: by.autorizada ?? 0, color: "#16a34a" },
    { value: "rascunho", label: "Rascunhos", count: by.rascunho ?? 0, color: "hsl(var(--border))" },
    { value: "rejeitada", label: "Rejeitadas", count: by.rejeitada ?? 0, color: "#dc2626" },
    { value: "emitindo", label: "Enviando", count: by.emitindo ?? 0, color: "#0284c7" },
    { value: "cancelada", label: "Canceladas", count: by.cancelada ?? 0, color: "#94a3b8" },
  ];
  const open = (row: Invoice) => navigate({ to: "/financeiro/notas/$invoiceId", params: { invoiceId: String(row.id) } });

  const columns: DataColumn<Invoice>[] = [
    {
      id: "number", header: "Nota",
      cell: (row) => (
        <div className="whitespace-nowrap">
          <p className="font-semibold">{row.number ? `Nº ${row.number}` : row.status === "rascunho" ? "Rascunho" : `DPS ${row.dpsSeries ?? ""}/${row.dpsNumber ?? "—"}`}</p>
          <p className="text-xs text-muted-foreground">{row.issuedAt ? dateBr(row.issuedAt) : `criada ${dateBr(row.createdAt)}`}</p>
        </div>
      ),
    },
    ...(multi ? [{ id: "entity", header: "Emitente", cell: (row: Invoice) => <EntityBadge entity={row.entity ?? null} id={row.entityId} /> }] : []),
    {
      id: "taker", header: "Tomador", className: "min-w-[220px]",
      cell: (row) => (
        <div className="min-w-0 max-w-[22rem]">
          <p className="truncate font-medium">{row.taker?.name || "—"}</p>
          <p className="text-xs text-muted-foreground truncate">{formatDoc(row.taker?.document)}</p>
        </div>
      ),
    },
    {
      id: "service", header: "Serviço", className: "min-w-[200px]",
      cell: (row) => <p className="text-xs truncate max-w-[20rem]">{row.service?.name ?? row.description}</p>,
    },
    { id: "competence", header: "Competência", cell: (row) => <span className="whitespace-nowrap text-muted-foreground">{row.competence.slice(0, 7).split("-").reverse().join("/")}</span> },
    { id: "gross", header: "Valor", align: "right", cell: (row) => <span className="tabular-nums whitespace-nowrap">{money(row.grossValue)}</span> },
    { id: "net", header: "Líquido", align: "right", cell: (row) => <span className="tabular-nums whitespace-nowrap font-semibold">{money(row.netValue)}</span> },
    {
      id: "status", header: "Situação",
      cell: (row) => (
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          <StatusBadge tone={STATUS_INFO[row.status].tone} pulse={STATUS_INFO[row.status].pulse}>{STATUS_INFO[row.status].label}</StatusBadge>
          {row.environment === "restrita" && row.provider === "sefin" && <TagBadge>teste</TagBadge>}
          {row.provider === "externa" && <TagBadge>emitida fora</TagBadge>}
        </div>
      ),
    },
  ];
  const filtered = !!q || !!from || (!kanban && view !== "todas") || !!entityId;
  const clearFilters = () => { setQ(""); setFrom(""); setTo(""); setView("todas"); setEntityId(null); };
  const boardLoading = board.some((query) => query.isLoading);
  const emptyState = filtered
    ? <EmptyState icon="search-x" title="Nenhuma nota com esses filtros." action={<Button variant="outline" size="sm" onClick={clearFilters}>Limpar filtros</Button>} />
    : <EmptyState title="Nenhuma nota ainda." description="A primeira nota pode ser avulsa: escolha o cliente, o serviço e o valor." action={canEmit && <Button size="sm" onClick={() => navigate({ to: "/financeiro/notas/nova" })}><Icon name="plus" className="w-4 h-4" /> Nova nota</Button>} />;
  // colunas que mostram só as mais recentes
  const cut = KANBAN_COLUMNS.filter((column) => (by[column.value as InvoiceStatus] ?? 0) > KANBAN_LIMIT);

  return (
    <>
      <PageHeader title="Notas fiscais" description="Notas fiscais de serviço (NFS-e Nacional): emita, acompanhe, cancele e envie ao cliente." className="mb-0" />

      {multi && overview && overview.some((o) => !o.ready) && (
        <div className="my-3 rounded-card border border-amber-300 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-100 px-4 py-3 text-sm">
          <p className="font-semibold flex items-center gap-1.5"><Icon name="triangle-alert" className="w-4 h-4" /> Falta pouco para emitir notas pelo sistema</p>
          {overview.filter((o) => !o.ready).map((o) => (
            <div key={o.entityId} className="mt-1">
              <p className="font-medium">{o.tradeName}</p>
              <ul className="list-disc pl-5">{o.pending.map((p) => <li key={p}>{p}</li>)}</ul>
            </div>
          ))}
          {can("config_fiscal") && <Link to="/financeiro/fiscal" className="underline font-medium mt-1 inline-block">Abrir a configuração fiscal</Link>}
        </div>
      )}
      {!multi && settings && !settings.ready && (
        <div className="my-3 rounded-card border border-amber-300 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-100 px-4 py-3 text-sm">
          <p className="font-semibold flex items-center gap-1.5"><Icon name="triangle-alert" className="w-4 h-4" /> Falta pouco para emitir notas pelo sistema</p>
          <ul className="list-disc pl-5 mt-1">{settings.pending.map((p) => <li key={p}>{p}</li>)}</ul>
          {can("config_fiscal") && <Link to="/financeiro/fiscal" className="underline font-medium mt-1 inline-block">Abrir a configuração fiscal</Link>}
        </div>
      )}

      {toEmit > 0 && (
        <button type="button" onClick={() => navigate({ to: "/financeiro/notas/a-emitir" })}
          className="mt-3 w-full text-left rounded-card border border-primary/40 bg-primary-soft px-4 py-2.5 text-sm flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5"><Icon name="graduation-cap" className="w-4 h-4" /> <b>{toEmit}</b> inscrição(ões) paga(s) de turma aberta sem nota</span>
          <span className="underline font-medium shrink-0">Notas a emitir</span>
        </button>
      )}

      {data && data.summary.authorized > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 my-3">
          <div className="rounded-lg border px-3 py-2"><p className="text-xs text-muted-foreground">Autorizadas no recorte</p><p className="text-lg font-semibold tabular-nums">{data.summary.authorized}</p></div>
          <div className="rounded-lg border px-3 py-2"><p className="text-xs text-muted-foreground">Valor das notas</p><p className="text-lg font-semibold tabular-nums">{money(data.summary.gross)}</p></div>
          <div className="rounded-lg border px-3 py-2"><p className="text-xs text-muted-foreground">Retido pelos clientes</p><p className="text-lg font-semibold tabular-nums">{money(data.summary.retained)}</p></div>
          <div className="rounded-lg border px-3 py-2"><p className="text-xs text-muted-foreground">Líquido</p><p className="text-lg font-semibold tabular-nums">{money(data.summary.net)}</p></div>
        </div>
      )}

      <ListCard className="mt-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          {kanban
            ? <div className="flex-1" />
            : <StatusChips options={chips} value={view} onChange={(v) => { setView(v); setPage(1); }} className="flex-1" />}
          <EntityFilter value={entityId} onChange={(id) => { setEntityId(id); setPage(1); }} />
          <MonthRangePicker className="sm:w-auto sm:min-w-44" align="end" placeholder="Competência" from={from || undefined} to={to || undefined}
            onChange={(f, t) => { setFrom(f); setTo(t); setPage(1); }} />
        </div>
        <ListToolbar search={{ value: q, onChange: (value) => { setQ(value); setPage(1); }, placeholder: "Buscar tomador, CPF/CNPJ, número, chave ou descrição" }}>
          <ActionsMenu groups={[
            {
              label: "Notas",
              items: [
                { id: "external", label: "Registrar nota emitida fora", icon: "file-input", hidden: !canEmit, onSelect: () => navigate({ to: "/financeiro/notas/nova", search: { externa: "1" } as never }) },
                { id: "pending", label: "Notas a emitir (treinamento)", icon: "graduation-cap", onSelect: () => navigate({ to: "/financeiro/notas/a-emitir" }) },
                { id: "received", label: "Notas recebidas (fornecedores)", icon: "inbox", onSelect: () => navigate({ to: "/financeiro/notas/recebidas" }) },
                { id: "export", label: "Pacote do contador", icon: "folder-archive", onSelect: () => setExportOpen(true) },
                { id: "config", label: "Configuração fiscal", icon: "settings", hidden: !can("config_fiscal"), onSelect: () => navigate({ to: "/financeiro/fiscal" }) },
              ],
            },
          ]} />
          <ViewToggle view={display} onChange={(next) => { changeDisplay(next); setPage(1); }} />
          {canEmit && <Button onClick={() => navigate({ to: "/financeiro/notas/nova" })}><Icon name="plus" className="w-4 h-4" /> <span className="hidden sm:inline">Nova nota</span></Button>}
        </ListToolbar>

        {kanban && boardError && (
          <div className="p-4 flex items-center gap-3">
            <p className="text-destructive font-medium">Erro: {errorMessage(boardError)}</p>
            <Button variant="outline" size="sm" onClick={() => board.forEach((query) => query.refetch())}>Tentar de novo</Button>
          </div>
        )}
        {kanban && !boardError && (
          <div className="p-2">
            {boardLoading || boardRows.length > 0
              ? <KanbanView data={boardRows} columns={KANBAN_COLUMNS} statusField="status" draggable={false} counts={by} columnWidth={270}
                  isLoading={boardLoading} storageKey="worksafe.fiscal.notas.kanban.hidden">
                  {(row: Invoice) => <InvoiceCard row={row} multi={multi} onOpen={() => open(row)} />}
                </KanbanView>
              : emptyState}
            {cut.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Cada coluna mostra as {KANBAN_LIMIT} notas mais recentes ({cut.map((column) => `${column.name}: ${by[column.value as InvoiceStatus]}`).join(", ")}). Use a busca, o período ou a lista para chegar às demais.
              </p>
            )}
          </div>
        )}

        {!kanban && <>
        <DataTable rows={data?.data} columns={columns} getRowId={(row) => row.id} ariaLabel="Notas fiscais" minWidth={880}
          loading={isLoading || isFetching} error={error ? errorMessage(error) : null} onRetry={() => refetch()}
          onRowClick={open}
          rowClassName={(row) => (row.status === "cancelada" || row.status === "substituida" ? "opacity-60" : undefined)}
          empty={emptyState} />

        <ListFooter total={data?.total ?? 0} page={page} limit={limit} limits={LIMITS} onPageChange={setPage} onLimitChange={(n) => { setLimit(n); setPage(1); }} />
        </>}
      </ListCard>
      <AccountantExport open={exportOpen} onOpenChange={setExportOpen} />
    </>
  );
}

const competenceBr = (iso: string) => iso.slice(0, 7).split("-").reverse().join("/");

/** Cartão da nota no kanban: o cartão inteiro abre a nota. */
function InvoiceCard({ row, multi, onOpen }: { row: Invoice; multi: boolean; onOpen: () => void }) {
  const title = row.number ? `Nº ${row.number}` : row.status === "rascunho" ? "Rascunho" : `DPS ${row.dpsSeries ?? ""}/${row.dpsNumber ?? "—"}`;
  const problem = row.status === "rejeitada" ? row.messages?.[0]?.message : null;
  return (
    <button type="button" onClick={onOpen}
      className={`-m-3 block w-[calc(100%+1.5rem)] rounded-xl p-3 text-left space-y-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${row.status === "cancelada" || row.status === "substituida" ? "opacity-70" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-sm truncate">{title}</p>
          <p className="text-xs text-muted-foreground truncate">{row.issuedAt ? `emitida ${dateBr(row.issuedAt)}` : `criada ${dateBr(row.createdAt)}`}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-1 shrink-0">
          {row.environment === "restrita" && row.provider === "sefin" && <TagBadge color="#d97706">Testes</TagBadge>}
          {row.provider === "externa" && <TagBadge>emitida fora</TagBadge>}
        </div>
      </div>
      <div className="min-w-0">
        <p className="text-sm font-medium truncate">{row.taker?.name || "—"}</p>
        <p className="text-xs text-muted-foreground truncate">{formatDoc(row.taker?.document)}</p>
      </div>
      {problem && <p className="text-xs text-red-600 dark:text-red-400 line-clamp-2">{problem}</p>}
      {multi && <EntityBadge entity={row.entity ?? null} id={row.entityId} />}
      <div className="flex items-center justify-between gap-2 pt-2 border-t text-xs text-muted-foreground">
        <span className="flex items-center gap-1"><Icon name="calendar" className="w-3 h-3" /> {competenceBr(row.competence)}</span>
        <span className="text-sm font-semibold text-foreground tabular-nums">{money(row.grossValue)}</span>
      </div>
    </button>
  );
}
