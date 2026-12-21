import {listeningPage} from "../app/listen.mjs";
import {musicAPI} from "./music.mjs";
import {renderShell,profileKey} from "../app/shell";
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

const worker = {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/api/")) {
      const prior = request.headers.get("X-Music-Profile");
      if (prior && prior !== await profileKey(request)) return Response.json({error:"Cambió la sesión. Volvé a abrir Música."},{status:409,headers:{"Cache-Control":"no-store","X-Music-Session":"changed"}});
      return musicAPI(request, env);
    }
    if ((path === "/" || path === "/index.html") && (request.method === "GET" || request.method === "HEAD")) {
      const params = new URL(request.url).searchParams;
      if (params.has("escuchar") || params.has("lista")) return listeningPage(request,env);
      return new Response(request.method === "HEAD" ? null : await renderShell(request), {
        headers: {"Content-Type":"text/html; charset=utf-8", "Cache-Control":"private, no-store"}
      });
    }
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
  },
};

export default worker;
