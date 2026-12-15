import type { VercelRequest, VercelResponse } from "@vercel/node";
import { handleSandbox } from "../server/sandbox.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, message: "POST only." });
    return;
  }
  const { status, body } = await handleSandbox(req.body);
  res.status(status).json(body);
}
