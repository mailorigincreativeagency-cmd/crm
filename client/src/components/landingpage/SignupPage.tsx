import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Eye, EyeOff } from "lucide-react";
import apiClient from "@/api/client";
import { useAuthStore } from "@/stores";
import Navbar from "./Navbar";
import Footer from "./Footer";

interface FormData {
  workspaceName: string;
  fullName: string;
  email: string;
  phone: string;
  password: string;
  confirmPassword: string;
}

interface FormErrors {
  workspaceName?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  password?: string;
  confirmPassword?: string;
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
  details?: unknown;
}

export default function SignupPage() {
  const navigate = useNavigate();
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
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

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

    if (!formData.workspaceName.trim()) {
      newErrors.workspaceName = "Workspace name is required";
    } else if (formData.workspaceName.trim().length < 2) {
      newErrors.workspaceName = "Workspace name must be at least 2 characters";
    }

    if (!formData.fullName.trim()) {
      newErrors.fullName = "Full name is required";
    } else if (formData.fullName.trim().length < 2) {
      newErrors.fullName = "Full name must be at least 2 characters";
    }

    if (!formData.email.trim()) {
      newErrors.email = "Email is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      newErrors.email = "Please enter a valid email address";
    }

    const cleanPhone = formData.phone.replace(/\D/g, "");
    if (!formData.phone.trim()) {
      newErrors.phone = "Phone is required";
    } else if (cleanPhone.length < 10 || cleanPhone.length > 12) {
      newErrors.phone = "Please enter a valid phone number.";
    }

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

    if (!formData.confirmPassword) {
      newErrors.confirmPassword = "Please confirm your password";
    } else if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = "Passwords do not match";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const getBackendErrorMessage = (
    responseData?: BackendErrorResponse,
  ): string => {
    if (!responseData) return "";
    if (typeof responseData.error === "string") return responseData.error;
    if (responseData.error && typeof responseData.error === "object") {
      return responseData.error.message || "";
    }
    return responseData.message || "";
  };

  const getBackendErrorCode = (
    responseData?: BackendErrorResponse,
  ): string | undefined => {
    if (!responseData) return undefined;
    if (responseData.code) return responseData.code;
    if (responseData.errorCode) return responseData.errorCode;
    if (responseData.error && typeof responseData.error === "object") {
      return responseData.error.code;
    }
    return undefined;
  };

  const parseBackendError = (error: unknown): FormErrors => {
    const newErrors: FormErrors = {};
    const responseData = (
      error as { response?: { data?: BackendErrorResponse } }
    )?.response?.data;

    if (!responseData) {
      newErrors.general = "Unable to connect to the server. Please try again.";
      return newErrors;
    }

    const errorCode = getBackendErrorCode(responseData);
    const errorMessage = getBackendErrorMessage(responseData);

    if (errorCode === "EMAIL_ALREADY_EXISTS") {
      newErrors.email = "This email is already registered.";
      return newErrors;
    }

    if (errorCode === "WORKSPACE_NAME_TAKEN") {
      newErrors.workspaceName =
        "This workspace name is already taken. Please choose another.";
      return newErrors;
    }

    if (errorCode === "ADMIN_ROLE_NOT_CONFIGURED") {
      newErrors.general =
        "Registration is temporarily unavailable. Please contact the system administrator.";
      return newErrors;
    }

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

          if (field === "email") newErrors.email = message;
          else if (field === "password") newErrors.password = message;
          else if (field === "name" || field === "fullName")
            newErrors.fullName = message;
          else if (field === "phone") newErrors.phone = message;
          else if (field === "workspaceName") newErrors.workspaceName = message;
          else if (field === "confirmPassword")
            newErrors.confirmPassword = message;
        });
      }

      if (Object.keys(newErrors).length === 0) {
        newErrors.general =
          errorMessage || "Please check your registration details.";
      }
      return newErrors;
    }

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

    newErrors.general =
      errorMessage || "Registration failed. Please try again.";
    return newErrors;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsLoading(true);
    setLoading(true);
    setErrors({});

    const loadingToastId = toast.loading("Creating your workspace...");

    try {
      const userTimezone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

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

        toast.success("Workspace created successfully!", {
          description:
            response.data.message ||
            "Please check your email to verify your account.",
          duration: 8000,
          action: {
            label: "Got it",
            onClick: () => toast.dismiss(),
          },
        });

        setFormData({
          workspaceName: "",
          fullName: "",
          email: "",
          phone: "",
          password: "",
          confirmPassword: "",
        });
        setErrors({});
        navigate("/signin");
      } else {
        toast.dismiss(loadingToastId);
        const parsedErrors = parseBackendError({
          response: { data: response.data },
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

      const parsedErrors = parseBackendError(error);
      setErrors(parsedErrors);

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

  const inputBaseClass =
    "w-full py-3 px-4 font-medium text-[16px] text-tf-ink border-[1.5px] rounded-[12px] bg-tf-surface placeholder:text-muted-foreground transition-all focus:outline-none focus:border-[#1F4FFF] focus:shadow-[0_0_0_4px_rgba(31,79,255,0.14)] disabled:opacity-60";

  return (
    <div className="min-h-screen flex flex-col bg-tf-surface text-tf-ink">
      <Navbar />

      <main className="flex-1 py-12 md:py-16">
        <div className="max-w-[1200px] mx-auto px-7 grid grid-cols-1 lg:grid-cols-[1fr_500px] gap-12 lg:gap-16 items-start">
          {/* Left Editorial Column */}
          <div className="lg:sticky lg:top-28">
            <h1 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[clamp(40px,5.6vw,76px)] max-w-[12ch]">
              Set up your workspace in{" "}
              <em className="font-serif-tf font-normal italic">minutes.</em>
            </h1>
            <p className="text-tf-muted text-[20px] max-w-[42ch] mt-5 mb-9">
              Create your personal workspace and manage your team, tasks,
              attendance and leave in one place.
            </p>

            <ol className="border-t-2 border-tf-ink max-w-[460px]">
              {[
                {
                  b: "Name your workspace",
                  span: "Create a dedicated home for your company or team.",
                },
                {
                  b: "Verify your email",
                  span: "Activate administrator access with one click.",
                },
                {
                  b: "Invite your team",
                  span: "Assign roles, leave rules and start tracking work.",
                },
              ].map((step, i) => (
                <li
                  key={step.b}
                  className="py-4 pl-12 border-b border-tf-line relative"
                >
                  <span className="absolute left-0 top-2.5 font-serif-tf text-[34px] text-tf-brand-text">
                    {i + 1}
                  </span>
                  <b className="block text-[18px]">{step.b}</b>
                  <span className="text-tf-muted text-[15.5px]">
                    {step.span}
                  </span>
                </li>
              ))}
            </ol>
          </div>

          {/* Right Create Workspace Card (All 6 inputs matching screenshot) */}
          <div className="bg-card text-card-foreground border border-tf-line rounded-[24px] p-7 sm:p-9 shadow-[0_30px_60px_-35px_rgba(11,18,32,0.35)] relative">
            <span className="absolute right-[26px] -top-[30px] font-hand-tf font-bold text-[26px] text-[#FF7A3D] rotate-3 pointer-events-none">
              no long setup!
            </span>

            <h2 className="font-extrabold tracking-[-0.03em] leading-[1.04] text-[30px] mb-1.5">
              Create <span className="tf-hl">workspace</span>
            </h2>
            <p className="text-tf-muted text-[16px] mb-6">
              Create your personal workspace and manage team and task
              efficiently.
            </p>

            <form onSubmit={handleSubmit} noValidate>
              {/* Workspace Name* */}
              <div className="mb-4">
                <label
                  htmlFor="workspace-name"
                  className="block font-semibold text-[15px] mb-1.5"
                >
                  Workspace Name*
                </label>
                <input
                  id="workspace-name"
                  name="workspaceName"
                  type="text"
                  value={formData.workspaceName}
                  onChange={handleChange}
                  disabled={isLoading}
                  required
                  className={`${inputBaseClass} ${
                    errors.workspaceName
                      ? "border-[#D6334F]"
                      : "border-tf-line"
                  }`}
                />
                {errors.workspaceName && (
                  <p className="text-[#D6334F] text-[13px] mt-1">
                    {errors.workspaceName}
                  </p>
                )}
              </div>

              {/* Your full name* */}
              <div className="mb-4">
                <label
                  htmlFor="fullName"
                  className="block font-semibold text-[15px] mb-1.5"
                >
                  Your full name*
                </label>
                <input
                  id="fullName"
                  name="fullName"
                  type="text"
                  autoComplete="name"
                  value={formData.fullName}
                  onChange={handleChange}
                  disabled={isLoading}
                  required
                  className={`${inputBaseClass} ${
                    errors.fullName ? "border-[#D6334F]" : "border-tf-line"
                  }`}
                />
                {errors.fullName && (
                  <p className="text-[#D6334F] text-[13px] mt-1">
                    {errors.fullName}
                  </p>
                )}
              </div>

              {/* Email* */}
              <div className="mb-4">
                <label
                  htmlFor="signup-email"
                  className="block font-semibold text-[15px] mb-1.5"
                >
                  Email*
                </label>
                <input
                  id="signup-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={formData.email}
                  onChange={handleChange}
                  disabled={isLoading}
                  required
                  className={`${inputBaseClass} ${
                    errors.email ? "border-[#D6334F]" : "border-tf-line"
                  }`}
                />
                {errors.email && (
                  <p className="text-[#D6334F] text-[13px] mt-1">
                    {errors.email}
                  </p>
                )}
              </div>

              {/* Phone* */}
              <div className="mb-4">
                <label
                  htmlFor="signup-phone"
                  className="block font-semibold text-[15px] mb-1.5"
                >
                  Phone*
                </label>
                <input
                  id="signup-phone"
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  value={formData.phone}
                  onChange={handleChange}
                  disabled={isLoading}
                  required
                  className={`${inputBaseClass} ${
                    errors.phone ? "border-[#D6334F]" : "border-tf-line"
                  }`}
                />
                {errors.phone && (
                  <p className="text-[#D6334F] text-[13px] mt-1">
                    {errors.phone}
                  </p>
                )}
              </div>

              {/* Password* */}
              <div className="mb-4">
                <label
                  htmlFor="signup-password"
                  className="block font-semibold text-[15px] mb-1.5"
                >
                  Password*
                </label>
                <div className="relative">
                  <input
                    id="signup-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={formData.password}
                    onChange={handleChange}
                    disabled={isLoading}
                    required
                    className={`${inputBaseClass} pr-11 ${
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
                  <p className="text-[#D6334F] text-[13px] mt-1">
                    {errors.password}
                  </p>
                )}
                <p className="text-[13px] text-tf-muted mt-1">
                  Min 8 chars, uppercase, lowercase, and number
                </p>
              </div>

              {/* Confirm password* */}
              <div className="mb-6">
                <label
                  htmlFor="confirm-password"
                  className="block font-semibold text-[15px] mb-1.5"
                >
                  Confirm password*
                </label>
                <div className="relative">
                  <input
                    id="confirm-password"
                    name="confirmPassword"
                    type={showConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={formData.confirmPassword}
                    onChange={handleChange}
                    disabled={isLoading}
                    required
                    className={`${inputBaseClass} pr-11 ${
                      errors.confirmPassword
                        ? "border-[#D6334F]"
                        : "border-tf-line"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((s) => !s)}
                    aria-label={
                      showConfirmPassword ? "Hide password" : "Show password"
                    }
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-tf-muted hover:text-tf-ink cursor-pointer"
                  >
                    {showConfirmPassword ? (
                      <EyeOff size={18} />
                    ) : (
                      <Eye size={18} />
                    )}
                  </button>
                </div>
                {errors.confirmPassword && (
                  <p className="text-[#D6334F] text-[13px] mt-1">
                    {errors.confirmPassword}
                  </p>
                )}
              </div>

              {/* General Backend Error */}
              {errors.general && (
                <div className="bg-[#FFF1F3] border border-[#F8C2CC] text-[#D6334F] dark:bg-red-950/40 dark:border-red-900 dark:text-red-300 px-4 py-3 rounded-[12px] text-[14px] mb-5">
                  {errors.general}
                </div>
              )}

              {/* Actions matching screenshot (Cancel + Create) */}
              <div className="flex items-center justify-end gap-3">
                <Link
                  to="/"
                  className="py-3 px-6 rounded-[10px] font-semibold text-[15px] bg-transparent text-tf-ink border-2 border-tf-line hover:border-tf-ink transition-colors"
                >
                  Cancel
                </Link>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="py-3 px-7 rounded-[10px] font-semibold text-[15px] bg-[#1F4FFF] text-white hover:-translate-y-0.5 transition-transform disabled:opacity-60 disabled:cursor-wait cursor-pointer"
                >
                  {isLoading ? "Creating..." : "Create"}
                </button>
              </div>

              {/* Footer switch */}
              <div className="flex items-center justify-center gap-1.5 mt-6 pt-5 border-t border-tf-line text-[15px]">
                <span className="text-tf-muted">
                  Already have a workspace?
                </span>
                <Link
                  to="/signin"
                  className="font-semibold text-tf-brand-text underline underline-offset-4 hover:text-tf-ink transition-colors"
                >
                  Sign in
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
