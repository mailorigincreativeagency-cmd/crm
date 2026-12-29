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
import { useAuthStore } from "@/stores";

interface SignupProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSigninClick?: () => void;
  onSuccess?: (data: any) => void;
}

interface FormData {
  workspaceName: string;
  fullName: string;
  email: string;
  password: string;
  phone: string;
  confirmPassword: string;
}

interface FormErrors {
  workspaceName?: string;
  fullName?: string;
  email?: string;
  password?: string;
  phone?: string;
  confirmPassword?: string;
  general?: string;
}

// UPDATED: Added a flexible type for backend error responses.
// This supports both:
// { error: "..." }
// and
// { error: { code: "...", message: "..." } }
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
  details?: unknown;
}

export default function Signup({
  open,
  onOpenChange,
  onSigninClick,
  onSuccess,
}: SignupProps) {
  // UPDATED: We only need setLoading here.
  // Registration does NOT return an access token, so setAuth is not needed.
  const { setLoading } = useAuthStore();

  const [formData, setFormData] = useState<FormData>({
    workspaceName: "",
    fullName: "",
    email: "",
    phone: "",
    password: "",
    confirmPassword: "",
  });

  const [errors, setErrors] = useState<FormErrors>({});
  const [isLoading, setIsLoading] = useState(false);

  const handleSigninClick = (e: React.MouseEvent) => {
    e.preventDefault();

    if (onSigninClick) {
      onSigninClick();
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;

    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));

    // UPDATED:
    // Clear both the field-specific error and general backend error
    // when the user starts typing again.
    setErrors((prev) => ({
      ...prev,
      [name]: undefined,
      general: undefined,
    }));
  };

  const validateForm = (): boolean => {
    const newErrors: FormErrors = {};

    // -----------------------------------------
    // Workspace name
    // -----------------------------------------
    if (!formData.workspaceName.trim()) {
      newErrors.workspaceName = "Workspace name is required";
    } else if (formData.workspaceName.trim().length < 2) {
      newErrors.workspaceName = "Workspace name must be at least 2 characters";
    }

    // -----------------------------------------
    // Full name
    // -----------------------------------------
    if (!formData.fullName.trim()) {
      newErrors.fullName = "Full name is required";
    } else if (formData.fullName.trim().length < 2) {
      newErrors.fullName = "Full name must be at least 2 characters";
    }

    // -----------------------------------------
    // Email
    // -----------------------------------------
    if (!formData.email.trim()) {
      newErrors.email = "Email is required";
    } else if (
      // UPDATED: Fixed the email validation regex.
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())
    ) {
      newErrors.email = "Please enter a valid email address";
    }

    //Phone
    const cleanPhone = formData.phone.replace(/\D/g, "");

    if (!formData.phone.trim()) {
      newErrors.phone = "Phone is required";
    } else if (cleanPhone.length < 10 || cleanPhone.length > 12) {
      newErrors.phone = "Please enter a valid phone number.";
    }

    // -----------------------------------------
    // Password
    // -----------------------------------------
    if (!formData.password) {
      newErrors.password = "Password is required";
    } else if (formData.password.length < 8) {
      newErrors.password = "Password must be at least 8 characters";
    } else if (!/[A-Z]/.test(formData.password)) {
      newErrors.password =
        "Password must contain at least one uppercase letter";
    } else if (!/[a-z]/.test(formData.password)) {
      newErrors.password =
        "Password must contain at least one lowercase letter";
    } else if (!/[0-9]/.test(formData.password)) {
      newErrors.password = "Password must contain at least one number";
    }

    // -----------------------------------------
    // Confirm password
    // -----------------------------------------
    if (!formData.confirmPassword) {
      newErrors.confirmPassword = "Please confirm your password";
    } else if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = "Passwords do not match";
    }

    setErrors(newErrors);

    return Object.keys(newErrors).length === 0;
  };;

  // UPDATED:
  // Extract the backend message safely regardless of whether
  // error is a string or an object.
  const getBackendErrorMessage = (
    responseData?: BackendErrorResponse,
  ): string => {
    if (!responseData) {
      return "";
    }

    if (typeof responseData.error === "string") {
      return responseData.error;
    }

    if (responseData.error && typeof responseData.error === "object") {
      return responseData.error.message || "";
    }

    return responseData.message || "";
  };

  // UPDATED:
  // Extract the backend error code.
  // We prefer the code because it is much more reliable
  // than checking whether a message contains certain words.
  const getBackendErrorCode = (
    responseData?: BackendErrorResponse,
  ): string | undefined => {
    if (!responseData) {
      return undefined;
    }

    if (responseData.code) {
      return responseData.code;
    }

    if (responseData.errorCode) {
      return responseData.errorCode;
    }

    if (responseData.error && typeof responseData.error === "object") {
      return responseData.error.code;
    }

    return undefined;
  };

  // UPDATED:
  // Parse all backend registration errors in one place.
  const parseBackendError = (error: unknown): FormErrors => {
    const newErrors: FormErrors = {};

    const responseData = (
      error as {
        response?: {
          data?: BackendErrorResponse;
        };
      }
    )?.response?.data;

    if (!responseData) {
      newErrors.general = "Unable to connect to the server. Please try again.";
      return newErrors;
    }

    const errorCode = getBackendErrorCode(responseData);

    const errorMessage = getBackendErrorMessage(responseData);

    // =========================================
    // EMAIL ALREADY EXISTS
    // =========================================
    if (errorCode === "EMAIL_ALREADY_EXISTS") {
      newErrors.email = "This email is already registered.";

      return newErrors;
    }

    // =========================================
    // WORKSPACE NAME ALREADY EXISTS
    // =========================================
    if (errorCode === "WORKSPACE_NAME_TAKEN") {
      newErrors.workspaceName =
        "This workspace name is already taken. Please choose another.";

      return newErrors;
    }

    // =========================================
    // ADMIN ROLE NOT CONFIGURED
    // =========================================
    if (errorCode === "ADMIN_ROLE_NOT_CONFIGURED") {
      newErrors.general =
        "Registration is temporarily unavailable. Please contact the system administrator.";

      return newErrors;
    }

    // =========================================
    // VALIDATION ERRORS
    // =========================================
    if (
      errorCode === "VALIDATION_ERROR" ||
      errorCode === "VALIDATION_FAILED" ||
      errorMessage === "Validation failed"
    ) {
      const details = responseData.details;

      if (Array.isArray(details)) {
        details.forEach((issue: any) => {
          const field = issue?.field || issue?.path?.[0];

          const message = issue?.message || "Invalid value";

          if (field === "email") {
            newErrors.email = message;
          } else if (field === "password") {
            newErrors.password = message;
          } else if (field === "name" || field === "fullName") {
            newErrors.fullName = message;
          } else if (field === "phone") {
            newErrors.phone = message;
          } else if (field === "workspaceName") {
            newErrors.workspaceName = message;
          } else if (field === "confirmPassword") {
            newErrors.confirmPassword = message;
          }
        });
      }

      // UPDATED:
      // If validation details did not contain a field we recognize,
      // display the backend validation message globally.
      if (Object.keys(newErrors).length === 0) {
        newErrors.general =
          errorMessage || "Please check your registration details.";
      }

      return newErrors;
    }

    // =========================================
    // MESSAGE-BASED FALLBACK
    // =========================================
    // UPDATED:
    // This is only a fallback. Error codes are preferred.
    const normalizedMessage = errorMessage.toLowerCase();

    if (
      normalizedMessage.includes("user with this email already exists") ||
      normalizedMessage.includes("email already exists")
    ) {
      newErrors.email = "This email is already registered.";

      return newErrors;
    }

    if (normalizedMessage.includes("workspace name is already taken")) {
      newErrors.workspaceName =
        "This workspace name is already taken. Please choose another.";

      return newErrors;
    }

    // =========================================
    // GENERAL ERROR
    // =========================================
    newErrors.general =
      errorMessage || "Registration failed. Please try again.";

    return newErrors;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Run frontend validation first
    if (!validateForm()) {
      return;
    }

    setIsLoading(true);
    setLoading(true);
    setErrors({});

    const loadingToastId = toast.loading("Creating your workspace...");

    try {
      const userTimezone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

      // UPDATED:
      // Trim user-entered text before sending it to backend.
      const payload = {
        workspaceName: formData.workspaceName.trim(),
        name: formData.fullName.trim(),
        email: formData.email.trim().toLowerCase(),
        phone: formData.phone.trim(),
        password: formData.password,
        confirmPassword: formData.confirmPassword,
        timezone: userTimezone,
      };

      const response = await apiClient.post("/auth/register", payload);

      if (response.data.success) {
        toast.dismiss(loadingToastId);

        // UPDATED:
        // Registration does NOT log the user in.
        // Backend only creates the account and sends
        // a verification email.
        toast.success("🎉 Workspace created successfully!", {
          description:
            response.data.message ||
            "Please check your email to verify your account.",
          duration: 8000,
          action: {
            label: "Got it",
            onClick: () => toast.dismiss(),
          },
        });

        // UPDATED:
        // Notify parent component about successful registration.
        if (onSuccess) {
          onSuccess(response.data.data);
        }

        if (onOpenChange) {
          onOpenChange(false);
        }

        // Reset form after successful registration
        setFormData({
          workspaceName: "",
          fullName: "",
          email: "",
          password: "",
          phone: "",
          confirmPassword: "",
        });

        setErrors({});
      } else {
        // UPDATED:
        // Handle the unusual case where the API responds
        // with HTTP success but success:false.
        toast.dismiss(loadingToastId);

        const parsedErrors = parseBackendError({
          response: {
            data: response.data,
          },
        });

        setErrors(parsedErrors);

        const toastMessage =
          parsedErrors.email ||
          parsedErrors.workspaceName ||
          parsedErrors.password ||
          parsedErrors.confirmPassword ||
          parsedErrors.general ||
          "Registration failed. Please try again.";

        toast.error("Registration failed", {
          description: toastMessage,
          duration: 5000,
        });
      }
    } catch (error: unknown) {
      toast.dismiss(loadingToastId);

      console.error("Registration error:", error);

      // UPDATED:
      // Parse backend errors based primarily on
      // backend error codes.
      const parsedErrors = parseBackendError(error);

      setErrors(parsedErrors);

      // UPDATED:
      // Pick the most useful field/general message
      // for the toast.
      const toastMessage =
        parsedErrors.email ||
        parsedErrors.workspaceName ||
        parsedErrors.fullName ||
        parsedErrors.phone ||
        parsedErrors.password ||
        parsedErrors.confirmPassword ||
        parsedErrors.general ||
        "Registration failed. Please try again.";

      toast.error("Registration failed", {
        description: toastMessage,
        duration: 5000,
      });
    } finally {
      setIsLoading(false);
      setLoading(false);
    }
  };

  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      setFormData({
        workspaceName: "",
        fullName: "",
        email: "",
        password: "",
        phone: "",
        confirmPassword: "",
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
            <DialogTitle className="text-lg">Create workspace</DialogTitle>

            <DialogDescription>
              Create your personal workspace and manage team and task
              efficiently.
            </DialogDescription>
          </DialogHeader>

          <FieldGroup className="py-4">
            {/* Workspace name */}
            <Field>
              <Label htmlFor="workspace-name">Workspace Name*</Label>

              <Input
                id="workspace-name"
                name="workspaceName"
                value={formData.workspaceName}
                onChange={handleChange}
                required
                disabled={isLoading}
                className={errors.workspaceName ? "border-red-500" : ""}
              />

              {errors.workspaceName && (
                <p className="text-xs text-red-500 mt-1">
                  {errors.workspaceName}
                </p>
              )}
            </Field>

            {/* Full name */}
            <Field>
              <Label htmlFor="fullName">Your full name*</Label>

              <Input
                id="fullName"
                name="fullName"
                value={formData.fullName}
                onChange={handleChange}
                required
                disabled={isLoading}
                className={errors.fullName ? "border-red-500" : ""}
              />

              {errors.fullName && (
                <p className="text-xs text-red-500 mt-1">{errors.fullName}</p>
              )}
            </Field>

            {/* Email */}
            <Field>
              <Label htmlFor="email">Email*</Label>

              <Input
                id="email"
                name="email"
                type="email"
                value={formData.email}
                onChange={handleChange}
                required
                disabled={isLoading}
                className={errors.email ? "border-red-500" : ""}
              />

              {errors.email && (
                <p className="text-xs text-red-500 mt-1">{errors.email}</p>
              )}
            </Field>

            {/* Phone */}
            <Field>
              <Label htmlFor="phone">Phone*</Label>

              <Input
                id="phone"
                name="phone"
                type="tel"
                value={formData.phone}
                onChange={handleChange}
                required
                disabled={isLoading}
                className={errors.phone ? "border-red-500" : ""}
              />

              {errors.phone && (
                <p className="text-xs text-red-500 mt-1">{errors.phone}</p>
              )}
            </Field>

            {/* Password */}
            <Field>
              <Label htmlFor="password">Password*</Label>

              <Input
                id="password"
                name="password"
                type="password"
                value={formData.password}
                onChange={handleChange}
                required
                disabled={isLoading}
                className={errors.password ? "border-red-500" : ""}
              />

              {errors.password && (
                <p className="text-xs text-red-500 mt-1">{errors.password}</p>
              )}

              <p className="text-xs text-muted-foreground mt-1">
                Min 8 chars, uppercase, lowercase, and number
              </p>
            </Field>

            {/* Confirm password */}
            <Field>
              <Label htmlFor="confirm-password">Confirm password*</Label>

              <Input
                id="confirm-password"
                name="confirmPassword"
                type="password"
                value={formData.confirmPassword}
                onChange={handleChange}
                required
                disabled={isLoading}
                className={errors.confirmPassword ? "border-red-500" : ""}
              />

              {errors.confirmPassword && (
                <p className="text-xs text-red-500 mt-1">
                  {errors.confirmPassword}
                </p>
              )}
            </Field>
          </FieldGroup>

          {/* UPDATED:
              Show general backend/server errors visibly
              inside the signup dialog. */}
          {errors.general && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-md text-sm mb-4">
              {errors.general}
            </div>
          )}

          <DialogFooter>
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

            <Button
              type="submit"
              className="cursor-pointer"
              disabled={isLoading}
            >
              {isLoading ? (
                <span className="flex items-center gap-2">
                  <span className="animate-spin">⏳</span>
                  Creating...
                </span>
              ) : (
                "Create"
              )}
            </Button>
          </DialogFooter>

          <div className="flex flex-row items-center justify-center mt-4">
            <p className="text-sm text-muted-foreground">Already have a workspace?</p>

            <Button
              variant="link"
              className="underline text-xs cursor-pointer"
              onClick={handleSigninClick}
              type="button"
            >
              Sign in
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
