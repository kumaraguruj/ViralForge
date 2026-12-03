import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { auth } from "@/auth";
import { AppShell } from "@/components/app-shell";
import { Toaster } from "@/components/toaster";
import { inboxCount } from "@/server/queries";
import "./globals.css";

export const metadata: Metadata = { title: "ViralForge", description: "Tamil comedy Shorts studio for @GoViralAI" };
export const viewport: Viewport = { themeColor: "#070b16" };
export const dynamic = "force-dynamic";

const themeScript = `try{if(localStorage.getItem("vf-theme")==="light")document.documentElement.classList.remove("dark")}catch(e){}`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const session = await auth();
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans antialiased">
        <Toaster>{session?.user ? <AppShell inbox={await inboxCount()}>{children}</AppShell> : children}</Toaster>
      </body>
    </html>
  );
}
