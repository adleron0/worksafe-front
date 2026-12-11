import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import ConfirmDialog from "@/components/general-components/ConfirmDialog";
import Select from "@/components/general-components/Select";
import Icon from "@/components/general-components/Icon";
import { sizeText } from "@/lib/open-file";
import { cn } from "@/lib/utils";
import { Tip, dateBr, errorMessage } from "../../comercial/-shared/commercial";
import { FILES_KEY, FileInfo, NameDialog, ReplaceDialog, fileIcon, openFile } from "../../arquivos/-shared/files";
import { uploadLarge } from "../../arquivos/-shared/upload";
import { canThumb, makeThumbnail } from "./thumbnail";

/**
 * Anexos de uma conta a pagar ou a receber: boleto, nota, recibo, comprovante...
 * Usa o armazenamento privado dos Arquivos (rotas `record-files`). Quem vê a
 * conta vê os anexos; quem pode alterar a conta envia, troca a etiqueta,
 * renomeia, envia versão nova e exclui (de vez, sem lixeira).
 */
export type AttachmentEntity = "payable" | "receivable";
export type AttachmentTag = "boleto" | "nota_fiscal" | "recibo" | "comprovante" | "contrato" | "medicao" | "guia_imposto" | "outro";

export const ATTACHMENT_TAGS: Array<{ value: AttachmentTag; label: string; icon: string }> = [
  { value: "boleto", label: "Boleto", icon: "receipt-text" },
  { value: "nota_fiscal", label: "Nota fiscal", icon: "file-text" },
  { value: "recibo", label: "Recibo", icon: "file-signature" },
  { value: "comprovante", label: "Comprovante", icon: "badge-check" },
  { value: "contrato", label: "Contrato", icon: "file-pen" },
  { value: "medicao", label: "Medição", icon: "ruler" },
  { value: "guia_imposto", label: "Guia de imposto", icon: "landmark" },
  { value: "outro", label: "Outro", icon: "paperclip" },
];
const tagInfo = (tag?: string | null) => ATTACHMENT_TAGS.find((item) => item.value === tag) ?? ATTACHMENT_TAGS[ATTACHMENT_TAGS.length - 1];

const BASE = "record-files" as const;
type Attachment = FileInfo & { tag?: AttachmentTag | null };
interface AttachmentList {
  record: { entity: string; id: number; label: string };
  canWrite: boolean;
  files: Attachment[];
  related: Array<{ entity: string; id: number; label: string; files: Attachment[] }>;
  maxBytes: number;
  directMaxBytes: number;
}
interface Sending { key: string; name: string; progress: number; status: "enviando" | "erro"; error?: string }

/** Envia um anexo fora do painel (formulário da conta, comprovante da baixa). Sem etiqueta, a API sugere uma. */
export async function uploadAttachment(entity: AttachmentEntity, id: number, file: File, tag?: AttachmentTag) {
  const form = new FormData();
  if (tag) form.append("tag", tag);
  form.append("file", file);
  return (await api.post(`${BASE}/${entity}/${id}`, form)).data;
}

/** As listas a pagar e a receber guardam quantos anexos cada conta tem: recarregam depois de mexer. */
export function useRefreshLedgers() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: [FILES_KEY] });
    queryClient.invalidateQueries({ predicate: (query) => query.queryKey[1] === "ledger" });
  };
}

/** O clipe da coluna Documentos: só mostra quantos anexos a conta tem. */
export function AttachmentCount({ count }: { count?: number }) {
  if (!count) return null;
  return (
    <Tip text={count === 1 ? "1 anexo" : `${count} anexos`}>
      <span className="inline-flex items-center gap-1 rounded-chip border px-1.5 py-px text-[11px] text-muted-foreground tabular-nums">
        <Icon name="paperclip" className="w-3 h-3" />{count}
      </span>
    </Tip>
  );
}

const recordQuery = (entity: AttachmentEntity, id: number) => ({
  queryKey: [FILES_KEY, "record", entity, id],
  queryFn: async () => (await api.get<AttachmentList>(`${BASE}/${entity}/${id}`)).data,
});

/** Quantos anexos a conta tem, pela mesma consulta do modal: muda junto quando alguém envia ou exclui. */
export function useAttachmentCount(entity: AttachmentEntity, id?: number | null) {
  const { data } = useQuery({ ...recordQuery(entity, id ?? 0), enabled: !!id });
  return data ? data.files.length : undefined;
}

