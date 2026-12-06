import { useState, useEffect, useLayoutEffect, useMemo, useRef, ReactNode, MouseEvent as ReactMouseEvent } from 'react';
import {
  KanbanBoard,
  KanbanCard,
  KanbanCards,
  KanbanHeader,
  KanbanProvider,
} from '@/components/ui/kibo-ui/kanban';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import Icon from '@/components/general-components/Icon';
import CompactCard, { KanbanCardData } from '@/components/general-components/KanbanCard';
import { Skeleton } from '@/components/ui/skeleton';
import useWindowSize from '@/hooks/use-windowSize';
import { cn } from '@/lib/utils';

export type { KanbanCardData, KanbanTone } from "@/components/general-components/KanbanCard";
export { shortDate } from "@/components/general-components/KanbanCard";

export interface KanbanColumn {
  id: string | number;
  name: string;
  value: string | number;
  color?: string;
}

export interface KanbanViewProps<T = any> {
  data: T[];
  columns: KanbanColumn[];
  statusField: keyof T;
  onStatusChange?: (newStatus: string | number, itemId: string | number, item: T) => void;
  /** Conteúdo livre do cartão (modo clássico). No compacto, prefira `card`. */
  children?: (item: T, column: KanbanColumn) => ReactNode;
  isLoading?: boolean;
  emptyMessage?: string;
  className?: string;
  /**
   * Chave para lembrar, neste navegador, quais colunas a pessoa ocultou.
   * Sem a chave, a escolha vale só enquanto a tela estiver aberta.
   */
  storageKey?: string;
  /** Largura de cada coluna, em px. Sem isso, o padrão do sistema (320 px no computador). */
  columnWidth?: number;
  /** `false`: cartões fixos, sem arrastar entre colunas (quando a situação não muda à mão). */
  draggable?: boolean;
  /**
   * Total de cada coluna (pelo `value` da coluna), quando o quadro mostra só parte dos itens.
   * Sem isso, conta os cartões carregados.
   */
  counts?: Partial<Record<string, number>>;
  /**
   * `classico` (padrão): colunas de largura fixa e cartões em caixa.
   * `compacto`: colunas coladas que dividem a tela (com largura mínima), cabeçalho em seta,
   * cartões como linhas de lista e coluna até o pé da tela.
   */
  variant?: 'classico' | 'compacto';
  /** Compacto: os dados de cada cartão; o quadro desenha. */
  card?: (item: T, column: KanbanColumn) => KanbanCardData;
  /** Compacto: clicar no cartão abre o item (painel lateral, se a tela tiver; senão, a página). */
  onOpen?: (item: T) => void;
  /** Compacto: o item aberto no painel fica marcado. */
  selectedId?: string | number | null;
  /** Compacto: largura mínima de cada coluna, em px (padrão 180). Abaixo disso, o quadro rola para o lado. */
  minColumnWidth?: number;
  /**
   * Arrastar entre colunas:
   * `move` — o cartão fica onde foi solto e `onStatusChange` grava;
   * `confirm` — o cartão volta ao lugar e `onStatusChange` pergunta; ele só muda quando os dados mudarem;
   * `off` — cartões fixos (o mesmo que `draggable={false}`).
   */
  drag?: 'move' | 'confirm' | 'off';
}

interface KanbanItem {
  id: string;
  name: string;
  column: string;
  originalData: any;
}

