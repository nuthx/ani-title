export function Kbd({ className = "", children }) {
  return (
    <kbd
      className={`inline-block min-w-5 rounded border border-border bg-muted px-1.5 text-center font-sans text-xs text-muted-foreground ${className}`}
    >
      {children}
    </kbd>
  )
}
