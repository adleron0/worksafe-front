import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { get, patch } from "@/services/api";
import useVerify from "@/hooks/use-verify";
import { toast } from "@/hooks/use-toast";
import PageHeader from "@/components/general-components/PageHeader";
import ListCard from "@/components/general-components/ListCard";
import ListFooter from "@/components/general-components/ListFooter";
import StatusChips from "@/components/general-components/StatusChips";
import StatusBadge, { StatusTone } from "@/components/general-components/StatusBadge";
import QuickFilter from "@/components/general-components/QuickFilter";
import Select from "@/components/general-components/Select";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Icon from "@/components/general-components/Icon";
import TagBadge from "@/components/general-components/TagBadge";
import GoogleIcon from "@/components/general-components/GoogleIcon";
import DataTable, { DataColumn, EmptyState, RowActionsTrigger } from "@/components/general-components/DataTable";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ApiError } from "@/general-interfaces/api.interface";
import { LastSeen, deviceOf, fullDateTime } from "../-shared/sessions";

type Search = { userId?: number };

export const Route = createFileRoute("/_authenticated/usuarios/_usuarios/sessoes")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    userId: Number(search.userId) > 0 ? Number(search.userId) : undefined,
  }),
  component: Sessoes,
});

type Status = "active" | "ended" | "expired";
type StatusFilter = "online" | "active" | "ended" | "all";
type Period = "today" | "7d" | "30d" | "all";

interface SessionRow {
  id: number;
  userId: number;
  ip: string | null;
  userAgent: string | null;
  method: "password" | "google" | null;
  createdAt: string;
  lastSeenAt: string | null;
  expires: string;
  inactiveAt: string | null;
  status: Status;
  online: boolean;
  current: boolean;
  user: { id: number; name: string; email: string; imageUrl: string | null; profile?: { name: string } | null };
}

const STATUS_OPTIONS: { value: StatusFilter; label: string; color: string }[] = [
  { value: "online", label: "Usando agora", color: "#16a34a" },
  { value: "active", label: "Abertas", color: "#0ea5e9" },
  { value: "ended", label: "Encerradas", color: "#94a3b8" },
  { value: "all", label: "Todas", color: "#64748b" },
];

const PERIODS: { value: Period; label: string }[] = [
  { value: "today", label: "Hoje" },
  { value: "7d", label: "7 dias" },
  { value: "30d", label: "30 dias" },
  { value: "all", label: "Tudo" },
];

const STATUS_BADGE: Record<Status, { tone: StatusTone; label: string }> = {
  active: { tone: "info", label: "Aberta" },
  ended: { tone: "neutral", label: "Encerrada" },
  expired: { tone: "warning", label: "Expirada" },
};

const LIMITS = [30, 50, 100, 200];

function periodStart(period: Period): string | undefined {
  if (period === "all") return undefined;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (period === "7d") d.setDate(d.getDate() - 6);
  if (period === "30d") d.setDate(d.getDate() - 29);
  return d.toISOString();
}

const errorMessage = (error: unknown, fallback = "erro desconhecido") =>
  (error as ApiError)?.response?.data?.message || (error instanceof Error ? error.message : fallback);

