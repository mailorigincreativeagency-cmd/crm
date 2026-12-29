// src/middleware/error.middleware.ts

import { Request, Response, NextFunction } from "express";
import { AppError } from "../utils/AppError";

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
) {
  console.error("Error Logged to Server:", err);

  const isProduction = process.env.NODE_ENV === "production";

  // ---------------------------------------------
  // 1. Handle known application errors
  // ---------------------------------------------

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
      ...(!isProduction && {
        stack: err.stack,
      }),
    });
  }

  // ---------------------------------------------
  // 2. Handle unexpected / unknown errors
  // ---------------------------------------------

  const error = err as {
    message?: string;
    stack?: string;
    code?: string;
  };

  console.error("Unexpected Error:", error);

  return res.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: isProduction
        ? "Something went wrong on our end. Please try again later."
        : error.message || "Internal server error",
    },
    ...(!isProduction && {
      stack: error.stack,
    }),
  });
}
