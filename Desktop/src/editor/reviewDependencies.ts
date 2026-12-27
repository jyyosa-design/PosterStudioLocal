import type { DesignOperation } from '@poster/design-schema';

function targets(op: DesignOperation) {
  const list = 'targets' in op ? op.targets : 'target' in op ? [op.target] : [];
  return list.flatMap((t) => [t.elementId, t.groupId]).filter((id): id is string => !!id);
}

// Keep explicit exclusions separate from transient blocks, including chained groups.
export function dependencyReasons(ops: DesignOperation[], excluded: number[]) {
  const absent = new Map<string, number>(),
    blocked = new Map<number, number>();
  ops.forEach((op, i) => {
    const cause = targets(op)
      .map((id) => absent.get(id))
      .find((n) => n !== undefined);
    if (cause !== undefined) blocked.set(i, cause);
    if ((cause !== undefined || excluded.includes(i)) && 'id' in op && op.id) absent.set(op.id, cause ?? i);
  });
  return blocked;
}
export function blockedOperations(ops: DesignOperation[], excluded: number[]) {
  return new Set(dependencyReasons(ops, excluded).keys());
}

export function reviewGroups(ops: DesignOperation[]) {
  const groups = new Map<string, number[]>();
  ops.forEach((op, i) => {
    const ids = targets(op);
    const id = ('id' in op && op.id) || (ids.length === 1 ? ids[0] : undefined);
    const key = id ? 'layer:' + id : 'step:' + i;
    const indices = groups.get(key) ?? [];
    indices.push(i);
    groups.set(key, indices);
  });
  return [...groups.values()];
}