/** Modal "Anexos" de uma conta, em grade com miniaturas. Abre com `id`; fecha com `onClose`. */
export function AttachmentsDialog({ entity, id, onClose }: { entity: AttachmentEntity; id: number | null; onClose: () => void }) {
  return (
    <Dialog open={id != null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-4xl flex-col gap-0 overflow-hidden rounded-card p-0 sm:rounded-card">
        {id != null && <AttachmentsPanel entity={entity} id={id} />}
      </DialogContent>
    </Dialog>
  );
}

/** Aparece na tela? A miniatura só é buscada quando o cartão chega perto da área visível. */
function useNearView<T extends Element>() {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || near) return;
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setNear(true); }, { rootMargin: "200px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  return { ref, near };
}

const extensionOf = (file: Pick<FileInfo, "fileName" | "name">) => ((file.fileName || file.name).match(/\.([a-zA-Z0-9]{1,5})$/)?.[1] ?? "").toUpperCase();

/** A miniatura do cartão: imagem ou 1ª página do PDF; o resto mostra o ícone e a extensão. */
function Thumb({ file }: { file: Attachment }) {
  const { ref, near } = useNearView<HTMLDivElement>();
  const enabled = near && canThumb(file);
  const { data, isLoading } = useQuery({
    queryKey: [FILES_KEY, "thumb", file.id, file.size, file.createdAt],
    queryFn: async () => {
      const blob = (await api.get<Blob>(`${BASE}/files/${file.id}/file`, { params: { preview: 1 }, responseType: "blob" })).data;
      return makeThumbnail(blob, file.mimeType);
    },
    enabled, staleTime: Infinity, gcTime: 30 * 60_000, retry: false,
  });
  return (
    <div ref={ref} className="relative aspect-[4/3] w-full overflow-hidden bg-muted/60">
      {data ? (
        <img src={data} alt="" className={cn("h-full w-full", file.mimeType === "application/pdf" ? "object-cover object-top" : "object-cover")} draggable={false} />
      ) : enabled && isLoading ? (
        <Skeleton className="h-full w-full rounded-none" />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
          <Icon name={fileIcon(file)} className="h-9 w-9 stroke-[1.25]" />
          {extensionOf(file) && <span className="text-[11px] font-medium tracking-wide">{extensionOf(file)}</span>}
        </div>
      )}
    </div>
  );
}

