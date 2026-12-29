// src/modules/auth/auth.controller.ts
import { Request, Response, NextFunction } from "express";
import { AuthService } from "./auth.service";
import { RegisterInput, LoginInput } from "./auth.types";
import { config } from "../../config";
import { getClientIp } from "../../utils/getIp";

const authService = new AuthService();

export class AuthController {
  async register(req: Request, res: Response, next: NextFunction) {
    try {
      const input: RegisterInput = req.body;
      // Extract IP address for logging
      // const ipAddress = req.ip || req.socket.remoteAddress;
      const ipAddress = getClientIp(req);

      // Call the service - now returns only { user, message }
      const result = await authService.register(input, ipAddress);

      res.status(201).json({
        success: true,
        message: result.message,
        data: {
          user: result.user,
          // accessToken is removed from here
        },
      });
    } catch (error: any) {
      // Passes errors (like "User already exists") to your error handling middleware
      next(error);
    }
  }

  async verifyEmail(req: Request, res: Response, next: NextFunction) {
    try {
      const { token } = req.body;
      const ipAddress = getClientIp(req);
      const result = await authService.verifyEmail(token, ipAddress);

      res.json({
        success: true,
        message: result.message,
      });
    } catch (error: any) {
      next(error);
    }
  }

  async resendVerification(req: Request, res: Response, next: NextFunction) {
    try {
      const { email } = req.body;
      const result = await authService.resendVerificationEmail(email);

      res.json({
        success: true,
        message: result.message,
      });
    } catch (error: any) {
      next(error);
    }
  }

  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const input: LoginInput = req.body;

      // Get the client's IP address
      const ipAddress = getClientIp(req);

      console.log("IP address ----------------->", ipAddress);

      const result = await authService.login(input, ipAddress);

      // Store refresh token in HTTP-only cookie.
      // Frontend JavaScript cannot directly access this cookie.
      res.cookie("refreshToken", result.refreshToken, {
        httpOnly: config.cookies.httpOnly,
        secure: config.cookies.secure,
        sameSite: config.cookies.sameSite,
        maxAge: 15 * 24 * 60 * 60 * 1000,
      });

      // Only return the access token and user data to frontend.
      res.json({
        success: true,
        data: {
          user: result.user,
          accessToken: result.tokens.accessToken,
        },
      });
    } catch (error: any) {
      next(error);
    }
  }

  async forgotPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { email } = req.body;
      const result = await authService.forgotPassword(email);

      res.json({
        success: true,
        message: result.message,
      });
    } catch (error: any) {
      next(error);
    }
  }

  async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { token, password } = req.body;
      const result = await authService.resetPassword(token, password);

      res.json({
        success: true,
        message: result.message,
      });
    } catch (error: any) {
      next(error);
    }
  }

  async refreshToken(req: Request, res: Response, next: NextFunction) {
    try {
      // ✅ Check if cookies exist BEFORE accessing
      if (!req.cookies || !req.cookies.refreshToken) {
        console.log("🔴 No refresh token cookie found");
        return res.status(401).json({
          success: false,
          error: "No refresh token provided",
        });
      }

      const refreshToken = req.cookies.refreshToken;
      console.log("🔵 Refresh token found, processing...");

      const result = await authService.refreshToken(refreshToken);

      res.json({
        success: true,
        data: result,
      });
    } catch (error: any) {
      console.error("🔴 Refresh error:", error.message);

      // Handle specific errors gracefully
      if (
        error.message?.includes("Invalid") ||
        error.message?.includes("expired")
      ) {
        return res.status(401).json({
          success: false,
          error: error.message,
        });
      }

      return res.status(401).json({
        success: false,
        error: "Token refresh failed",
      });
    }
  }

  async logout(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;

      if (userId) {
        await authService.logout(userId);
      }

      res.clearCookie("refreshToken");

      res.json({
        success: true,
        message: "Logged out successfully",
      });
    } catch (error: any) {
      next(error);
    }
  }

  async me(req: Request, res: Response, next: NextFunction) {
    try {
      const userWithPerms = await authService.getUserWithPermissions(
        req.user!.id,
        req.user!.workspaceId,
      );

      res.json({
        success: true,
        data: userWithPerms,
      });
    } catch (error: any) {
      next(error);
    }
  }
}
