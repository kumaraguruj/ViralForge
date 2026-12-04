import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { isAllowedEmail } from "./lib/allowed";

const e2e = process.env.E2E_AUTH === "1" && process.env.NODE_ENV !== "production";

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  ...(process.env.NEXTAUTH_SECRET ? { secret: process.env.NEXTAUTH_SECRET } : {}),
  pages: { signIn: "/signin" },
  session: { strategy: "jwt" },
  providers: [
    Google,
    ...(e2e
      ? [
          Credentials({
            id: "e2e",
            credentials: { email: {} },
            authorize: (c) => (typeof c.email === "string" ? { id: c.email, email: c.email, name: "E2E" } : null),
          }),
        ]
      : []),
  ],
  callbacks: {
    authorized: ({ auth: session }) => !!session?.user,
    signIn: ({ user }) => isAllowedEmail(user.email, process.env.ALLOWED_EMAIL),
  },
});
