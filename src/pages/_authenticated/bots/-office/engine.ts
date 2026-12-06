import * as THREE from "three";
import type { BotStatus } from "../-shared/avatar";
import { faceLayers } from "../-shared/avatar";
import { ANNEX_MAX, BOT_ROOM } from "./rooms";

/**
 * Motor do escritório virtual: prédio, salas, cidade e os bots andando.
 * Não sabe nada da API: recebe o estado de cada bot (sync) e devolve cliques.
 * Ninguém anda à toa: o bot só sai da mesa com um motivo de verdade (falar com
 * um colega, reunião com vários, atender no balcão ou levar algo para a Sua sala).
 */

export type ActKind = "idle" | "read" | "draft" | "wait" | "error" | "lock";
export interface OfficeBot {
  id: number;
  key: string;
  name: string;
  role: string;
  look: string;
  /** a pessoa pode usar o bot (usar_bot_<key>); sem isso a sala fica fosca e o bot "Ocupado" */
  allowed: boolean;
  kind: ActKind;
  text: string;
  /** posição na fila de aprovação da Sua sala (0 = primeiro), ou null */
  queue: number | null;
  /** atendendo um cliente das Conversas agora: fica no balcão da recepção */
  post?: "reception" | null;
  /** criados na tela: sala própria no anexo ou lugar na reunião */
  office?: { room: "propria" | "reuniao"; name: string | null } | null;
}
/** sala própria no anexo de um bot criado na tela (até ANNEX_MAX; os demais sentam na reunião) */
export interface AnnexRoom { id: number; name: string; look: string }
/** colega online (boneco com iniciais) na sala da área que está usando */
export interface OfficePerson { id: number; initials: string; name: string; color: string; room: string }
/** cliente esperando resposta nas Conversas (recepção) */
export interface OfficeVisitor { id: number; name: string }
export type BubbleTone = "info" | "ok" | "warn";
export interface OfficeHandlers {
  onBot: (id: number) => void;
  onPile: () => void;
  onPerson?: (id: number) => void;
  onVisitor?: (id: number) => void;
}
export interface Office {
  sync: (bots: OfficeBot[], pending: number) => void;
  /** passo de verdade da execução: só a conversa com um colega tira o bot da mesa */
  step: (botId: number, tool: string | null, colleague?: string | null) => void;
  /** balão em cima do bot por alguns segundos */
  say: (botId: number, text: string, tone?: BubbleTone, ms?: number) => void;
  /** pulinho (ação confirmada) */
  cheer: (botId: number) => void;
  /** pedido novo: volta para a mesa se estiver parado fora dela */
  summon: (botId: number) => void;
  setPeople: (people: OfficePerson[]) => void;
  setVisitors: (visitors: OfficeVisitor[], extra: number) => void;
  /** posição do bot na tela (px, relativo ao quadro), para o balão de resposta em React */
  screenOf: (botId: number) => { x: number; y: number } | null;
  dispose: () => void;
}

interface P2 { x: number; z: number }
interface Room { k: string; n: string; x: [number, number]; z: [number, number]; row: 1 | 2 | 3; cx: number; cz: number }

/** sala fixa de cada bot padrão; os criados na tela ganham sala no anexo (ou sentam na reunião) */
export const ROOM_OF = BOT_ROOM;
/** sala com duas mesas lado a lado: deslocamento (x) de cada bot a partir do meio */
const SEAT_DX: Record<string, number> = { financeiro: -0.95, fiscal: 0.95 };
const TWO_DESKS: Record<string, string[]> = { fin: ["financeiro", "fiscal"] };
const DESK_ROOMS = ["dir", "com", "fin", "rh", "ope", "alm", "tre", "est"];

const BASE_ROOMS: Room[] = ([
  { k: "dir", n: "Diretoria", x: [-10, -6], z: [-6, -2.4], row: 1 },
  { k: "com", n: "Comercial", x: [-6, -2], z: [-6, -2.4], row: 1 },
  { k: "fin", n: "Financeiro e fiscal", x: [-2, 2], z: [-6, -2.4], row: 1 },
  { k: "rh", n: "RH e DP", x: [2, 6], z: [-6, -2.4], row: 1 },
  { k: "copa", n: "Copa", x: [6, 10], z: [-6, -2.4], row: 1 },
  { k: "ope", n: "Operação e obras", x: [-10, -6], z: [-1.2, 2.4], row: 2 },
  { k: "alm", n: "Almoxarifado", x: [-6, -2], z: [-1.2, 2.4], row: 2 },
  { k: "reu", n: "Sala de reunião", x: [-2, 2], z: [-1.2, 2.4], row: 2 },
  { k: "tre", n: "Sala de treinamento", x: [2, 6], z: [-1.2, 2.4], row: 2 },
  { k: "est", n: "Estúdio", x: [6, 10], z: [-1.2, 2.4], row: 2 },
  { k: "rec", n: "Recepção", x: [-10, -2], z: [3.6, 6.6], row: 3 },
  { k: "sua", n: "Sua sala", x: [-2, 6], z: [3.6, 6.6], row: 3 },
  { k: "age", n: "Agenda", x: [6, 10], z: [3.6, 6.6], row: 3 },
] as Omit<Room, "cx" | "cz">[]).map((r) => ({ ...r, cx: (r.x[0] + r.x[1]) / 2, cz: (r.z[0] + r.z[1]) / 2 }));
/** anexo à direita do prédio: colunas de 4 de largura, duas salas por coluna (fileiras 1 e 2) */
const ANNEX_W = 4;
const annexKey = (id: number) => `bot:${id}`;
const annexCols = (n: number) => Math.ceil(Math.min(n, ANNEX_MAX) / 2);
const annexRoom = (i: number, name: string, id: number): Room => {
  const col = Math.floor(i / 2), row = (i % 2) + 1 as 1 | 2;
  const x: [number, number] = [10 + col * ANNEX_W, 10 + (col + 1) * ANNEX_W];
  const z: [number, number] = row === 1 ? [-6, -2.4] : [-1.2, 2.4];
  return { k: annexKey(id), n: name, x, z, row, cx: (x[0] + x[1]) / 2, cz: (z[0] + z[1]) / 2 };
};
const ZONE: Record<string, string> = {
  dir: "#c0563f", com: "#149E5E", fin: "#3A84EE", rh: "#d94f8a", copa: "#e0a01c", ope: "#F0861A", alm: "#7f8a94",
  reu: "#3A84EE", tre: "#149E5E", est: "#8a5cf6", rec: "#e0a01c", sua: "#149E5E", age: "#149E5E",
};
/** lugares em volta da mesa de reunião (bots criados na tela) */
const MEET_ANGLES = [0.5, 1.3, 2.1, 3.7, 4.5, 5.3];
/** fila de aprovação dentro da Sua sala, perto da porta */
const SPOTS: [number, number][] = [[3.6, 4.15], [4.55, 4.15], [5.45, 4.15], [5.45, 5.1], [5.45, 6.0], [4.55, 6.0]];
const ANG = 0.32;
const FR = 6.5;

const ICON_COLOR: Record<string, string> = { read: "#185fa5", draft: "#17703f", wait: "#854f0b", error: "#a32d2d", idle: "#5f5e5a", lock: "#5f5e5a" };
const EYES_OF: Record<ActKind, BotStatus> = { idle: "disponivel", read: "trabalhando", draft: "trabalhando", wait: "aguardando", error: "sem_chave", lock: "desligado" };

