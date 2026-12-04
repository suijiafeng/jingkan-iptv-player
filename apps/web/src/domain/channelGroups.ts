/** Groups records connected by any shared key, including links discovered later. */
export function groupBySharedKeys<Item>(
  items: readonly Item[],
  keysFor: (item: Item) => Iterable<string>
): Item[][] {
  const parents = items.map((_item, index) => index);
  const indexByKey = new Map<string, number>();

  function root(index: number): number {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]];
      index = parents[index];
    }
    return index;
  }

  items.forEach((item, index) => {
    for (const key of keysFor(item)) {
      const previous = indexByKey.get(key);
      if (previous === undefined) indexByKey.set(key, index);
      else parents[root(index)] = root(previous);
    }
  });

  const groups = new Map<number, Item[]>();
  items.forEach((item, index) => {
    const groupRoot = root(index);
    const group = groups.get(groupRoot);
    if (group) group.push(item);
    else groups.set(groupRoot, [item]);
  });
  return Array.from(groups.values());
}
