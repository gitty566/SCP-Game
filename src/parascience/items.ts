/** Item tag queries against the content registry (equipment checks for solvers). */
import type { ReadonlyWorld } from '../core/ecs.ts';
import type { ContentRegistry } from '../core/registry.ts';
import type { EntityId, ItemStack } from '../core/components.ts';

export function itemTags(content: ContentRegistry, itemId: string): string[] {
  return content.get('items', itemId)?.tags ?? [];
}

export function equippedTagged(world: ReadonlyWorld, content: ContentRegistry, id: EntityId, tag: string): ItemStack | undefined {
  const inv = world.get(id, 'Inventory');
  if (!inv) return undefined;
  for (const uid of Object.values(inv.equipped)) {
    const stack = inv.items.find((s) => s.uid === uid);
    if (stack && itemTags(content, stack.id).includes(tag)) return stack;
  }
  return undefined;
}

export function carriedTagged(world: ReadonlyWorld, content: ContentRegistry, id: EntityId, tag: string): ItemStack | undefined {
  return world.get(id, 'Inventory')?.items.find((s) => itemTags(content, s.id).includes(tag));
}
