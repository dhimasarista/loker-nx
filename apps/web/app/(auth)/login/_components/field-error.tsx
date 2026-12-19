export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-sm text-alert-cell">
      {message}
    </p>
  );
}

export function FormMessage({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm font-medium text-alert-cell">
      {message}
    </p>
  );
}

export const EMPTY_AUTH_STATE = {
  message: null,
  fieldErrors: {},
  email: "",
  name: "",
} as const;
