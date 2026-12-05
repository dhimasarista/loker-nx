/** Result of a Server Action, shared by server actions and client forms. */
export type ActionState =
  | { readonly status: "idle" }
  | { readonly status: "ok"; readonly message: string }
  | { readonly status: "error"; readonly message: string };

export const IDLE_STATE: ActionState = { status: "idle" };

export function okState(message: string): ActionState {
  return { status: "ok", message };
}

export function errorState(message: string): ActionState {
  return { status: "error", message };
}