export default function KanbanView<T extends Record<string, any>>({
  data,
  columns,
  statusField,
  onStatusChange,
  children,
  isLoading = false,
  emptyMessage = 'Nenhum item encontrado',
  className = '',
  storageKey,
  columnWidth,
  draggable: draggableProp = true,
  counts,
  variant = 'classico',
  card,
  onOpen,
  selectedId,
  minColumnWidth = 180,
  drag = 'move',
}: KanbanViewProps<T>) {
  const draggable = draggableProp && drag !== 'off';
  const compact = variant === 'compacto';
  // Colunas ocultas: qualquer kanban do sistema ganha o botão "Colunas".
  const [hidden, setHidden] = useState<string[]>(() => {
    if (!storageKey) return [];
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(saved) ? saved.map(String) : [];
    } catch {
      return [];
    }
  });
  const changeHidden = (next: string[]) => {
    setHidden(next);
    if (!storageKey) return;
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* sem armazenamento: vale só nesta visita */ }
  };
  const isHidden = (value: string | number) => hidden.includes(String(value));
  const visibleCount = columns.filter(col => !isHidden(col.value)).length;
  const toggleColumn = (value: string | number, show: boolean) => {
    const key = String(value);
    // pelo menos uma coluna fica à vista
    if (!show && visibleCount <= 1) return;
    changeHidden(show ? hidden.filter(item => item !== key) : [...hidden, key]);
  };
  const [kanbanData, setKanbanData] = useState<KanbanItem[]>([]);
  const [boardKey, setBoardKey] = useState(0);
  const previousDataRef = useRef<KanbanItem[]>([]);
  const isDraggingRef = useRef<boolean>(false);

  // Arrastar a área vazia do quadro (fora dos cartões) rola as colunas para os lados.
  const scrollRef = useRef<HTMLDivElement>(null);
  const [panning, setPanning] = useState(false);
  const startPan = (event: ReactMouseEvent<HTMLDivElement>) => {
    const box = scrollRef.current;
    if (!box || event.button !== 0 || box.scrollWidth <= box.clientWidth) return;
    // cartões (arrastar muda de coluna), botões e campos seguem com o comportamento deles
    if ((event.target as HTMLElement).closest('[aria-roledescription="sortable"], button, a, input, textarea, [role="menuitem"]')) return;
    // a barra de rolagem fica abaixo da área de conteúdo
    if (event.clientY > box.getBoundingClientRect().top + box.clientHeight) return;
    const startX = event.clientX;
    const startScroll = box.scrollLeft;
    event.preventDefault();
    setPanning(true);
    // 'instant': a página usa rolagem suave, que atrasaria o quadro em relação ao mouse
    const move = (e: MouseEvent) => { box.scrollTo({ left: startScroll - (e.clientX - startX), behavior: 'instant' }); };
    const stop = () => {
      setPanning(false);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', stop);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', stop);
  };

  // Converter dados para formato Kanban
  const formatData = (): KanbanItem[] => data.map(item => {
    const statusValue = String(item[statusField] || columns[0]?.value || '');
    return {
      id: item.id?.toString() || Math.random().toString(),
      name: item.name || item.title || 'Item',
      column: statusValue,
      originalData: item
    };
  });
  useEffect(() => {
    const formattedData = formatData();
    setKanbanData(formattedData);
    previousDataRef.current = formattedData;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, statusField, columns]);

  // Handler para mudança de dados no Kanban
  const handleDataChange = (newData: any[]) => {
    const typedData: KanbanItem[] = newData.map(item => {
      const previousItem = previousDataRef.current.find(k => k.id === item.id);
      const originalData = previousItem?.originalData || 
                          data.find(d => d.id?.toString() === item.id) || {};
      
      return {
        ...item,
        originalData
      };
    });
    
    // Sempre atualizar a visualização
    setKanbanData(typedData);
    
    // Durante o arrasto, não processar mudanças
    if (isDraggingRef.current) {
      return;
    }
    
    // Quando não está arrastando, verificar mudanças
    const changedItems: Array<{item: KanbanItem, newColumn: string}> = [];
    
    typedData.forEach(item => {
      const previousItem = previousDataRef.current.find(k => k.id === item.id);
      if (previousItem && previousItem.column !== item.column) {
        changedItems.push({
          item: item,
          newColumn: item.column
        });
      }
    });
    
    // Atualizar referência
    previousDataRef.current = typedData;
    
    // Processar mudanças de status
    if (onStatusChange && changedItems.length > 0) {
      changedItems.forEach(({item, newColumn}) => {
        const columnValue = columns.find(col => String(col.value) === newColumn)?.value;
        
        if (item.originalData && columnValue !== undefined) {
          const itemId = item.originalData.id || item.id;
          onStatusChange(columnValue, itemId, item.originalData);
        }
      });
    }

    // `confirm`: o cartão volta ao lugar; só muda de coluna quando a tela gravar e os dados mudarem
    if (drag === 'confirm' && changedItems.length > 0) {
      const restored = formatData();
      setKanbanData(restored);
      previousDataRef.current = restored;
      // remonta o quadro: o dnd-kit guardava o deslocamento dos cartões e eles ficavam sobrepostos
      setBoardKey(key => key + 1);
    }
  };
  
  // Handlers para controlar o estado de drag
  const handleDragStart = () => {
    isDraggingRef.current = true;
  };
  
  const handleDragEnd = () => {
    // Usar setTimeout para garantir que processa depois do último handleDataChange
    setTimeout(() => {
      isDraggingRef.current = false;
      // Forçar uma última verificação após o drag terminar
      if (kanbanData.length > 0) {
        handleDataChange(kanbanData);
      }
    }, 0);
  };

  // Calcular contagem para cada coluna
  const columnsWithCount = columns.map(col => ({
    ...col,
    count: counts?.[String(col.value)] ?? kanbanData.filter(item => item.column === String(col.value)).length
  }));

  // Converter colunas para formato esperado pelo KanbanProvider
  const providerColumns = columnsWithCount.filter(col => !isHidden(col.value)).map(col => ({
    id: String(col.value),
    name: col.name,
    color: col.color,
    count: col.count
  }));

  // O kibo muda a coluna do item no lugar durante o arrasto: cada item vai copiado (raso) para
  // não mexer no estado. A cópia profunda de antes duplicava também os dados de cada cartão.
  const providerData = useMemo(() => kanbanData.map(item => ({ ...item })), [kanbanData]);

  // Compacto: coluna até o pé da tela e abas no celular
  const { width } = useWindowSize();
  const isPhone = compact && width !== undefined && width < 768;
  const boardRef = useRef<HTMLDivElement>(null);
  const boardHeight = useFillHeight(boardRef, compact);
  const visibleColumns = providerColumns;
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const currentTab = visibleColumns.find(col => col.id === activeTab)?.id ?? visibleColumns[0]?.id;

  // Botão "Colunas" (e o aviso das ocultas): igual nos dois modos
  const columnsMenu = (hiddenColumns: typeof columnsWithCount) => {
    const hiddenItems = hiddenColumns.reduce((sum, col) => sum + col.count, 0);
    return (
      <>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="gap-2">
                <Icon name="columns" className="w-4 h-4" />
                Colunas
                {hiddenColumns.length > 0 && <span className="text-muted-foreground">({visibleCount} de {columns.length})</span>}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[220px]">
              <DropdownMenuLabel>Colunas à vista</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {columnsWithCount.map(col => (
                <DropdownMenuCheckboxItem
                  key={String(col.value)}
                  checked={!isHidden(col.value)}
                  disabled={!isHidden(col.value) && visibleCount <= 1}
                  onCheckedChange={(checked) => toggleColumn(col.value, checked === true)}
                  onSelect={(event) => event.preventDefault()}
                >
                  <span className="flex items-center gap-2 w-full">
                    {col.color && <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: col.color }} />}
                    <span className="flex-1">{col.name}</span>
                    <span className="text-xs text-muted-foreground">{col.count}</span>
                  </span>
                </DropdownMenuCheckboxItem>
              ))}
              {hiddenColumns.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => changeHidden([])}>Mostrar todas</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          {hiddenColumns.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {hiddenColumns.length === 1 ? '1 coluna oculta' : `${hiddenColumns.length} colunas ocultas`}
              {hiddenItems > 0 ? `, com ${hiddenItems} ${hiddenItems === 1 ? 'item' : 'itens'}` : ''}: {hiddenColumns.map(col => col.name).join(', ')}.
            </p>
          )}
      </>
    );
  };
  const scrollStyles = (
      <style>{`
        /* A área de rolagem da coluna embrulha os cartões num bloco que cresce com o conteúdo:
           um texto comprido empurrava o cartão para fora da coluna, que o cortava. Como bloco
           comum, o cartão respeita a largura da coluna e o texto encurta com reticências. */
        .kanban-scroll-container [data-radix-scroll-area-viewport] > div { display: block !important; min-width: 0 !important; }
        .kanban-scroll-container::-webkit-scrollbar {
          height: 6px;
        }
        .kanban-scroll-container::-webkit-scrollbar-track {
          background: transparent;
        }
        .kanban-scroll-container::-webkit-scrollbar-thumb {
          background-color: rgba(156, 163, 175, 0.5);
          border-radius: 3px;
        }
        .kanban-scroll-container::-webkit-scrollbar-thumb:hover {
          background-color: rgba(156, 163, 175, 0.7);
        }
      `}</style>
  );

  if (compact) {
    const shownColumns = isPhone ? visibleColumns.filter(col => col.id === currentTab) : visibleColumns;
    const hiddenCols = columnsWithCount.filter(col => isHidden(col.value));
    return (
      <div className={cn('w-full', className)}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {columnsMenu(hiddenCols)}
          {!isLoading && data.length === 0 && <p className="text-xs text-muted-foreground">{emptyMessage}</p>}
        </div>
        {isPhone && (
          <div className="kanban-scroll-container -mx-4 mb-2 flex gap-1 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Colunas">
            {visibleColumns.map(col => (
              <button
                key={col.id}
                type="button"
                role="tab"
                aria-selected={col.id === currentTab}
                onClick={() => setActiveTab(col.id)}
                className={cn(
                  'flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
                  col.id === currentTab ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground',
                )}
              >
                {col.name}
                <span className={cn('tabular-nums', col.id === currentTab ? 'opacity-80' : 'opacity-70')}>{col.count}</span>
              </button>
            ))}
          </div>
        )}
        {scrollStyles}
        <div ref={boardRef} className="overflow-hidden rounded-2xl border bg-card" style={{ height: boardHeight }}>
          <div
            ref={scrollRef}
            onMouseDown={startPan}
            className={cn('kanban-scroll-container h-full overflow-x-auto overflow-y-hidden', panning && 'cursor-grabbing select-none')}
            style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(156, 163, 175, 0.5) transparent' }}
          >
            <div className="h-full" style={{ minWidth: isPhone ? undefined : shownColumns.length * minColumnWidth }}>
              <KanbanProvider
                key={boardKey}
                columns={shownColumns}
                data={providerData as any}
                onDataChange={handleDataChange}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
                className="gap-0"
              >
                {(column: any) => {
                  const originalColumn = columnsWithCount.find(col => String(col.value) === column.id);
                  if (!originalColumn) return null;
                  const index = shownColumns.findIndex(col => col.id === column.id);
                  const first = index === 0;
                  const last = index === shownColumns.length - 1;
                  return (
                    <KanbanBoard
                      id={column.id}
                      key={column.id}
                      className="min-h-0 min-w-0 divide-y-0 rounded-none border-0 bg-transparent ring-inset"
                    >
                      <KanbanHeader
                        className={cn('flex h-10 shrink-0 items-center gap-2 bg-muted py-0 pr-5', first ? 'pl-3' : 'pl-5')}
                        style={{ clipPath: first ? CHEVRON_FIRST : CHEVRON }}
                      >
                        {originalColumn.color && <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: originalColumn.color }} aria-hidden="true" />}
                        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">{originalColumn.name}</span>
                        <span className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">{column.count}</span>
                      </KanbanHeader>
                      {isLoading ? (
                        <div className={cn('flex-1 space-y-px', !last && 'border-r border-border/70')}>
                          {[0, 1, 2].map(n => (
                            <div key={n} className="space-y-1.5 border-b border-border/70 px-3 py-2.5">
                              <Skeleton className="h-2.5 w-16" />
                              <Skeleton className="h-3.5 w-4/5" />
                              <Skeleton className="h-2.5 w-1/2" />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <KanbanCards
                          id={column.id}
                          className="gap-0 p-0"
                          areaClassName={cn('min-h-0 flex-1', !last && 'border-r border-border/70')}
                          empty={<p className="px-3 py-3 text-xs text-muted-foreground">Nada aqui</p>}
                        >
                          {(item: any) => {
                            const { originalData } = item as KanbanItem;
                            const selected = selectedId != null && String(originalData?.id ?? item.id) === String(selectedId);
                            return (
                              <KanbanCard
                                column={column.id}
                                id={item.id}
                                key={item.id}
                                name={item.name}
                                disabled={!draggable}
                                bare
                              >
                                {card ? (
                                  <CompactCard
                                    card={card(originalData, originalColumn)}
                                    onOpen={onOpen ? () => onOpen(originalData) : undefined}
                                    selected={selected}
                                  />
                                ) : (
                                  <div className="border-b border-border/70 px-3 py-2">{children?.(originalData, originalColumn)}</div>
                                )}
                              </KanbanCard>
                            );
                          }}
                        </KanbanCards>
                      )}
                    </KanbanBoard>
                  );
                }}
              </KanbanProvider>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">Carregando...</p>
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">{emptyMessage}</p>
      </div>
    );
  }

  const hiddenColumns = columnsWithCount.filter(col => isHidden(col.value));

  return (
    <div className={`w-full ${className}`}>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {columnsMenu(hiddenColumns)}
      </div>
      {scrollStyles}
      <div 
        ref={scrollRef}
        onMouseDown={startPan}
        className={`kanban-scroll-container overflow-x-auto pb-4 -mx-4 px-4 md:-mx-2 md:px-2 ${panning ? 'cursor-grabbing select-none' : draggable ? 'cursor-grab' : ''}`}
        style={{
          scrollbarWidth: 'thin',
          scrollbarColor: 'rgba(156, 163, 175, 0.5) transparent'
        }}
      >
        <div className="flex gap-3 min-w-max" style={{ width: 'max-content', ['--kanban-column' as string]: columnWidth ? `${columnWidth}px` : undefined }}>
          <KanbanProvider
            key={boardKey}
            columns={providerColumns}
            data={providerData as any}
            onDataChange={handleDataChange}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            {(column: any) => {
              const originalColumn = columnsWithCount.find(col => String(col.value) === column.id);
              if (!originalColumn) return null;
              
              return (
                <KanbanBoard 
                  id={column.id} 
                  key={column.id}
                  className={columnWidth ? "w-[var(--kanban-column)] flex-shrink-0" : "w-[calc(100vw-4rem)] sm:w-[280px] md:w-[320px] flex-shrink-0 max-w-[320px]"}
                >
                  <KanbanHeader className="mb-3">
                    <div className="flex items-center justify-between w-full">
                      <div className="flex items-center gap-2">
                        {originalColumn.color && (
                          <div
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: originalColumn.color }}
                          />
                        )}
                        <span className="font-medium">{originalColumn.name}</span>
                      </div>
                      <span className="text-sm text-muted-foreground">
                        {column.count}
                      </span>
                    </div>
                  </KanbanHeader>
                  
                  <KanbanCards 
                    id={column.id}
                    className="space-y-2 min-h-[200px] sm:min-h-[400px] max-h-[calc(100vh-350px)] overflow-y-auto"
                  >
                    {(item: any) => {
                      const kanbanItem = item as KanbanItem;
                      const { originalData } = kanbanItem;
                      
                      return (
                        <KanbanCard
                          column={column.id}
                          id={item.id}
                          key={item.id}
                          name={item.name}
                          disabled={!draggable}
                          className="bg-card border rounded-xl hover:border-primary/40 transition-colors w-full"
                        >
                          {children?.(originalData, originalColumn)}
                        </KanbanCard>
                      );
                    }}
                  </KanbanCards>
                </KanbanBoard>
              );
            }}
          </KanbanProvider>
        </div>
      </div>
    </div>
  );
}
// Cabeçalho em seta: ponta à direita; da segunda coluna em diante, entalhe à esquerda
const TIP = '10px';
const CHEVRON_FIRST = `polygon(0 0, calc(100% - ${TIP}) 0, 100% 50%, calc(100% - ${TIP}) 100%, 0 100%)`;
const CHEVRON = `polygon(0 0, calc(100% - ${TIP}) 0, 100% 50%, calc(100% - ${TIP}) 100%, 0 100%, ${TIP} 50%)`;

