import catalogJson from "./data/catalog.json" with { type: "json" };

export type CatalogParam = { name: string; required: boolean };

export type CatalogOp = {
  operationId: string;
  method: string;
  path: string;
  tag: string;
  summary: string;
  pathParams: CatalogParam[];
  queryParams: CatalogParam[];
  hasBody: boolean;
};

export const catalog = catalogJson as CatalogOp[];

const byId = new Map(catalog.map((op) => [op.operationId.toLowerCase(), op]));

export function getOperation(operationId: string): CatalogOp | undefined {
  return byId.get(operationId.toLowerCase());
}

export function searchCatalog(options: {
  query?: string;
  tag?: string;
  method?: string;
  limit?: number;
  allow?: (op: CatalogOp) => boolean;
}): CatalogOp[] {
  const q = (options.query || "").trim().toLowerCase();
  const tag = (options.tag || "").trim().toLowerCase();
  const method = (options.method || "").trim().toUpperCase();
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);

  const hits = catalog.filter((op) => {
    if (options.allow && !options.allow(op)) return false;
    if (tag && op.tag.toLowerCase() !== tag) return false;
    if (method && op.method !== method) return false;
    if (!q) return true;
    const hay = `${op.operationId} ${op.path} ${op.summary} ${op.tag}`.toLowerCase();
    return q.split(/\s+/).every((token) => hay.includes(token));
  });

  return hits.slice(0, limit);
}

export function summarizeOp(op: CatalogOp): Record<string, unknown> {
  return {
    operationId: op.operationId,
    method: op.method,
    path: op.path,
    tag: op.tag,
    summary: op.summary,
    pathParams: op.pathParams,
    queryParams: op.queryParams,
    hasBody: op.hasBody,
  };
}
