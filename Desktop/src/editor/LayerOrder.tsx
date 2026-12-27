import { ArrowDown, ArrowUp, ChevronsDown, ChevronsUp } from 'lucide-react';
import { useEditor } from '../stores/editorStore';
import { orderRange } from '../stores/layerTree';

const commands = [
  ['top', '置顶', ChevronsUp],
  ['up', '上移', ArrowUp],
  ['down', '下移', ArrowDown],
  ['bottom', '置底', ChevronsDown],
] as const;
export function LayerOrder({ id, compact = false }: { id: string; compact?: boolean }) {
  const { present, reorder } = useEditor();
  const range = orderRange(present.elements, id);
  const scope = range?.nested ? '组内' : '顶层';
  const stack = range && range.groups[range.index].length > 1 ? ' · 连同剪贴组' : '';
  return (
    <div role="group" aria-label={scope + '排序'} className={'layer-order' + (compact ? ' compact' : '')}>
      {!compact && <span>{scope}</span>}
      {commands.map(([move, label, Icon]) => {
        const up = move === 'top' || move === 'up';
        return (
          <button
            key={move}
            disabled={!range || range.index === (up ? range.groups.length - 1 : 0)}
            aria-label={compact ? label + '图层' : label}
            title={scope + ' · ' + label + stack}
            onClick={() => reorder(id, move)}
          >
            <Icon size={15} />
            {!compact && label}
          </button>
        );
      })}
    </div>
  );
}
