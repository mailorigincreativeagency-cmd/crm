import { useState } from "react";
import { toast } from "sonner";
import { Button } from "../ui/button";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

import { Field, FieldGroup } from "../ui/field";
import { Input } from "../ui/input";
import { Label } from "../ui/label";

import apiClient from "../../api/client";

import { Link, useNavigate } from "react-router-dom";
import { useAuthStore } from "@/stores";
import { consumePendingRedirect } from "@/components/dashboard/notifications/notificationLink";

interface SigninProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSignupClick?: () => void;
  onSuccess?: (data: any) => void;
}

interface FormData {
  email: string;
  password: string;
}

interface FormErrors {
  email?: string;
  password?: string;
  general?: string;
}

// UPDATED: Added a type for the backend error response.
// This allows us to handle errors using the error code returned
// from the backend instead of depending only on error messages.
interface BackendErrorResponse {
  success?: boolean;
  message?: string;
  error?:
    | string
    | {
        code?: string;
        message?: string;
      };
  code?: string;
  errorCode?: string;
}

export default function Signin({
  open,
  onOpenChange,
  onSignupClick,
  onSuccess,
}: SigninProps) {
  const navigate = useNavigate();

  const { setAuth, setLoading } = useAuthStore();

  const [formData, setFormData] = useState<FormData>({
    email: "",
    password: "",
  });

  const [errors, setErrors] = useState<FormErrors>({});
  const [isLoading, setIsLoading] = useState(false);

  const handleSignupClick = (e: React.MouseEvent) => {
    e.preventDefault();

    if (onSignupClick) {
      onSignupClick();
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;

    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));

    // UPDATED: Clear the field error AND general backend error
    // when the user starts correcting the form.
    setErrors((prev) => ({
      ...prev,
      [name]: undefined,
      general: undefined,
    }));
  };

  const validateForm = (): boolean => {
    const newErrors: FormErrors = {};

    if (!formData.email.trim()) {
      newErrors.email = "Email is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      // UPDATED: Fixed the email validation regex.
      newErrors.email = "Please enter a valid email address";
    }

    if (!formData.password) {
      newErrors.password = "Password is required";
    }

    setErrors(newErrors);

    return Object.keys(newErrors).length === 0;
  };

  // UPDATED: Centralized backend error handling.
  // Backend should return codes such as:
  // INVALID_CREDENTIALS
  // EMAIL_NOT_VERIFIED
  // ACCOUNT_DEACTIVATED
  // NO_WORKSPACE_ACCESS
  const handleLoginError = (error: unknown) => {
    console.error("Login error:", error);

    // UPDATED: Safely read Axios/backend response.
    const responseData = (
      error as {
        response?: {
          data?: BackendErrorResponse;
        };
      }
    )?.response?.data;

    // UPDATED: Support multiple possible backend response structures.
    const errorCode =
      responseData?.code ??
      responseData?.errorCode ??
      (typeof responseData?.error === "object"
        ? responseData.error.code
        : undefined);

    const errorMessage =
      typeof responseData?.error === "string"
        ? responseData.error
        : typeof responseData?.error === "object"
          ? responseData.error.message
          : responseData?.message;

    // ---------------------------------------------------------
    // INVALID CREDENTIALS
    // ---------------------------------------------------------
    if (errorCode === "INVALID_CREDENTIALS") {
      const message = "Invalid email or password.";

      setErrors({
        general: message,
      });

      toast.error("Login failed", {
        description: message,
      });

      return;
    }

    // ---------------------------------------------------------
    // EMAIL NOT VERIFIED
    // ---------------------------------------------------------
    if (errorCode === "EMAIL_NOT_VERIFIED") {
      const message =
        "Please verify your email before logging in. Check your inbox for the verification link.";

      setErrors({
        general: message,
      });

      toast.error("Email not verified", {
        description: "Please check your inbox and verify your email first.",
        duration: 6000,
        action: {
          label: "Resend",
          onClick: () => handleResendVerification(),
        },
      });

      return;
    }

    // ---------------------------------------------------------
    // ACCOUNT DEACTIVATED
    // ---------------------------------------------------------
    if (errorCode === "ACCOUNT_DEACTIVATED") {
      const message =
        "Your account has been deactivated. Please contact your administrator.";

      setErrors({
        general: message,
      });

      toast.error("Account deactivated", {
        description: "Please contact your administrator.",
      });

      return;
    }

    // ---------------------------------------------------------
    // NO WORKSPACE ACCESS
    // ---------------------------------------------------------
    if (errorCode === "NO_WORKSPACE_ACCESS") {
      const message =
        "You are not a member of any workspace. Please contact your administrator.";

      setErrors({
        general: message,
      });

      toast.error("No workspace access", {
        description: "Please contact your administrator.",
      });

      return;
    }

    // ---------------------------------------------------------
    // FALLBACK ERROR
    // ---------------------------------------------------------

    // UPDATED: Show server message when no known error code exists.
    const fallbackMessage = errorMessage || "Login failed. Please try again.";

    setErrors({
      general: fallbackMessage,
    });

    toast.error("Login failed", {
      description: fallbackMessage,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setIsLoading(true);
    setLoading(true);

    // Clear previous errors before starting a new request
    setErrors({});

    const loadingToastId = toast.loading("Signing in...");

    try {
      const response = await apiClient.post("/auth/login", formData);

      console.log("LOGIN RESPONSE:", response);
      console.log("LOGIN RESPONSE DATA:", response.data);
      console.log("LOGIN RESPONSE DATA.DATA:", response.data?.data);

      if (response.data.success) {
        toast.dismiss(loadingToastId);

        // UPDATED: Backend response structure is:
        //
        // response.data.data = {
        //   user: {...},
        //   accessToken: "..."
        // }
        //
        // Therefore accessToken is read directly from data.
        const { user, accessToken } = response.data.data;

        if (!user) {
          console.error("🔴 User is undefined in response!");

          toast.error("Login failed", {
            description: "Invalid response from server.",
          });

          return;
        }

        // UPDATED: Validate access token
        if (!accessToken) {
          console.error("🔴 Access token is missing in response!");

          toast.error("Login failed", {
            description: "Authentication token was not received.",
          });

          return;
        }

        // Validate user data
        if (!user.role) {
          console.warn("⚠️ Warning: User role is empty!");
        }

        if (!user.activeWorkspaceId) {
          console.warn("⚠️ Warning: Workspace ID is empty!");
        }

        // Store authentication data
        setAuth(user, accessToken);

        toast.success("🎉 Welcome back!", {
          description: `Signed in as ${user.name}`,
          duration: 3000,
        });

        if (onSuccess) {
          // UPDATED: Pass exactly what backend returned
          onSuccess(response.data.data);
        }

        if (onOpenChange) {
          onOpenChange(false);
        }

        setFormData({
          email: "",
          password: "",
        });

        setErrors({});

        navigate(consumePendingRedirect() || "/dashboard");
      } else {
        // UPDATED:
        // Some APIs may return success:false without throwing.
        // Handle that case as a login error as well.
        toast.dismiss(loadingToastId);

        handleLoginError({
          response: {
            data: response.data,
          },
        });
      }
    } catch (error: unknown) {
      toast.dismiss(loadingToastId);

      // UPDATED:
      // Send all backend errors through the centralized handler.
      handleLoginError(error);
    } finally {
      setIsLoading(false);
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!formData.email.trim()) {
      toast.error("Email required", {
        description: "Please enter your email address before resending.",
      });

      return;
    }

    try {
      await apiClient.post("/auth/resend-verification", {
        email: formData.email,
      });

      toast.success("Verification email sent!", {
        description: "Please check your inbox.",
      });
    } catch (error: unknown) {
      console.error("Resend verification error:", error);

      // UPDATED:
      // Try to show the actual backend error when resending fails.
      const responseData = (
        error as {
          response?: {
            data?: BackendErrorResponse;
          };
        }
      )?.response?.data;

      const resendError =
        typeof responseData?.error === "string"
          ? responseData.error
          : typeof responseData?.error === "object"
            ? responseData.error.message
            : responseData?.message;

      toast.error("Failed to resend verification email", {
        description: resendError || "Please try again later.",
      });
    }
  };

  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      setFormData({
        email: "",
        password: "",
      });

      setErrors({});
    }

    if (onOpenChange) {
      onOpenChange(newOpen);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="text-lg">Sign in</DialogTitle>

            <DialogDescription>Welcome Back!</DialogDescription>
          </DialogHeader>

          <FieldGroup className="py-4">
            <Field>
              <Label htmlFor="signin-email">Email*</Label>

              <Input
                id="signin-email"
                name="email"
                type="email"
                value={formData.email}
                onChange={handleChange}
                required
                disabled={isLoading}
                className={errors.email ? "border-red-500" : ""}
                placeholder="you@example.com"
              />

              {errors.email && (
                <p className="text-xs text-red-500 mt-1">{errors.email}</p>
              )}
            </Field>

            <Field>
              <Label htmlFor="signin-password">Password*</Label>

              <Input
                id="signin-password"
                name="password"
                type="password"
                value={formData.password}
                onChange={handleChange}
                required
                disabled={isLoading}
                className={errors.password ? "border-red-500" : ""}
                placeholder="••••••••"
              />

              {errors.password && (
                <p className="text-xs text-red-500 mt-1">{errors.password}</p>
              )}
            </Field>

            <Link
              to="/forgot-password"
              className="text-xs cursor-pointer hover:underline self-end"
            >
              Forgot password?
            </Link>
          </FieldGroup>

          {/* UPDATED: Display backend/general errors */}
          {errors.general && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-md text-sm mt-4">
              {errors.general}
            </div>
          )}

          <DialogFooter>
            <div className="flex flex-col w-full gap-2">
              <Button
                type="submit"
                className="cursor-pointer"
                disabled={isLoading}
              >
                {isLoading ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="animate-spin">⏳</span>
                    Signing in...
                  </span>
                ) : (
                  "Sign in"
                )}
              </Button>

              <DialogClose asChild>
                <Button
                  variant="outline"
                  className="cursor-pointer"
                  type="button"
                  disabled={isLoading}
                >
                  Cancel
                </Button>
              </DialogClose>
            </div>
          </DialogFooter>

          <div className="flex flex-row items-center justify-center mt-4">
            <p className="text-sm text-muted-foreground">New here?</p>

            <Button
              variant="link"
              className="underline text-xs cursor-pointer"
              onClick={handleSignupClick}
              type="button"
            >
              Create workspace
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
