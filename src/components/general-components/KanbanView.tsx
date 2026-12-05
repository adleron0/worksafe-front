import { useState, useEffect, useRef, ReactNode, MouseEvent as ReactMouseEvent } from 'react';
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
  children: (item: T, column: KanbanColumn) => ReactNode;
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
  draggable = true,
  counts,
}: KanbanViewProps<T>) {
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
  useEffect(() => {
    const formattedData: KanbanItem[] = data.map(item => {
      const statusValue = String(item[statusField] || columns[0]?.value || '');
      return {
        id: item.id?.toString() || Math.random().toString(),
        name: item.name || item.title || 'Item',
        column: statusValue,
        originalData: item
      };
    });
    setKanbanData(formattedData);
    previousDataRef.current = formattedData;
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
  const hiddenItems = hiddenColumns.reduce((sum, col) => sum + col.count, 0);

  return (
    <div className={`w-full ${className}`}>
      <div className="flex flex-wrap items-center gap-2 mb-3">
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
      </div>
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
            columns={providerColumns}
            data={JSON.parse(JSON.stringify(kanbanData)) as any}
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
                  className={columnWidth ? "w-[var(--kanban-column)] flex-shrink-0" : "w-[calc(100vw+40rem)] sm:w-[280px] md:w-[320px] flex-shrink-0 max-w-[320px]"}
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
                          {children(originalData, originalColumn)}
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