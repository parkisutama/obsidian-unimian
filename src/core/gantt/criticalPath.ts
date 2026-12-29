// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType, Task } from "@jaeungkim/gantt-chart";
import { cycleMembers } from "./cycles";
import { dateSpan, dependencyGap } from "./dependencyRules";
import type { LinkCoverage, MissingReason, TaskFacts } from "./taskFacts";

export interface CriticalPathInput {
	tasks: readonly Task[];
	facts: ReadonlyMap<string, TaskFacts>;
	coverage: LinkCoverage;
}

export type IncompleteReason =
	| { kind: "cycle"; taskIds: string[] }
	| { kind: "phase-link"; taskId: string; predecessorId: string; type: DependencyType }
	| { kind: "missing"; taskId: string; target: string; reason: MissingReason }
	| { kind: "undated-successor" | "undated-child"; taskId: string; target: string }
	| { kind: "unreadable-date"; taskId: string };

export interface OutOfSequenceLink {
	predecessorId: string;
	successorId: string;
	type: DependencyType;
}

export interface CriticalNetwork {
	taskIds: string[];
	finish?: number;
	incomplete: IncompleteReason[];
	outdated: string[];
	outOfSequence: OutOfSequenceLink[];
}

export interface CriticalTask {
	network: number;
	state: "critical" | "float" | "finished" | "incomplete" | "out-of-sequence" | "single";
	float?: number;
	push?: number;
	reserve?: { deadlineId: string; value: number };
}

export interface CriticalPathResult {
	tasks: ReadonlyMap<string, CriticalTask>;
	networks: readonly CriticalNetwork[];
}

export const CRITICAL_CLASS = "unimian-gantt-critical";

const DAY = 86_400_000;

interface Node {
	task: Task;
	fact: TaskFacts;
	start: number;
	finish: number;
	phase: boolean;
	deadline: boolean;
}

interface Link {
	predecessorId: string;
	successorId: string;
	type: DependencyType;
	sources: string[];
	targets: string[];
	deadlineTarget?: string;
	phaseProblem?: boolean;
}

function unique(values: string[]): string[] {
	return [...new Set(values)].sort();
}

function sortedLinks(task: Task): NonNullable<Task["dependencies"]> {
	return [...(task.dependencies ?? [])].sort(
		(a, b) => a.targetId.localeCompare(b.targetId) || a.type.localeCompare(b.type),
	);
}

function analyzeNodes(input: CriticalPathInput): Map<string, Node> {
	const ids = new Set(input.tasks.map((task) => task.id));
	const parents = new Set(
		input.tasks.map((task) => task.parentId).filter((id): id is string => !!id && ids.has(id)),
	);
	const nodes = new Map<string, Node>();
	for (const task of input.tasks) {
		const fact = input.facts.get(task.id) ?? {
			kind: "work",
			finished: false,
			startObserved: false,
			outdated: false,
			unreadable: false,
		};
		const phase = parents.has(task.id);
		const deadline = fact.kind === "deadline";
		const span = dateSpan(task, fact.kind !== "work");
		const finish = fact.kind === "deadline" ? span.end : (fact.finish ?? span.end);
		const chosenStart =
			fact.kind === "event"
				? finish
				: fact.startObserved && fact.start !== undefined
					? fact.start
					: span.start;
		nodes.set(task.id, {
			task,
			fact,
			phase,
			deadline,
			start: chosenStart > finish ? finish : chosenStart,
			finish,
		});
	}
	return nodes;
}

function leafIds(
	id: string,
	nodes: ReadonlyMap<string, Node>,
	children: ReadonlyMap<string, string[]>,
): string[] {
	const result: string[] = [];
	const pending = [id];
	while (pending.length) {
		const current = pending.pop()!;
		const descendants = children.get(current);
		if (descendants?.length) pending.push(...descendants);
		else if (!nodes.get(current)?.deadline) result.push(current);
	}
	return unique(result);
}

