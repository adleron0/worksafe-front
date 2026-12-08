import StatusBadge from "@/components/general-components/StatusBadge";

/**
 * Boletim de medição por avanço (usabilidade 6.2): só ajuda, nunca trava.
 * O sistema avisa (tarefa na agenda) e deixa um rascunho pronto; o usuário
 * revisa, manda o PDF ou o link quando quiser e registra a aprovação do
 * cliente. Nada disso libera nem bloqueia o faturamento das parcelas.
 */

export type ProgressStatus = "rascunho" | "enviada" | "aprovada";

export interface ProgressLine {
  kind: "etapa" | "parcela";
  description: string;
  value: number;
  step?: number; weight?: number; prevPercent?: number; percent?: number; accPercent?: number; reportedPercent?: number | null;
  installmentId?: number; reason?: string;
}

export interface ProgressDecision { decision: string; manual: boolean; name: string; role?: string | null; note?: string | null; at: string }

export interface ProgressMeasurement {
  id: number; number: number; label: string; status: ProgressStatus; auto: boolean;
  periodStart: string | null; periodEnd: string | null; value: number; workPercent: number | null;
  lines: ProgressLine[]; installmentIds: number[]; notes: string | null;
  publicKey: string | null; sentAt: string | null; decidedAt: string | null; decision: ProgressDecision | null;
  createdAt: string; updatedAt: string;
}

export interface ProgressList { nextMeasurementAt: string | null; hasOrder: boolean; measurements: ProgressMeasurement[] }

export interface ProgressSuggestion {
  periodStart: string; periodEnd: string; rdoDate: string | null; order: { id: number; number: string } | null;
  steps: Array<{ step: number; title: string; weight: number; prevPercent: number; reportedPercent: number | null; accPercent: number }>;
  workPercent: number; prevWorkPercent: number;
  installments: Array<{ id: number; number: number; total: number; label: string; value: number; dueRule: string; workPercent: number | null; dueDate: string | null; billed: boolean; suggested: boolean; reason: string | null }>;
  value: number;
}

export const PROGRESS_KEY = "progressMeasurements";
export const progressPath = (contractId: number | string) => `contracts/${contractId}/progress-measurements`;

/** % físico da obra: média das etapas pesada pela duração (o mesmo da API). */
export function weightedPercent(rows: Array<{ weight?: number; accPercent?: number }>): number {
  const total = rows.reduce((sum, r) => sum + (r.weight ?? 1), 0);
  return total ? Math.round((rows.reduce((sum, r) => sum + (r.weight ?? 1) * Math.min(100, Math.max(0, r.accPercent ?? 0)), 0) / total) * 100) / 100 : 0;
}

const LABEL: Record<ProgressStatus, string> = { rascunho: "Rascunho", enviada: "Enviado", aprovada: "Aprovado pelo cliente" };

export function ProgressStatusBadge({ status }: { status: ProgressStatus }) {
  const tone = status === "aprovada" ? "success" : status === "enviada" ? "info" : "neutral";
  return <StatusBadge tone={tone} pulse={status === "rascunho"}>{LABEL[status] ?? status}</StatusBadge>;
}
