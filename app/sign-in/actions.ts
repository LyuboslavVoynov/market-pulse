"use server";

import { redirect } from "next/navigation";
import { serverDatabaseClient } from "../../lib/db/auth";

export async function signIn(form: FormData) {
  const email = form.get("email");
  const password = form.get("password");
  if (
    typeof email !== "string" || email.trim().length < 3 || email.length > 254 ||
    typeof password !== "string" || !password.length || password.length > 256
  ) {
    redirect("/sign-in?error=credentials");
  }

  const client = await serverDatabaseClient();
  if (!client) redirect("/sign-in?error=configuration");

  const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
  if (error) redirect("/sign-in?error=credentials");
  redirect("/");
}
