/**
 * Atalho "Avanço": X% por parcela, a cada Y% da obra (decisão D1 do teste de usabilidade).
 *
 * - Os marcos são os múltiplos de Y abaixo de 100, desde que o último intervalo até a
 *   conclusão não fique menor que Y; a conclusão (100%) é sempre o último marco.
 *   Ex.: a cada 30% → 30, 60 e 100 (o 90 deixaria um intervalo de 10%).
 * - Cada marco recebe X% do total. O que sobrar vai para a parcela da conclusão.
 * - Se X × nº de marcos passar de 100%, as parcelas param quando o total fecha
 *   (marcos que ficariam com 0% somem).
 *
 * Arquivo puro (sem React) para dar para testar com `node scripts/work-progress.test.mjs`.
 */

export interface WorkProgressPart {
  /** Fração do total (0–1). */
  percent: number;
  /** Marco da obra, em % (100 = conclusão). */
  workPercent: number;
  description: string;
}

const pct = (value: number) => String(value).replace(".", ",");

/** Marcos de obra a cada `step`%: os múltiplos de `step` com pelo menos `step`% até a conclusão, mais o 100. */
export const workMarks = (step: number): number[] => {
  const size = Math.min(100, Math.max(1, step));
  const count = Math.max(1, Math.floor(100 / size + 1e-9));
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? 100 : Math.round(size * (i + 1) * 100) / 100));
};

/**
 * Parcelas do atalho. `each` e `step` em pontos percentuais (30 = 30%).
 * As contas são em centésimos de ponto percentual, para a soma dar 100% exato.
 */
export const workProgressParts = (each: number, step: number): WorkProgressPart[] => {
  const marks = workMarks(step);
  const eachBp = Math.round(Math.min(100, Math.max(0, each)) * 100);
  let left = 10000;
  const parts: WorkProgressPart[] = [];
  marks.forEach((mark, i) => {
    const last = i === marks.length - 1;
    const bp = last ? left : Math.min(eachBp, left);
    left -= bp;
    if (bp <= 0) return;
    parts.push({
      percent: bp / 10000,
      workPercent: mark,
      description: mark === 100 ? "Na conclusão da obra (100%)" : `Ao atingir ${pct(mark)}% da obra`,
    });
  });
  return parts;
};

/** Prévia em uma linha: "30% aos 30% · 30% aos 60% · 40% na conclusão". */
export const workProgressPreview = (parts: WorkProgressPart[]): string =>
  parts.map((part) => `${pct(Math.round(part.percent * 10000) / 100)}% ${part.workPercent === 100 ? "na conclusão" : `aos ${pct(part.workPercent)}%`}`).join(" · ");
