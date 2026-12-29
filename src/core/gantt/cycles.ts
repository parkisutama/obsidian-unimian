// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

function compareIds(left: string, right: string): number {
	return left < right ? -1 : left > right ? 1 : 0;
}

/** Ids on a directed cycle, self-links included. Ids merely downstream of one are not. */
export function cycleMembers(
	ids: ReadonlySet<string>,
	successors: ReadonlyMap<string, readonly string[]>,
): Set<string> {
	const reverse = new Map<string, string[]>();
	for (const id of ids) reverse.set(id, []);
	for (const [id, targets] of successors)
		for (const target of targets) reverse.get(target)?.push(id);
	for (const sources of reverse.values()) sources.sort(compareIds);

	const visited = new Set<string>();
	const finished: string[] = [];
	for (const root of [...ids].sort(compareIds)) {
		if (visited.has(root)) continue;
		visited.add(root);
		const stack: { id: string; next: number }[] = [{ id: root, next: 0 }];
		while (stack.length > 0) {
			const frame = stack[stack.length - 1]!;
			const next = successors.get(frame.id) ?? [];
			if (frame.next < next.length) {
				const child = next[frame.next++]!;
				if (ids.has(child) && !visited.has(child)) {
					visited.add(child);
					stack.push({ id: child, next: 0 });
				}
			} else {
				finished.push(frame.id);
				stack.pop();
			}
		}
	}

	const assigned = new Set<string>();
	const cycles = new Set<string>();
	for (let index = finished.length - 1; index >= 0; index -= 1) {
		const root = finished[index]!;
		if (assigned.has(root)) continue;
		const component: string[] = [];
		const stack = [root];
		assigned.add(root);
		while (stack.length > 0) {
			const id = stack.pop()!;
			component.push(id);
			for (const predecessor of reverse.get(id) ?? [])
				if (!assigned.has(predecessor)) {
					assigned.add(predecessor);
					stack.push(predecessor);
				}
		}
		if (component.length > 1 || successors.get(root)?.includes(root))
			for (const id of component) cycles.add(id);
	}
	return cycles;
}
