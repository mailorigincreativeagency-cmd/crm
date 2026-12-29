// src/pages/VerifyEmail.tsx
import { useEffect, useState, useRef } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState<"loading" | "success" | "error">(
    "loading",
  );
  const [message, setMessage] = useState("");

  // ✅ Add ref to prevent duplicate verification attempts
  const hasAttemptedVerification = useRef(false);
  const verificationInProgress = useRef(false);

  useEffect(() => {
    const token = searchParams.get("token");

    // ✅ Prevent verification if no token
    if (!token) {
      setStatus("error");
      setMessage("No verification token provided");
      return;
    }

    // ✅ Prevent duplicate verification attempts
    if (hasAttemptedVerification.current || verificationInProgress.current) {
      return;
    }

    const verifyEmail = async () => {
      verificationInProgress.current = true;
      hasAttemptedVerification.current = true;

      try {
        const response = await fetch(
          `${import.meta.env.VITE_API_URL}/auth/verify-email`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token }),
          },
        );

        const data = await response.json();

        if (data.success) {
          setStatus("success");
          setMessage(data.message);

          // Auto redirect to login after 3 seconds
          setTimeout(() => {
            window.location.href = "/";
          }, 3000);
        } else {
          setStatus("error");
          setMessage(data.error || "Verification failed");
        }
      } catch (error) {
        console.error("❌ Verification error:", error);

        // Only show error if we haven't already succeeded
        setStatus("error");
        setMessage("Failed to verify email. Please try again.");
      } finally {
        verificationInProgress.current = false;
      }
    };

    verifyEmail();
  }, [searchParams]); // ✅ Only re-run if searchParams changes

  // ✅ Handle case where email is already verified (status from backend)
  const isAlreadyVerified = message.toLowerCase().includes("already verified");

  return (
    <div className="relative flex items-center justify-center min-h-screen bg-tf-subtle px-4">
      <div className="fixed top-4 right-4 z-10">
        <ThemeToggle />
      </div>
      <div className="bg-card text-card-foreground border border-border p-8 rounded-lg shadow-md max-w-md w-full text-center">
        {status === "loading" && (
          <>
            <div className="text-5xl mb-4 animate-spin">⏳</div>
            <h2 className="text-2xl font-semibold text-foreground">
              Verifying your email...
            </h2>
            <p className="text-muted-foreground mt-2">Please wait a moment</p>
            <p className="text-xs text-muted-foreground mt-4">
              This may take a few seconds...
            </p>
          </>
        )}

        {status === "success" && (
          <>
            <div className="text-5xl mb-4">✅</div>
            <h2 className="text-2xl font-semibold text-emerald-600 dark:text-emerald-400">
              {isAlreadyVerified
                ? "Email Already Verified!"
                : "Email Verified!"}
            </h2>
            <p className="text-muted-foreground mt-2">{message}</p>
            <p className="text-sm text-muted-foreground mt-4">
              Redirecting to login in 3 seconds...
            </p>
            <Link
              to="/"
              className="inline-block mt-4 px-6 py-2 bg-[#1F4FFF] text-white rounded-md hover:opacity-90 transition-opacity"
            >
              Go to Login Now
            </Link>
          </>
        )}

        {status === "error" && (
          <>
            <div className="text-5xl mb-4">❌</div>
            <h2 className="text-2xl font-semibold text-red-600 dark:text-red-400">
              Verification Failed
            </h2>
            <p className="text-muted-foreground mt-2">{message}</p>

            {/* Show helpful suggestions based on error */}
            {message.includes("expired") && (
              <p className="text-sm text-muted-foreground mt-4">
                Please request a new verification email from the login page.
              </p>
            )}

            {message.includes("already verified") && (
              <p className="text-sm text-muted-foreground mt-4">
                Your email is already verified. You can log in now.
              </p>
            )}

            <div className="flex gap-3 justify-center mt-6">
              <Link
                to="/"
                className="px-6 py-2 bg-[#1F4FFF] text-white rounded-md hover:opacity-90 transition-opacity"
              >
                Go to Login
              </Link>
              <Link
                to="/"
                className="px-6 py-2 bg-secondary text-secondary-foreground rounded-md hover:bg-accent transition-colors"
              >
                Back to Home
              </Link>
            </div>

            {/* Option to resend verification */}
            {message.includes("expired") && (
              <Link
                to="/resend-verification"
                className="block mt-4 text-sm text-tf-brand-text hover:underline"
              >
                Resend verification email
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  );
}
