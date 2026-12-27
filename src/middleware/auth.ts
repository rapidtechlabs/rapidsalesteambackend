import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";

/**
 * Constant-time API key / Bearer token authentication for admin API routes.
 * In development, if ADMIN_API_KEY is empty, requests are allowed with a warning header.
 */
export function requireAdminAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!env.ADMIN_API_KEY) {
    if (env.NODE_ENV === "production") {
      res.status(503).json({
        error: "Server misconfiguration: ADMIN_API_KEY must be set in production",
      });
      return;
    }
    res.setHeader("X-Auth-Warning", "ADMIN_API_KEY-not-configured-dev-mode");
    next();
    return;
  }

  const authHeader = req.headers.authorization;
  const apiKeyHeader = req.headers["x-api-key"];

  let provided = "";
  if (authHeader?.startsWith("Bearer ")) {
    provided = authHeader.slice(7).trim();
  } else if (typeof apiKeyHeader === "string") {
    provided = apiKeyHeader.trim();
  }

  if (!provided) {
    res.status(401).json({ error: "Missing authorization token" });
    return;
  }

  const expectedBuf = Buffer.from(env.ADMIN_API_KEY);
  const providedBuf = Buffer.from(provided);

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    res.status(403).json({ error: "Invalid authorization token" });
    return;
  }

  next();
}