function makeLinks(
	nodes: ReadonlyMap<string, Node>,
	children: ReadonlyMap<string, string[]>,
): Link[] {
	const links: Link[] = [];
	for (const [successorId, successor] of nodes) {
		for (const dependency of sortedLinks(successor.task)) {
			const predecessor = nodes.get(dependency.targetId);
			if (!predecessor || predecessor.deadline || successor.deadline) continue;
			const sourcePhase = predecessor.phase;
			const targetPhase = successor.phase;
			const exact =
				(!sourcePhase || dependency.type === "FS" || dependency.type === "FF") &&
				(!targetPhase || dependency.type === "FS" || dependency.type === "SS");
			const sources = sourcePhase
				? leafIds(predecessor.task.id, nodes, children)
				: [predecessor.task.id];
			const targets = targetPhase ? leafIds(successor.task.id, nodes, children) : [successorId];
			if (!sources.length || !targets.length) continue;
			links.push({
				predecessorId: dependency.targetId,
				successorId,
				type: dependency.type,
				sources,
				targets,
				phaseProblem: !exact,
			});
		}
	}
	return links;
}

function makeDeadlineLinks(
	nodes: ReadonlyMap<string, Node>,
	children: ReadonlyMap<string, string[]>,
): Link[] {
	const links: Link[] = [];
	for (const [id, node] of nodes) {
		if (!node.deadline) continue;
		for (const dependency of sortedLinks(node.task)) {
			const predecessor = nodes.get(dependency.targetId);
			if (!predecessor) continue;
			const sources = predecessor.phase
				? leafIds(predecessor.task.id, nodes, children)
				: [predecessor.task.id];
			if (sources.length)
				links.push({
					predecessorId: dependency.targetId,
					successorId: id,
					type: dependency.type,
					sources,
					targets: [],
					deadlineTarget: id,
					phaseProblem: predecessor.phase && dependency.type !== "FS" && dependency.type !== "FF",
				});
		}
	}
	return links;
}

function components(
	nodes: ReadonlyMap<string, Node>,
	links: readonly Link[],
	coverage: LinkCoverage,
	children: ReadonlyMap<string, string[]>,
): string[][] {
	const parent = new Map<string, string>();
	const find = (id: string): string => {
		let root = parent.get(id);
		if (root === undefined) {
			parent.set(id, id);
			return id;
		}
		while (root !== parent.get(root)) root = parent.get(root)!;
		let current = id;
		while (current !== root) {
			const next = parent.get(current)!;
			parent.set(current, root);
			current = next;
		}
		return root;
	};
	const join = (a: string, b: string) => {
		const rootA = find(a);
		const rootB = find(b);
		if (rootA !== rootB) parent.set(rootB, rootA);
	};
	for (const link of links) {
		const first = link.sources[0];
		if (first) {
			for (const source of link.sources) join(first, source);
			for (const target of link.targets) join(first, target);
		}
	}
	for (const phaseId of coverage.missing.keys()) {
		const leaves = leafIds(phaseId, nodes, children);
		for (const leaf of leaves.slice(1)) join(leaves[0]!, leaf);
	}
	for (const [id, node] of nodes) if (!node.phase && !node.deadline) find(id);
	const groups = new Map<string, string[]>();
	for (const id of parent.keys()) {
		const root = find(id);
		const group = groups.get(root) ?? [];
		group.push(id);
		groups.set(root, group);
	}
	return [...groups.values()].map(unique).sort((a, b) => a[0]!.localeCompare(b[0]!));
}

