const buildPatterns = [
  /\b(create|build|generate|make|develop|implement|code|write)\b.{0,100}\b(app|application|website|web ?app|page|component|dashboard|interface|ui|project|feature)\b/,
  /\b(edit|change|modify|fix|repair|refactor|redesign|update|add|remove)\b.{0,120}\b(app|application|website|page|component|dashboard|interface|ui|code|project|feature)\b/,
  /\b(crea|creare|costruisci|costruire|genera|generare|realizza|realizzare|sviluppa|sviluppare|implementa|implementare|programma|programmare|scrivi|scrivere)\b.{0,100}\b(app|applicazione|sito|pagina|componente|dashboard|interfaccia|funzionalita|progetto|codice)\b/,
  /\b(modifica|modificare|cambia|cambiare|correggi|correggere|ripara|riparare|aggiungi|aggiungere|rimuovi|rimuovere|ridisegna|ridisegnare|aggiorna|aggiornare)\b.{0,120}\b(app|applicazione|sito|pagina|componente|dashboard|interfaccia|codice|progetto|funzionalita)\b/,
  /\b(react|html|css|javascript|typescript|tsx)\b.{0,80}\b(component|app|application|website|page|code|counter|componente|applicazione|sito|pagina|codice|contatore)\b/,
];

const chatPatterns = [
  /\b(read|leggi|summarize|summarise|riassumi|spiega|explain|describe|descrivi|answer|rispondi|dimmi|tell me|extract|estrai|translate|traduci)\b.{0,140}\b(file|files|attachment|attached|allegato|allegata|allegati|document|documento|contenuto|content|testo|text)\b/,
  /\b(what|which|who|where|when|why|how|cosa|quale|quali|chi|dove|quando|perche|come)\b.{0,120}\b(file|files|attachment|allegato|allegata|documento|contenuto|content|testo|text)\b/,
];

export function getExplicitCopilotIntent(message: string): "build" | "chat" | null {
  const normalized = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const positiveBuildText = normalized.replace(
    /\b(?:non|not|never|don't|do not|without|senza)\s+(?:(?:voglio|vorrei|want to|need to|please|devi|dovresti)\s+)?(?:create|build|generate|make|develop|implement|code|write|edit|change|modify|fix|repair|refactor|redesign|update|add|remove|crea|creare|costruisci|costruire|genera|generare|realizza|realizzare|sviluppa|sviluppare|implementa|implementare|programma|programmare|scrivi|scrivere|modifica|modificare|cambia|cambiare|correggi|correggere|ripara|riparare|aggiungi|aggiungere|rimuovi|rimuovere|ridisegna|ridisegnare|aggiorna|aggiornare)\b/gi,
    " ",
  );
  if (buildPatterns.some((pattern) => pattern.test(positiveBuildText))) return "build";
  if (chatPatterns.some((pattern) => pattern.test(normalized))) return "chat";
  return null;
}