/**
 * Altura para o quadro ir até o pé da área rolável (o `main` da página), sem a página ter de
 * calcular nada. Mede de novo quando a janela muda de tamanho ou o que está acima muda de altura.
 */
function useFillHeight(ref: { current: HTMLElement | null }, enabled: boolean, min = 360) {
  const [height, setHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!enabled) return;
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const scroller = el.closest('main') as HTMLElement | null;
      const rect = el.getBoundingClientRect();
      let next: number;
      if (scroller) {
        const box = scroller.getBoundingClientRect();
        const padBottom = parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
        // o que fica abaixo do quadro (enchimento do cartão da lista, avisos): não depende da altura dele
        const contentBottom = Math.max(...Array.from(scroller.children).map(child => child.getBoundingClientRect().bottom));
        const below = Math.max(0, contentBottom - rect.bottom);
        // posição do quadro dentro do conteúdo rolável, como se a página estivesse no topo
        next = scroller.clientHeight - padBottom - (rect.top - box.top + scroller.scrollTop) - below;
      } else {
        next = window.innerHeight - rect.top - 16;
      }
      next = Math.max(min, Math.floor(next));
      setHeight(prev => (prev !== undefined && Math.abs(prev - next) < 2 ? prev : next));
    };
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    const scroller = ref.current?.closest('main');
    if (observer && scroller) Array.from(scroller.children).forEach(child => observer.observe(child));
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [ref, enabled, min]);
  return enabled ? height ?? min : undefined;
}