/** Each link is a junction node, so a phase link does not expand into every pair of leaves. */
function topologicalOrder(
	ids: readonly string[],
	links: readonly Link[],
): { order: string[]; cycles: string[] } {
	const edges = new Map<string, string[]>();
	for (const id of ids) edges.set(id, []);
	for (const [index, link] of links.entries()) {
		const junction = `\0${index}`;
		edges.set(junction, link.targets);
		for (const source of link.sources) edges.get(source)!.push(junction);
	}
	const indegree = new Map([...edges.keys()].map((id) => [id, 0]));
	for (const targets of edges.values())
		for (const target of targets) indegree.set(target, indegree.get(target)! + 1);
	const isTask = (id: string) => !id.startsWith("\0");
	const ready = [...edges.keys()].filter((id) => indegree.get(id) === 0);
	for (let index = 0; index < ready.length; index += 1)
		for (const target of edges.get(ready[index]!)!) {
			const left = indegree.get(target)! - 1;
			indegree.set(target, left);
			if (left === 0) ready.push(target);
		}
	const cycles = ready.length === edges.size ? [] : [...cycleMembers(new Set(edges.keys()), edges)];
	return { order: ready.filter(isTask), cycles: unique(cycles.filter(isTask)) };
}

function sourceBoundary(node: Node, type: DependencyType): number {
	return type === "FS" || type === "FF" ? node.finish : node.start;
}

function targetBoundary(node: Node, type: DependencyType): number {
	return type === "FS" || type === "SS" ? node.start : node.finish;
}

function fixedSource(node: Node, type: DependencyType): boolean {
	return type === "FS" || type === "FF" ? node.fact.finished : node.fact.startObserved;
}

function fixedTarget(node: Node, type: DependencyType): boolean {
	return type === "FS" || type === "SS" ? node.fact.startObserved : node.fact.finished;
}

function dateTask(node: Node): boolean {
	return node.task.startDate.length === 10 && node.task.endDate.length === 10;
}

function floorDate(node: Node, value: number): number {
	return dateTask(node) ? Math.floor(value / DAY) * DAY : value;
}

function ceilDate(node: Node, value: number): number {
	return dateTask(node) ? Math.ceil(value / DAY) * DAY : value;
}

function normalize(value: number): number {
	return value === 0 ? 0 : value;
}

function incompleteReasons(
	ids: readonly string[],
	nodes: ReadonlyMap<string, Node>,
	links: readonly Link[],
	coverage: LinkCoverage,
	cycles: readonly string[],
	children: ReadonlyMap<string, string[]>,
	deadlineLinks: readonly Link[],
): IncompleteReason[] {
	const reasons: IncompleteReason[] = [];
	if (cycles.length) reasons.push({ kind: "cycle", taskIds: unique([...cycles]) });
	const idSet = new Set(ids);
	for (const id of ids) {
		const node = nodes.get(id)!;
		if (node.fact.unreadable && !node.fact.finished)
			reasons.push({ kind: "unreadable-date", taskId: id });
		if (node.fact.finished) continue;
		for (const missing of coverage.missing.get(id) ?? [])
			reasons.push({ kind: "missing", taskId: id, ...missing });
		for (const target of coverage.undatedSuccessors.get(id) ?? [])
			reasons.push({ kind: "undated-successor", taskId: id, target });
	}
	for (const [phaseId, missing] of coverage.missing) {
		const leaves = leafIds(phaseId, nodes, children);
		for (const target of missing)
			for (const id of leaves)
				if (idSet.has(id) && !nodes.get(id)!.fact.finished)
					reasons.push({ kind: "missing", taskId: id, ...target });
	}
	const linkedPhases = new Set(
		[...links, ...deadlineLinks].flatMap((link) =>
			[link.predecessorId, link.successorId].filter((id) => nodes.get(id)?.phase),
		),
	);
	for (const phaseId of linkedPhases) {
		const pending = [phaseId];
		const visited = new Set<string>();
		while (pending.length) {
			const current = pending.pop()!;
			if (visited.has(current)) continue;
			visited.add(current);
			pending.push(...(children.get(current) ?? []).filter((id) => nodes.get(id)?.phase));
			for (const target of coverage.undatedChildren.get(current) ?? [])
				reasons.push({ kind: "undated-child", taskId: current, target });
		}
	}
	for (const link of [...links, ...deadlineLinks])
		if (link.phaseProblem)
			reasons.push({
				kind: "phase-link",
				taskId: link.successorId,
				predecessorId: link.predecessorId,
				type: link.type,
			});
	return [...new Map(reasons.map((reason) => [JSON.stringify(reason), reason])).values()].sort(
		(a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)),
	);
}

