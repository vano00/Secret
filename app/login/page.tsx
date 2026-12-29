import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion – Secret Weekend" };

export default function LoginPage() {
  return (
    <main className="page">
      <h1>Connexion</h1>
      <LoginForm />
    </main>
  );
}
