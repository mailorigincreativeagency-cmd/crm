import axios from "axios";
import { useAuthStore } from "../stores/authStore";
import { toast } from "sonner";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

const apiClient = axios.create({
  baseURL: API_URL,
  withCredentials: true,

  // Normal API requests
  timeout: 15_000,
});

// Request Interceptor
apiClient.interceptors.request.use(
  (config) => {
    const accessToken = useAuthStore.getState().accessToken;
    const user = useAuthStore.getState().user;

    if (accessToken) {
      config.headers.Authorization = `Bearer ${accessToken}`;
    }

    if (user?.activeWorkspaceId) {
      config.headers["x-workspace-id"] = user.activeWorkspaceId;
    }

    // ----------------------------------------------------------
    // FormData / file upload handling
    // ----------------------------------------------------------
    //
    // Do NOT manually set Content-Type for FormData.
    // Axios/browser will automatically generate:
    //
    // multipart/form-data; boundary=...
    //
    if (config.data instanceof FormData) {
      delete config.headers["Content-Type"];
      delete config.headers["content-type"];

      // File uploads may take longer than normal API requests.
      config.timeout = 120_000; // 2 minutes
    }

    return config;
  },
  (error) => {
    console.error("🔴 Request Error:", error);
    return Promise.reject(error);
  },
);

// Response Interceptor
apiClient.interceptors.response.use(
  (response) => response,

  async (error) => {
    const originalRequest = error.config;
    const status = error.response ? error.response.status : null;

    // ----------------------------------------------------------
    // 1. HANDLE 401 TOKEN REFRESH LOGIC
    // ----------------------------------------------------------
    if (
      status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.url?.includes("/auth/")
    ) {
      originalRequest._retry = true;

      try {
        const response = await axios.post(
          `${API_URL}/auth/refresh`,
          {},
          {
            withCredentials: true,
          },
        );

        if (response.data?.success) {
          const newToken = response.data.data.accessToken;

          useAuthStore.getState().setAccessToken(newToken);

          originalRequest.headers.Authorization = `Bearer ${newToken}`;

          // Re-apply upload timeout when retrying FormData.
          if (originalRequest.data instanceof FormData) {
            originalRequest.timeout = 120_000;
          }

          return apiClient(originalRequest);
        }
      } catch (refreshError) {
        console.error("🔴 Token refresh failed, logging out...");

        useAuthStore.getState().logout();

        window.location.href = "/";

        return Promise.reject(refreshError);
      }
    }

    // ----------------------------------------------------------
    // 2. GLOBAL ERROR HANDLING (no automatic retry on 429)
    // ----------------------------------------------------------
    if (status === 429) {
      const retrySec = Number(error.response?.data?.error?.retryAfterSeconds);
      const waitMsg =
        Number.isFinite(retrySec) && retrySec > 0
          ? `Too many requests. Please wait ${retrySec}s and try again.`
          : "Slow down! Too many requests. Please wait a minute and try again.";
      toast.error(waitMsg, { id: "rate-limit-429" });
    } else if (status === 500) {
      toast.error("Server error. We're working on it!");
    } else if (status === 403) {
      toast.error("You don't have permission to do that.");
    }

    return Promise.reject(error);
  },
);

export default apiClient;
