export type PipelineNode = { id: string; kind?: 'logic' | 'register' | 'memory' | 'ip'; fixedLatency?: number; alignmentGroup?: string };
export type PipelineEdge = { from: string; to: string; netName?: string; alignmentGroup?: string };
export type Arrival = { nodeId: string; stage: number; fixedLatency: number; path: string[] };

export interface PipelineGraph { nodes: readonly PipelineNode[]; edges: readonly PipelineEdge[]; }

function nodeCost(node: PipelineNode): { stage: number; fixedLatency: number } {
  return { stage: node.kind === 'register' ? 1 : 0, fixedLatency: (node.kind === 'register' ? 1 : 0) + (node.fixedLatency ?? 0) };
}

/** Acyclic portions of the graph are propagated deterministically from roots. */
export function propagatePipelineStages(graph: PipelineGraph, roots: readonly string[]): Map<string, Arrival> {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const outgoing = new Map<string, PipelineEdge[]>();
  for (const edge of graph.edges) outgoing.set(edge.from, [...(outgoing.get(edge.from) ?? []), edge]);
  const result = new Map<string, Arrival>();
  const visit = (id: string, stage: number, fixedLatency: number, path: string[], active: Set<string>) => {
    const node = byId.get(id);
    if (!node || active.has(id)) return;
    const cost = nodeCost(node);
    const next = { nodeId: id, stage: stage + cost.stage, fixedLatency: fixedLatency + cost.fixedLatency, path: [...path, id] };
    const previous = result.get(id);
    if (previous && (previous.stage > next.stage || (previous.stage === next.stage && previous.fixedLatency >= next.fixedLatency))) return;
    result.set(id, next);
    const nextActive = new Set(active).add(id);
    for (const edge of outgoing.get(id) ?? []) visit(edge.to, next.stage, next.fixedLatency, next.path, nextActive);
  };
  for (const root of [...roots].sort()) visit(root, 0, 0, [], new Set());
  return result;
}

export function findReconvergenceMismatches(graph: PipelineGraph, arrivals: ReadonlyMap<string, Arrival>): { nodeId: string; stages: number[]; delta: number }[] {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const incoming = new Map<string, string[]>();
  for (const edge of graph.edges) incoming.set(edge.to, [...(incoming.get(edge.to) ?? []), edge.from]);
  const result: { nodeId: string; stages: number[]; delta: number }[] = [];
  for (const [nodeId] of incoming) {
    const incomingEdges = graph.edges.filter((edge) => edge.to === nodeId);
    const hasGroups = incomingEdges.some((edge) => edge.alignmentGroup || nodes.get(edge.from)?.alignmentGroup);
    const comparable = hasGroups ? incomingEdges.filter((edge) => edge.alignmentGroup || nodes.get(edge.from)?.alignmentGroup) : incomingEdges;
    const stages = comparable.map((edge) => arrivals.get(edge.from)?.stage).filter((stage): stage is number => stage !== undefined);
    const unique = [...new Set(stages)].sort((a, b) => a - b);
    if (unique.length > 1) result.push({ nodeId, stages: unique, delta: unique[unique.length - 1]! - unique[0]! });
  }
  return result;
}
