import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

type Config = { supabaseUrl: string; supabaseAnonKey: string; realtimeEnabled: boolean };

/**
 * Optional Supabase Realtime subscription. The live views also poll the API
 * every 5 seconds, so correctness never depends on Realtime connectivity.
 */
export function useAttendanceRealtime() {
  const queryClient = useQueryClient();
  const config = useQuery({ queryKey: ["public-config"], queryFn: () => api<Config>("/config"), staleTime: Infinity });

  useEffect(() => {
    if (!config.data?.realtimeEnabled) return;
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;

    void (async () => {
      try {
        const { createClient } = await import("@supabase/supabase-js");
        if (cancelled) return;
        const client = createClient(config.data.supabaseUrl, config.data.supabaseAnonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const channel = client
          .channel("classpoint-attendance")
          .on("postgres_changes", { event: "*", schema: "public", table: "attendance_live_counts" }, () => {
            void queryClient.invalidateQueries({ queryKey: ["active-sessions"] });
            void queryClient.invalidateQueries({ queryKey: ["overview"] });
          })
          .subscribe();
        unsubscribe = () => { void client.removeChannel(channel); };
      } catch {
        // Realtime is optional; polling remains active.
      }
    })();

    return () => { cancelled = true; unsubscribe?.(); };
  }, [config.data, queryClient]);

  return config.data?.realtimeEnabled ?? false;
}
