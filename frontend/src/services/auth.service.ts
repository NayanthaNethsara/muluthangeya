import { setStoredAuthToken } from "@/lib/auth-storage";
import { requestJson } from "@/lib/http-client";
import { AuthUserResponse, LoginResponse } from "@/types";

export async function loginDemoUser(
  username: string,
  password: string
): Promise<LoginResponse> {
  const data = await requestJson<LoginResponse>("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  setStoredAuthToken(data.access_token);
  return data;
}

export async function fetchCurrentUser(): Promise<AuthUserResponse> {
  return requestJson<AuthUserResponse>(
    "/auth/me",
    { cache: "no-store" },
    { protected: true }
  );
}
