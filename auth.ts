import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { rateLimit, resetRateLimit } from "@/lib/rate-limit";

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(creds) {
        const email = String(creds?.email ?? "").toLowerCase().trim();
        const password = String(creds?.password ?? "");
        if (!email || !password) return null;

        // Brute-force guard: 8 attempts per email per 15 minutes.
        const limitKey = "login:" + email;
        if (!rateLimit(limitKey, 8, 15 * 60_000).ok) return null;

        // Case-insensitive lookup — catches any legacy rows stored with mixed
        // case (e.g. "Ravi@test.com") so users can sign in regardless of how
        // they type their email. New rows are normalized to lowercase.
        let user = await prisma.user.findUnique({
          where: { email },
          include: { roles: true },
        });
        if (!user) {
          user = await prisma.user.findFirst({
            where: { email: { equals: email, mode: "insensitive" } },
            include: { roles: true },
          });
        }
        if (!user || !user.passwordHash || user.isBanned) return null;

        const ok = await bcrypt.compare(password, user.passwordHash);
        if (!ok) return null;
        resetRateLimit(limitKey);

        return {
          id: user.id,
          email: user.email ?? undefined,
          name: user.displayName ?? user.fullName ?? undefined,
          roles: user.roles.map((r) => r.role),
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.uid = (user as { id?: string }).id;
        token.roles = (user as { roles?: string[] }).roles ?? [];
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as { id?: string }).id = token.uid as string;
        (session.user as { roles?: string[] }).roles = (token.roles as string[]) ?? [];
      }
      return session;
    },
  },
});
