import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** The public deployment, used for server functions this checkout has no keys for. */
const PUBLIC_ORIGIN = "https://kola-brown.vercel.app";

/** Each Vercel function in api/, the module that implements it, and the keys it signs with. */
const functions = [
  { path: "/api/sandbox", module: "/server/sandbox.ts", handler: "handleSandbox", keys: ["KOLA_ADMIN_SECRET", "KOLA_ISSUER_SECRET"] },
  { path: "/api/relay", module: "/server/relay.ts", handler: "handleRelay", keys: ["KOLA_RELAYER_SECRET"] },
] as const;

/**
 * Serves the api/ functions during `npm run dev`, mirroring Vercel. With a
 * function's keys set it runs locally. Without them, and on the public
 * contract, it forwards to the public deployment, so a fresh clone can run
 * every flow with no keys of its own. KOLA_SANDBOX_UPSTREAM overrides the
 * origin it forwards to.
 */
function serverFunctions(): Plugin {
  return {
    name: "kola-server-functions",
    configureServer(server) {
      for (const fn of functions) {
        server.middlewares.use(fn.path, async (req, res) => {
          const reply = (status: number, body: string) => {
            res.statusCode = status;
            res.setHeader("content-type", "application/json");
            res.end(body);
          };
          if (req.method !== "POST") return reply(405, JSON.stringify({ ok: false, message: "POST only." }));
          let raw = "";
          for await (const chunk of req) raw += chunk;

          const env = process.env;
          const hasKeys = fn.keys.every((k) => env[k]);
          const origin = env.KOLA_SANDBOX_UPSTREAM ?? (env.VITE_KOLA_CONTRACT_ID ? "" : PUBLIC_ORIGIN);
          if (!hasKeys && origin) {
            try {
              const upstream = await fetch(`${origin.replace(/\/api\/sandbox$/, "")}${fn.path}`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: raw,
              });
              return reply(upstream.status, await upstream.text());
            } catch {
              return reply(502, JSON.stringify({ ok: false, message: "The public deployment can't be reached." }));
            }
          }

          const mod = await server.ssrLoadModule(fn.module);
          let parsed: unknown = null;
          try {
            parsed = JSON.parse(raw);
          } catch {
            /* handled as invalid below */
          }
          const { status, body } = await mod[fn.handler](parsed);
          reply(status, JSON.stringify(body));
        });
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));
  return {
    plugins: [react(), serverFunctions()],
    define: { global: "globalThis" },
    build: { target: "es2022", chunkSizeWarningLimit: 2500 },
  };
});
