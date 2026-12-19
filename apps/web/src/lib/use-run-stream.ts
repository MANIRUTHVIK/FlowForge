'use client';

import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL, getAuthToken } from './api-client';

export function useRunStream(runId?: string) {
  const queryClient = useQueryClient();

  useEffect(() => {
    const token = getAuthToken();
    if (!token) return;

    const controller = new AbortController();
    const url = runId
      ? `${API_BASE_URL}/api/v1/runs/stream?runId=${encodeURIComponent(runId)}`
      : `${API_BASE_URL}/api/v1/runs/stream`;

    async function connect() {
      try {
        const res = await fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const rawEvent of events) {
            const line = rawEvent.trim();
            if (!line.startsWith('data:')) continue;
            const payload = JSON.parse(line.slice(5).trim()) as { type?: string };
            if (payload.type === 'runs_updated') {
              if (runId) {
                queryClient.invalidateQueries({ queryKey: ['run', runId] });
              }
              queryClient.invalidateQueries({ queryKey: ['runs'] });
              queryClient.invalidateQueries({ queryKey: ['run-metrics'] });
            }
          }
        }
      } catch {
        // AbortError or network close
      }
    }

    void connect();
    return () => controller.abort();
  }, [queryClient, runId]);
}
