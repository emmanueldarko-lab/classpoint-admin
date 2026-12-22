import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StudentApp } from "./App";
import "./index.css";

// Keep the student session cookie separate from the admin app. Old bookmarks
// that use plain localhost are redirected to the student hostname.
if (
  (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") &&
  window.location.port === "5173"
) {
  const { protocol, pathname, search, hash } = window.location;
  window.location.replace(`${protocol}//student.localhost:5173${pathname}${search}${hash}`);
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 5000 },
  },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <StudentApp />
    </QueryClientProvider>
  </React.StrictMode>,
);
