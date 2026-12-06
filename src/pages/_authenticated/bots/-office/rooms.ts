import { pageLabelFor, pagesForPath } from "../-shared/pages";

/**
 * Salas do escritório fora do motor 3D (o motor é baixado só ao abrir a
 * tela; este arquivo é leve). Página do sistema → sala do colega.
 */

export const ROOM_NAME: Record<string, string> = {
  dir: "Diretoria", com: "Comercial", fin: "Financeiro e fiscal", rh: "RH e DP", copa: "Copa", ope: "Operação e obras", alm: "Almoxarifado",
  reu: "Sala de reunião", tre: "Sala de treinamento", est: "Estúdio", rec: "Recepção", sua: "Sua sala", age: "Agenda",
};

/** sala fixa de cada bot padrão (os criados na tela vão para o anexo ou para a reunião) */
export const BOT_ROOM: Record<string, string> = {
  gestao: "dir", comercial: "com", financeiro: "fin", fiscal: "fin", rh: "rh", operacao: "ope", suprimentos: "alm", treinamentos: "tre", marketing: "est",
};

/** salas próprias que cabem no anexo do escritório (passando disso, o bot senta na reunião) */
export const ANNEX_MAX = 6;

const PAGE_ROOM: Record<string, string> = {
  home: "dir", arquivos: "copa", comercial: "com", propostas: "com", negociacoes: "com", contratos: "com", clientes: "com",
  servicos: "ope", alocacao: "rh", treinamentos: "tre", turmas: "tre", divulgacao: "tre", financeiro: "fin", faturar: "fin", fiscal: "fin", rh: "rh",
  estoque: "alm", compras: "alm", equipamentos: "alm", locacoes: "alm", blog: "est", site: "est",
};
const PREFIX_ROOM: Array<[string, string]> = [
  ["/conversas", "com"], ["/fiscal", "fin"], ["/bots", "reu"], ["/suprimentos", "alm"], ["/servicos", "ope"], ["/dashboard", "dir"], ["/treinamentos", "tre"],
];

/** Em que sala o colega aparece, pela área que está usando (sem área conhecida: na copa). */
export function roomOfPath(path: string): string {
  const page = pagesForPath(path).pop();
  if (page && PAGE_ROOM[page.key]) return PAGE_ROOM[page.key];
  for (const [prefix, room] of PREFIX_ROOM) if (path === prefix || path.startsWith(`${prefix}/`)) return room;
  return "copa";
}

/** Nome da área para o cartão do colega (só a área, nunca o registro). */
export const areaLabel = (path: string) => pageLabelFor(path) ?? ROOM_NAME[roomOfPath(path)];
