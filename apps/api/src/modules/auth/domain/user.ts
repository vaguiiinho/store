export enum UserRole {
  USER = "USER",
  ADMIN = "ADMIN"
}

export type User = {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  active: boolean;
  sessionVersion: number;
  createdAt: Date;
};

export type AuthenticatedUser = Pick<User, "id" | "name" | "email" | "role">;

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

/** Admin principal definido por ADMIN_EMAIL: senha e status sao geridos pelo ambiente, nao pela UI. */
export function isPrimaryAdmin(user: Pick<User, "email">) {
  const primary = process.env.ADMIN_EMAIL;
  return Boolean(primary) && normalizeEmail(primary!) === user.email;
}

/** Acesso de demonstracao: login "demo" / senha "demo", ativo quando DEMO_USER_EMAIL esta configurado. */
export const DEMO_LOGIN = "demo";
export const DEMO_PASSWORD = "demo";

/** E-mail interno do usuario demo (DEMO_USER_EMAIL) ou null se o demo estiver desligado. */
export function demoUserEmail() {
  const email = process.env.DEMO_USER_EMAIL;
  return email ? normalizeEmail(email) : null;
}

export function isDemoLogin(identifier: unknown) {
  return typeof identifier === "string" && identifier.trim().toLowerCase() === DEMO_LOGIN;
}

/** Usuario demo: senha e e-mail sao geridos pelo ambiente para que "demo/demo" continue valendo. */
export function isDemoUser(user: Pick<User, "email">) {
  const email = demoUserEmail();
  return email !== null && email === user.email;
}
