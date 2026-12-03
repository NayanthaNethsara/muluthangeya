import { clearStoredAuthToken, getAuthHeaders } from "./auth-storage";
import { getApiBaseUrl } from "./env";

export class UnauthorizedError extends Error {
  constructor(message = "Authentication required.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

interface RequestOptions {
  protected?: boolean;
}

export async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as { detail?: string };
    if (payload.detail) {
      return payload.detail;
    }
  } catch {
    return `Request failed with status ${response.status}`;
  }
  return `Request failed with status ${response.status}`;
}

async function sendRequest(
  path: string,
  init: RequestInit = {},
  options: RequestOptions = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (options.protected) {
    for (const [key, value] of Object.entries(getAuthHeaders())) {
      headers.set(key, value);
    }
  }

  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    ...init,
    headers,
  });

  if (options.protected && response.status === 401) {
    clearStoredAuthToken();
    throw new UnauthorizedError(await parseErrorMessage(response));
  }

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response;
}

export async function requestJson<T>(
  path: string,
  init: RequestInit = {},
  options: RequestOptions = {}
): Promise<T> {
  const response = await sendRequest(path, init, options);
  return (await response.json()) as T;
}

export async function requestNoContent(
  path: string,
  init: RequestInit = {},
  options: RequestOptions = {}
): Promise<void> {
  await sendRequest(path, init, options);
}