function TagChip({ tag }: { tag?: string | null }) {
  return (
    <span className={cn("inline-flex max-w-full shrink-0 truncate rounded-chip px-1.5 py-px text-[11px] font-medium",
      tag === "comprovante" ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200" : "bg-muted text-muted-foreground")}>
      {tagInfo(tag).label}
    </span>
  );
}

function AttachmentsPanel({ entity, id }: { entity: AttachmentEntity; id: number }) {
  const refreshAll = useRefreshLedgers();
  const fileRef = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState<Sending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [renaming, setRenaming] = useState<Attachment | null>(null);
  const [replacing, setReplacing] = useState<Attachment | null>(null);
  const [deleting, setDeleting] = useState<Attachment | null>(null);

  const { data, isLoading, error } = useQuery(recordQuery(entity, id));

  const { mutate: retag } = useMutation({
    mutationFn: ({ file, tag }: { file: Attachment; tag: AttachmentTag }) => api.put(`${BASE}/files/${file.id}`, { tag }),
    onSuccess: (_, { tag }) => { refreshAll(); toast({ title: `Etiqueta: ${tagInfo(tag).label}`, variant: "success" }); },
    onError: (err) => toast({ title: "Não foi possível trocar a etiqueta", description: errorMessage(err), variant: "destructive" }),
  });
  const { mutate: remove } = useMutation({
    mutationFn: (file: Attachment) => api.delete(`${BASE}/files/${file.id}/permanent`),
    onSuccess: (_, file) => { refreshAll(); toast({ title: `"${file.name}" excluído`, variant: "success" }); },
    onError: (err) => toast({ title: "Não foi possível excluir", description: errorMessage(err), variant: "destructive" }),
  });

  /** Um arquivo por vez; o grande vai direto ao armazenamento, em partes. O que falha fica na grade com o motivo. */
  const send = async (list: File[]) => {
    if (!data?.canWrite || !list.length) return;
    for (const [index, file] of list.entries()) {
      const item: Sending = { key: `${Date.now()}-${index}`, name: file.name, progress: 0, status: "enviando" };
      const patch = (change: Partial<Sending>) => setSending((current) => current.map((entry) => (entry.key === item.key ? { ...entry, ...change } : entry)));
      setSending((current) => [...current, item]);
      if (!file.size || file.size > data.directMaxBytes) { patch({ status: "erro", error: file.size ? `Passa de ${sizeText(data.directMaxBytes)}.` : "Arquivo vazio." }); continue; }
      try {
        if (file.size > data.maxBytes) {
          await uploadLarge(file, { entity, entityId: id }, (progress) => patch({ progress }), BASE);
        } else {
          const form = new FormData();
          form.append("file", file);
          await api.post(`${BASE}/${entity}/${id}`, form, { onUploadProgress: (event) => patch({ progress: event.total ? Math.round((event.loaded / event.total) * 100) : 0 }) });
        }
        setSending((current) => current.filter((entry) => entry.key !== item.key));
        refreshAll();
      } catch (err) {
        patch({ status: "erro", error: (err as { response?: unknown })?.response ? errorMessage(err) : (err as Error)?.message || "Não foi possível enviar." });
      }
    }
  };

  if (isLoading) {
    return (
      <div className="grid gap-4 p-5 sm:p-6">
        <DialogTitle className="sr-only">Carregando os anexos</DialogTitle>
        <Skeleton className="h-7 w-1/2" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">{[0, 1, 2, 3].map((key) => <Skeleton key={key} className="aspect-[4/3.6] w-full" />)}</div>
      </div>
    );
  }
  if (error || !data) {
    return <div className="p-6"><DialogTitle className="sr-only">Anexos</DialogTitle><p className="text-sm text-destructive">Não foi possível abrir os anexos: {errorMessage(error)}</p></div>;
  }

  const canWrite = data.canWrite;
  const total = data.files.length;
  const card = "group relative flex min-w-0 flex-col overflow-hidden rounded-card border bg-card text-left";
  return (
    <>
      <DialogHeader className="min-w-0 space-y-1 border-b px-5 py-4 pr-12 text-left sm:px-6 sm:text-left">
        <DialogTitle className="flex items-baseline gap-2">Anexos {!!total && <span className="text-sm font-normal text-muted-foreground tabular-nums">{total}</span>}</DialogTitle>
        <DialogDescription className="truncate">{data.record.label}</DialogDescription>
      </DialogHeader>

      <div
        className={cn("min-h-0 flex-1 overflow-y-auto p-4 transition-colors sm:p-6", dragging && "bg-primary/5")}
        onDragOver={(event) => { if (canWrite && event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
        onDrop={(event) => { if (!canWrite) return; event.preventDefault(); setDragging(false); send(Array.from(event.dataTransfer.files)); }}
      >
        <input ref={fileRef} type="file" multiple className="hidden" onChange={(event) => { send(Array.from(event.target.files ?? [])); event.target.value = ""; }} />

        {!total && !sending.length && !canWrite && <p className="text-sm text-muted-foreground">Nenhum anexo nesta conta.</p>}

        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {canWrite && (
            <li className="min-w-0">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className={cn("flex h-full min-h-40 w-full flex-col items-center justify-center gap-1.5 rounded-card border border-dashed px-3 text-center text-sm text-muted-foreground transition-colors hover:border-primary/60 hover:bg-muted/40",
                  dragging && "border-primary bg-primary/5 text-foreground")}
              >
                <Icon name="cloud-upload" className="h-6 w-6" />
                <span className="font-medium text-foreground">Adicionar</span>
                <span className="text-xs leading-snug"><span className="hidden sm:inline">Arraste aqui ou </span><span className="text-primary">escolha no computador</span></span>
              </button>
            </li>
          )}

          {sending.map((item) => (
            <li key={item.key} className={card} aria-live="polite">
              <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 bg-muted/60 px-4">
                {item.status === "enviando" ? (
                  <>
                    <span className="text-xs text-muted-foreground tabular-nums">Enviando {item.progress}%</span>
                    <div className="h-1 w-full rounded bg-muted"><div className="h-1 rounded bg-primary transition-all" style={{ width: `${item.progress}%` }} /></div>
                  </>
                ) : (
                  <>
                    <Icon name="circle-alert" className="h-6 w-6 text-red-600 dark:text-red-400" />
                    <span className="text-center text-xs leading-snug text-red-600 dark:text-red-400">{item.error}</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1 px-2.5 py-2">
                <span className="min-w-0 flex-1 truncate text-sm">{item.name}</span>
                {item.status === "erro" && (
                  <Tip text="Tirar da grade">
                    <Button type="button" variant="ghost" size="sm" className="h-7 w-7 shrink-0 p-0" aria-label={`Tirar ${item.name}`} onClick={() => setSending((current) => current.filter((entry) => entry.key !== item.key))}><Icon name="x" className="h-3.5 w-3.5" /></Button>
                  </Tip>
                )}
              </div>
            </li>
          ))}

          {data.files.map((file) => (
            <li key={file.id} className={card}>
              <button type="button" className="block w-full cursor-pointer" aria-label={`${file.inline ? "Ver" : "Baixar"} ${file.name}`} onClick={() => openFile(file, !file.inline, BASE)}>
                <Thumb file={file} />
              </button>
              <div className="flex min-w-0 items-start gap-1 px-2.5 pb-2 pt-2">
                <div className="min-w-0 flex-1">
                  <Tip text={file.name}>
                    <p className="line-clamp-2 break-words text-sm font-medium leading-snug">{file.name}</p>
                  </Tip>
                  <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <TagChip tag={file.tag} />
                    <span className="whitespace-nowrap text-[11px] text-muted-foreground tabular-nums">{sizeText(file.size)} · {dateBr(file.createdAt)}</span>
                  </div>
                  {!!file.versions?.length && <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{file.versions.length} {file.versions.length === 1 ? "versão anterior" : "versões anteriores"}</p>}
                </div>
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="ghost" size="sm" className="-mr-1 h-7 w-7 shrink-0 p-0" aria-label={`Ações de ${file.name}`}><Icon name="ellipsis" className="h-4 w-4" /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {file.inline && <DropdownMenuItem className="gap-2" onSelect={() => openFile(file, false, BASE)}><Icon name="eye" className="h-3.5 w-3.5" /> Ver</DropdownMenuItem>}
                    <DropdownMenuItem className="gap-2" onSelect={() => openFile(file, true, BASE)}><Icon name="download" className="h-3.5 w-3.5" /> Baixar</DropdownMenuItem>
                    {canWrite && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuSub>
                          <DropdownMenuSubTrigger className="gap-2"><Icon name="tag" className="h-3.5 w-3.5" /> Trocar etiqueta</DropdownMenuSubTrigger>
                          <DropdownMenuSubContent>
                            <DropdownMenuRadioGroup value={file.tag ?? "outro"} onValueChange={(value) => value !== file.tag && retag({ file, tag: value as AttachmentTag })}>
                              {ATTACHMENT_TAGS.map((item) => <DropdownMenuRadioItem key={item.value} value={item.value}>{item.label}</DropdownMenuRadioItem>)}
                            </DropdownMenuRadioGroup>
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuItem className="gap-2" onSelect={() => setRenaming(file)}><Icon name="text-cursor-input" className="h-3.5 w-3.5" /> Renomear</DropdownMenuItem>
                        <DropdownMenuItem className="gap-2" onSelect={() => setReplacing(file)}><Icon name="refresh-cw" className="h-3.5 w-3.5" /> Nova versão</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="gap-2 text-red-600 focus:text-red-600 dark:text-red-400" onSelect={() => setDeleting(file)}><Icon name="trash-2" className="h-3.5 w-3.5" /> Excluir</DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>
          ))}
        </ul>

        {data.related.map((group) => (
          <section key={`${group.entity}-${group.id}`} className="mt-6 grid gap-2">
            <p className="text-xs font-medium text-muted-foreground">Também desta conta, {group.entity === "service_order" ? "da OS" : "da proposta"} {group.label} (só leitura)</p>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {group.files.map((file) => (
                <li key={file.id} className={cn(card, "border-dashed")}>
                  <button type="button" className="block w-full cursor-pointer" aria-label={`${file.inline ? "Ver" : "Baixar"} ${file.name}`} onClick={() => openFile(file, !file.inline, BASE)}>
                    <Thumb file={file} />
                  </button>
                  <div className="flex min-w-0 items-center gap-1 px-2.5 py-2">
                    <Icon name="link" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <Tip text={file.name}><p className="line-clamp-2 min-w-0 flex-1 break-words text-sm leading-snug">{file.name}</p></Tip>
                    <Tip text="Baixar">
                      <Button type="button" variant="ghost" size="sm" className="-mr-1 h-7 w-7 shrink-0 p-0" aria-label={`Baixar ${file.name}`} onClick={() => openFile(file, true, BASE)}><Icon name="download" className="h-4 w-4" /></Button>
                    </Tip>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {renaming && (
        <NameDialog title="Renomear o anexo" description="Só o nome mostrado muda; o conteúdo continua o mesmo." label="Nome do arquivo" initial={renaming.name} confirm="Salvar"
          onSubmit={(name) => api.put(`${BASE}/files/${renaming.id}`, { name })} onClose={() => setRenaming(null)} />
      )}
      {replacing && <ReplaceDialog file={replacing} types={[]} maxBytes={data.maxBytes} directMaxBytes={data.directMaxBytes} base={BASE} onClose={() => setReplacing(null)} />}
      {deleting && (
        <ConfirmDialog open onOpenChange={(open) => { if (!open) setDeleting(null); }} title={`Excluir "${deleting.name}"?`}
          description="O arquivo sai desta conta e não pode ser recuperado." confirmLabel="Excluir"
          onConfirm={() => { remove(deleting); setDeleting(null); }} />
      )}
    </>
  );
}

/** A etiqueta sugerida antes do envio, igual à da API: XML é nota fiscal, conta de imposto é guia, o resto é "outro". */
export function suggestTag(file: File, taxKind?: string | null): AttachmentTag {
  if (/\.xml$/i.test(file.name) || /xml/i.test(file.type)) return "nota_fiscal";
  if (taxKind) return "guia_imposto";
  return "outro";
}

export interface PendingAttachment { key: string; file: File; tag: AttachmentTag }

/**
 * Anexos escolhidos numa conta que ainda vai ser salva: ficam numa fila, cada um
 * com a etiqueta, e sobem logo depois que a conta é criada (`sendPending`).
 */
export function PendingAttachments({ items, onChange, taxKind }: { items: PendingAttachment[]; onChange: (items: PendingAttachment[]) => void; taxKind?: string | null }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const add = (list: File[]) => onChange([...items, ...list.map((file, index) => ({ key: `${Date.now()}-${index}-${file.name}`, file, tag: suggestTag(file, taxKind) }))]);
  return (
    <div className="grid gap-2">
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); add(Array.from(event.dataTransfer.files)); }}
        className={cn("rounded-card border border-dashed px-3 py-3 text-center text-xs text-muted-foreground transition-colors hover:border-primary/60 hover:bg-muted/40", dragging && "border-primary bg-primary/5 text-foreground")}
      >
        <Icon name="cloud-upload" className="mx-auto mb-0.5 h-4 w-4" />
        Arraste ou <span className="text-primary">escolha arquivos</span>
      </button>
      <input ref={fileRef} type="file" multiple className="hidden" onChange={(event) => { add(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
      {items.map((item) => (
        <div key={item.key} className="grid gap-1 rounded-card border px-2.5 py-2 text-sm">
          <div className="flex items-center gap-2">
            <Icon name={fileIcon({ mimeType: item.file.type, fileName: item.file.name })} className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{item.file.name}</span>
            <Tip text="Tirar da lista">
              <Button type="button" variant="ghost" size="sm" className="h-7 w-7 p-0" aria-label={`Tirar ${item.file.name}`} onClick={() => onChange(items.filter((entry) => entry.key !== item.key))}><Icon name="x" className="w-3.5 h-3.5" /></Button>
            </Tip>
          </div>
          <Select name={item.key} options={ATTACHMENT_TAGS.map((tag) => ({ id: tag.value, name: tag.label }))} state={item.tag} modal
            onChange={(_, value) => onChange(items.map((entry) => (entry.key === item.key ? { ...entry, tag: (value || "outro") as AttachmentTag } : entry)))} />
        </div>
      ))}
    </div>
  );
}

/** Sobe a fila de anexos na conta recém-criada. Devolve os nomes que não subiram (a conta já está salva). */
export async function sendPending(entity: AttachmentEntity, id: number, items: PendingAttachment[]): Promise<string[]> {
  const failed: string[] = [];
  for (const item of items) {
    try {
      await uploadAttachment(entity, id, item.file, item.tag);
    } catch {
      failed.push(item.file.name);
    }
  }
  return failed;
}
