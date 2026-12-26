import {guestPass,requiresPass,gatedHTML,expired} from "./guest.mjs";
import {playbackAPI} from "./stats.mjs";
import {voiceMode,djVoice} from "./voice.mjs";
import {aiRadio,radioMode} from "./radio.mjs";
import {musicMCP} from "./agents.mjs";
import {chatGPTSignInPath} from "../app/chatgpt-auth";
import {listeningPage} from "../app/listen.mjs";
import {musicAPI} from "./music.mjs";
import {renderShell,profileKey} from "../app/shell";
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

const worker = {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    const url = new URL(request.url);
    const path = url.pathname;
    const config = env as Cloudflare.Env & { MUSIC_GUEST_SECRET?: string };
    if (path === "/mcp") return musicMCP(request,env);
    if (path.startsWith("/api/")) {
      const prior = request.headers.get("X-Music-Profile");
      if (prior && prior !== await profileKey(request)) return Response.json({error:"Cambió la sesión. Volvé a abrir Música."},{status:409,headers:{"Cache-Control":"no-store","X-Music-Session":"changed"}});
      if(requiresPass(path) && !(await guestPass(request,config.MUSIC_GUEST_SECRET)).allowed) {
        return Response.json({error:"Iniciá sesión para seguir escuchando."},{status:401,headers:{"Cache-Control":"private, no-store","X-Music-Login":"required"}});
      }
      if(path==="/api/plays"||path==="/api/stats"||path==="/api/taste")return playbackAPI(request,env);
      if(path==="/api/radio/voice")return djVoice(request,env);
      if(path==="/api/radio/ai")return aiRadio(request,env);
      return musicAPI(request, env);
    }
    if ((path === "/" || path === "/index.html") && (request.method === "GET" || request.method === "HEAD")) {
      const pass=await guestPass(request,config.MUSIC_GUEST_SECRET,true);
      if(!pass.allowed)return expired(chatGPTSignInPath(path+url.search));
      const page=url.searchParams.has("escuchar")||url.searchParams.has("lista")
        ? await listeningPage(request,env)
        : new Response(request.method === "HEAD" ? null : await renderShell(request,radioMode(request,env),voiceMode(request,env)), {
            headers: {"Content-Type":"text/html; charset=utf-8", "Cache-Control":"private, no-store"}
          });
      return gatedHTML(page,pass);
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
