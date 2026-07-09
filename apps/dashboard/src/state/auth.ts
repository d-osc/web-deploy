import { createState } from '@elitjs/state';
import type { CurrentUserResponse } from '@web-deploy/shared-types';

const TOKEN_KEY = 'wd_token';

export const authState = {
  token: createState<string | null>(localStorage.getItem(TOKEN_KEY)),
  /**
   * The current user's identity (username, avatar, isAdmin). Populated by
   * `fetchCurrentUser()` after login/token-restore; null until then or after
   * sign-out. Subscribers re-render on change.
   */
  user: createState<CurrentUserResponse | null>(null),
};

export function isLoggedIn(): boolean {
  return authState.token.value !== null;
}

export function getToken(): string | null {
  return authState.token.value;
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
  authState.token.value = token;
}

export function setCurrentUser(user: CurrentUserResponse | null): void {
  authState.user.value = user;
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
  authState.token.value = null;
  authState.user.value = null;
}
