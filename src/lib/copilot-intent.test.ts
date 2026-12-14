import { describe, expect, it } from "vitest";
import { getExplicitCopilotIntent } from "@/lib/copilot-intent";

describe("getExplicitCopilotIntent", () => {
  it("routes explicit app creation and modification requests to the builder", () => {
    expect(getExplicitCopilotIntent("Modifica l'app e aggiungi un pulsante")).toBe("build");
    expect(getExplicitCopilotIntent("Crea una nuova app contatore React")).toBe("build");
  });

  it("routes file reading and explanation requests to chat", () => {
    expect(getExplicitCopilotIntent("Leggi il file allegato e rispondi riportando esattamente il codice identificativo che contiene.")).toBe("chat");
    expect(getExplicitCopilotIntent("Riassumi il contenuto del documento allegato.")).toBe("chat");
  });

  it("treats a negated app-change instruction as chat when the request is to read a file", () => {
    expect(getExplicitCopilotIntent("Leggi il file allegato e rispondi riportando il codice. Non modificare il progetto.")).toBe("chat");
  });

  it("does not override an explicit app change with a chat verb", () => {
    expect(getExplicitCopilotIntent("Leggi il file e aggiungi il suo contenuto all'app")).toBe("build");
  });

  it("leaves ambiguous messages to the contextual classifier", () => {
    expect(getExplicitCopilotIntent("Continua")).toBeNull();
    expect(getExplicitCopilotIntent("Che ne pensi?")).toBeNull();
  });
});
