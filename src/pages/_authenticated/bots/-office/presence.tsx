import { useEffect, useRef } from "react";
import { useRouterState } from "@tanstack/react-router";
import { aiApi } from "../-shared/bots";

/**
 * Presença (escritório dos bots): cada tela logada avisa em que área está, a
 * cada 30 s e na troca de rota. A API guarda só a área (sem ids); quem marcou
 * "invisível" não aparece. Aba escondida não avisa (some depois de 90 s).
 */
export function PresenceBeat() {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const current = useRef(path);
  current.current = path;

  useEffect(() => {
    const beat = () => {
      if (document.visibilityState !== "visible") return;
      void aiApi.post("presence", { path: current.current }).catch(() => undefined);
    };
    // o primeiro aviso sai pelo efeito da rota, logo abaixo
    const timer = window.setInterval(beat, 30000);
    const onVisible = () => beat();
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, []);

  // trocou de tela: avisa já
  useEffect(() => {
    if (document.visibilityState === "visible") void aiApi.post("presence", { path }).catch(() => undefined);
  }, [path]);

  return null;
}