function groupedLinks(
	networks: readonly string[][],
	links: readonly Link[],
): {
	byTask: Map<string, number>;
	regular: Link[][];
	deadlines: Link[][];
} {
	const byTask = new Map<string, number>();
	const regular = networks.map(() => [] as Link[]);
	const deadlines = networks.map(() => [] as Link[]);
	networks.forEach((ids, index) => {
		for (const id of ids) byTask.set(id, index);
	});
	for (const link of links) {
		const index = byTask.get(link.sources[0]!);
		if (index !== undefined) regular[index]!.push(link);
	}
	return { byTask, regular, deadlines };
}

function groupDeadlines(
	links: readonly Link[],
	byTask: ReadonlyMap<string, number>,
	grouped: Link[][],
): void {
	for (const link of links) {
		const sourcesByNetwork = new Map<number, string[]>();
		for (const source of link.sources) {
			const index = byTask.get(source);
			if (index === undefined) continue;
			const sources = sourcesByNetwork.get(index) ?? [];
			sources.push(source);
			sourcesByNetwork.set(index, sources);
		}
		for (const [index, sources] of sourcesByNetwork) grouped[index]!.push({ ...link, sources });
	}
}

function findOutOfSequence(
	links: readonly Link[],
	nodes: ReadonlyMap<string, Node>,
): { links: OutOfSequenceLink[]; tasks: Set<string> } {
	const incoming = new Map<string, Link[]>();
	const result: OutOfSequenceLink[] = [];
	const tasks = new Set<string>();
	for (const link of links) {
		const sources = link.sources.filter((id) => !fixedSource(nodes.get(id)!, link.type));
		const targets = link.targets.filter((id) => !fixedTarget(nodes.get(id)!, link.type));
		if (sources.length && targets.length)
			for (const target of targets) {
				const list = incoming.get(target) ?? [];
				list.push(link);
				incoming.set(target, list);
			}
		if (!link.targets.some((id) => fixedTarget(nodes.get(id)!, link.type))) continue;
		if (!sources.length) continue;
		for (const source of sources) tasks.add(source);
		result.push({
			predecessorId: link.predecessorId,
			successorId: link.successorId,
			type: link.type,
		});
	}
	const pending = [...tasks];
	const processed = new Set<Link>();
	while (pending.length) {
		const target = pending.pop()!;
		for (const link of incoming.get(target) ?? []) {
			if (processed.has(link)) continue;
			processed.add(link);
			for (const source of link.sources)
				if (!tasks.has(source) && !fixedSource(nodes.get(source)!, link.type)) {
					tasks.add(source);
					pending.push(source);
				}
		}
	}
	return {
		links: [
			...new Map(
				result.map((link) => [`${link.predecessorId}\0${link.successorId}\0${link.type}`, link]),
			).values(),
		].sort(
			(a, b) =>
				a.predecessorId.localeCompare(b.predecessorId) ||
				a.successorId.localeCompare(b.successorId) ||
				a.type.localeCompare(b.type),
		),
		tasks,
	};
}

function outgoingLinks(links: readonly Link[]): Map<string, Link[]> {
	const outgoing = new Map<string, Link[]>();
	for (const link of links)
		for (const source of link.sources) {
			const list = outgoing.get(source) ?? [];
			list.push(link);
			outgoing.set(source, list);
		}
	return outgoing;
}

type Reserve = NonNullable<CriticalTask["reserve"]>;

/** Keeps the nearest deadline; equal reserves keep the first id. */
function offerReserve(reserves: Map<string, Reserve>, id: string, offer: Reserve): void {
	const current = reserves.get(id);
	if (
		!current ||
		offer.value < current.value ||
		(offer.value === current.value && offer.deadlineId < current.deadlineId)
	)
		reserves.set(id, offer);
}

