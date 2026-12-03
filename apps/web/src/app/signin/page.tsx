import { signIn } from "@/auth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const e2e = process.env.E2E_AUTH === "1" && process.env.NODE_ENV !== "production";
  return (
    <div className="grid min-h-dvh place-items-center p-4">
      <Card className="w-full max-w-sm text-center">
        <span className="accent-gradient mx-auto grid size-12 place-items-center rounded-xl text-lg font-bold text-white">V</span>
        <h1 className="mt-4 text-xl font-semibold">ViralForge</h1>
        <p className="mt-1 text-sm text-[var(--ink-soft)]">Sign in with the Google account allowed for this studio.</p>
        {error && <p className="mt-4 rounded-lg bg-rose-500/10 p-2 text-sm text-rose-500">That account isn’t allowed here.</p>}
        <form
          className="mt-6"
          action={async () => {
            "use server";
            await signIn("google", { redirectTo: "/" });
          }}
        >
          <Button variant="primary" className="w-full">Continue with Google</Button>
        </form>
        {e2e && (
          <form
            className="mt-3"
            action={async (fd: FormData) => {
              "use server";
              await signIn("e2e", { email: String(fd.get("email")), redirectTo: "/" });
            }}
          >
            <input name="email" type="email" required placeholder="test email" aria-label="Test email" className="mb-2 h-10 w-full rounded-lg border border-[var(--line)] bg-transparent px-3 text-sm" />
            <Button className="w-full">Test sign-in</Button>
          </form>
        )}
      </Card>
    </div>
  );
}
