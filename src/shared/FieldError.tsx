/** Says why a number won't do, right beside the box, instead of it quietly going back. */
export function FieldError({ children }: { children: React.ReactNode }) {
  return <span className="field-error" role="alert">{children}</span>;
}
