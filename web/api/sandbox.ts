import type { Request, Response } from "./_http.js";
import { handleSandbox } from "../server/sandbox.js";

export default async function handler(req: Request, res: Response) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, message: "POST only." });
    return;
  }
  const { status, body } = await handleSandbox(req.body);
  res.status(status).json(body);
}
