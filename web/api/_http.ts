/**
 * The slice of Vercel's Node request and response helpers these functions
 * use. Declared here instead of importing @vercel/node, which is only types
 * for us and would pull a server toolchain into the install.
 */
export interface Request {
  method?: string;
  /** Parsed JSON body (Vercel parses application/json before the handler runs). */
  body: unknown;
}

export interface Response {
  status(code: number): Response;
  json(body: unknown): void;
}