function calculateRoomAndReserve(
	ids: readonly string[],
	order: readonly string[],
	nodes: ReadonlyMap<string, Node>,
	links: readonly Link[],
	deadlines: readonly Link[],
	finish: number | undefined,
): { room: Map<string, number>; reserve: Map<string, Reserve> } {
	const room = new Map<string, number>();
	const reserve = new Map<string, Reserve>();
	const outgoing = outgoingLinks(links);
	for (const id of ids) {
		const node = nodes.get(id)!;
		if (!node.fact.finished && finish !== undefined)
			room.set(id, floorDate(node, finish - node.finish));
	}
	for (const link of deadlines) {
		const deadline = nodes.get(link.deadlineTarget!)!;
		const span = { start: deadline.finish, end: deadline.finish };
		for (const source of link.sources) {
			const node = nodes.get(source)!;
			if (fixedSource(node, link.type)) continue;
			const value = floorDate(
				node,
				dependencyGap(link.type, { start: node.start, end: node.finish }, span),
			);
			offerReserve(reserve, source, { deadlineId: link.deadlineTarget!, value });
		}
	}
	const processed = new Set<Link>();
	for (const current of [...order].reverse())
		for (const link of outgoing.get(current) ?? []) {
			if (processed.has(link)) continue;
			processed.add(link);
			const roomTargets = link.targets
				.filter((id) => !fixedTarget(nodes.get(id)!, link.type))
				.map((id) => targetBoundary(nodes.get(id)!, link.type) + (room.get(id) ?? 0));
			const reserveTargets = link.targets
				.filter((id) => reserve.has(id) && !fixedTarget(nodes.get(id)!, link.type))
				.map((id) => ({
					boundary: targetBoundary(nodes.get(id)!, link.type) + reserve.get(id)!.value,
					deadlineId: reserve.get(id)!.deadlineId,
				}))
				.sort((a, b) => a.boundary - b.boundary || a.deadlineId.localeCompare(b.deadlineId));
			for (const source of link.sources) {
				const node = nodes.get(source)!;
				if (fixedSource(node, link.type)) continue;
				if (roomTargets.length) {
					const value = floorDate(node, Math.min(...roomTargets) - sourceBoundary(node, link.type));
					room.set(source, Math.min(room.get(source) ?? value, value));
				}
				const target = reserveTargets[0];
				if (target) {
					const value = floorDate(node, target.boundary - sourceBoundary(node, link.type));
					offerReserve(reserve, source, { deadlineId: target.deadlineId, value });
				}
			}
		}
	return { room, reserve };
}

function calculatePush(
	order: readonly string[],
	nodes: ReadonlyMap<string, Node>,
	links: readonly Link[],
): Map<string, number> {
	const pushes = new Map(order.map((id) => [id, 0]));
	const outgoing = outgoingLinks(links);
	const visited = new Set<string>();
	const processed = new Set<Link>();
	for (const current of order) {
		visited.add(current);
		for (const link of outgoing.get(current) ?? []) {
			if (processed.has(link) || !link.sources.every((id) => visited.has(id))) continue;
			processed.add(link);
			let boundary = -Infinity;
			for (const source of link.sources) {
				const node = nodes.get(source)!;
				boundary = Math.max(
					boundary,
					sourceBoundary(node, link.type) +
						(fixedSource(node, link.type) ? 0 : pushes.get(source)!),
				);
			}
			for (const target of link.targets) {
				const node = nodes.get(target)!;
				if (!fixedTarget(node, link.type))
					pushes.set(
						target,
						Math.max(
							pushes.get(target)!,
							ceilDate(node, Math.max(0, boundary - targetBoundary(node, link.type))),
						),
					);
			}
		}
	}
	return pushes;
}

