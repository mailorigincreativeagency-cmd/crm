import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Eye, EyeOff } from "lucide-react";
import apiClient from "@/api/client";
import { useAuthStore } from "@/stores";
import { consumePendingRedirect } from "@/components/dashboard/notifications/notificationLink";
import Navbar from "./Navbar";
import Footer from "./Footer";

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

      toast.error("Failed to resend verification email", {
        description: resendError || "Please try again later.",
      });
    }
  };

  const handleLoginError = (error: unknown) => {
    console.error("Login error:", error);

    const responseData = (
      error as { response?: { data?: BackendErrorResponse } }
    )?.response?.data;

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

    if (errorCode === "INVALID_CREDENTIALS") {
      const message = "Invalid email or password.";
      setErrors({ general: message });
      toast.error("Login failed", { description: message });
      return;
    }

    if (errorCode === "EMAIL_NOT_VERIFIED") {
      const message =
        "Please verify your email before logging in. Check your inbox for the verification link.";
      setErrors({ general: message });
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

    if (errorCode === "ACCOUNT_DEACTIVATED") {
      const message =
        "Your account has been deactivated. Please contact your administrator.";
      setErrors({ general: message });
      toast.error("Account deactivated", {
        description: "Please contact your administrator.",
      });
      return;
    }

    if (errorCode === "NO_WORKSPACE_ACCESS") {
      const message =
        "You are not a member of any workspace. Please contact your administrator.";
      setErrors({ general: message });
      toast.error("No workspace access", {
        description: "Please contact your administrator.",
      });
      return;
    }

    const fallbackMessage = errorMessage || "Login failed. Please try again.";
    setErrors({ general: fallbackMessage });
    toast.error("Login failed", { description: fallbackMessage });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsLoading(true);
    setLoading(true);
    setErrors({});

    const loadingToastId = toast.loading("Signing in...");

    try {
      const response = await apiClient.post("/auth/login", formData);

      if (response.data.success) {
        toast.dismiss(loadingToastId);
        const { user, accessToken } = response.data.data;

        if (!user || !accessToken) {
          toast.error("Login failed", {
            description: "Invalid response from server.",
          });
          return;
        }

        setAuth(user, accessToken);

        toast.success("Welcome back!", {
          description: `Signed in as ${user.name}`,
          duration: 3000,
        });

        setFormData({ email: "", password: "" });
        setErrors({});
        navigate(consumePendingRedirect() || "/dashboard");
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
      <Navbar />

      <main className="flex-1 py-12 md:py-20">
        <div className="max-w-[1200px] mx-auto px-7 grid grid-cols-1 lg:grid-cols-[1fr_460px] gap-12 lg:gap-20 items-center">
          {/* Left Editorial Column */}
          <div>
            <h1 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(40px,5.6vw,76px)] max-w-[12ch]">
              Pick up right where you{" "}
              <em className="font-serif-tf font-normal italic">left off.</em>
            </h1>
            <p className="text-tf-muted text-[20px] max-w-[40ch] mt-5 mb-9">
              Punch in for the day, check your team’s board, and keep work
              moving in one workspace.
            </p>

            <div className="bg-tf-brand-soft rounded-[20px] p-6 max-w-[460px] space-y-3">
              {[
                "One login for tasks, attendance, leave and reports",
                "Role-based visibility tailored to your team",
                "Instant workspace switching if you manage multiple teams",
              ].map((point) => (
                <div
                  key={point}
                  className="pl-[26px] relative text-[16px] text-tf-ink font-medium"
                >
                  <span className="absolute left-[2px] top-[9px] w-[11px] h-[6px] border-l-[3px] border-b-[3px] border-[#1F4FFF] -rotate-45" />
                  {point}
                </div>
              ))}
            </div>
          </div>

          {/* Right Sign-in Card (Inputs matching screenshot) */}
          <div className="bg-card text-card-foreground border border-tf-line rounded-[24px] p-7 sm:p-9 shadow-[0_30px_60px_-35px_rgba(11,18,32,0.35)] relative">
            <span className="absolute right-[26px] -top-[30px] font-hand-tf font-bold text-[26px] text-[#FF7A3D] rotate-3 pointer-events-none">
              welcome back!
            </span>

            <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[30px] mb-1.5">
              Sign <span className="tf-hl">in</span>
            </h2>
            <p className="text-tf-muted text-[16px] mb-6">Welcome Back!</p>

            <form onSubmit={handleSubmit} noValidate>
              {/* Email* */}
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

              {/* Password* */}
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
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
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

              {/* Forgot password? */}
              <div className="flex justify-end mb-6">
                <Link
                  to="/forgot-password"
                  className="text-[14px] font-medium text-tf-muted hover:text-tf-brand-text hover:underline underline-offset-4 transition-colors"
                >
                  Forgot password?
                </Link>
              </div>

              {/* General Backend Error */}
              {errors.general && (
                <div className="bg-[#FFF1F3] border border-[#F8C2CC] text-[#D6334F] dark:bg-red-950/40 dark:border-red-900 dark:text-red-300 px-4 py-3 rounded-[12px] text-[14px] mb-5">
                  {errors.general}
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-col gap-2.5">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-[15px] px-7 rounded-[10px] font-semibold text-[16px] bg-[#1F4FFF] text-white hover:-translate-y-0.5 transition-transform disabled:opacity-60 disabled:cursor-wait cursor-pointer"
                >
                  {isLoading ? "Signing in..." : "Sign in"}
                </button>
                <Link
                  to="/"
                  className="w-full py-[13px] px-7 rounded-[10px] font-semibold text-[15px] text-center bg-transparent text-tf-ink border-2 border-tf-line hover:border-tf-ink transition-colors"
                >
                  Cancel
                </Link>
              </div>

              {/* Footer switch */}
              <div className="flex items-center justify-center gap-1.5 mt-6 pt-5 border-t border-tf-line text-[15px]">
                <span className="text-tf-muted">New here?</span>
                <Link
                  to="/signup"
                  className="font-semibold text-tf-brand-text underline underline-offset-4 hover:text-tf-ink transition-colors"
                >
                  Create workspace
                </Link>
              </div>
            </form>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
