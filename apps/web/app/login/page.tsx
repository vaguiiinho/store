import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LoginForm } from "../../components/login-form";
import { ThemeToggle } from "../../components/theme-toggle";
import { getSession } from "../../lib/session";
import { getDemoAccess } from "../../lib/storefront-api";

export const metadata = { title: "Entrar" };

export default async function LoginPage() {
  if (await getSession()) {
    redirect("/");
  }

  const demoAccess = await getDemoAccess();
  const demo = demoAccess?.enabled && demoAccess.login && demoAccess.password ? { login: demoAccess.login, password: demoAccess.password } : null;

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="fixed right-4 top-4">
        <ThemeToggle />
      </div>
      <section className="surface w-full max-w-sm rounded-[28px] p-6">
        <p className="text-xl font-semibold">Loja Virtual</p>
        <h1 className="mt-4 text-2xl font-semibold tracking-[-0.03em]">Entrar</h1>
        {demo ? (
          <aside aria-labelledby="demo-title" className="mt-4 rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface-strong)] p-4 text-sm">
            <p id="demo-title" className="font-semibold">Acesso de demonstração</p>
            <p className="mt-1 text-[color:var(--muted)]">Explore a loja como cliente com o usuário de teste:</p>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-[color:var(--muted)]">Usuário</dt>
              <dd><code className="font-semibold">{demo.login}</code></dd>
              <dt className="text-[color:var(--muted)]">Senha</dt>
              <dd><code className="font-semibold">{demo.password}</code></dd>
            </dl>
            <p className="mt-3 text-xs text-[color:var(--muted)]">Os pedidos feitos com o usuário demo são excluídos automaticamente. Nenhum pagamento real é cobrado.</p>
          </aside>
        ) : null}
        <div className="mt-5">
          <Suspense>
            <LoginForm demo={demo} />
          </Suspense>
        </div>
      </section>
    </main>
  );
}
