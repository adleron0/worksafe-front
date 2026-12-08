// Teste do atalho "Avanço" da proposta (X% por parcela, a cada Y% da obra).
// O front não tem runner de testes: rode com `node scripts/work-progress.test.mjs` (Node 22.18+ lê .ts).
import assert from "node:assert/strict";
import { workMarks, workProgressParts, workProgressPreview } from "../src/pages/_authenticated/comercial/_propostas/-workProgress.ts";

const cases = [];
const test = (name, fn) => cases.push([name, fn]);
const shape = (parts) => parts.map((p) => [Math.round(p.percent * 10000) / 100, p.workPercent]);
const sum = (parts) => Math.round(parts.reduce((s, p) => s + p.percent, 0) * 1e6) / 1e6;

test("marcos com passo 30 são 30, 60 e 100 (sem o 90)", () => assert.deepEqual(workMarks(30), [30, 60, 100]));
test("marcos com passo 20, 25, 50, 100, 33 e 40", () => {
  assert.deepEqual(workMarks(20), [20, 40, 60, 80, 100]);
  assert.deepEqual(workMarks(25), [25, 50, 75, 100]);
  assert.deepEqual(workMarks(50), [50, 100]);
  assert.deepEqual(workMarks(100), [100]);
  assert.deepEqual(workMarks(33), [33, 66, 100]);
  assert.deepEqual(workMarks(40), [40, 100]);
});
test("(30, 30) → 30% aos 30% · 30% aos 60% · 40% na conclusão", () => {
  const parts = workProgressParts(30, 30);
  assert.deepEqual(shape(parts), [[30, 30], [30, 60], [40, 100]]);
  assert.equal(workProgressPreview(parts), "30% aos 30% · 30% aos 60% · 40% na conclusão");
  assert.equal(parts[2].description, "Na conclusão da obra (100%)");
});
test("(20, 20) → cinco parcelas de 20%", () => assert.deepEqual(shape(workProgressParts(20, 20)), [[20, 20], [20, 40], [20, 60], [20, 80], [20, 100]]));
test("(50, 50) → 50% aos 50% · 50% na conclusão", () => assert.deepEqual(shape(workProgressParts(50, 50)), [[50, 50], [50, 100]]));
test("(25, 30) → o resto vai para a conclusão, não para a mobilização", () => {
  const parts = workProgressParts(25, 30);
  assert.deepEqual(shape(parts), [[25, 30], [25, 60], [50, 100]]);
  assert.equal(workProgressPreview(parts), "25% aos 30% · 25% aos 60% · 50% na conclusão");
});
test("X × marcos passa de 100%: limita e some o marco com 0%", () => {
  assert.deepEqual(shape(workProgressParts(40, 30)), [[40, 30], [40, 60], [20, 100]]);
  assert.deepEqual(shape(workProgressParts(60, 30)), [[60, 30], [40, 60]]);
});
test("percentual quebrado fecha 100% exato", () => {
  const parts = workProgressParts(33.33, 33);
  assert.deepEqual(shape(parts), [[33.33, 33], [33.33, 66], [33.34, 100]]);
  for (const [x, y] of [[30, 30], [20, 20], [25, 30], [7, 15], [12.5, 12], [1, 1]]) assert.equal(sum(workProgressParts(x, y)), 1, `(${x}, ${y})`);
});
test("nenhuma parcela de mobilização", () => assert.ok(workProgressParts(10, 25).every((p) => p.workPercent > 0)));

let failed = 0;
for (const [name, fn] of cases) {
  try { fn(); console.log(`✓ ${name}`); } catch (err) { failed++; console.log(`✗ ${name}\n  ${err.message}`); }
}
console.log(`\n${cases.length - failed} de ${cases.length} passaram`);
process.exit(failed ? 1 : 0);
