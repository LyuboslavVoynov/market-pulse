import { redirect } from "next/navigation";
import { getAccess } from "../../lib/db/auth";
import { signIn } from "./actions";
import styles from "./sign-in.module.css";

export const metadata = { title: "Sign in | MarketPulse" };

export default async function SignInPage({ searchParams }: {
  searchParams: Promise<{ error?: string }>;
}) {
  const access = await getAccess();
  if (access.mode === "authenticated" || access.mode === "local") redirect("/");

  const { error } = await searchParams;
  const ready = access.mode === "unauthenticated";
  return (
    <main className={styles.screen}>
      <section className={styles.panel} aria-labelledby="sign-in-title">
        <p className={styles.brand}>MarketPulse</p>
        <h1 id="sign-in-title">Sign in to Trading Desk</h1>
        {ready ? (
          <form action={signIn} className={styles.form}>
            <label>Email<input type="email" name="email" autoComplete="username" required maxLength={254} /></label>
            <label>Password<input type="password" name="password" autoComplete="current-password" required maxLength={256} /></label>
            {error && <p role="alert" className={styles.error}>Sign-in failed. Check your email and password and try again.</p>}
            <button type="submit">Sign in</button>
          </form>
        ) : (
          <p className={styles.muted}>Set the Supabase project URL and publishable key to enable private access.</p>
        )}
      </section>
    </main>
  );
}
