/** Inspect only static imports: a dynamic route/map import must not count toward startup. */
export type ClientChunk = {
  fileName: string;
  isEntry: boolean;
  imports: readonly string[];
  moduleIds: readonly string[];
  code: string;
};

const mapEngine = /(?:^|\/)node_modules\/(?:maplibre-gl|pmtiles|@protomaps\/basemaps)(?:\/|$)/;

export function auditClientBundle(chunks: readonly ClientChunk[]) {
  const byName = new Map(chunks.map(chunk => [chunk.fileName, chunk]));
  const entries = chunks.filter(chunk => chunk.isEntry);
  if (!entries.length) throw new Error("Client bundle audit: no entry chunks found");
  const eager = new Set<string>();
  function visit(name: string) {
    const chunk = byName.get(name);
    if (!chunk || eager.has(name)) return;
    eager.add(name);
    for (const dependency of chunk.imports) visit(dependency);
  }
  for (const entry of entries) visit(entry.fileName);
  const mapChunks = chunks.filter(chunk => chunk.moduleIds.some(id => mapEngine.test(id.replaceAll("\\", "/"))));
  if (!mapChunks.length) throw new Error("Client bundle audit: expected map modules are missing");
  const eagerMap = mapChunks.filter(chunk => eager.has(chunk.fileName)).map(chunk => chunk.fileName);
  return {
    eagerFiles: [...eager].sort(),
    eagerBytes: chunks.filter(chunk => eager.has(chunk.fileName)).reduce((sum, chunk) => sum + new TextEncoder().encode(chunk.code).length, 0),
    mapFiles: mapChunks.map(chunk => chunk.fileName).sort(),
    eagerMap,
  };
}
