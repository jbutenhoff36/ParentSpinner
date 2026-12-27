import { QueryClient, QueryFunction } from "@tanstack/react-query";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

async function readBody(res: Response) {
  if (res.status === 204) return null;
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** The device's time zone, so "today" on the server matches the date on the person's screen. */
function timeZoneHeader(): Record<string, string> {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return tz ? { "X-Time-Zone": tz } : {};
  } catch {
    return {};
  }
}

// Login state is a session cookie, so every request just includes credentials.
export async function apiRequest<T = any>(
  method: string = 'GET',
  url: string,
  body?: any,
  options?: RequestInit,
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json", ...timeZoneHeader() };
  if (options?.headers) {
    Object.entries(options.headers).forEach(([key, value]) => {
      if (typeof value === 'string') headers[key] = value;
    });
  }

  const requestOptions: RequestInit = {
    method,
    credentials: "include",
    ...options,
    headers,
  };
  if (body !== undefined && method !== 'GET') {
    requestOptions.body = typeof body === 'string' ? body : JSON.stringify(body);
  }

  const res = await fetch(url, requestOptions);
  await throwIfResNotOk(res);
  return (await readBody(res)) as T;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: { on401: UnauthorizedBehavior }) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const res = await fetch(queryKey[0] as string, { credentials: "include", headers: timeZoneHeader() });
    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }
    await throwIfResNotOk(res);
    return await readBody(res);
  };

/**
 * Retries a failed load twice when the cause is likely brief (no connection, or the server
 * waking up and answering 5xx), and never for answers like 401/403/404 that won't change.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  const status = error instanceof Error ? Number(error.message.match(/^(\d{3}):/)?.[1]) : NaN;
  return !status || status >= 500;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      // Without this, anything tried with no signal waits silently: a tap just fades the button.
      networkMode: "always",
      refetchOnReconnect: true,
      staleTime: Infinity,
      retry: shouldRetry,
      retryDelay: (attempt) => Math.min(1500 * 2 ** attempt, 6000),
    },
    mutations: {
      networkMode: "always",
      retry: false,
    },
  },
});
