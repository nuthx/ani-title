import "./globals.css"

import { ToastProvider } from "@/components/toast"

export const metadata = {
  title: "AniTitle",
}

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN">
      <body className="bg-background text-sm leading-normal text-foreground antialiased tabular-nums">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  )
}
