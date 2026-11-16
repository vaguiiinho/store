import { Prisma } from "@prisma/client";
import { DomainError } from "../../modules/shared/domain/errors/domain-error";

/** Codigos Prisma tratados como erro de negocio: unicidade, FK e registro relacionado ausente. */
export type PrismaErrorMessages = Partial<Record<"P2002" | "P2003" | "P2025", string>>;

/**
 * Executa uma escrita e converte erros conhecidos do Prisma em DomainError (vira 400 na apresentacao).
 * Cobre corridas entre a validacao do use case e a escrita (ex.: categoria excluida no meio).
 */
export async function withPrismaErrors<T>(write: () => Promise<T>, messages: PrismaErrorMessages): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      const message = messages[error.code as keyof PrismaErrorMessages];
      if (message) throw new DomainError(message);
    }
    throw error;
  }
}
