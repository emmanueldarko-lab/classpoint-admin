import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AdminApp } from "./App";
import "./index.css";

// The admin app must live on admin.localhost so its session cookie does not
// clash with the student app. Redirect old localhost bookmarks here.
if (
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") &&
  window.location.port === "5174"
) {
  const { protocol, search, hash } = window.location;
  window.location.replace(`${protocol}//admin.localhost:5174/admin.html${search}${hash}`);
}

// Password-reset links are emailed as /reset-password?token=... but the admin
// app uses hash routing, so translate the path into a hash route.
if (window.location.pathname === "/reset-password" && !window.location.hash) {
  window.location.replace(`/#/reset-password${window.location.search}`);
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 5000 },
  },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AdminApp />
    </QueryClientProvider>
  </React.StrictMode>,
);
