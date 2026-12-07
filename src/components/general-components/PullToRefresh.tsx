import { RefObject, useEffect, useRef, useState } from "react";
import Icon from "@/components/general-components/Icon";
import { cn } from "@/lib/utils";

const TRIGGER = 70; // px puxados (já amortecidos) para recarregar
const MAX = 110;
const RESIST = 0.5; // o dedo anda 2, a bolinha anda 1

/** Algum contêiner entre o toque e a área de rolagem ainda não está no topo? Então o gesto é dele. */
function innerScrolled(target: EventTarget | null, root: HTMLElement) {
  let node = target instanceof Element ? target : null;
  while (node && node !== root) {
    if (node instanceof HTMLElement && node.scrollTop > 0) {
      const overflow = getComputedStyle(node).overflowY;
      if (overflow === "auto" || overflow === "scroll") return true;
    }
    node = node.parentElement;
  }
  return false;
}

/**
 * "Puxar para atualizar" no celular. O sistema rola dentro do <main> (o documento fica parado),
 * então o gesto nativo do navegador nunca dispara: este refaz o gesto com o dedo e recarrega a página.
 * Só vale para toque, com a área no topo e o gesto claramente vertical (o kanban desliza de lado).
 */
export default function PullToRefresh({ scrollRef, disabled }: { scrollRef: RefObject<HTMLElement>; disabled?: boolean }) {
  const [pull, setPull] = useState(0);
  const [reloading, setReloading] = useState(false);
  const gesture = useRef<{ x: number; y: number; active: boolean | null } | null>(null);
  const distance = useRef(0);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root || disabled || !window.matchMedia("(pointer: coarse)").matches) return;

    const reset = () => { gesture.current = null; distance.current = 0; setPull(0); };
    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1 || root.scrollTop > 0 || innerScrolled(event.target, root)) { gesture.current = null; return; }
      const touch = event.touches[0];
      gesture.current = { x: touch.clientX, y: touch.clientY, active: null };
    };
    const onMove = (event: TouchEvent) => {
      const current = gesture.current;
      if (!current) return;
      const touch = event.touches[0];
      const dx = touch.clientX - current.x;
      const dy = touch.clientY - current.y;
      if (current.active === null) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        // de lado ou para cima: não é puxar para atualizar
        current.active = dy > 0 && Math.abs(dy) > Math.abs(dx) * 1.5 && root.scrollTop <= 0;
        if (!current.active) { gesture.current = null; return; }
      }
      if (root.scrollTop > 0 || dy <= 0) { reset(); return; }
      if (event.cancelable) event.preventDefault();
      distance.current = Math.min(MAX, dy * RESIST);
      setPull(distance.current);
    };
    const onEnd = () => {
      if (!gesture.current?.active) { gesture.current = null; return; }
      if (distance.current >= TRIGGER) {
        setReloading(true);
        setPull(TRIGGER);
        window.location.reload();
        return;
      }
      reset();
    };

    root.addEventListener("touchstart", onStart, { passive: true });
    root.addEventListener("touchmove", onMove, { passive: false });
    root.addEventListener("touchend", onEnd);
    root.addEventListener("touchcancel", reset);
    return () => {
      root.removeEventListener("touchstart", onStart);
      root.removeEventListener("touchmove", onMove);
      root.removeEventListener("touchend", onEnd);
      root.removeEventListener("touchcancel", reset);
    };
  }, [scrollRef, disabled]);

  if (!pull && !reloading) return null;
  const ready = pull >= TRIGGER;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center" aria-live="polite">
      <div
        className={cn("mt-2 grid h-10 w-10 place-items-center rounded-full border bg-background shadow-md transition-colors", ready ? "text-primary" : "text-muted-foreground")}
        style={{ transform: `translateY(${pull}px)`, opacity: Math.min(1, pull / 40) }}
      >
        <Icon name="refresh-cw" className={cn("h-5 w-5", reloading && "animate-spin")} style={reloading ? undefined : { transform: `rotate(${pull * 3}deg)` }} />
        <span className="sr-only">{reloading ? "Atualizando a página" : ready ? "Solte para atualizar" : "Puxe para atualizar"}</span>
      </div>
    </div>
  );
}
