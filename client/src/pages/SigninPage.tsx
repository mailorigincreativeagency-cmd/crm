import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Eye, EyeOff } from "lucide-react";
import apiClient from "@/api/client";
import { useAuthStore } from "@/stores";
import { consumePendingRedirect } from "@/components/dashboard/notifications/notificationLink";

interface FormData {
  email: string;
  password: string;
}

interface FormErrors {
  email?: string;
  password?: string;
  general?: string;
}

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

export default function SigninPage() {
  const navigate = useNavigate();
  const { setAuth, setLoading } = useAuthStore();

  const [formData, setFormData] = useState<FormData>({
    email: "",
    password: "",
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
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
      newErrors.email = "Please enter a valid email address";
    }

    if (!formData.password) {
      newErrors.password = "Password is required";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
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
      const responseData = (
        error as { response?: { data?: BackendErrorResponse } }
      )?.response?.data;

      const resendError =
        typeof responseData?.error === "string"
          ? responseData.error
          : typeof responseData?.error === "object"
            ? responseData.error.message
            : responseData?.message;

      toast.error("Failed to send email", {
        description: resendError || "Please try again.",
      });
    }
  };

  const handleLoginError = (error: unknown) => {
    const err = error as {
      response?: {
        status?: number;
        data?: BackendErrorResponse;
      };
      message?: string;
    };

    const status = err.response?.status;
    const responseData = err.response?.data;

    const errorCode =
      (typeof responseData?.error === "object"
        ? responseData.error?.code
        : undefined) ||
      responseData?.errorCode ||
      responseData?.code;

    const errorMessage =
      (typeof responseData?.error === "string"
        ? responseData.error
        : typeof responseData?.error === "object"
          ? responseData.error?.message
          : undefined) ||
      responseData?.message ||
      err.message ||
      "Something went wrong. Please try again.";

    switch (errorCode) {
      case "INVALID_CREDENTIALS":
        toast.error("Invalid email or password", {
          description: "Please check your credentials and try again.",
        });
        setErrors({ general: "Invalid email or password." });
        break;

      case "EMAIL_NOT_VERIFIED":
        toast.error("Email not verified", {
          description: "Please verify your email before logging in.",
          action: {
            label: "Resend Email",
            onClick: handleResendVerification,
          },
        });
        setErrors({ general: "Please verify your email before logging in." });
        break;

      case "ACCOUNT_DEACTIVATED":
        toast.error("Account deactivated", {
          description: "Please contact your administrator.",
        });
        setErrors({ general: errorMessage });
        break;

      default:
        if (status === 429) {
          toast.error("Too many attempts", {
            description: "Please wait a few minutes before trying again.",
          });
          setErrors({
            general: "Too many login attempts. Please wait a few minutes.",
          });
        } else {
          toast.error("Login failed", { description: errorMessage });
          setErrors({ general: errorMessage });
        }
        break;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsLoading(true);
    setLoading(true);
    const loadingToastId = toast.loading("Signing you in...");

    try {
      const response = await apiClient.post("/auth/login", {
        email: formData.email.trim(),
        password: formData.password,
      });

      if (response.data?.success && response.data?.data) {
        const { user, accessToken } = response.data.data;
        setAuth(user, accessToken);
        toast.dismiss(loadingToastId);
        toast.success("Welcome back!", {
          description: `Signed in as ${user.name || user.email}`,
        });
        const pendingRedirect = consumePendingRedirect();
        navigate(pendingRedirect || "/dashboard", { replace: true });
      } else {
        toast.dismiss(loadingToastId);
        handleLoginError({ response: { data: response.data } });
      }
    } catch (error: unknown) {
      toast.dismiss(loadingToastId);
      handleLoginError(error);
    } finally {
      setIsLoading(false);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-tf-surface text-tf-ink">
      <main className="flex-1 flex items-center justify-center py-12 px-6">
        <div className="w-full max-w-[460px] bg-card text-card-foreground border border-tf-line rounded-[24px] p-7 sm:p-9 shadow-[0_30px_60px_-35px_rgba(11,18,32,0.35)]">
          <div className="flex items-center gap-3 mb-6">
            <img src="/logo.png" alt="Logo" className="h-9 w-9 rounded-lg" />
            <span className="font-extrabold text-xl tracking-tight">Origin CRM</span>
          </div>

          <h1 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[30px] mb-1.5">
            Sign <span className="tf-hl">in</span>
          </h1>
          <p className="text-tf-muted text-[16px] mb-6">Welcome back.</p>

          <form onSubmit={handleSubmit} noValidate>
            <div className="mb-5">
              <label
                htmlFor="signin-email"
                className="block font-semibold text-[15px] mb-2"
              >
                Email*
              </label>
              <input
                id="signin-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={formData.email}
                onChange={handleChange}
                disabled={isLoading}
                required
                className={`w-full py-3.5 px-4 font-medium text-[16px] text-tf-ink border-[1.5px] rounded-[12px] bg-tf-surface placeholder:text-muted-foreground transition-all focus:outline-none focus:border-[#1F4FFF] focus:shadow-[0_0_0_4px_rgba(31,79,255,0.14)] disabled:opacity-60 ${
                  errors.email ? "border-[#D6334F]" : "border-tf-line"
                }`}
              />
              {errors.email && (
                <p className="text-[#D6334F] text-[13.5px] mt-1.5">
                  {errors.email}
                </p>
              )}
            </div>

            <div className="mb-2">
              <label
                htmlFor="signin-password"
                className="block font-semibold text-[15px] mb-2"
              >
                Password*
              </label>
              <div className="relative">
                <input
                  id="signin-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={formData.password}
                  onChange={handleChange}
                  disabled={isLoading}
                  required
                  className={`w-full py-3.5 pl-4 pr-11 font-medium text-[16px] text-tf-ink border-[1.5px] rounded-[12px] bg-tf-surface placeholder:text-muted-foreground transition-all focus:outline-none focus:border-[#1F4FFF] focus:shadow-[0_0_0_4px_rgba(31,79,255,0.14)] disabled:opacity-60 ${
                    errors.password ? "border-[#D6334F]" : "border-tf-line"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-tf-muted hover:text-tf-ink cursor-pointer"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {errors.password && (
                <p className="text-[#D6334F] text-[13.5px] mt-1.5">
                  {errors.password}
                </p>
              )}
            </div>

            <div className="flex justify-end mb-6">
              <Link
                to="/forgot-password"
                className="text-[14px] font-medium text-tf-muted hover:text-tf-brand-text hover:underline underline-offset-4 transition-colors"
              >
                Forgot password?
              </Link>
            </div>

            {errors.general && (
              <div className="bg-[#FFF1F3] border border-[#F8C2CC] text-[#D6334F] dark:bg-red-950/40 dark:border-red-900 dark:text-red-300 px-4 py-3 rounded-[12px] text-[14px] mb-5">
                {errors.general}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-[15px] px-7 rounded-[10px] font-semibold text-[16px] bg-[#1F4FFF] text-white hover:-translate-y-0.5 transition-transform disabled:opacity-60 disabled:cursor-wait cursor-pointer"
            >
              {isLoading ? "Signing in..." : "Sign in"}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
