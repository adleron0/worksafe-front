import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

/**
 * Tamanho da caixa do escritório.
 * - Padrão: cabe inteira na tela, sem rolar a página (mede o que sobra no
 *   <main> abaixo do cabeçalho, que pode quebrar em duas linhas).
 * - No computador dá para puxar a borda de baixo, a da direita ou o canto;
 *   o tamanho fica guardado neste navegador. "Caber na tela" volta ao padrão.
 * - No celular é sempre o padrão (arrastar ali é para olhar o escritório).
 */

const KEY = "bots.escritorio.tamanho";
const MIN_H = 360;
const MIN_W = 520;
type Size = { w: number | null; h: number | null };
export type Edge = "bottom" | "right" | "corner";

const read = (): Size => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return { w: Number(raw?.w) > 0 ? Number(raw.w) : null, h: Number(raw?.h) > 0 ? Number(raw.h) : null };
  } catch {
    return { w: null, h: null };
  }
};

export function useOfficeSize(wrap: RefObject<HTMLDivElement | null>, mobile: boolean) {
  const [size, setSize] = useState<Size>(read);
  const [fitH, setFitH] = useState(560);
  const drag = useRef<{ edge: Edge; x: number; y: number; w: number; h: number; max: number } | null>(null);

  useLayoutEffect(() => {
    const el = wrap.current;
    const main = el?.closest("main");
    if (!el || !main) return;
    const measure = () => {
      const offset = el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
      const pad = parseFloat(getComputedStyle(main).paddingBottom) || 0;
      setFitH(Math.max(MIN_H, Math.floor(main.clientHeight - offset - pad)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(main);
    // o cabeçalho quebra de linha em telas estreitas: muda onde a caixa começa
    Array.from(el.parentElement?.children ?? []).forEach((child) => { if (child !== el) observer.observe(child); });
    return () => observer.disconnect();
  }, [wrap]);

  const custom = !mobile && (size.w != null || size.h != null);
  const style: CSSProperties = mobile
    ? { height: fitH }
    : { height: Math.max(MIN_H, size.h ?? fitH), width: size.w != null ? Math.max(MIN_W, size.w) : undefined, maxWidth: "100%" };

  const start = useCallback((edge: Edge) => (event: ReactPointerEvent<HTMLElement>) => {
    const el = wrap.current;
    if (!el || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    drag.current = { edge, x: event.clientX, y: event.clientY, w: el.offsetWidth, h: el.offsetHeight, max: el.parentElement?.clientWidth ?? el.offsetWidth };
  }, [wrap]);

  const move = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const next: Size = { ...size };
    if (d.edge !== "right") next.h = Math.round(Math.max(MIN_H, d.h + event.clientY - d.y));
    if (d.edge !== "bottom") {
      const w = Math.round(Math.max(MIN_W, d.w + event.clientX - d.x));
      next.w = w >= d.max - 4 ? null : w; // encostou na largura toda: volta a acompanhar a página
    }
    setSize(next);
  }, [size]);

  const end = useCallback(() => {
    if (!drag.current) return;
    drag.current = null;
    setSize((current) => { localStorage.setItem(KEY, JSON.stringify(current)); return current; });
  }, []);

  const reset = useCallback(() => { localStorage.removeItem(KEY); setSize({ w: null, h: null }); }, []);

  const handle = (edge: Edge) => ({ onPointerDown: start(edge), onPointerMove: move, onPointerUp: end, onPointerCancel: end, onDoubleClick: reset });

  return { style, height: Number(style.height), custom, reset, handle, resizable: !mobile };
}