function resultTask(
	id: string,
	network: number,
	nodes: ReadonlyMap<string, Node>,
	incomplete: boolean,
	outOfSequence: ReadonlySet<string>,
	single: boolean,
	room: ReadonlyMap<string, number>,
	pushes: ReadonlyMap<string, number>,
	reserves: ReadonlyMap<string, Reserve>,
): CriticalTask {
	const node = nodes.get(id)!;
	if (node.fact.finished) return { network, state: "finished" };
	if (incomplete) return { network, state: "incomplete" };
	if (outOfSequence.has(id)) return { network, state: "out-of-sequence" };
	const reserve = reserves.get(id);
	if (single) return { network, state: "single", ...(reserve ? { reserve } : {}) };
	const push = pushes.get(id) ?? 0;
	const float = normalize((room.get(id) ?? 0) - push);
	return {
		network,
		state: float <= 0 ? "critical" : "float",
		float,
		...(push > 0 ? { push } : {}),
		...(reserve ? { reserve: { ...reserve, value: normalize(reserve.value - push) } } : {}),
	};
}

export function analyzeCriticalPath(input: CriticalPathInput): CriticalPathResult {
	const nodes = analyzeNodes(input);
	const children = new Map<string, string[]>();
	for (const [id, node] of nodes) {
		const parentId = node.task.parentId;
		if (parentId && nodes.has(parentId)) {
			const list = children.get(parentId) ?? [];
			list.push(id);
			children.set(parentId, list);
		}
	}
	const links = makeLinks(nodes, children);
	const deadlineLinks = makeDeadlineLinks(nodes, children);
	const networks = components(nodes, links, input.coverage, children);
	const groups = groupedLinks(networks, links);
	groupDeadlines(deadlineLinks, groups.byTask, groups.deadlines);
	const output = new Map<string, CriticalTask>();
	const resultNetworks: CriticalNetwork[] = [];

	for (let componentIndex = 0; componentIndex < networks.length; componentIndex++) {
		const ids = networks[componentIndex]!;
		const internal = groups.regular[componentIndex]!;
		const networkDeadlines = groups.deadlines[componentIndex]!;
		const { order, cycles } = topologicalOrder(ids, internal);
		const reasons = incompleteReasons(
			ids,
			nodes,
			internal,
			input.coverage,
			cycles,
			children,
			networkDeadlines,
		);
		const incomplete = reasons.length > 0;
		const open = ids.filter((id) => !nodes.get(id)!.fact.finished);
		const finish = open.length ? Math.max(...open.map((id) => nodes.get(id)!.finish)) : undefined;
		if (!internal.length && !networkDeadlines.length && !reasons.length) continue;
		const { room, reserve } = calculateRoomAndReserve(
			ids,
			order,
			nodes,
			internal,
			networkDeadlines,
			finish,
		);
		const pushes = calculatePush(order, nodes, internal);
		const out = findOutOfSequence(internal, nodes);
		const networkIndex = resultNetworks.length;
		resultNetworks.push({
			taskIds: ids,
			...(incomplete || !open.length ? {} : { finish }),
			incomplete: reasons,
			outdated: unique(ids.filter((id) => nodes.get(id)!.fact.outdated)),
			outOfSequence: out.links,
		});
		for (const id of ids)
			output.set(
				id,
				resultTask(
					id,
					networkIndex,
					nodes,
					incomplete,
					out.tasks,
					ids.length === 1 && networkDeadlines.length > 0,
					room,
					pushes,
					reserve,
				),
			);
	}
	return { tasks: output, networks: resultNetworks };
}

export function annotateCriticalPath(tasks: Task[], result: CriticalPathResult | null): Task[] {
	return tasks.map((task) => {
		const tokens = (task.className ?? "")
			.split(/\s+/)
			.filter((token) => token && token !== CRITICAL_CLASS);
		if (result?.tasks.get(task.id)?.state === "critical") tokens.push(CRITICAL_CLASS);
		const className = tokens.join(" ");
		if ((task.className ?? "") === className) return task;
		const { className: _previous, ...rest } = task;
		return className ? { ...rest, className } : rest;
	});
}
