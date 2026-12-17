import type { Request, Response } from "./_http.js";
import { handleRelay } from "../server/relay.js";

export default async function handler(req: Request, res: Response) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, message: "POST only." });
    return;
  }
  const { status, body } = await handleRelay(req.body);
  res.status(status).json(body);
}
