"use client"

import { CheckCircle2, CircleAlert, Info, X } from "lucide-react"
import { createContext, useCallback, useContext, useMemo, useState } from "react"

const ToastContext = createContext(null)

const TOAST_STYLES = {
  success: {
    icon: CheckCircle2,
    className: "border-success/30 bg-success-mark text-success",
  },
  error: {
    icon: CircleAlert,
    className: "border-destructive/30 bg-destructive/10 text-destructive",
  },
  info: {
    icon: Info,
    className: "border-border bg-card text-foreground",
  },
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const dismiss = useCallback((id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  const toast = useCallback(
    (message, type = "info") => {
      const id = `${Date.now()}-${Math.random()}`
      setToasts((current) => [...current.slice(-3), { id, message, type }])
      window.setTimeout(() => dismiss(id), 4200)
      return id
    },
    [dismiss],
  )

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
        aria-live="polite"
      >
        {toasts.map(({ id, message, type }) => {
          const style = TOAST_STYLES[type] || TOAST_STYLES.info
          const ToastIcon = style.icon
          return (
            <div
              className={`pointer-events-auto flex items-start gap-2 rounded-lg border px-3.5 py-3 text-sm shadow-lg ${style.className}`}
              role={type === "error" ? "alert" : "status"}
              key={id}
            >
              <ToastIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p className="min-w-0 flex-1 whitespace-pre-wrap wrap-break-word">{message}</p>
              <button
                type="button"
                className="rounded-sm opacity-60 transition-opacity hover:opacity-100"
                onClick={() => dismiss(id)}
                aria-label="关闭提示"
              >
                <X className="size-4" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  return useContext(ToastContext)
}
