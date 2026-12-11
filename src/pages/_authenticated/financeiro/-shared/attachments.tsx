import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/services/api";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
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

/** Painel lateral "Anexos" de uma conta. Abre com `id`; fecha com `onClose`. */
export function AttachmentsSheet({ entity, id, onClose }: { entity: AttachmentEntity; id: number | null; onClose: () => void }) {
  return (
    <Sheet open={id != null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto p-4 sm:p-6">
        {id != null && <AttachmentsPanel entity={entity} id={id} />}
      </SheetContent>
    </Sheet>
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

  const { data, isLoading, error } = useQuery({
    queryKey: [FILES_KEY, "record", entity, id],
    queryFn: async () => (await api.get<AttachmentList>(`${BASE}/${entity}/${id}`)).data,
  });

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

  /** Um arquivo por vez; o grande vai direto ao armazenamento, em partes. O que falha fica na lista com o motivo. */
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

  if (isLoading) return <div className="grid gap-3"><SheetTitle className="sr-only">Carregando os anexos</SheetTitle><Skeleton className="h-8 w-2/3" /><Skeleton className="h-20 w-full" /><Skeleton className="h-32 w-full" /></div>;
  if (error || !data) return <><SheetTitle className="sr-only">Anexos</SheetTitle><p className="text-sm text-destructive">Não foi possível abrir os anexos: {errorMessage(error)}</p></>;

  const canWrite = data.canWrite;
  const action = "h-8 w-8 p-0";
  return (
    <div className="grid gap-4">
      <SheetHeader className="pr-6 space-y-1 text-left">
        <SheetTitle>Anexos</SheetTitle>
        <SheetDescription className="truncate">{data.record.label}</SheetDescription>
      </SheetHeader>

      {canWrite && (
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); send(Array.from(event.dataTransfer.files)); }}
          className={cn("rounded-card border border-dashed px-4 py-5 text-center text-sm text-muted-foreground transition-colors hover:border-primary/60 hover:bg-muted/40", dragging && "border-primary bg-primary/5 text-foreground")}
        >
          <Icon name="cloud-upload" className="mx-auto mb-1 h-5 w-5" />
          Arraste arquivos ou <span className="text-primary underline-offset-2 hover:underline">escolha no computador</span>
          <span className="block text-xs">PDF, imagem, planilha, XML · vários de uma vez</span>
        </button>
      )}
      <input ref={fileRef} type="file" multiple className="hidden" onChange={(event) => { send(Array.from(event.target.files ?? [])); event.target.value = ""; }} />

      {!!sending.length && (
        <div className="grid gap-2" aria-live="polite">
          {sending.map((item) => (
            <div key={item.key} className="text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate">{item.name}</span>
                {item.status === "enviando" ? <span className="shrink-0 text-xs text-muted-foreground">{item.progress}%</span>
                  : <button type="button" className="shrink-0 text-xs underline text-muted-foreground" onClick={() => setSending((current) => current.filter((entry) => entry.key !== item.key))}>fechar</button>}
              </div>
              {item.status === "enviando" && <div className="mt-1 h-1 rounded bg-muted"><div className="h-1 rounded bg-primary transition-all" style={{ width: `${item.progress}%` }} /></div>}
              {item.error && <p className="text-xs text-red-600 dark:text-red-400">{item.error}</p>}
            </div>
          ))}
        </div>
      )}

      {!data.files.length && !sending.length && <p className="text-sm text-muted-foreground">Nenhum anexo nesta conta.</p>}

      {!!data.files.length && (
        <ul className="divide-y rounded-card border">
          {data.files.map((file) => {
            const tag = tagInfo(file.tag);
            return (
              <li key={file.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <Icon name={fileIcon(file)} className="h-5 w-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <button type="button" className="min-w-0 truncate text-left font-medium hover:underline" onClick={() => openFile(file, !file.inline, BASE)}>{file.name}</button>
                    <span className={cn("shrink-0 rounded-chip px-1.5 py-px text-[11px]", file.tag === "comprovante" ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200" : "bg-muted text-muted-foreground")}>{tag.label}</span>
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {sizeText(file.size)}{file.uploadedBy ? ` · ${file.uploadedBy}` : ""} · {dateBr(file.createdAt)}
                    {!!file.versions?.length && ` · ${file.versions.length} ${file.versions.length === 1 ? "versão anterior" : "versões anteriores"}`}
                  </p>
                </div>
                <div className="flex shrink-0 items-center">
                  {file.inline && <Tip text="Ver"><Button type="button" variant="ghost" size="sm" className={action} aria-label={`Ver ${file.name}`} onClick={() => openFile(file, false, BASE)}><Icon name="eye" className="w-4 h-4" /></Button></Tip>}
                  <Tip text="Baixar"><Button type="button" variant="ghost" size="sm" className={action} aria-label={`Baixar ${file.name}`} onClick={() => openFile(file, true, BASE)}><Icon name="download" className="w-4 h-4" /></Button></Tip>
                  {canWrite && (
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger asChild>
                        <Button type="button" variant="ghost" size="sm" className={action} aria-label={`Ações de ${file.name}`}><Icon name="ellipsis" className="w-4 h-4" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuSub>
                          <DropdownMenuSubTrigger className="gap-2"><Icon name="tag" className="w-3.5 h-3.5" /> Trocar etiqueta</DropdownMenuSubTrigger>
                          <DropdownMenuSubContent>
                            <DropdownMenuRadioGroup value={file.tag ?? "outro"} onValueChange={(value) => value !== file.tag && retag({ file, tag: value as AttachmentTag })}>
                              {ATTACHMENT_TAGS.map((item) => <DropdownMenuRadioItem key={item.value} value={item.value}>{item.label}</DropdownMenuRadioItem>)}
                            </DropdownMenuRadioGroup>
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                        <DropdownMenuItem className="gap-2" onSelect={() => setRenaming(file)}><Icon name="text-cursor-input" className="w-3.5 h-3.5" /> Renomear</DropdownMenuItem>
                        <DropdownMenuItem className="gap-2" onSelect={() => setReplacing(file)}><Icon name="refresh-cw" className="w-3.5 h-3.5" /> Nova versão</DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="gap-2 text-red-600 focus:text-red-600 dark:text-red-400" onSelect={() => setDeleting(file)}><Icon name="trash-2" className="w-3.5 h-3.5" /> Excluir</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {data.related.map((group) => (
        <div key={`${group.entity}-${group.id}`} className="grid gap-1">
          <p className="text-xs font-medium text-muted-foreground">Também desta conta, {group.entity === "service_order" ? "da OS" : "da proposta"} {group.label} (só leitura)</p>
          <ul className="divide-y rounded-card border border-dashed">
            {group.files.map((file) => (
              <li key={file.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <Icon name="link" className="h-4 w-4 shrink-0 text-muted-foreground" />
                <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => openFile(file, !file.inline, BASE)}>{file.name}</button>
                <Tip text="Baixar"><Button type="button" variant="ghost" size="sm" className={action} aria-label={`Baixar ${file.name}`} onClick={() => openFile(file, true, BASE)}><Icon name="download" className="w-4 h-4" /></Button></Tip>
              </li>
            ))}
          </ul>
        </div>
      ))}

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
    </div>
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
