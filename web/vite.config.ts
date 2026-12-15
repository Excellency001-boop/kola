import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/** Serves api/sandbox during `npm run dev`, mirroring the Vercel function. */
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
