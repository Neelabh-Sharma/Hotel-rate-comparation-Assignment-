import type { SearchParams, SearchResponse } from './types';

const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/+$/, '');

export function generateSearchId(): string {
  return crypto.randomUUID();
}

function parseJsonSafely(raw: string): Record<string, unknown> | null {
  if (!raw.trim()) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function toStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  return value.map((item) => String(item));
}

export async function searchHotels(
  params: SearchParams,
  searchId: string,
  signal: AbortSignal
): Promise<SearchResponse> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/search-hotels`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        city: params.city,
        checkIn: params.checkIn,
        checkOut: params.checkOut,
        searchId,
      }),
      signal,
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      status: 'ERROR',
      error: 'Unable to reach the rate comparison API. Verify the backend server is running.',
      workflowId: `hotel-search-${searchId}`,
    };
  }

  const rawText = await response.text().catch(() => '');
  const data = parseJsonSafely(rawText);
  const fallbackWorkflowId = `hotel-search-${searchId}`;

  if (response.status === 499 || data?.status === 'CANCELLED') {
    return {
      status: 'CANCELLED',
      message: typeof data?.message === 'string' ? data.message : 'Search was cancelled',
      workflowId: typeof data?.workflowId === 'string' ? data.workflowId : fallbackWorkflowId,
    };
  }

  if (response.ok && data) {
    if (data.status === 'SUCCESS' || data.status === 'EMPTY') {
      return {
        ...(data as unknown as Extract<SearchResponse, { status: 'SUCCESS' | 'EMPTY' }>),
        workflowId: typeof data.workflowId === 'string' ? data.workflowId : fallbackWorkflowId,
      };
    }
  }

  if (data && data.status === 'ERROR') {
    return {
      status: 'ERROR',
      error: typeof data.error === 'string' ? data.error : `Request failed (HTTP ${response.status})`,
      details: toStringArray(data.details),
      workflowId: typeof data.workflowId === 'string' ? data.workflowId : fallbackWorkflowId,
    };
  }

  return {
    status: 'ERROR',
    error: `Unexpected server response (HTTP ${response.status})`,
    workflowId: fallbackWorkflowId,
  };
}

export function cancelSearch(searchId: string): void {
  fetch(`${API_BASE_URL}/api/search-hotels/${encodeURIComponent(searchId)}`, {
    method: 'DELETE',
    keepalive: true,
  }).catch(() => {
    // Best-effort cancellation; workflow may already have finished.
  });
}
