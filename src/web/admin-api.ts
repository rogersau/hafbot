import type { RouteParams } from "../runtime/admin-route-registry";
import type { WebRequestContext } from "./request-context";
import { adminApiRouteEntries, type AdminApiRouteEntry } from "./admin-api-routes";

type RequestContext = { request: Request; context: WebRequestContext };

export type MatchedAdminApiRoute = {
  operationId: string;
  params: RouteParams;
  billing: boolean;
};

type RouteEntryWithSegments = {
  entry: AdminApiRouteEntry;
  segments: readonly string[];
};

const routeEntries: readonly RouteEntryWithSegments[] = adminApiRouteEntries.map((entry) => ({
  entry,
  segments: entry[1].split("/"),
}));

export function handleAdminApiRequest({ request, context }: RequestContext) {
  const pathname = new URL(request.url).pathname;
  const method = request.method;
  const exact = matchAdminApiRoute(method, pathname);
  if (exact) {
    if (exact.billing) {
      return context.haf?.billingApi?.(exact.operationId, request) ?? adminApiNotFound(context);
    }
    if (!pathname.startsWith("/admin/api/")) {
      return new Response("Not found", { status: 404 });
    }
    return (
      context.haf?.adminApi?.(exact.operationId, request, exact.params) ?? adminApiNotFound(context)
    );
  }

  const knownPath = matchAdminApiRoute(undefined, pathname);
  if (knownPath) {
    if (knownPath.billing) {
      if (context.haf?.billingApi) return methodNotAllowed();
      return adminApiNotFound(context);
    }
    // HEAD and OPTIONS on Admin (non-Billing) paths have always answered
    // 404 (see test/admin-routes.test.ts); other unsupported methods on a
    // known path are 405.
    if (method !== "HEAD" && method !== "OPTIONS" && context.haf?.adminApi) {
      return methodNotAllowed();
    }
    return adminApiNotFound(context);
  }

  return unknownAdminApiNotFound(pathname, context);
}

export function matchAdminApiRoute(
  method: string | undefined,
  pathname: string,
): MatchedAdminApiRoute | null {
  const actual = pathname.split("/");
  let best: (MatchedAdminApiRoute & { segments: readonly string[] }) | null = null;
  for (const { entry, segments } of routeEntries) {
    const [entryMethod, , operationId, billing] = entry;
    if (method !== undefined && entryMethod !== method) continue;
    const params = matchSegments(segments, actual);
    if (!params) continue;
    if (!best || isMoreSpecific(segments, best.segments)) {
      best = { operationId, params, billing, segments };
    }
  }
  return best
    ? { operationId: best.operationId, params: best.params, billing: best.billing }
    : null;
}

function matchSegments(expected: readonly string[], actual: readonly string[]): RouteParams | null {
  if (expected.length !== actual.length) return null;
  const params: RouteParams = {};
  for (const [index, segment] of expected.entries()) {
    const value = actual[index]!;
    if (segment.startsWith(":")) {
      if (value === "") return null;
      params[segment.slice(1)] = decodeSegment(value);
    } else if (segment !== value) {
      return null;
    }
  }
  return params;
}

function isMoreSpecific(candidate: readonly string[], current: readonly string[]): boolean {
  for (const [index, segment] of candidate.entries()) {
    const candidateIsParam = segment.startsWith(":");
    const currentIsParam = current[index]!.startsWith(":");
    if (candidateIsParam !== currentIsParam) return !candidateIsParam;
  }
  return false;
}

function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function unknownAdminApiNotFound(pathname: string, context: WebRequestContext): Response {
  if (pathname.startsWith("/admin/api/")) return adminApiNotFound(context);
  return new Response("Not found", { status: 404 });
}

function methodNotAllowed(): Response {
  return Response.json({ error: "Method not allowed" }, { status: 405 });
}

function adminApiNotFound(context: WebRequestContext): Response {
  return context.haf?.adminApi
    ? Response.json({ error: "Not found" }, { status: 404 })
    : new Response("Not found", { status: 404 });
}
