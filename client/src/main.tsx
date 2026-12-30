import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { BrowserRouter } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { Toaster } from "./components/ui/sonner.tsx";
import { TooltipProvider } from "./components/ui/tooltip.tsx";
import AuthInitializer from "./components/inhance_ux/AuthInitializer.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem
      storageKey="origin-crm-theme"
      disableTransitionOnChange
    >
      <TooltipProvider>
        <AuthInitializer>
          <BrowserRouter>
            <App />
            <Toaster position="top-center" />
          </BrowserRouter>
        </AuthInitializer>
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
);
