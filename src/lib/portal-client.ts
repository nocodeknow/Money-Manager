import { z } from "zod/v4";
import {
  clientSettingsSchema,
  clientWriteSchema,
  portalStatementsSchema,
  type ClientWrite,
} from "../../shared/portal";
import { AUTH_REQUIRED_EVENT } from "./auth-client";

export function createClientAccess(fetcher: typeof fetch = (...args) => fetch(...args)) {
  async function request(path: string, method = "GET", body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await fetcher(path, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(20_000),
        ...(body === undefined
          ? {}
          : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
    } catch {
      throw new Error("Could not reach Money Manager. Check the connection and retry.");
    }
    if (response.status === 401) window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT));
    if (!response.ok) {
      const result: unknown = await response.json().catch(() => null);
      const error = z.object({ error: z.string() }).safeParse(result);
      throw new Error(error.success ? error.data.error : "Could not complete this request. Please retry.");
    }
    if (response.status === 204) return undefined;
    try {
      return await response.json();
    } catch {
      throw new Error("Money Manager returned an invalid response. Please retry.");
    }
  }
  function parse<T>(schema: z.ZodType<T>, value: unknown): T {
    const result = schema.safeParse(value);
    if (!result.success) throw new Error("Money Manager returned an invalid response. Please retry.");
    return result.data;
  }
  const successSchema = z.object({ success: z.literal(true) });
  const clientPath = (id: string) => `/api/clients/${encodeURIComponent(id)}`;
  const loadSettings = async () => parse(clientSettingsSchema, await request("/api/clients"));
  return {
    loadSettings,
    async save(input: ClientWrite, id: string | null) {
      const draft = clientWriteSchema.safeParse(input);
      if (!draft.success)
        throw new Error(draft.error.issues[0]?.message ?? "Check the client access details.");
      return parse(
        clientSettingsSchema,
        await request(
          id === null ? "/api/clients" : clientPath(id),
          id === null ? "POST" : "PUT",
          draft.data,
        ),
      );
    },
    async createInvitation(id: string) {
      const result = parse(z.object({ url: z.url() }), await request(`${clientPath(id)}/invite`, "POST", {}));
      return result.url;
    },
    async signOut(id: string) {
      parse(successSchema, await request(`${clientPath(id)}/sign-out`, "POST", {}));
    },
    async remove(id: string) {
      await request(clientPath(id), "DELETE");
      return loadSettings();
    },
    async register(token: string, password: string) {
      parse(successSchema, await request("/api/portal/register", "POST", { token, password }));
    },
    async loadStatements() {
      return parse(portalStatementsSchema, await request("/api/portal/statements")).statements;
    },
  };
}
export const clientAccess = createClientAccess();
