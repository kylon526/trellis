import type { Metadata } from "next";
import "./globals.css";
import { ToastProvider } from "@/src/components/layout/Toast";
import { AppChromeClient } from "@/src/components/layout/AppChromeClient";
import { SIDEBAR_STATE_SCRIPT } from "@/src/components/layout/sidebarState";
import { ProjectProvider } from "@/src/features/platform";

export const metadata: Metadata = {
  title: "Trellis",
  description: "Trellis is a visual authoring tool for LangGraph agents",
  icons: {
    icon:
      process.env.NODE_ENV === "development" ? "/icon-dev.svg" : "/icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The pre-paint script may set data-sidebar-collapsed before hydration.
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SIDEBAR_STATE_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col">
        <ToastProvider>
          <ProjectProvider>
            <AppChromeClient>{children}</AppChromeClient>
          </ProjectProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
