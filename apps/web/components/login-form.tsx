"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { loginAction } from "../app/actions/storefront-actions";

type DemoCredentials = { login: string; password: string } | null;

export function LoginForm({ demo = null }: { demo?: DemoCredentials }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const next = useSearchParams().get("next");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);

    try {
      setIsSubmitting(true);
      setError(null);

      const response = await loginAction(String(formData.get("email") ?? "").trim(), String(formData.get("password") ?? ""), next);
      if (!response.ok) throw new Error(response.message);

      router.replace(response.data?.redirectTo ?? "/");
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Falha ao autenticar.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function fillDemo() {
    const form = formRef.current;
    if (!form || !demo) return;
    (form.elements.namedItem("email") as HTMLInputElement).value = demo.login;
    (form.elements.namedItem("password") as HTMLInputElement).value = demo.password;
    form.requestSubmit();
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} aria-describedby={error ? "login-error" : undefined} className="space-y-4">
      <label className="block space-y-2">
        <span className="text-sm font-semibold text-[color:var(--foreground)]">{demo ? "E-mail ou usuário" : "E-mail"}</span>
        <input
          type={demo ? "text" : "email"}
          name="email"
          required
          autoComplete="username"
          autoFocus
          className="w-full rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-strong)] px-4 py-3 text-sm text-[color:var(--foreground)] outline-none transition placeholder:text-[color:var(--muted)] focus:border-[color:var(--accent)]"
        />
      </label>

      <label className="block space-y-2">
        <span className="text-sm font-semibold text-[color:var(--foreground)]">Senha</span>
        <input
          type="password"
          name="password"
          required
          autoComplete="current-password"
          className="w-full rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-strong)] px-4 py-3 text-sm text-[color:var(--foreground)] outline-none transition placeholder:text-[color:var(--muted)] focus:border-[color:var(--accent)]"
        />
      </label>

      {error ? (
        <div id="login-error" role="alert" className="rounded-2xl border border-[color:var(--danger-border)] bg-[color:var(--danger-soft)] p-4 text-sm text-[color:var(--danger)]">
          {error}
        </div>
      ) : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="inline-flex w-full items-center justify-center rounded-full bg-[#1d1712] px-5 py-3 text-sm font-semibold text-[#fffaf2] shadow-[0_10px_24px_rgba(29,23,18,0.16)] transition hover:bg-[#34261d] disabled:cursor-not-allowed disabled:opacity-70"
      >
        {isSubmitting ? "Entrando..." : "Entrar"}
      </button>

      {demo ? (
        <button
          type="button"
          onClick={fillDemo}
          disabled={isSubmitting}
          className="inline-flex w-full items-center justify-center rounded-full border border-[color:var(--border)] px-5 py-3 text-sm font-semibold text-[color:var(--foreground)] transition hover:border-[color:var(--accent)] disabled:cursor-not-allowed disabled:opacity-70"
        >
          Entrar como demo
        </button>
      ) : null}
    </form>
  );
}