function Sessoes() {
  const { can, is } = useVerify();
  const qc = useQueryClient();
  const navigate = useNavigate({ from: Route.fullPath });
  const { userId } = Route.useSearch();
  const [status, setStatus] = useState<StatusFilter>("active");
  const [period, setPeriod] = useState<Period>("30d");
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(30);
  const [ending, setEnding] = useState<SessionRow | null>(null);
  const allowed = can("sessoes_user");

  const params = [
    { key: "status", value: status },
    { key: "page", value: page },
    { key: "limit", value: limit },
    ...(userId ? [{ key: "userId", value: userId }] : []),
    ...(periodStart(period) ? [{ key: "from", value: periodStart(period) }] : []),
  ];
  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ["userSessions", status, period, page, limit, userId],
    queryFn: () => get<{ rows: SessionRow[]; total: number }>("user-sessions", "", params),
    enabled: allowed,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

  const { data: users, isLoading: loadingUsers } = useQuery({
    queryKey: ["userSessionsUsers"],
    queryFn: () => get<{ rows: { id: number; name: string }[] }>("user", "", [
      { key: "limit", value: 500 }, { key: "order-name", value: "asc" },
    ]),
    enabled: allowed,
    staleTime: 5 * 60_000,
  });

  const endM = useMutation({
    mutationFn: (id: number) => patch("user-sessions", `${id}/end`),
    onSuccess: () => {
      toast({ title: "Sessão encerrada", description: "A pessoa sai do sistema naquele aparelho na próxima ação.", variant: "success" });
      qc.invalidateQueries({ queryKey: ["userSessions"] });
      qc.invalidateQueries({ queryKey: ["listUsuários"] });
    },
    onError: (e) => toast({ title: "Não foi possível encerrar", description: errorMessage(e), variant: "destructive" }),
  });

  if (!allowed) return null;

  const setUser = (value: string | string[]) => {
    const id = Number(Array.isArray(value) ? value[0] : value);
    setPage(0);
    navigate({ search: { userId: id > 0 ? id : undefined }, replace: true });
  };

  const columns: DataColumn<SessionRow>[] = [
    {
      id: "user", header: "Usuário", className: "min-w-[220px]",
      cell: (s) => (
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar className="size-8 border">
            <AvatarImage src={s.user.imageUrl || undefined} alt={s.user.name} />
            <AvatarFallback className="text-xs">{s.user.name?.[0]}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 max-w-[16rem]">
            <p className="truncate font-medium">
              {s.user.name}
              {s.current && <TagBadge className="ml-1.5" icon="map-pin">você aqui</TagBadge>}
            </p>
            <p className="truncate text-xs text-muted-foreground">{s.user.profile?.name ?? s.user.email}</p>
          </div>
        </div>
      ),
    },
    {
      id: "device", header: "Aparelho", className: "min-w-[180px]",
      cell: (s) => {
        const d = deviceOf(s.userAgent);
        return (
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-2 min-w-0">
                <Icon name={d.icon} className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="truncate">{d.browser}{d.os && <span className="text-muted-foreground"> · {d.os}</span>}</p>
                  <p className="truncate text-xs text-muted-foreground tabular-nums">{s.ip ?? "IP não registrado"}</p>
                </div>
              </div>
            </TooltipTrigger>
            <TooltipContent className="max-w-sm break-all text-left">{s.userAgent || "Sessão anterior ao registro de aparelho"}</TooltipContent>
          </Tooltip>
        );
      },
    },
    {
      id: "method", header: "Entrou com",
      cell: (s) => s.method === "google"
        ? <span className="inline-flex items-center gap-1.5"><GoogleIcon className="size-3.5" /> Google</span>
        : s.method === "password"
          ? <span className="inline-flex items-center gap-1.5"><Icon name="key-round" className="size-3.5 text-muted-foreground" /> Senha</span>
          : <span className="text-muted-foreground">—</span>,
    },
    {
      id: "createdAt", header: "Entrou em", className: "whitespace-nowrap",
      cell: (s) => <span className="tabular-nums">{fullDateTime(s.createdAt)}</span>,
    },
    {
      id: "lastSeenAt", header: "Última atividade",
      cell: (s) => (s.status === "active" || s.lastSeenAt ? <LastSeen value={s.lastSeenAt} live={s.status === "active"} /> : <span className="text-muted-foreground">—</span>),
    },
    {
      id: "status", header: "Situação",
      cell: (s) => (
        <Tooltip>
          <TooltipTrigger asChild>
            <span><StatusBadge tone={s.online ? "success" : STATUS_BADGE[s.status].tone}>{s.online ? "Usando agora" : STATUS_BADGE[s.status].label}</StatusBadge></span>
          </TooltipTrigger>
          <TooltipContent>
            {s.status === "ended" ? `Encerrada em ${fullDateTime(s.inactiveAt)}` : s.status === "expired" ? `Expirou em ${fullDateTime(s.expires)}` : `Vale até ${fullDateTime(s.expires)}`}
          </TooltipContent>
        </Tooltip>
      ),
    },
  ];

  // só o super encerra a sessão de outro super
  const canEnd = (s: SessionRow) => s.status === "active" && (s.user.profile?.name !== "super" || is("super"));
  const filtered = !!userId || status !== "active" || period !== "30d";
  const clear = () => { setStatus("active"); setPeriod("30d"); setPage(0); navigate({ search: {}, replace: true }); };

  return (
    <>
      <PageHeader title="Sessões" description="Quem está usando o sistema, de qual aparelho e desde quando." />
      <ListCard>
        <StatusChips value={status} onChange={(v) => { setStatus(v); setPage(0); }} options={STATUS_OPTIONS} ariaLabel="Situação da sessão" />
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-full sm:w-64">
            <Select name="userId" state={userId ? String(userId) : ""} clearable searchable modal={false} placeholder="Todos os usuários"
              isLoading={loadingUsers} options={users?.rows ?? []} onChange={(_, value) => setUser(value)} />
          </div>
          <QuickFilter label="Entrou" options={PERIODS} value={period} onChange={(v) => { setPeriod(v); setPage(0); }} />
          <Button variant="ghost" size="icon" className="ml-auto" aria-label="Atualizar" onClick={() => refetch()}>
            <Icon name="refresh-cw" className={`size-4 ${isFetching ? "animate-spin" : ""}`} />
          </Button>
        </div>

        <DataTable rows={data?.rows} columns={columns} getRowId={(s) => s.id} ariaLabel="Sessões" minWidth={900}
          loading={isLoading} error={isError ? errorMessage(error) : null} onRetry={() => refetch()}
          rowClassName={(s) => (s.status === "active" ? undefined : "opacity-60")}
          actions={(s) => canEnd(s) ? (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild><RowActionsTrigger label={`Ações da sessão de ${s.user.name}`} /></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem className="gap-2 text-destructive" onSelect={() => setEnding(s)}><Icon name="log-out" className="h-3.5 w-3.5" /> Encerrar sessão</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          empty={filtered
            ? <EmptyState icon="search-x" title="Nenhuma sessão com esses filtros." action={<Button variant="outline" size="sm" onClick={clear}>Limpar filtros</Button>} />
            : <EmptyState icon="monitor" title="Nenhuma sessão aberta." />} />

        <ListFooter total={data?.total ?? 0} page={page} limit={limit} limits={LIMITS}
          onPageChange={setPage} onLimitChange={(l) => { setLimit(l); setPage(0); }} />
      </ListCard>

      {ending && (
        <ConfirmDialog
          open
          onOpenChange={(o) => { if (!o) setEnding(null); }}
          title={ending.current ? "Encerrar a sua sessão neste aparelho?" : `Encerrar a sessão de ${ending.user.name}?`}
          description={ending.current
            ? "Você sai do sistema agora e precisa entrar de novo."
            : `${deviceOf(ending.userAgent).browser}${deviceOf(ending.userAgent).os ? ` · ${deviceOf(ending.userAgent).os}` : ""}: a pessoa sai do sistema nesse aparelho na próxima ação e precisa entrar de novo. As outras sessões dela continuam.`}
          slideLabel="Deslize para encerrar"
          onConfirm={() => { endM.mutate(ending.id); setEnding(null); }}
        />
      )}
    </>
  );
}