const wrapA = (a: number) => ((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;

export function createOffice(wrap: HTMLElement, handlers: OfficeHandlers, annex: AnnexRoom[] = []): Office | null {
  // salas do anexo (bots criados na tela com sala própria) e o quanto o prédio cresce para a direita
  const ANNEX = annex.slice(0, ANNEX_MAX);
  const XR = annexCols(ANNEX.length) * ANNEX_W;
  const ANNEX_ROOMS = ANNEX.map((item, i) => annexRoom(i, item.name, item.id));
  const ROOMS: Room[] = [...BASE_ROOMS, ...ANNEX_ROOMS];
  const RM: Record<string, Room> = Object.fromEntries(ROOMS.map((r) => [r.k, r]));
  const annexColor = new Map(ANNEX.map((item) => [annexKey(item.id), faceLayers(item.look).color]));
  const zone = (k: string) => ZONE[k] ?? annexColor.get(k) ?? "#149E5E";
  let R: THREE.WebGLRenderer;
  try {
    R = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    return null;
  }
  // mesma leitura de cores do protótipo (sem conversão sRGB → linear)
  THREE.ColorManagement.enabled = false;
  R.outputColorSpace = THREE.LinearSRGBColorSpace;
  const WW = () => Math.max(320, wrap.clientWidth || 900);
  const HH = () => wrap.clientHeight || 560;
  R.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  R.setSize(WW(), HH());
  R.shadowMap.enabled = true;
  R.shadowMap.type = THREE.PCFSoftShadowMap;
  // sombra só dos móveis e prédios, calculada uma vez (os bots têm a sombra redonda)
  R.shadowMap.autoUpdate = false;
  R.domElement.style.display = "block";
  wrap.prepend(R.domElement);

  const S = new THREE.Scene();
  let asp = WW() / HH();
  const cam = new THREE.OrthographicCamera(-FR * asp, FR * asp, FR, -FR, 0.1, 100);
  cam.position.set(24 * Math.sin(ANG), 22, 24 * Math.cos(ANG));
  cam.lookAt(0, 0, -0.75);
  // enquadra o prédio inteiro (qualquer proporção de tela): projeta os cantos e ajusta a câmera
  const corner = new THREE.Vector3();
  // celular: câmera mais perto, com arraste para os lados (panX em unidades da câmera)
  const compact = () => WW() < 640;
  const ZOOM = 1.8;
  let panX = 0, panRoom = 0;
  const fit = () => {
    asp = WW() / HH();
    cam.updateMatrixWorld();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const x of [-10.5, 10.5 + XR]) for (const y of [0, 2.7]) for (const z of [-6.3, 6.9]) {
      corner.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
      minX = Math.min(minX, corner.x); maxX = Math.max(maxX, corner.x);
      minY = Math.min(minY, corner.y); maxY = Math.max(maxY, corner.y);
    }
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    let hw = ((maxX - minX) / 2) * 1.03, hh = ((maxY - minY) / 2) * 1.05;
    if (hw / hh > asp) hh = hw / asp; else hw = hh * asp;
    let ox = 0;
    if (compact()) {
      const full = hw;
      hw /= ZOOM; hh /= ZOOM;
      panRoom = Math.max(0, full - hw);
      panX = Math.max(-panRoom, Math.min(panRoom, panX));
      ox = panX;
    } else { panX = 0; panRoom = 0; }
    cam.left = cx + ox - hw; cam.right = cx + ox + hw; cam.top = cy + hh; cam.bottom = cy - hh;
    cam.updateProjectionMatrix();
    R.setSize(WW(), HH());
  };
  fit();
  const resize = new ResizeObserver(fit);
  resize.observe(wrap);

  // luzes: o three novo mede a luz fisicamente; × π devolve o brilho do protótipo
  S.add(new THREE.HemisphereLight(0xffffff, 0xc9bda6, 0.5 * Math.PI));
  S.add(new THREE.AmbientLight(0xfff4e6, 0.1 * Math.PI));
  const sun = new THREE.DirectionalLight(0xfff1dc, 0.68 * Math.PI);
  sun.position.set(-8, 16, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 14, bottom: -14 });
  sun.shadow.camera.updateProjectionMatrix();
  S.add(sun);

  // ------------------------------------------------ ajudantes
  type Mat = THREE.Material | number;
  const M = (c: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o });
  const mat = (c: Mat) => (typeof c === "number" ? M(c) : c);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D = S, shadow = true) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = shadow;
    p.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, c: Mat, x: number, y: number, z: number, p?: THREE.Object3D, shadow = true) => add(new THREE.BoxGeometry(w, h, d), mat(c), x, y, z, p, shadow);
  const cyl = (r1: number, r2: number, h: number, c: Mat, x: number, y: number, z: number, seg = 20, p?: THREE.Object3D, shadow = true) => add(new THREE.CylinderGeometry(r1, r2, h, seg), mat(c), x, y, z, p, shadow);
  const sph = (r: number, c: Mat, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, p?: THREE.Object3D) => {
    const m = add(new THREE.SphereGeometry(r, 14, 10), mat(c), x, y, z, p);
    m.scale.set(sx, sy, sz);
    return m;
  };
  const ctex = (w: number, h: number, draw: (x: CanvasRenderingContext2D, w: number, h: number) => void, rx = 1, ry = 1) => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    draw(c.getContext("2d")!, w, h);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = 8;
    return t;
  };
  const woodT = (base: string, rx: number, ry: number) => ctex(256, 256, (x, w) => {
    x.fillStyle = base; x.fillRect(0, 0, w, w);
    for (let i = 0; i < 8; i++) {
      const y = i * 32;
      x.fillStyle = `rgba(90,50,20,${0.02 + ((i * 37) % 5) * 0.012})`; x.fillRect(0, y, w, 32);
      x.fillStyle = "rgba(90,50,20,.22)"; x.fillRect(0, y, w, 2); x.fillRect((i * 97) % 256, y, 2, 32); x.fillRect((i * 97 + 128) % 256, y, 2, 32);
    }
  }, rx, ry);
  const tileT = (base: string, line: string, n: number, rx: number, ry: number) => ctex(256, 256, (x, w, h) => {
    x.fillStyle = base; x.fillRect(0, 0, w, h);
    x.strokeStyle = line; x.lineWidth = 3;
    for (let i = 0; i <= n; i++) { const p = (i * w) / n; x.beginPath(); x.moveTo(p, 0); x.lineTo(p, h); x.moveTo(0, p); x.lineTo(w, p); x.stroke(); }
  }, rx, ry);
  const checkT = (a: string, b: string, rx: number, ry: number) => ctex(128, 128, (x, w, h) => { x.fillStyle = a; x.fillRect(0, 0, w, h); x.fillStyle = b; x.fillRect(0, 0, 64, 64); x.fillRect(64, 64, 64, 64); }, rx, ry);
  const carpetT = (a: string, b: string, rx: number, ry: number) => ctex(128, 128, (x, w, h) => {
    x.fillStyle = a; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 500; i++) { x.fillStyle = b; x.fillRect(((i * 73) % 128) + ((i * 7) % 3), (i * 131) % 128, 2, 2); }
    x.strokeStyle = b; x.lineWidth = 2;
    for (let i = 0; i < w; i += 16) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 16, h); x.stroke(); }
  }, rx, ry);
  const TM = (t: THREE.Texture, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, ...o });
  const WALL = 0xfbf8f2, WOOD = 0xdcb68c;
  const GLASS = new THREE.MeshStandardMaterial({ color: 0xcdeefa, transparent: true, opacity: 0.22, roughness: 0.05, depthWrite: false });
  const RAIL = M(0xffffff, { roughness: 0.4 });
  const X0 = (r: Room) => r.x[0], X1 = (r: Room) => r.x[1], Z0 = (r: Room) => r.z[0], Z1 = (r: Room) => r.z[1];

  // ------------------------------------------------ chão, salas e paredes
  const floorTex = (text: string, gold = false) => {
    const c = document.createElement("canvas");
    c.width = 512; c.height = 96;
    const x = c.getContext("2d")!;
    x.font = "700 40px system-ui,sans-serif";
    const w = Math.min(500, x.measureText(text).width + 44);
    x.fillStyle = gold ? "rgba(43,30,18,.94)" : "rgba(255,255,255,.92)"; x.strokeStyle = gold ? "#d4af37" : "#e2d9c8"; x.lineWidth = gold ? 5 : 3;
    x.beginPath(); x.roundRect(4, 10, w, 72, 18); x.fill(); x.stroke();
    x.fillStyle = gold ? "#f3d27a" : "#4a4740"; x.fillText(text, 26, 61, 460);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 8;
    return t;
  };
  const asphT = ctex(256, 256, (x, w, h) => {
    x.fillStyle = "#6d727a"; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 3000; i++) { x.fillStyle = ["#666b73", "#757a82", "#61666d"][i % 3]; x.fillRect((i * 97) % 256, (i * 57 + (i >> 4)) % 256, 2, 2); }
  }, 24, 18);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80 + XR * 2, 60), TM(asphT));
  ground.rotation.x = -Math.PI / 2; ground.position.set(XR / 2, -0.26, 0); ground.receiveShadow = true;
  S.add(ground);
  box(21.2 + XR, 0.3, 13.6, 0xffffff, XR / 2, -0.25, 0.3);
  box(20.6 + XR, 0.2, 13, TM(tileT("#eceae4", "#dedad1", 4, 10 + XR / 2, 6)), XR / 2, -0.1, 0.3);
  const FLO: Record<string, THREE.Material> = {
    dir: TM(woodT("#7a4a2e", 2, 2)), com: TM(woodT("#dfb98c", 2, 2)), fin: TM(tileT("#f2f4f6", "#dfe3e8", 4, 2, 2)), rh: TM(woodT("#d9b088", 2, 2)),
    copa: TM(checkT("#f5ecdc", "#e6d7bd", 4, 4)), ope: TM(woodT("#cfa274", 2, 2)), alm: TM(tileT("#dfe1e3", "#c9cdd1", 3, 2, 2)), reu: TM(carpetT("#4f78b5", "#5b85c2", 3, 3)),
    tre: TM(woodT("#e2c095", 2, 2)), est: TM(carpetT("#7a64b8", "#8670c4", 3, 3)), rec: TM(tileT("#f6efe2", "#e7dcc7", 4, 4, 3)), sua: TM(woodT("#d3a676", 4, 3)),
    age: TM(carpetT("#5aa37a", "#66b086", 3, 3)),
  };
  // piso das salas do anexo: carpete no tom do rosto do bot
  ANNEX_ROOMS.forEach((r) => {
    const c = new THREE.Color(zone(r.k));
    FLO[r.k] = TM(carpetT(`#${c.clone().lerp(new THREE.Color(0xffffff), 0.55).getHexString()}`, `#${c.clone().lerp(new THREE.Color(0xffffff), 0.42).getHexString()}`, 3, 3));
  });
  ROOMS.forEach((r) => {
    const w = r.x[1] - r.x[0], d = r.z[1] - r.z[0];
    box(w - 0.06, 0.02, d - 0.06, FLO[r.k], r.cx, 0.01, r.cz);
    // diretoria: friso dourado mais largo (a sala do diretor se destaca)
    const gold = r.k === "dir";
    const zm = gold ? M(0xd4af37, { roughness: 0.3, metalness: 0.6 }) : M(new THREE.Color(zone(r.k)).getHex(), { roughness: 0.6 });
    const t = gold ? 0.1 : 0.05;
    ([[w - 0.5, t, r.cx, r.z[0] + 0.25], [w - 0.5, t, r.cx, r.z[1] - 0.25], [t, d - 0.5, r.x[0] + 0.25, r.cz], [t, d - 0.5, r.x[1] - 0.25, r.cz]] as const)
      .forEach(([a, b, x, z]) => box(a, 0.012, b, zm, x, 0.03, z));
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.49), new THREE.MeshBasicMaterial({ map: floorTex(r.n, gold), transparent: true, depthWrite: false }));
    lab.rotation.x = -Math.PI / 2;
    lab.position.set(r.x[0] + 1.6, 0.04, r.z[1] - 0.52);
    S.add(lab);
  });
  box(20.6 + XR, 2.6, 0.2, WALL, XR / 2, 1.3, -6.1); box(0.2, 2.6, 13, WALL, -10.3, 1.3, 0.3);
  box(20.6 + XR, 0.18, 0.24, 0xc9a27a, XR / 2, 0.09, -6.0); box(0.24, 0.18, 13, 0xc9a27a, -10.2, 0.09, 0.3);
  const SKY = M(0xbfe6f7, { roughness: 0.1, metalness: 0.1, emissive: 0x5a8fa8, emissiveIntensity: 0.25 });
  // janelas do fundo (na diretoria, no lugar da janela, a placa dourada e um quadro grande); o anexo também ganha
  [-4, 4, 8, ...ANNEX_ROOMS.filter((r) => r.row === 1).map((r) => r.cx)].forEach((x) => { box(1.9, 1.1, 0.05, 0xffffff, x, 1.75, -5.99); box(1.75, 0.95, 0.05, SKY, x, 1.75, -5.96); box(0.05, 0.95, 0.06, 0xffffff, x, 1.75, -5.94); });
  [-4, -0.3, 3.5].forEach((z) => { box(0.05, 1.1, 1.9, 0xffffff, -10.19, 1.75, z); box(0.05, 0.95, 1.75, SKY, -10.16, 1.75, z); });
  const art = (x: number, y: number, z: number, c1: string, c2: string) => {
    const g = new THREE.Group(); g.position.set(x, y, z); S.add(g);
    box(0.62, 0.46, 0.04, 0x3b3b3b, 0, 0, 0, g);
    const t = ctex(64, 48, (c) => { c.fillStyle = c1; c.fillRect(0, 0, 64, 48); c.fillStyle = c2; c.beginPath(); c.arc(22, 30, 14, 0, 7); c.fill(); c.fillStyle = "#fff8"; c.fillRect(36, 8, 20, 30); });
    box(0.54, 0.38, 0.02, TM(t), 0, 0, 0.025, g);
  };
  art(0, 1.8, -5.98, "#f4c86a", "#e5473a"); art(-6, 1.8, -5.98, "#9fd3e8", "#149E5E"); art(6, 1.8, -5.98, "#f7d9e3", "#8a5cf6");
  // divisórias de vidro com porta
  const H = 1.05;
  const pane = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05) return;
    const g = new THREE.Mesh(new THREE.BoxGeometry(len, H, 0.04), GLASS);
    g.position.set((x0 + x1) / 2, H / 2, (z0 + z1) / 2);
    g.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    S.add(g);
    const t = new THREE.Mesh(new THREE.BoxGeometry(len, 0.05, 0.06), RAIL);
    t.position.set((x0 + x1) / 2, H, (z0 + z1) / 2);
    t.rotation.y = g.rotation.y;
    S.add(t);
  };
  const edge = (x0: number, z0: number, x1: number, z1: number, gap: number | null = null) => {
    if (gap == null) return pane(x0, z0, x1, z1);
    const L = Math.hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L, a = gap - 0.55, b = gap + 0.55;
    pane(x0, z0, x0 + ux * a, z0 + uz * a);
    pane(x0 + ux * b, z0 + uz * b, x1, z1);
  };
  ROOMS.forEach((r) => {
    const [a, b] = r.x, [c, d] = r.z;
    if (r.row !== 1) edge(a, c, b, c, r.k === "reu" ? 2 : r.row === 3 ? r.cx - a : null);
    edge(a, d, b, d, r.row === 3 ? (r.k === "rec" ? 0.7 : null) : r.cx - a);
    // a parede da esquerda de uma sala do anexo é a da direita da vizinha (já desenhada)
    if (a > -10 && !r.k.startsWith("bot:")) edge(a, c, a, d);
    // a borda da direita fica aberta (de onde a câmera olha); com anexo, as salas da ponta ganham vidro
    if (b < 10 + XR && (b !== 10 || ANNEX_ROOMS.some((o) => o.row === r.row))) edge(b, c, b, d);
  });

  // ------------------------------------------------ móveis e decoração
  const desk = (x: number, z: number, w = 1.7) => {
    // monitor e vaso acompanham a largura (mesa estreita: duas por sala)
    const mx = x + w * 0.26, px = x - w * 0.32;
    box(w, 0.07, 0.85, WOOD, x, 0.76, z);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => box(0.05, 0.72, 0.05, 0xffffff, x + a * (w / 2 - 0.08), 0.36, z + b * 0.36));
    box(0.62, 0.4, 0.04, 0x2b2d31, mx, 1.12, z - 0.25);
    box(0.56, 0.34, 0.01, M(0x7ec3f0, { emissive: 0x3b7fb0, emissiveIntensity: 0.35 }), mx, 1.12, z - 0.227);
    box(0.08, 0.18, 0.08, 0x2b2d31, mx, 0.88, z - 0.25);
    box(0.42, 0.02, 0.15, 0xf2f2f2, mx, 0.8, z + 0.05);
    cyl(0.05, 0.045, 0.1, 0xffffff, px, 0.85, z - 0.1, 10);
    sph(0.09, 0x4caf50, px, 0.98, z - 0.1);
  };
  const chair = (x: number, z: number, c = 0x555555) => {
    cyl(0.3, 0.3, 0.09, c, x, 0.74, z); box(0.5, 0.4, 0.07, c, x, 0.98, z - 0.24);
    cyl(0.04, 0.04, 0.66, 0x666666, x, 0.37, z, 8); cyl(0.24, 0.24, 0.03, 0x666666, x, 0.03, z, 10);
  };
  const pot = (x: number, z: number, s = 1, c = 0xffffff) => cyl(0.2 * s, 0.15 * s, 0.38 * s, c, x, 0.19 * s, z);
  const plant = (x: number, z: number, s = 1) => {
    pot(x, z, s, 0xf4efe6);
    const G = [0x3f9a4f, 0x4caf5c, 0x2f8a45];
    for (let i = 0; i < 6; i++) { const a = i * 1.05; sph(0.2 * s, G[i % 3], x + Math.cos(a) * 0.13 * s, (0.55 + i * 0.09) * s, z + Math.sin(a) * 0.13 * s, 1, 1.5, 1); }
    sph(0.18 * s, 0x58b866, x, 1.15 * s, z, 1, 1.6, 1);
  };
  const bush = (x: number, z: number, s = 1, flower = 0xff7a9a) => {
    sph(0.32 * s, 0x4caf5c, x, 0.12, z, 1.2, 0.8, 1.2);
    for (let i = 0; i < 5; i++) sph(0.05 * s, flower, x + Math.cos(i * 1.3) * 0.28 * s, 0.3, z + Math.sin(i * 1.3) * 0.25 * s);
  };
  const fern = (x: number, z: number) => {
    pot(x, z, 0.8, 0x6b4b3a);
    for (let i = 0; i < 7; i++) { const m = sph(0.26, i % 2 ? 0x3f9a4f : 0x55b463, x + Math.cos(i * 0.9) * 0.15, 0.52, z + Math.sin(i * 0.9) * 0.15, 0.35, 0.12, 1); m.rotation.set(0.5, i * 0.9, 0); }
  };
  const lamp = (x: number, z: number) => {
    cyl(0.13, 0.15, 0.04, 0x333333, x, 0.02, z, 12); cyl(0.025, 0.025, 1.5, 0x333333, x, 0.77, z, 8);
    cyl(0.12, 0.2, 0.22, M(0xfff3d6, { emissive: 0xffd98a, emissiveIntensity: 0.8 }), x, 1.55, z, 14);
  };
  const sofa = (x: number, z: number, w: number, c: number, rot = 0) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; S.add(g);
    box(w, 0.32, 0.75, c, 0, 0.22, 0, g); box(w, 0.45, 0.18, c, 0, 0.5, -0.3, g);
    box(0.16, 0.42, 0.75, c, -w / 2 + 0.08, 0.38, 0, g); box(0.16, 0.42, 0.75, c, w / 2 - 0.08, 0.38, 0, g);
    const cc = new THREE.Color(c).offsetHSL(0, 0, 0.08).getHex();
    for (let i = 0; i < Math.round(w / 0.7); i++) box(0.32, 0.24, 0.1, cc, -w / 2 + 0.45 + i * 0.7, 0.52, -0.18, g);
    return g;
  };
  const armchair = (x: number, z: number, c: number, rot = 0) => sofa(x, z, 0.85, c, rot);
  const rug = (x: number, z: number, w: number, d: number, c1: string, c2: string, round = false) => {
    const t = ctex(256, 256, (c, W, Hh) => {
      c.fillStyle = c1;
      if (round) {
        c.beginPath(); c.arc(128, 128, 126, 0, 7); c.fill();
        c.strokeStyle = c2; c.lineWidth = 10;
        [100, 70].forEach((r) => { c.beginPath(); c.arc(128, 128, r, 0, 7); c.stroke(); });
      } else {
        c.fillRect(0, 0, W, Hh); c.strokeStyle = c2; c.lineWidth = 12; c.strokeRect(14, 14, W - 28, Hh - 28); c.lineWidth = 6;
        for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(40, 60 + i * 28); c.bezierCurveTo(100, 30 + i * 28, 160, 90 + i * 28, 216, 60 + i * 28); c.stroke(); }
      }
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: t, transparent: round, roughness: 1 }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.025, z); m.receiveShadow = true;
    S.add(m);
  };
  const shelf = (x: number, z: number, w: number, rot = 0, h = 1.5) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; S.add(g);
    box(w, h, 0.32, 0xeadbc6, 0, h / 2, 0, g);
    const BC = [0xe5473a, 0x3a84ee, 0xe5b400, 0x149e5e, 0x8a5cf6, 0xf0861a];
    for (let r = 0; r < 3; r++) {
      box(w - 0.08, 0.03, 0.3, 0xd6c3a6, 0, 0.3 + r * 0.42, 0.02, g);
      let px = -w / 2 + 0.1, k = r * 3;
      while (px < w / 2 - 0.2) { const bw = 0.05 + ((k * 7) % 4) * 0.015; box(bw, 0.26 + ((k * 5) % 3) * 0.04, 0.22, BC[k % 6], px + bw / 2, 0.45 + r * 0.42, 0.04, g); px += bw + 0.01; k++; }
    }
  };
  const table = (x: number, z: number, r = 0.45, c = 0xffffff) => { cyl(r, r, 0.05, c, x, 0.5, z, 24); cyl(0.04, 0.04, 0.48, 0x888888, x, 0.25, z, 8); };
  const stool = (x: number, z: number, c: number) => { cyl(0.17, 0.17, 0.06, c, x, 0.78, z, 14); cyl(0.03, 0.03, 0.76, 0x555555, x, 0.39, z, 8); cyl(0.15, 0.15, 0.02, 0x555555, x, 0.02, z, 12); };
  const cone = (x: number, z: number) => { cyl(0.04, 0.17, 0.42, 0xf0861a, x, 0.23, z, 14); cyl(0.115, 0.13, 0.07, 0xffffff, x, 0.25, z, 14); box(0.38, 0.03, 0.38, 0xf0861a, x, 0.015, z); };
  const tree = (x: number, z: number, s = 1) => {
    cyl(0.1 * s, 0.14 * s, 0.9 * s, 0x8a5a3b, x, 0.2 + 0.45 * s, z, 8);
    ([[0, 1.35, 0, 0.62], [0.3, 1.15, 0.2, 0.45], [-0.28, 1.2, -0.15, 0.48], [0, 1.75, 0, 0.42]] as const)
      .forEach(([dx, dy, dz, r], i) => sph(r * s, [0x5cb85c, 0x4caf50, 0x66c266][i % 3], x + dx * s, dy * s, z + dz * s));
  };
  const bench = (x: number, z: number, rot = 0) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; S.add(g);
    box(1.3, 0.06, 0.4, 0xb07a4a, 0, 0.42, 0, g); box(1.3, 0.3, 0.05, 0xb07a4a, 0, 0.65, -0.18, g);
    [-0.55, 0.55].forEach((a) => box(0.06, 0.42, 0.36, 0x333333, a, 0.2, 0, g));
  };

  // mesas das salas dos bots (a cadeira na cor da área)
  DESK_ROOMS.forEach((k) => {
    if (k === "dir") return; // a diretoria tem mesa própria (abaixo)
    const r = RM[k], c = new THREE.Color(ZONE[k]).getHex();
    const pair = TWO_DESKS[k];
    if (!pair) { desk(r.cx, r.cz - 1.0); chair(r.cx, r.cz + 0.5, c); return; }
    pair.forEach((key) => { desk(r.cx + SEAT_DX[key], r.cz - 1.0, 1.3); chair(r.cx + SEAT_DX[key], r.cz + 0.5, c); });
  });
  // diretoria (Geraldo): mesa executiva escura, poltrona de couro de encosto alto, placa dourada,
  // estante, troféu, poltronas de visita e tapete vinho com borda dourada
  {
    const r = RM.dir, x = r.cx, z = r.cz - 1.0;
    const DARK = M(0x5a3520, { roughness: 0.5 }), GOLD = M(0xd4af37, { roughness: 0.3, metalness: 0.7 }), LEATHER = M(0x2b1d16, { roughness: 0.55 });
    rug(x, r.cz + 0.35, 3.0, 1.9, "#6e1f2a", "#d4af37");
    box(2.2, 0.08, 0.95, DARK, x, 0.78, z);
    box(2.1, 0.66, 0.06, DARK, x, 0.4, z + 0.42);
    box(0.08, 0.72, 0.9, DARK, x - 1.04, 0.37, z); box(0.08, 0.72, 0.9, DARK, x + 1.04, 0.37, z);
    box(1.9, 0.02, 0.06, GOLD, x, 0.6, z + 0.46);
    box(0.7, 0.42, 0.04, 0x2b2d31, x + 0.45, 1.14, z - 0.28);
    box(0.64, 0.36, 0.01, M(0x7ec3f0, { emissive: 0x3b7fb0, emissiveIntensity: 0.35 }), x + 0.45, 1.14, z - 0.257);
    box(0.08, 0.18, 0.08, 0x2b2d31, x + 0.45, 0.9, z - 0.28);
    box(0.36, 0.06, 0.08, GOLD, x - 0.55, 0.85, z + 0.3); // plaquinha na mesa
    cyl(0.07, 0.09, 0.05, GOLD, x - 0.8, 0.85, z - 0.15, 12); sph(0.09, GOLD, x - 0.8, 1.02, z - 0.15, 1, 1.3, 1); // troféu
    cyl(0.32, 0.32, 0.1, LEATHER, x, 0.76, r.cz + 0.5); box(0.58, 0.75, 0.1, LEATHER, x, 1.15, r.cz + 0.24);
    cyl(0.04, 0.04, 0.66, 0x666666, x, 0.37, r.cz + 0.5, 8); cyl(0.26, 0.26, 0.03, GOLD, x, 0.03, r.cz + 0.5, 10);
    shelf(X0(r) + 0.22, r.cz - 0.2, 1.6, Math.PI / 2);
    armchair(X1(r) - 0.6, r.cz + 0.75, 0x6e1f2a, -Math.PI / 2);
    plant(X1(r) - 0.4, Z0(r) + 0.4, 1.2); lamp(X0(r) + 0.4, Z1(r) - 0.95);
    // placa dourada na parede do fundo
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.36), new THREE.MeshBasicMaterial({ map: floorTex("Diretoria", true), transparent: true }));
    plaque.position.set(x, 2.25, Z0(r) + 0.03);
    S.add(plaque);
    box(1.95, 0.04, 0.04, GOLD, x, 2.04, Z0(r) + 0.03);
    // quadro grande de moldura dourada
    box(1.25, 0.72, 0.05, GOLD, x - 0.2, 1.55, Z0(r) + 0.04);
    box(1.13, 0.6, 0.02, TM(ctex(128, 72, (c) => { const g = c.createLinearGradient(0, 0, 128, 72); g.addColorStop(0, "#1f4e5f"); g.addColorStop(1, "#c98b3a"); c.fillStyle = g; c.fillRect(0, 0, 128, 72); c.fillStyle = "#f3d27a"; c.beginPath(); c.arc(92, 24, 10, 0, 7); c.fill(); c.fillStyle = "#123"; c.beginPath(); c.moveTo(0, 72); c.lineTo(40, 34); c.lineTo(70, 56); c.lineTo(96, 40); c.lineTo(128, 72); c.fill(); })), x - 0.2, 1.55, Z0(r) + 0.075);
  }
  // salas do anexo: mesa, cadeira na cor do bot, planta e estante
  ANNEX_ROOMS.forEach((r) => {
    const c = new THREE.Color(zone(r.k)).getHex();
    desk(r.cx, r.cz - 1.0); chair(r.cx, r.cz + 0.5, c);
    plant(X1(r) - 0.4, Z0(r) + 0.4, 1); shelf(X1(r) - 0.22, r.cz + 0.3, 1.2, -Math.PI / 2, 1.2); fern(X0(r) + 0.45, Z1(r) - 0.5);
  });
  { const r = RM.com; plant(X0(r) + 0.4, Z0(r) + 0.4); table(X1(r) - 0.7, r.cz + 0.5, 0.36); stool(X1(r) - 0.7, r.cz + 1.0, 0x149e5e); stool(X1(r) - 1.15, r.cz + 0.3, 0x149e5e); box(0.05, 0.7, 1.0, 0xffffff, X1(r) - 0.04, 1.05, r.cz - 0.6); fern(X0(r) + 0.4, r.cz + 0.7); }
  // cofre no canto da frente (o fundo tem as duas mesas: financeiro e fiscal)
  { const r = RM.fin; box(0.9, 0.75, 0.8, 0x55595e, X1(r) - 0.55, 0.38, Z1(r) - 0.55); cyl(0.1, 0.1, 0.05, 0xc8a24a, X1(r) - 0.55, 0.45, Z1(r) - 0.13); box(0.5, 1.1, 0.55, 0xcfd5db, X0(r) + 0.35, 0.55, r.cz - 0.4); box(0.5, 1.1, 0.55, 0xcfd5db, X0(r) + 0.35, 0.55, r.cz + 0.2); plant(X0(r) + 0.4, Z1(r) - 0.95, 0.9); }
  { const r = RM.rh; armchair(X1(r) - 0.55, r.cz + 0.4, 0xe58aa8, -Math.PI / 2); rug(r.cx + 0.6, r.cz + 0.5, 1.8, 1.4, "#f6d7e1", "#d94f8a"); plant(X0(r) + 0.4, Z0(r) + 0.4); table(X1(r) - 0.6, r.cz - 0.5, 0.25); }
  {
    const r = RM.copa;
    box(2.6, 0.85, 0.6, 0xffffff, r.cx - 0.3, 0.43, Z0(r) + 0.4); box(2.62, 0.05, 0.64, WOOD, r.cx - 0.3, 0.87, Z0(r) + 0.4); box(0.4, 0.5, 0.34, 0x333333, r.cx - 1.1, 1.15, Z0(r) + 0.38); box(0.6, 1.7, 0.6, 0xf0f0f0, X1(r) - 0.38, 0.85, Z0(r) + 0.42);
    box(1.8, 0.9, 0.5, 0xf2efe8, r.cx - 0.2, 0.45, r.cz + 0.35); box(1.86, 0.05, 0.56, 0x8a6a4a, r.cx - 0.2, 0.92, r.cz + 0.35);
    [-0.8, -0.2, 0.4].forEach((dx) => stool(r.cx + dx, r.cz + 0.9, 0x2f55a4));
    sph(0.05, 0xd84a3a, r.cx - 0.4, 0.98, r.cz + 0.3); cyl(0.05, 0.04, 0.12, 0xffffff, r.cx + 0.1, 1.0, r.cz + 0.4, 10); plant(X1(r) - 0.45, Z1(r) - 0.95, 1.1); fern(X0(r) + 0.4, Z1(r) - 0.95);
  }
  {
    const r = RM.ope;
    box(2.4, 1.1, 0.06, 0xffffff, r.cx, 1.3, Z0(r) + 0.06);
    [[-0.6, 0.1], [0.3, -0.2], [0.7, 0.25]].forEach(([dx, dy]) => cyl(0.08, 0.08, 0.04, 0xe5473a, r.cx + dx, 1.3 + dy, Z0(r) + 0.1, 10));
    cone(X1(r) - 0.45, Z1(r) - 0.9); cone(X1(r) - 0.85, Z1(r) - 1.1); box(0.3, 1.2, 0.9, 0xe8e2d6, X0(r) + 0.22, 0.6, r.cz + 0.2);
    [0, 1, 2].forEach((i) => sph(0.14, 0xf5c518, X0(r) + 0.3, 1.3, r.cz - 0.15 + i * 0.33, 1, 0.7, 1)); plant(X0(r) + 0.4, Z1(r) - 0.95, 0.9);
  }
  {
    const r = RM.alm;
    for (let i = 0; i < 3; i++) { box(0.5, 1.6, 1.1, 0x8a8f96, X0(r) + 0.4, 0.8, Z0(r) + 0.7 + i * 1.15); [0.4, 0.9, 1.4].forEach((h) => box(0.4, 0.22, 0.3, [0xf0861a, 0x3a84ee, 0xe5b400][((i + h * 10) | 0) % 3], X0(r) + 0.4, h, Z0(r) + 0.55 + i * 1.15)); }
    box(0.9, 0.1, 0.9, 0xc49a6c, X1(r) - 0.65, 0.05, r.cz + 0.75); box(0.4, 0.35, 0.4, 0xc8a072, X1(r) - 0.8, 0.28, r.cz + 0.6); box(0.36, 0.3, 0.36, 0xd6b080, X1(r) - 0.45, 0.25, r.cz + 0.95); box(0.3, 0.26, 0.3, 0xc8a072, X1(r) - 0.75, 0.6, r.cz + 0.65);
  }
  {
    const r = RM.reu;
    cyl(1.05, 1.05, 0.07, WOOD, r.cx, 0.76, r.cz); cyl(0.15, 0.22, 0.74, 0xffffff, r.cx, 0.37, r.cz);
    MEET_ANGLES.forEach((a) => chair(r.cx + Math.cos(a) * 1.35, r.cz + Math.sin(a) * 1.25, 0x3a84ee));
    plant(X1(r) - 0.4, Z0(r) + 0.4); plant(X0(r) + 0.4, Z1(r) - 0.4, 0.8); cyl(0.07, 0.07, 0.1, 0xffffff, r.cx + 0.3, 0.85, r.cz - 0.2, 10);
  }
  {
    const r = RM.tre;
    box(2.2, 1.1, 0.06, 0xffffff, r.cx, 1.3, Z0(r) + 0.06);
    const SC = [0xe5b400, 0x149e5e, 0xe5473a, 0x3a84ee, 0x8a5cf6, 0xf0861a];
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) cyl(0.2, 0.2, 0.42, SC[i * 3 + j], X0(r) + 0.9 + j * 0.8, 0.21, r.cz + 0.95 + i * 0.7, 14);
    plant(X1(r) - 0.4, Z0(r) + 0.4); shelf(X1(r) - 0.2, r.cz + 0.6, 1.0, -Math.PI / 2, 1.1);
  }
  {
    const r = RM.est;
    cyl(0.06, 0.06, 1.5, 0x333333, X1(r) - 0.7, 0.75, Z0(r) + 0.7, 8); box(0.5, 0.35, 0.3, 0x222222, X1(r) - 0.7, 1.55, Z0(r) + 0.7);
    add(new THREE.TorusGeometry(0.32, 0.04, 8, 24), M(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.7 }), X0(r) + 0.6, 1.4, Z0(r) + 0.6); cyl(0.03, 0.03, 1.3, 0x333333, X0(r) + 0.6, 0.65, Z0(r) + 0.6, 8);
    [0xff8fb1, 0x8a5cf6, 0x3fc1c9].forEach((c, i) => box(0.5, 0.5, 0.06, c, r.cx - 0.9 + i * 0.6, 1.5, Z0(r) + 0.06));
    sph(0.42, 0xffc94d, X1(r) - 0.6, 0.22, Z1(r) - 1.0, 1, 0.55, 1); rug(r.cx, r.cz + 0.6, 2.0, 1.2, "#d8cdf3", "#8a5cf6", true);
  }
  {
    const r = RM.rec;
    box(2.6, 1.0, 0.6, 0xffffff, r.cx + 1.2, 0.5, Z0(r) + 0.9); box(2.66, 0.06, 0.66, WOOD, r.cx + 1.2, 1.02, Z0(r) + 0.9); box(1.2, 0.32, 0.04, 0x149e5e, r.cx + 1.2, 0.6, Z0(r) + 1.21);
    rug(X0(r) + 1.9, r.cz + 0.15, 2.6, 1.7, "#f1a86a", "#7a3e20"); sofa(X0(r) + 1.9, Z0(r) + 0.75, 1.9, 0xf08a3c); armchair(X0(r) + 0.55, r.cz + 0.25, 0xf08a3c, Math.PI / 2); table(X0(r) + 1.9, r.cz + 0.2, 0.35, 0xffffff);
    box(0.9, 0.6, 0.4, M(0x7fd3f0, { transparent: true, opacity: 0.6, roughness: 0.1 }), X1(r) - 0.6, 0.75, Z1(r) - 0.5); box(0.95, 0.45, 0.45, 0x2f3337, X1(r) - 0.6, 0.22, Z1(r) - 0.5);
    [0, 1, 2].forEach((i) => sph(0.04, 0xff8a3c, X1(r) - 0.8 + i * 0.2, 0.8 + i * 0.05, Z1(r) - 0.5));
    plant(X0(r) + 0.4, Z0(r) + 0.4, 1.2); plant(r.cx - 0.5, Z0(r) + 0.4, 1); lamp(X1(r) - 1.4, Z1(r) - 0.4);
  }
  desk(RM.sua.cx, RM.sua.cz - 0.1, 2.4); chair(RM.sua.cx, RM.sua.cz - 0.95, 0x149e5e);
  { const r = RM.sua; rug(r.cx, r.cz - 0.2, 3.4, 2.0, "#e9ddc7", "#149E5E"); shelf(X0(r) + 0.22, r.cz - 0.2, 1.8, Math.PI / 2); plant(X0(r) + 0.5, Z1(r) - 0.95, 1.1); lamp(X0(r) + 0.45, Z0(r) + 0.45); sofa(r.cx - 0.1, Z1(r) - 0.45, 1.6, 0x6a8caf, Math.PI); plant(X1(r) - 0.4, Z0(r) + 0.4, 0.9); }
  const clock = add(new THREE.CylinderGeometry(0.55, 0.55, 0.08, 32), M(0xffffff), RM.age.cx, 1.5, RM.age.z[0] + 0.15);
  clock.rotation.x = Math.PI / 2;
  const hand = box(0.05, 0.42, 0.03, 0x222222, RM.age.cx, 1.62, RM.age.z[0] + 0.22, undefined, false);
  {
    const r = RM.age;
    box(1.3, 0.9, 0.05, 0xffffff, X0(r) + 0.05, 1.25, r.cz).rotation.y = Math.PI / 2;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) box(0.02, 0.18, 0.22, [0x149e5e, 0xf5c518, 0xe5473a, 0x3a84ee][(i + j) % 4], X0(r) + 0.09, 1.5 - j * 0.25, r.cz - 0.45 + i * 0.3);
    armchair(X1(r) - 0.6, r.cz + 0.3, 0x5aa37a, -Math.PI / 2); plant(X1(r) - 0.4, Z0(r) + 0.4); bush(r.cx - 0.3, Z1(r) - 0.45, 0.7, 0xf5c518);
  }

  // ------------------------------------------------ cidade em volta (discreta)
  const walk = (x0: number, x1: number, z0: number, z1: number) => box(x1 - x0, 0.14, z1 - z0, TM(tileT("#dcd8d0", "#c8c3b9", 4, Math.max(1, (x1 - x0) / 2), Math.max(1, (z1 - z0) / 2))), (x0 + x1) / 2, -0.19, (z0 + z1) / 2);
  // com anexo, tudo que fica à direita do prédio (calçada, rua, prédios) anda XR para a direita
  walk(-12.2, 12.2 + XR, -8.3, 8.9);
  walk(-34, 34 + XR, -34, -12.3); walk(-34, 34 + XR, 12.9, 34); walk(-34, -16.2, -12.3, 12.9); walk(16.2 + XR, 34 + XR, -12.3, 12.9);
  const WH = M(0xf4f4f4, { roughness: 0.6 });
  for (let x = -16; x <= 16 + XR; x += 1.5) { box(0.75, 0.02, 0.12, WH, x, -0.25, -10.3); box(0.75, 0.02, 0.12, WH, x, -0.25, 10.9); }
  for (let z = -12; z <= 12.6; z += 1.5) { box(0.12, 0.02, 0.75, WH, -14.2, -0.25, z); box(0.12, 0.02, 0.75, WH, 14.2 + XR, -0.25, z); }
  for (let k = 0; k < 6; k++) { box(1.8, 0.02, 0.36, WH, -9.3, -0.245, 9.3 + k * 0.66); box(1.8, 0.02, 0.36, WH, 4, -0.245, -8.7 - k * 0.66); box(0.36, 0.02, 1.8, WH, 12.6 + XR + k * 0.66, -0.245, -2); }
  const bTex = (wall: string, rx: number, ry: number, seed: number) => {
    const c = document.createElement("canvas");
    const W = Math.max(1, Math.round(rx)), Hh = Math.max(1, Math.round(ry));
    c.width = W * 48; c.height = Hh * 48;
    const x = c.getContext("2d")!;
    x.fillStyle = wall; x.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < W; i++) for (let j = 0; j < Hh; j++) {
      const r = (Math.sin((i + 1) * 12.9898 + (j + 1) * 78.233 + seed) * 43758.5) % 1;
      x.fillStyle = "rgba(0,0,0,.08)"; x.fillRect(i * 48 + 8, j * 48 + 9, 32, 30);
      x.fillStyle = Math.abs(r) < 0.18 ? "#ffe7a3" : "#9cc7df"; x.fillRect(i * 48 + 10, j * 48 + 10, 28, 26);
      x.fillStyle = "rgba(255,255,255,.45)"; x.fillRect(i * 48 + 10, j * 48 + 10, 9, 26);
    }
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 8;
    return t;
  };
  const roofM = M(0xa7a39b);
  const bldg = (x: number, z: number, w: number, d: number, h0: number, wall0: string, face: "z" | "x" | "-x") => {
    const h = h0 * 0.5;
    const wall = `#${new THREE.Color(wall0).lerp(new THREE.Color(0xffffff), 0.4).getHexString()}`;
    const fl = Math.max(1, Math.round(h / 0.9));
    const sx = TM(bTex(wall, d, fl, x * 3 + z)), sz = TM(bTex(wall, w, fl, x + z * 7));
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [sx, sx, roofM, roofM, sz, sz]);
    m.position.set(x, h / 2 - 0.12, z); m.castShadow = m.receiveShadow = true;
    S.add(m);
    box(w + 0.12, 0.12, d + 0.12, new THREE.Color(wall).offsetHSL(0, 0, -0.12).getHex(), x, h - 0.06, z);
    box(0.6, 0.35, 0.5, 0xd5d5d5, x - w * 0.2, h + 0.15, z);
    if (h > 3) cyl(0.3, 0.3, 0.6, 0xb9b1a3, x + w * 0.22, h + 0.3, z - d * 0.15, 12);
    const aw = [0xe5473a, 0x149e5e, 0x3a84ee, 0xf0861a][Math.abs(Math.round(x * 7 + z * 3)) % 4];
    if (face === "z") box(w * 0.8, 0.1, 0.5, aw, x, 1.05, z + d / 2 + 0.22);
    if (face === "x") box(0.5, 0.1, d * 0.8, aw, x + w / 2 + 0.22, 1.05, z);
    if (face === "-x") box(0.5, 0.1, d * 0.8, aw, x - w / 2 - 0.22, 1.05, z);
  };
  // celular: sem prédios, árvores e postes em volta (mais leve)
  const lite = wrap.clientWidth > 0 && wrap.clientWidth < 640;
  const PAL = ["#efe2c8", "#cfdceb", "#f2cdb0", "#d9e8d2", "#e5d6ea", "#f5e6b8", "#d3dfe9", "#efcac3", "#e0d9cc", "#c9e3e0"];
  const backRow: Array<readonly [number, number, number]> = [[-21, 4, 6.5], [-16.6, 4.2, 4.6], [-12.2, 4.2, 7.5], [-7.8, 4.2, 3.8], [-3.3, 4.4, 5.8], [1.3, 4.4, 4.2], [5.8, 4.2, 6.8], [10.2, 4.2, 3.9], [14.6, 4.2, 5.2], [19, 4.2, 4.4], [23.4, 4.2, 6]];
  for (let x = 27.8; x < 23.4 + XR + 1; x += 4.4) backRow.push([x, 4.2, 4 + ((x * 7) % 3)]);
  if (!lite) backRow.forEach(([x, w, h], i) => bldg(x, -15.5, w, 4.4, h, PAL[i % 10], "z"));
  if (!lite) ([[-9.6, 5], [-5.4, 3.6], [-1.2, 6], [3, 4], [7.2, 5.2], [11.2, 3.2]] as const).forEach(([z, h], i) => bldg(-19.4, z, 4.2, 3.9, h, PAL[(i + 3) % 10], "x"));
  if (!lite) ([[-9.6, 4.4], [-5.4, 5.6], [-1.2, 3.4], [3, 4.8], [7.2, 3.6], [11.2, 5]] as const).forEach(([z, h], i) => bldg(19.4 + XR, z, 4.2, 3.9, h, PAL[(i + 6) % 10], "-x"));
  const sTree = (x: number, z: number) => { box(0.7, 0.28, 0.7, 0xbdb6a9, x, -0.0, z); box(0.6, 0.05, 0.6, 0x6a4a33, x, 0.14, z); tree(x, z, 0.62); };
  if (!lite) ([[-6, 8.2], [-1.5, 8.2], [8, 8.2], [10.8, 8.2], [-11.5, -5], [-11.5, 0], [-11.5, 5], [11.5 + XR, -5], [11.5 + XR, 0], [11.5 + XR, 4.6], [-8, -7.6], [-1, -7.6], [6, -7.6], [10.5, -7.6]] as const).forEach(([x, z]) => sTree(x, z));
  if (!lite) ([[-15.5, -11.5], [15.5 + XR, -11.5], [-15.5, 13.2], [15.5 + XR, 13.2], [-17, -6], [17 + XR, 6], [-17, 6], [17 + XR, -6], [0, -13], [8, 14], [-6, 14], [-9, -13], [9, -13]] as const).forEach(([x, z]) => sTree(x, z));
  // anexo: a fileira da frente (sem sala) vira um jardinzinho
  if (XR) for (let c = 0; c < XR / ANNEX_W; c++) { const x = 12 + c * ANNEX_W; bush(x - 0.9, 5.4, 0.9); bush(x + 0.9, 5.6, 0.8, 0xf5c518); bench(x, 4.6, 0); }
  const sLamp = (x: number, z: number, dx: number, dz: number) => {
    cyl(0.05, 0.07, 2.3, 0x3a3f45, x, 1.0, z, 8);
    box(Math.abs(dx) * 0.6 + 0.06, 0.05, Math.abs(dz) * 0.6 + 0.06, 0x3a3f45, x + dx * 0.3, 2.15, z + dz * 0.3);
    sph(0.1, M(0xfff3d6, { emissive: 0xffe0a0, emissiveIntensity: 0.9 }), x + dx * 0.6, 2.08, z + dz * 0.6, 1.2, 0.6, 1.2);
  };
  if (!lite) ([[-11.8, 8.5, 0, 1], [11.8 + XR, 8.5, 0, 1], [-11.8, -8, 0, -1], [0, -8, 0, -1], [11.8 + XR, -8, 0, -1], [-11.9, -2.5, -1, 0], [11.9 + XR, 2.5, 1, 0]] as const).forEach(([x, z, dx, dz]) => sLamp(x, z, dx, dz));
  {
    const x = -4.5, z = -7.9;
    box(2, 0.06, 0.7, 0x2f3337, x, 2, z); box(2, 1.6, 0.04, M(0xcdeefa, { transparent: true, opacity: 0.45 }), x, 1.1, z + 0.3);
    [-0.95, 0.95].forEach((a) => cyl(0.03, 0.03, 2, 0x2f3337, x + a, 0.95, z + 0.3, 6));
    bench(x, z + 0.05, Math.PI); box(0.5, 0.7, 0.04, 0x149e5e, x + 1.25, 1.4, z - 0.05);
  }
  bench(-4, 8.45, 0); cyl(0.12, 0.14, 0.45, 0xd8392b, 8.6, 0.1, 8.6, 10); cyl(0.18, 0.16, 0.55, 0x3d6b4f, -7.6, 0.15, 8.6, 12);
  // carros (sem sombra no mapa calculado uma vez: os que andam não deixam rastro)
  const car = (c: number, shadow: boolean) => {
    const g = new THREE.Group();
    box(1.5, 0.38, 0.74, c, 0, 0.33, 0, g, shadow); box(0.86, 0.32, 0.66, c, -0.08, 0.67, 0, g, shadow); box(0.88, 0.26, 0.68, M(0x9fd0ea, { roughness: 0.15 }), -0.08, 0.66, 0, g, shadow);
    [[0.48, 0.37], [-0.48, 0.37], [0.48, -0.37], [-0.48, -0.37]].forEach(([a, b]) => { const w = cyl(0.16, 0.16, 0.1, 0x222222, a, 0.16, b, 12, g, shadow); w.rotation.x = Math.PI / 2; });
    const head = M(0xfff6d0, { emissive: 0xfff0b0, emissiveIntensity: 0.6 });
    box(0.04, 0.08, 0.16, head, 0.76, 0.38, 0.24, g, false); box(0.04, 0.08, 0.16, head, 0.76, 0.38, -0.24, g, false);
    box(0.04, 0.08, 0.16, 0xc0392b, -0.76, 0.38, 0.24, g, false); box(0.04, 0.08, 0.16, 0xc0392b, -0.76, 0.38, -0.24, g, false);
    g.position.y = -0.25;
    S.add(g);
    return g;
  };
  ([[0, 9.55, 0], [-3.2, 9.55, 0], [12.9 + XR, -4.5, Math.PI / 2], [12.9 + XR, 4, Math.PI / 2], [-12.9, 2, Math.PI / 2], [6, -9.05, 0]] as const).forEach(([x, z, r], i) => {
    const g = car([0xe5473a, 0xf4f4f4, 0x3a84ee, 0xf5c518, 0x2f3337, 0x149e5e][i], true);
    g.position.x = x; g.position.z = z; g.rotation.y = r;
  });
  const LOOP = { x0: -13.5, x1: 13.5 + XR, z0: -10.9, z1: 11.5 };
  const PER = 2 * (LOOP.x1 - LOOP.x0 + (LOOP.z1 - LOOP.z0));
  const loopPos = (s0: number): [number, number, number] => {
    let s = ((s0 % PER) + PER) % PER;
    const W = LOOP.x1 - LOOP.x0, D = LOOP.z1 - LOOP.z0;
    if (s < W) return [LOOP.x0 + s, LOOP.z1, 0];
    s -= W; if (s < D) return [LOOP.x1, LOOP.z1 - s, Math.PI / 2];
    s -= D; if (s < W) return [LOOP.x1 - s, LOOP.z0, Math.PI];
    s -= W; return [LOOP.x0, LOOP.z0 + s, -Math.PI / 2];
  };
  const movers = [0xf0861a, 0x3fc1c9].map((c, i) => ({ g: car(c, false), s: (i * PER) / 2, v: 2.2 + i * 0.3 }));
  const cityTick = (dt: number) => movers.forEach((m) => {
    m.s += m.v * dt;
    const [x, z, r] = loopPos(m.s);
    m.g.position.x = x; m.g.position.z = z;
    const d = wrapA(r - m.g.rotation.y);
    m.g.rotation.y += Math.max(-0.15, Math.min(0.15, d));
  });

  // ------------------------------------------------ sprites, vidro fosco e a pilha da Sua sala
  const sprite = (draw: (x: CanvasRenderingContext2D) => void, w: number, h: number, sx: number, sy: number) => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    draw(c.getContext("2d")!);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
    sp.scale.set(sx, sy, 1);
    return sp;
  };
  const lockDraw = (x: CanvasRenderingContext2D) => {
    x.fillStyle = "#fff"; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.fill();
    x.strokeStyle = "#5f5e5a"; x.lineWidth = 9; x.beginPath(); x.arc(64, 52, 18, Math.PI, 0); x.stroke();
    x.fillStyle = "#5f5e5a"; x.fillRect(38, 52, 52, 40);
  };
  /** vidro fosco + cadeado nas salas fixas de bots que a pessoa não pode usar */
  const frosts: Record<string, THREE.Object3D[]> = {};
  [...DESK_ROOMS, ...ANNEX_ROOMS.map((r) => r.k)].forEach((k) => {
    const r = RM[k];
    const frost = new THREE.Mesh(new THREE.BoxGeometry(r.x[1] - r.x[0] - 0.04, 1.9, r.z[1] - r.z[0] - 0.04), new THREE.MeshStandardMaterial({ color: 0xf2f4f5, transparent: true, opacity: 0.86, roughness: 1 }));
    frost.position.set(r.cx, 0.95, r.cz);
    const lock = sprite(lockDraw, 128, 128, 0.9, 0.9);
    lock.position.set(r.cx, 2.3, r.cz);
    frost.visible = lock.visible = false;
    S.add(frost, lock);
    frosts[k] = [frost, lock];
  });
  const pileG = new THREE.Group();
  pileG.position.set(RM.sua.cx - 0.6, 0.82, RM.sua.cz - 0.05);
  S.add(pileG);
  const pileHit = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 1), new THREE.MeshBasicMaterial({ visible: false }));
  pileHit.position.set(RM.sua.cx - 0.6, 1.0, RM.sua.cz);
  S.add(pileHit);
  const pileBadge = sprite(() => undefined, 128, 128, 0.7, 0.7);
  pileBadge.position.set(RM.sua.cx - 0.6, 1.8, RM.sua.cz);
  pileBadge.visible = false;
  S.add(pileBadge);
  const paperGeo = new THREE.BoxGeometry(0.5, 0.02, 0.36);
  const paperMat = M(0xffffff);
  let pileCount = -1;
  const drawPile = (n: number) => {
    if (n === pileCount) return;
    pileCount = n;
    while (pileG.children.length) pileG.remove(pileG.children[0]);
    for (let k = 0; k < Math.min(n, 12); k++) {
      const m = new THREE.Mesh(paperGeo, paperMat);
      m.position.set((k % 2) * 0.05, k * 0.035, 0);
      pileG.add(m);
    }
    pileBadge.visible = n > 0;
    if (n > 0) {
      const c = document.createElement("canvas");
      c.width = 128; c.height = 128;
      const x = c.getContext("2d")!;
      x.fillStyle = "#F59E0B"; x.beginPath(); x.arc(64, 64, 54, 0, 7); x.fill();
      x.fillStyle = "#412402"; x.font = "bold 64px system-ui"; x.textAlign = "center"; x.fillText(n > 99 ? "99+" : String(n), 64, 86);
      pileBadge.material.map?.dispose();
      pileBadge.material.map = new THREE.CanvasTexture(c);
      pileBadge.material.needsUpdate = true;
    }
  };

  // ------------------------------------------------ bots
  const TL = new THREE.TextureLoader();
  const tex = (svg: string) => {
    const t = TL.load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    t.anisotropy = 4;
    return t;
  };
  const PW = 1.25, PH = 1.375, SC = 1.15;
  const vOf = (y: number) => ((45 - y) / 110) * PH;
  const icon = (x: CanvasRenderingContext2D, kind: string, cx: number, cy: number) => {
    x.lineWidth = 6;
    x.strokeStyle = x.fillStyle = ICON_COLOR[kind] ?? "#5f5e5a";
    if (kind === "read") { x.beginPath(); x.arc(cx - 4, cy - 4, 13, 0, 7); x.stroke(); x.beginPath(); x.moveTo(cx + 6, cy + 6); x.lineTo(cx + 16, cy + 16); x.stroke(); }
    else if (kind === "draft") { x.strokeRect(cx - 13, cy - 16, 26, 32); [-6, 2, 10].forEach((d) => { x.beginPath(); x.moveTo(cx - 7, cy + d); x.lineTo(cx + 7, cy + d); x.lineWidth = 4; x.stroke(); }); }
    else if (kind === "wait") { x.strokeRect(cx - 11, cy - 15, 22, 30); x.font = "bold 26px system-ui"; x.textAlign = "center"; x.fillText("!", cx, cy + 9); }
    else if (kind === "error") { x.font = "bold 36px system-ui"; x.textAlign = "center"; x.fillText("!", cx, cy + 12); }
    else if (kind === "lock") { x.lineWidth = 5; x.beginPath(); x.arc(cx, cy - 4, 9, Math.PI, 0); x.stroke(); x.fillRect(cx - 13, cy - 4, 26, 20); }
    else { x.beginPath(); x.arc(cx, cy, 6, 0, 7); x.fill(); }
  };
  const labelTex = (kind: string, text: string) => {
    const c = document.createElement("canvas");
    c.width = 640; c.height = 96;
    const x = c.getContext("2d")!;
    x.font = "600 38px system-ui,sans-serif";
    let t = text;
    if (x.measureText(t).width > 520) {
      while (x.measureText(`${t}…`).width > 520 && t.length > 4) t = t.slice(0, -1);
      t = `${t.trimEnd()}…`;
    }
    const w = Math.min(636, x.measureText(t).width + 92);
    x.fillStyle = "#ffffff"; x.strokeStyle = "#d6d3cb"; x.lineWidth = 3;
    const x0 = (640 - w) / 2;
    x.beginPath(); x.roundRect(x0, 10, w, 70, 26); x.fill(); x.stroke();
    icon(x, kind, x0 + 40, 46);
    x.font = "600 38px system-ui,sans-serif"; x.fillStyle = "#2c2c2a"; x.textAlign = "left";
    x.fillText(t, x0 + 68, 57);
    const tx = new THREE.CanvasTexture(c);
    tx.anisotropy = 4;
    return tx;
  };
  const nameTex = (name: string) => {
    const c = document.createElement("canvas");
    c.width = 320; c.height = 64;
    const x = c.getContext("2d")!;
    x.font = "600 30px system-ui,sans-serif";
    const w = x.measureText(name).width + 36;
    x.fillStyle = "rgba(255,255,255,.9)"; x.beginPath(); x.roundRect((320 - w) / 2, 8, w, 46, 23); x.fill();
    x.fillStyle = "#3a3935"; x.textAlign = "center"; x.fillText(name, 160, 42);
    return new THREE.CanvasTexture(c);
  };

  const TONE: Record<BubbleTone, { bg: string; line: string; ink: string }> = {
    info: { bg: "#ffffff", line: "#9cc3f0", ink: "#1f3b5c" },
    ok: { bg: "#e8f7ef", line: "#149E5E", ink: "#0f5133" },
    warn: { bg: "#fff6e3", line: "#e0a01c", ink: "#5c3d05" },
  };
  /** balão com rabinho, até duas linhas */
  const bubbleTex = (text: string, tone: BubbleTone) => {
    const c = document.createElement("canvas");
    c.width = 640; c.height = 150;
    const x = c.getContext("2d")!;
    x.font = "600 34px system-ui,sans-serif";
    const words = text.replace(/\s+/g, " ").trim().split(" ");
    const lines: string[] = [""];
    for (const word of words) {
      const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word;
      if (x.measureText(next).width > 560 && lines[lines.length - 1]) { if (lines.length === 2) { lines[1] = `${lines[1]}…`; break; } lines.push(word); }
      else lines[lines.length - 1] = next;
    }
    lines.forEach((line, i) => { while (x.measureText(line).width > 580 && line.length > 4) line = `${line.slice(0, -2)}…`; lines[i] = line; });
    const w = Math.min(630, Math.max(...lines.map((l) => x.measureText(l).width)) + 48), h = lines.length * 42 + 30;
    const x0 = (640 - w) / 2, y0 = 8;
    const t = TONE[tone];
    x.fillStyle = t.bg; x.strokeStyle = t.line; x.lineWidth = 4;
    x.beginPath(); x.roundRect(x0, y0, w, h, 24); x.fill(); x.stroke();
    x.beginPath(); x.moveTo(300, y0 + h - 2); x.lineTo(320, y0 + h + 24); x.lineTo(340, y0 + h - 2); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(300, y0 + h); x.lineTo(320, y0 + h + 24); x.lineTo(340, y0 + h); x.stroke();
    x.fillStyle = t.ink; x.textAlign = "center";
    lines.forEach((line, i) => x.fillText(line, 320, y0 + 46 + i * 42));
    return new THREE.CanvasTexture(c);
  };

  interface Actor {
    spec: OfficeBot;
    homeRoom: string;
    home: THREE.Vector3;
    room: string;
    g: THREE.Group;
    fig: THREE.Group;
    eyes: THREE.Group;
    eyeMat: THREE.MeshBasicMaterial;
    eyeKey: BotStatus | null;
    layers: ReturnType<typeof faceLayers>;
    blob: THREE.Mesh;
    lab: THREE.Sprite;
    tag: THREE.Sprite;
    prop: THREE.Group;
    mats: THREE.MeshLambertMaterial[];
    silMats: THREE.MeshLambertMaterial[];
    color: THREE.Color;
    hit: THREE.Mesh;
    bubble: THREE.Sprite;
    bubbleUntil: number;
    path: P2[];
    seated: boolean;
    seatAtEnd: boolean;
    where: "home" | "queue" | "post" | "visit" | "meeting";
    spot: number;
    t0: number;
    jump: number;
    labKey: string;
    eyeY: number;
  }
  const actors = new Map<number, Actor>();
  const meetSeats = new Map<number, number>(); // botId → índice do lugar na reunião

  /** sala do bot: a fixa dos padrão ou a do anexo dos criados na tela (nula = senta na reunião) */
  const roomOfBot = (spec: Pick<OfficeBot, "id" | "key">) => ROOM_OF[spec.key] ?? (RM[annexKey(spec.id)] ? annexKey(spec.id) : null);
  const homeOf = (spec: OfficeBot): { room: string; pos: THREE.Vector3 } | null => {
    const fixed = roomOfBot(spec);
    if (fixed) { const r = RM[fixed]; return { room: fixed, pos: new THREE.Vector3(r.cx + (SEAT_DX[spec.key] ?? 0), 0.8, r.cz + 0.5) }; }
    let seat = meetSeats.get(spec.id);
    if (seat == null) {
      const used = new Set(meetSeats.values());
      seat = MEET_ANGLES.findIndex((_, i) => !used.has(i));
      if (seat < 0) return null; // mais de 6 bots criados: os demais não cabem na sala
      meetSeats.set(spec.id, seat);
    }
    const r = RM.reu, a = MEET_ANGLES[seat];
    return { room: "reu", pos: new THREE.Vector3(r.cx + Math.cos(a) * 1.35, 0.8, r.cz + Math.sin(a) * 1.25) };
  };

  const createActor = (spec: OfficeBot): Actor | null => {
    const home = homeOf(spec);
    if (!home) return null;
    const layers = faceLayers(spec.look);
    const g = new THREE.Group();
    g.position.copy(home.pos);
    S.add(g);
    const fig = new THREE.Group();
    fig.scale.setScalar(SC);
    g.add(fig);
    const plane = () => new THREE.PlaneGeometry(PW, PH);
    const lift = -vOf(92);
    const color = new THREE.Color(layers.color);
    const silT = tex(layers.silhouette);
    const silMats: THREE.MeshLambertMaterial[] = [];
    for (let k = 1; k <= 5; k++) {
      const m = new THREE.Mesh(plane(), new THREE.MeshLambertMaterial({ map: silT, color: color.clone().multiplyScalar(0.62), alphaTest: 0.5 }));
      m.position.set(0, lift, -k * 0.028);
      fig.add(m);
      silMats.push(m.material);
    }
    const mats: THREE.MeshLambertMaterial[] = [];
    const body = new THREE.Mesh(plane(), new THREE.MeshLambertMaterial({ map: tex(layers.base), alphaTest: 0.5 }));
    body.position.y = lift;
    fig.add(body);
    mats.push(body.material);
    const eyes = new THREE.Group();
    const ev = vOf(layers.eyeY) + lift;
    eyes.position.set(0, ev, 0.004);
    fig.add(eyes);
    const eyeMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
    const em = new THREE.Mesh(plane(), eyeMat);
    em.position.y = -ev + lift;
    eyes.add(em);
    if (layers.over) {
      const om = new THREE.Mesh(plane(), new THREE.MeshLambertMaterial({ map: tex(layers.over), transparent: true, depthWrite: false }));
      om.position.set(0, lift, 0.008);
      fig.add(om);
      mats.push(om.material);
    }
    const hit = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.4, 0.6), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.7;
    hit.userData.id = spec.id;
    g.add(hit);
    const blob = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.16, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    S.add(blob);
    const lab = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
    lab.scale.set(3.6, 0.54, 1);
    lab.position.set(0, 1.85, 0);
    lab.visible = false;
    g.add(lab);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTex(spec.name), depthTest: false, transparent: true }));
    tag.scale.set(1.9, 0.38, 1);
    tag.position.set(0, -0.66, 0.3);
    g.add(tag);
    const prop = new THREE.Group();
    prop.position.set(0.5, 0.45, 0.25);
    prop.visible = false;
    g.add(prop);
    box(0.32, 0.42, 0.03, 0xffffff, 0, 0, 0, prop, false);
    const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
    bubble.scale.set(3.4, 0.8, 1);
    bubble.position.set(0, 2.55, 0);
    bubble.visible = false;
    bubble.renderOrder = 3;
    g.add(bubble);
    return {
      spec, homeRoom: home.room, home: home.pos, room: home.room, g, fig, eyes, eyeMat, eyeKey: null, layers, blob, lab, tag, prop, mats, silMats, color, hit, bubble, bubbleUntil: 0,
      path: [], seated: true, seatAtEnd: true, where: "home", spot: -1, t0: Math.random() * 9, jump: 0, labKey: "", eyeY: eyes.position.y,
    };
  };

  const removeActor = (a: Actor) => {
    S.remove(a.g, a.blob);
    meetSeats.delete(a.spec.id);
    a.g.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) { o.geometry?.dispose(); const m = o.material as THREE.Material & { map?: THREE.Texture | null }; m.map?.dispose(); m.dispose(); } });
    actors.delete(a.spec.id);
  };

  /** rótulo, olhos e cor conforme o estado (sem acesso: cinza, olhos fechados, "Ocupado") */
  const paint = (a: Actor) => {
    const s = a.spec;
    const kind: ActKind = s.allowed ? s.kind : "lock";
    const text = s.allowed ? s.text : "Ocupado";
    const key = `${kind}|${text}`;
    if (key !== a.labKey) {
      a.labKey = key;
      a.lab.visible = kind !== "idle" && !!text;
      if (a.lab.visible) {
        a.lab.material.map?.dispose();
        a.lab.material.map = labelTex(kind, text);
        a.lab.material.needsUpdate = true;
      }
      a.prop.visible = kind === "wait";
    }
    const eyeKey = EYES_OF[kind];
    if (eyeKey !== a.eyeKey) {
      a.eyeKey = eyeKey;
      a.eyeMat.map?.dispose();
      a.eyeMat.map = tex(a.layers.eyes(eyeKey));
      a.eyeMat.needsUpdate = true;
    }
    const grey = !s.allowed;
    a.mats.forEach((m) => m.color.set(grey ? 0x9a9a9a : 0xffffff));
    a.silMats.forEach((m) => m.color.copy(a.color).multiplyScalar(grey ? 0.4 : 0.62));
  };

  // ------------------------------------------------ caminhos pelos corredores
  const corr = (r: Room) => (r.row === 1 ? -1.8 : 3.0);
  const door = (r: Room): P2 => (r.row === 3 ? { x: r.cx, z: r.z[0] } : { x: r.cx, z: r.z[1] });
  const route = (from: string, to: string, dest: P2): P2[] => {
    const a = RM[from], b = RM[to], pts: P2[] = [];
    const ca = a.k === "reu" ? corr(b) : corr(a), cb = b.k === "reu" ? corr(a) : corr(b);
    if (from !== to) {
      const da = a.k === "reu" && ca < 0 ? { x: 0, z: a.z[0] } : door(a);
      pts.push(da, { x: da.x, z: ca });
      if (ca !== cb) {
        const a1 = ca < 0 ? -0.85 : 2.05, b1 = cb < 0 ? -0.85 : 2.05;
        pts.push({ x: 0, z: ca }, { x: 0, z: a1 }, { x: -1.55, z: 0.6 }, { x: 0, z: b1 }, { x: 0, z: cb });
      }
      const db = b.k === "reu" && cb < 0 ? { x: 0, z: b.z[0] } : door(b);
      pts.push({ x: db.x, z: cb }, db);
    }
    pts.push(dest);
    return pts;
  };
  const goTo = (a: Actor, to: string, dest: P2, seat: boolean) => {
    const last = a.path.length ? a.path[a.path.length - 1] : { x: a.g.position.x, z: a.g.position.z };
    if (a.room === to && Math.hypot(last.x - dest.x, last.z - dest.z) < 0.05) return;
    a.path = route(a.room, to, dest);
    a.room = to;
    a.seated = false;
    a.seatAtEnd = seat;
  };
  const goHome = (a: Actor) => { a.where = "home"; goTo(a, a.homeRoom, { x: a.home.x, z: a.home.z }, true); };

  /**
   * Conversas entre bots (pedir_ao_colega / passar_para_colega). Com um colega,
   * quem pede vai até a mesa dele; com dois ou mais na mesma hora, todos vão
   * para a sala de reunião. Acaba quando quem pediu termina (fica parado).
   */
  interface Talk { peers: Set<number>; minUntil: number; maxUntil: number; handoff: boolean }
  const talks = new Map<number, Talk>(); // quem pediu → conversa
  const nowS = () => performance.now() / 1000;
  const meetingOf = (id: number) => {
    for (const [owner, talk] of talks) if (talk.peers.size >= 2 && (owner === id || talk.peers.has(id))) return owner;
    return null;
  };
  /** lugares na reunião: as cadeiras livres (as dos bots que moram lá ficam com eles); faltando, em pé em volta */
  const meetSpot = (id: number): P2 => {
    const r = RM.reu;
    const owner = meetingOf(id);
    const talk = owner != null ? talks.get(owner) : null;
    const members = talk ? [owner!, ...[...talk.peers].sort((a, b) => a - b)] : [id];
    const used = new Set(meetSeats.values());
    const free = MEET_ANGLES.map((_, i) => i).filter((i) => !used.has(i));
    const n = members.indexOf(id);
    if (n >= 0 && n < free.length) { const a = MEET_ANGLES[free[n]]; return { x: r.cx + Math.cos(a) * 1.35, z: r.cz + Math.sin(a) * 1.25 }; }
    const a = 0.9 + Math.max(0, n) * 0.85;
    return { x: r.cx + Math.cos(a) * 1.7, z: r.cz + Math.sin(a) * 1.45 };
  };
  /** em pé ao lado da cadeira do colega (à direita: a câmera olha da direita, assim ninguém tapa o rosto de ninguém) */
  const besideDesk = (peer: Actor, n: number): P2 => {
    const r = RM[peer.homeRoom];
    const x = peer.home.x + 0.92 + n * 0.6;
    return { x: Math.min(x, r.x[1] - 0.35), z: Math.min(peer.home.z + 0.3 + n * 0.25, r.z[1] - 0.3) };
  };

  /** onde o bot deve estar: na fila da Sua sala, no balcão, numa conversa com colega ou na mesa */
  const settle = (a: Actor) => {
    const s = a.spec;
    if (s.allowed && s.queue != null) {
      const sp = SPOTS[Math.min(s.queue, SPOTS.length - 1)];
      a.where = "queue";
      a.spot = -1;
      goTo(a, "sua", { x: sp[0], z: sp[1] }, false);
      return;
    }
    if (s.allowed && s.post === "reception") {
      const used = new Set([...actors.values()].filter((o) => o !== a && o.where === "post").map((o) => o.spot));
      const seat = a.where === "post" && a.spot >= 0 ? a.spot : POSTS.findIndex((_, i) => !used.has(i));
      if (seat >= 0) {
        a.where = "post";
        a.spot = seat;
        goTo(a, "rec", POSTS[seat], false);
        return;
      }
    }
    // reunião (quem pediu ou colega chamado): na mesa redonda
    if (meetingOf(s.id) != null) {
      a.where = "meeting";
      a.spot = -1;
      goTo(a, "reu", meetSpot(s.id), false);
      return;
    }
    // um colega só: quem pediu vai até a mesa dele
    const talk = talks.get(s.id);
    if (talk && talk.peers.size === 1) {
      const peer = actors.get([...talk.peers][0]);
      if (peer) {
        const visitors = [...talks.entries()].filter(([, t]) => t.peers.size === 1 && t.peers.has(peer.spec.id)).map(([id]) => id).sort((x, y) => x - y);
        a.where = "visit";
        a.spot = -1;
        goTo(a, peer.homeRoom, besideDesk(peer, Math.max(0, visitors.indexOf(s.id))), false);
        return;
      }
    }
    a.spot = -1;
    goHome(a);
  };
  const settleAll = () => actors.forEach((a) => settle(a));

  /** conversa acabou (quem pediu terminou ou passou do tempo): todos voltam para a mesa */
  const endTalk = (owner: number) => {
    const talk = talks.get(owner);
    if (!talk) return;
    talks.delete(owner);
    settleAll();
  };

  /** passo real: só a conversa com um colega tira o bot da mesa (o resto ele faz sentado) */
  const talkStep = (a: Actor, tool: string | null, colleague: string | null | undefined) => {
    if (!a.spec.allowed || !colleague || (tool !== "pedir_ao_colega" && tool !== "passar_para_colega")) return;
    const peer = [...actors.values()].find((o) => o !== a && o.spec.key === colleague);
    if (!peer) return;
    const now = nowS();
    const talk = talks.get(a.spec.id) ?? { peers: new Set<number>(), minUntil: 0, maxUntil: 0, handoff: false };
    talk.peers.add(peer.spec.id);
    talk.handoff = tool === "passar_para_colega" && talk.peers.size === 1;
    // tempo mínimo para a cena fazer sentido (chegar, falar) e um teto, caso o fim não chegue
    talk.minUntil = Math.max(talk.minUntil, now + (talk.handoff ? 7 : 5));
    talk.maxUntil = now + 120;
    talks.set(a.spec.id, talk);
    settleAll();
  };

  /** atrás do balcão da recepção (bot atendendo cliente das Conversas) */
  const POSTS: P2[] = [{ x: -5.3, z: 3.98 }, { x: -4.4, z: 3.98 }, { x: -3.5, z: 3.98 }];

  // ------------------------------------------------ colegas e visitantes (bonequinhos)
  interface Fig { id: number; kind: "person" | "visitor"; g: THREE.Group; blob: THREE.Mesh; hit: THREE.Mesh; tag: THREE.Sprite; path: P2[]; room: string; spot: number; leaving: boolean; t0: number; key: string }
  const figs = new Map<string, Fig>();
  const ENTRY: P2 = { x: -9.3, z: 7.6 };
  const INSIDE: P2 = { x: -9.3, z: 6.1 };
  const SKIN = [0xf1c9a5, 0xd9a37e, 0xa8704d, 0x7a4b2f, 0xf6d7bd];
  const roomSpots = (k: string): P2[] => {
    const r = RM[k];
    return [[r.x[0] + 0.6, r.z[1] - 0.6], [r.x[1] - 0.6, r.z[1] - 0.6], [r.x[0] + 0.6, r.z[0] + 0.95], [r.x[1] - 0.6, r.z[0] + 0.95], [r.cx - 1.0, r.z[1] - 0.45], [r.cx + 1.0, r.z[1] - 0.45]]
      .map(([x, z]) => ({ x, z }));
  };
  const VISIT_SPOTS: P2[] = [{ x: -8.6, z: 5.95 }, { x: -7.6, z: 5.95 }, { x: -5.4, z: 5.6 }, { x: -4.3, z: 5.6 }];
  const initialsTex = (initials: string, color: string) => {
    const c = document.createElement("canvas");
    c.width = 128; c.height = 128;
    const x = c.getContext("2d")!;
    x.fillStyle = color; x.beginPath(); x.arc(64, 64, 58, 0, 7); x.fill();
    x.strokeStyle = "#ffffff"; x.lineWidth = 8; x.stroke();
    x.fillStyle = "#ffffff"; x.font = "bold 52px system-ui"; x.textAlign = "center"; x.fillText(initials.slice(0, 2), 64, 82);
    return new THREE.CanvasTexture(c);
  };
  const makeFig = (kind: Fig["kind"], id: number, color: string, label: string, seed: number): Fig => {
    const g = new THREE.Group();
    g.position.set(ENTRY.x, 0, ENTRY.z);
    S.add(g);
    const tone = new THREE.Color(color).getHex();
    const shirt = kind === "visitor" ? 0x8b95a1 : tone;
    cyl(0.17, 0.22, 0.5, shirt, 0, 0.42, 0, 14, g, false);
    cyl(0.07, 0.07, 0.22, 0x3b3f46, -0.08, 0.11, 0, 8, g, false);
    cyl(0.07, 0.07, 0.22, 0x3b3f46, 0.08, 0.11, 0, 8, g, false);
    sph(0.21, SKIN[seed % SKIN.length], 0, 0.86, 0, 1, 1, 1, g);
    const hair = sph(0.215, [0x2b211b, 0x5a3b22, 0x9a6b3d, 0x161616][seed % 4], 0, 0.93, -0.03, 1, 0.75, 1, g);
    hair.castShadow = false;
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.2, 0.5), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.6;
    hit.userData = { fig: `${kind}:${id}` };
    g.add(hit);
    const tag = kind === "person"
      ? new THREE.Sprite(new THREE.SpriteMaterial({ map: initialsTex(label, color), depthTest: false, transparent: true }))
      : new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTex(label), depthTest: false, transparent: true }));
    if (kind === "person") { tag.scale.set(0.42, 0.42, 1); tag.position.set(0, 1.42, 0); }
    else { tag.scale.set(1.5, 0.3, 1); tag.position.set(0, 1.35, 0); }
    g.add(tag);
    const blob = new THREE.Mesh(new THREE.CircleGeometry(0.28, 20), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.15, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    S.add(blob);
    return { id, kind, g, blob, hit, tag, path: [], room: "out", spot: -1, leaving: false, t0: Math.random() * 9, key: `${kind}:${id}` };
  };
  const dropFig = (f: Fig) => {
    S.remove(f.g, f.blob);
    f.g.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) { o.geometry?.dispose(); const m = o.material as THREE.Material & { map?: THREE.Texture | null }; m.map?.dispose(); m.dispose(); } });
    f.blob.geometry.dispose();
    figs.delete(f.key);
  };
  /** entra pela porta da recepção e anda até o lugar */
  const sendFig = (f: Fig, room: string, dest: P2) => {
    if (f.room === "out") f.path = [INSIDE, ...route("rec", room, dest)];
    else f.path = route(f.room, room, dest);
    f.room = room;
  };
  const leaveFig = (f: Fig) => {
    if (f.leaving) return;
    f.leaving = true;
    f.path = f.room === "out" ? [ENTRY] : [...route(f.room, "rec", INSIDE), ENTRY];
    f.room = "out";
  };
  const plusTag = sprite(() => undefined, 128, 128, 0.6, 0.6);
  plusTag.position.set(-4.8, 1.55, 4.5);
  plusTag.visible = false;
  S.add(plusTag);
  const setPlus = (n: number) => {
    plusTag.visible = n > 0;
    if (!n) return;
    const c = document.createElement("canvas");
    c.width = 128; c.height = 128;
    const x = c.getContext("2d")!;
    x.fillStyle = "#8b95a1"; x.beginPath(); x.arc(64, 64, 54, 0, 7); x.fill();
    x.fillStyle = "#fff"; x.font = "bold 50px system-ui"; x.textAlign = "center"; x.fillText(`+${Math.min(n, 99)}`, 64, 82);
    plusTag.material.map?.dispose();
    plusTag.material.map = new THREE.CanvasTexture(c);
    plusTag.material.needsUpdate = true;
  };

  // ------------------------------------------------ cliques
  const ray = new THREE.Raycaster();
  const mv = new THREE.Vector2();
  const pick = (e: MouseEvent) => {
    const r = R.domElement.getBoundingClientRect();
    mv.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mv, cam);
    return ray.intersectObjects([...[...actors.values()].map((a) => a.hit), ...[...figs.values()].filter((f) => !f.leaving).map((f) => f.hit), pileHit])[0];
  };
  // celular: arrastar para os lados mexe a câmera (e não conta como clique)
  let dragFrom: number | null = null, dragged = false;
  const onDown = (e: PointerEvent) => { if (compact()) { dragFrom = e.clientX; dragged = false; } };
  const onDrag = (e: PointerEvent) => {
    if (dragFrom == null || !panRoom) return;
    const dx = e.clientX - dragFrom;
    if (!dragged && Math.abs(dx) < 6) return;
    dragged = true;
    dragFrom = e.clientX;
    panX -= (dx / WW()) * (cam.right - cam.left);
    fit();
  };
  const onUp = () => { dragFrom = null; };
  const onClick = (e: MouseEvent) => {
    if (dragged) { dragged = false; return; }
    const h = pick(e);
    if (!h) return;
    if (h.object === pileHit) { handlers.onPile(); return; }
    const figKey = h.object.userData.fig as string | undefined;
    if (figKey) {
      const f = figs.get(figKey);
      if (f?.kind === "person") handlers.onPerson?.(f.id);
      if (f?.kind === "visitor") handlers.onVisitor?.(f.id);
      return;
    }
    const a = actors.get(h.object.userData.id as number);
    if (!a) return;
    a.jump = 1;
    handlers.onBot(a.spec.id);
  };
  const onMove = (e: MouseEvent) => { R.domElement.style.cursor = pick(e) ? "pointer" : "default"; };
  R.domElement.addEventListener("click", onClick);
  R.domElement.addEventListener("mousemove", onMove);
  R.domElement.addEventListener("pointerdown", onDown);
  R.domElement.addEventListener("pointermove", onDrag);
  window.addEventListener("pointerup", onUp);
  R.domElement.style.touchAction = "pan-y";

  // sombra dos móveis: calcula agora que a cena está montada
  R.shadowMap.needsUpdate = true;

  // ------------------------------------------------ animação
  let last = performance.now();
  let frame = 0;
  const loop = (t: number) => {
    frame = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (t - last) / 1000), ts = t / 1000;
    last = t;
    hand.rotation.z = -ts * 0.6;
    hand.position.set(RM.age.cx + Math.sin(ts * 0.6) * 0.2, 1.5 + Math.cos(ts * 0.6) * 0.2, RM.age.z[0] + 0.22);
    actors.forEach((b) => {
      const p = b.g.position;
      let moving = false;
      if (b.path.length) {
        const q = b.path[0], fx = q.x - p.x, fz = q.z - p.z, d = Math.hypot(fx, fz);
        moving = true;
        if (d < 0.06) { b.path.shift(); if (!b.path.length) { moving = false; b.seated = b.seatAtEnd; } }
        else { const s = Math.min(d, 2.8 * dt); p.x += (fx / d) * s; p.z += (fz / d) * s; }
      }
      const baseY = b.seated ? 0.8 : 0.02, bob = moving ? Math.abs(Math.sin(ts * 11 + b.t0)) * 0.13 : 0;
      p.y += (baseY + bob - p.y) * Math.min(1, dt * 12);
      let ex = 0, ey = 0, sy = 1, tilt = 0;
      const k: ActKind = b.spec.allowed ? b.spec.kind : "lock";
      if (moving) tilt = Math.sin(ts * 11 + b.t0) * 0.08;
      else if (k === "read") { ex = -0.035 + ((ts * 1.3 + b.t0) % 1) * 0.07; ey = -0.012; tilt = 0.03; }
      else if (k === "draft") { ex = Math.sin(ts * 6) * 0.015; ey = -0.02; p.y += Math.abs(Math.sin(ts * 9 + b.t0)) * 0.01; }
      else if (k === "wait") { ey = 0.03; const j = Math.max(0, Math.sin(ts * 4.5 + b.t0)); p.y = 0.02 + j * 0.25; sy = 1 - (1 - j) * 0.07; tilt = Math.sin(ts * 2.2) * 0.08; }
      else if (k === "error") { tilt = Math.sin(ts * 3) * 0.12; ey = 0.02; }
      else if (k === "lock") { sy = 1 + Math.sin(ts * 1.2 + b.t0) * 0.01; }
      else { ex = Math.sin(ts * 0.7 + b.t0) * 0.045; ey = Math.cos(ts * 0.5 + b.t0) * 0.02; sy = 1 + Math.sin(ts * 2 + b.t0) * 0.015; }
      if (b.jump) { b.jump = Math.max(0, b.jump - dt * 2.2); p.y += Math.sin(b.jump * Math.PI) * 0.45; }
      // sentado, o boneco (uma placa inclinada para trás) vem um pouco para a frente:
      // senão o topo da placa entra no encosto da cadeira e corta o rosto
      b.fig.position.z += ((b.seated && !moving ? 0.34 : 0) - b.fig.position.z) * Math.min(1, dt * 10);
      b.fig.rotation.set(0, 0, 0);
      b.fig.rotateY(ANG); b.fig.rotateX(-0.5); b.fig.rotateZ(tilt);
      b.fig.scale.set(SC * (2 - sy), SC * sy, SC);
      b.eyes.position.set(ex, b.eyeY + ey, 0.004);
      b.eyes.scale.y = (ts + b.t0 * 3) % 4.2 < 0.12 ? 0.12 : 1;
      b.blob.position.set(p.x, 0.025, p.z);
      b.prop.rotation.y = ANG;
      if (b.bubble.visible && ts > b.bubbleUntil) b.bubble.visible = false;
    });
    // conversa entre bots: termina quando quem pediu fica parado (passado o mínimo) ou no teto
    if (talks.size) {
      const now = nowS();
      for (const [owner, talk] of [...talks]) {
        const a = actors.get(owner);
        const idle = !a || !a.spec.allowed || a.spec.kind === "idle" || a.spec.queue != null;
        if (now > talk.maxUntil || (now > talk.minUntil && (idle || talk.handoff))) endTalk(owner);
      }
    }
    figs.forEach((f) => {
      const p = f.g.position;
      let moving = false;
      if (f.path.length) {
        const q = f.path[0], fx = q.x - p.x, fz = q.z - p.z, d = Math.hypot(fx, fz);
        moving = true;
        if (d < 0.06) { f.path.shift(); if (!f.path.length) { moving = false; if (f.leaving) { dropFig(f); return; } } }
        else { const st = Math.min(d, 2.3 * dt); p.x += (fx / d) * st; p.z += (fz / d) * st; f.g.rotation.y = Math.atan2(fx, fz); }
      } else f.g.rotation.y += wrapA(ANG - f.g.rotation.y) * Math.min(1, dt * 4);
      p.y = moving ? Math.abs(Math.sin(ts * 10 + f.t0)) * 0.07 : 0;
      f.blob.position.set(p.x, 0.025, p.z);
    });
    cityTick(dt);
    R.render(S, cam);
  };
  frame = requestAnimationFrame(loop);

  return {
    sync(bots, pending) {
      const ids = new Set(bots.map((b) => b.id));
      [...actors.values()].forEach((a) => { if (!ids.has(a.spec.id)) removeActor(a); });
      // salas fixas sem acesso ficam foscas; com acesso (ou sem bot ligado), limpas
      // sala de duas mesas: só fica fosca se nenhum dos dois estiver liberado
      const openRooms = new Set(bots.filter((b) => b.allowed && roomOfBot(b)).map((b) => roomOfBot(b)!));
      const lockedRooms = new Set(bots.filter((b) => !b.allowed && roomOfBot(b) && !openRooms.has(roomOfBot(b)!)).map((b) => roomOfBot(b)!));
      // conversa de quem saiu da lista não segura ninguém
      for (const [owner, talk] of [...talks]) { [...talk.peers].forEach((id) => { if (!ids.has(id)) talk.peers.delete(id); }); if (!ids.has(owner) || !talk.peers.size) talks.delete(owner); }
      Object.entries(frosts).forEach(([k, objs]) => objs.forEach((o) => { o.visible = lockedRooms.has(k); }));
      bots.forEach((spec) => {
        let a = actors.get(spec.id);
        if (!a) {
          const created = createActor(spec);
          if (!created) return;
          a = created;
          actors.set(spec.id, a);
        }
        if (a.spec.name !== spec.name) { a.tag.material.map?.dispose(); a.tag.material.map = nameTex(spec.name); a.tag.material.needsUpdate = true; }
        a.spec = spec;
        paint(a);
        settle(a);
      });
      drawPile(pending);
    },
    step(botId, tool, colleague) {
      const a = actors.get(botId);
      if (a) talkStep(a, tool, colleague);
    },
    say(botId, text, tone = "info", ms = 5000) {
      const a = actors.get(botId);
      if (!a || !text) return;
      a.bubble.material.map?.dispose();
      a.bubble.material.map = bubbleTex(text, tone);
      a.bubble.material.needsUpdate = true;
      a.bubble.visible = true;
      a.bubbleUntil = performance.now() / 1000 + ms / 1000;
    },
    cheer(botId) {
      const a = actors.get(botId);
      if (a) a.jump = 1;
    },
    summon(botId) {
      // pedido novo: se estava numa conversa já encerrada, volta; nunca interrompe fila, balcão ou reunião
      const a = actors.get(botId);
      if (a) settle(a);
    },
    setPeople(people) {
      const want = new Map(people.map((person) => [`person:${person.id}`, person]));
      figs.forEach((f) => { if (f.kind === "person" && !want.has(f.key)) leaveFig(f); });
      const used: Record<string, number> = {};
      people.forEach((person) => {
        const room = RM[person.room] && person.room !== "sua" ? person.room : "copa";
        const spots = roomSpots(room);
        const spot = (used[room] = (used[room] ?? -1) + 1) % spots.length;
        let f = figs.get(`person:${person.id}`);
        if (f?.leaving) { dropFig(f); f = undefined; }
        if (!f) { f = makeFig("person", person.id, person.color, person.initials, person.id); figs.set(f.key, f); }
        if (f.room !== room || f.spot !== spot) { f.spot = spot; sendFig(f, room, spots[spot]); }
      });
    },
    setVisitors(visitors, extra) {
      const shown = visitors.slice(0, VISIT_SPOTS.length);
      const want = new Set(shown.map((v) => `visitor:${v.id}`));
      figs.forEach((f) => { if (f.kind === "visitor" && !want.has(f.key)) leaveFig(f); });
      const taken = new Set([...figs.values()].filter((f) => f.kind === "visitor" && !f.leaving && want.has(f.key)).map((f) => f.spot));
      shown.forEach((visitor) => {
        let f = figs.get(`visitor:${visitor.id}`);
        if (f?.leaving) { dropFig(f); f = undefined; }
        if (f) return;
        const spot = VISIT_SPOTS.findIndex((_, i) => !taken.has(i));
        if (spot < 0) return;
        taken.add(spot);
        f = makeFig("visitor", visitor.id, "#8b95a1", visitor.name, visitor.id);
        f.spot = spot;
        figs.set(f.key, f);
        sendFig(f, "rec", VISIT_SPOTS[spot]);
      });
      setPlus(extra + Math.max(0, visitors.length - shown.length));
    },
    screenOf(botId) {
      const a = actors.get(botId);
      if (!a) return null;
      const v = new THREE.Vector3(a.g.position.x, a.g.position.y + 1.7, a.g.position.z).project(cam);
      if (Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return null;
      return { x: ((v.x + 1) / 2) * WW(), y: ((1 - v.y) / 2) * HH() };
    },
    dispose() {
      cancelAnimationFrame(frame);
      resize.disconnect();
      R.domElement.removeEventListener("click", onClick);
      R.domElement.removeEventListener("mousemove", onMove);
      R.domElement.removeEventListener("pointerdown", onDown);
      R.domElement.removeEventListener("pointermove", onDrag);
      window.removeEventListener("pointerup", onUp);
      S.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
          o.geometry?.dispose();
          const ms = (Array.isArray(o.material) ? o.material : [o.material]) as Array<THREE.Material & { map?: THREE.Texture | null }>;
          ms.forEach((m) => { m.map?.dispose(); m.dispose(); });
        }
      });
      R.dispose();
      R.domElement.remove();
    },
  };
}
