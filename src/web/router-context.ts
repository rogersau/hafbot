import type { WebRequestContext } from "./request-context";

export type AdminDocumentData = Pick<
  WebRequestContext["admin"],
  "authenticated" | "userProfile" | "workerVersion"
>;

export interface WebRouterContext {
  admin?: AdminDocumentData;
}
