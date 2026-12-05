import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { auth } from "@/auth";
import { AppShell } from "@/components/app-shell";
import { Toaster } from "@/components/toaster";
import { CommandPalette } from "@/components/command-palette";
import { inboxCount, latestRun, listChannels } from "@/server/queries";
import "./globals.css";

export const metadata: Metadata = { title: "ViralForge", description: "A multi-agent studio that turns trending topics into original comedy Shorts" };
export const viewport: Viewport = { themeColor: "#0b1020" };
export const dynamic = "force-dynamic";

const themeScript = `try{if(localStorage.getItem("vf-theme")==="light")document.documentElement.classList.remove("dark")}catch(e){}`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const session = await auth();
  const [channel] = session?.user ? await listChannels() : [];
  const latest = session?.user ? await latestRun() : null;
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans antialiased">
        <Toaster>
          {session?.user ? (
            <>
              <AppShell inbox={await inboxCount()} channel={channel ? { id: channel.id, handle: channel.handle, displayName: channel.displayName } : null}>{children}</AppShell>
              <CommandPalette channelId={channel?.id ?? null} latestRunId={latest?.id ?? null} />
            </>
          ) : (
            children
          )}
        </Toaster>
      </body>
    </html>
  );
}
