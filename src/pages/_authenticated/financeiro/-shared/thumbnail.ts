/**
 * Miniatura de um anexo, feita no navegador: imagem reduzida ou a 1ª página do PDF.
 * Sai como JPEG em data URL (pequeno, sem endereço para liberar depois). Se o
 * arquivo não abrir (PDF com senha, imagem que o navegador não lê), devolve null
 * e a tela mostra o ícone do tipo.
 */
const WIDTH = 420;

/** Só vale a pena buscar o arquivo para a miniatura até este tamanho. */
export const THUMB_MAX_BYTES = 12 * 1024 * 1024;

export const canThumb = (file: { mimeType: string; size: number }) =>
  file.size > 0 && file.size <= THUMB_MAX_BYTES && (file.mimeType === "application/pdf" || /^image\/(png|jpe?g|webp|gif|bmp|avif)$/.test(file.mimeType));

function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("sem canvas");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

async function imageThumb(blob: Blob) {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, WIDTH / bitmap.width);
  const { canvas, context } = canvasOf(bitmap.width * scale, bitmap.height * scale);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

let pdfLib: Promise<typeof import("pdfjs-dist")> | null = null;
/** O leitor de PDF só é baixado quando aparece o primeiro PDF. */
function loadPdf() {
  pdfLib ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(([lib, worker]) => {
    lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  });
  return pdfLib;
}

async function pdfThumb(blob: Blob) {
  const lib = await loadPdf();
  const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  try {
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: WIDTH / page.getViewport({ scale: 1 }).width });
    const { canvas, context } = canvasOf(viewport.width, viewport.height);
    await page.render({ canvas, canvasContext: context, viewport }).promise;
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    await doc.destroy();
  }
}

export async function makeThumbnail(blob: Blob, mimeType: string): Promise<string | null> {
  try {
    return mimeType === "application/pdf" ? await pdfThumb(blob) : await imageThumb(blob);
  } catch {
    return null;
  }
}
