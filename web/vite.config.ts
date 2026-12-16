import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** The public deployment's desk, used when this checkout has no desk keys. */
const PUBLIC_DESK = "https://kola-brown.vercel.app/api/sandbox";

/**
 * Serves api/sandbox during `npm run dev`, mirroring the Vercel function.
 * With KOLA_ADMIN_SECRET and KOLA_ISSUER_SECRET set it signs locally. Without
 * them, and on the public contract, it forwards to the public desk, so a fresh
 * clone can run every role with no keys of its own.
 */
function sandboxApi(): Plugin {
  return {
    name: "kola-sandbox-api",
    configureServer(server) {
      server.middlewares.use("/api/sandbox", async (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end(JSON.stringify({ ok: false, message: "POST only." }));
          return;
        }
        let raw = "";
        for await (const chunk of req) raw += chunk;
        const env = process.env;
        const hasKeys = Boolean(env.KOLA_ADMIN_SECRET && env.KOLA_ISSUER_SECRET);
        const upstream = env.KOLA_SANDBOX_UPSTREAM ?? (env.VITE_KOLA_CONTRACT_ID ? "" : PUBLIC_DESK);
        if (!hasKeys && upstream) {
          try {
            const reply = await fetch(upstream, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: raw,
            });
            res.statusCode = reply.status;
            res.setHeader("content-type", "application/json");
            res.end(await reply.text());
          } catch {
            res.statusCode = 502;
            res.end(JSON.stringify({ ok: false, message: "The public sandbox desk can't be reached." }));
          }
          return;
        }
        const { handleSandbox } = await server.ssrLoadModule("/server/sandbox.ts");
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(raw);
        } catch {
          /* handled as invalid below */
        }
        const { status, body } = await handleSandbox(parsed);
        res.statusCode = status;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(body));
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));
  return {
    plugins: [react(), sandboxApi()],
    define: { global: "globalThis" },
    build: { target: "es2022", chunkSizeWarningLimit: 2500 },
  };
});
