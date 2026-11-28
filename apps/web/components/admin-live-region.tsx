"use client";

import { useEffect, useState } from "react";

const EVENT = "admin-announce";

/** Anuncia uma mensagem na regiao viva da pagina (sobrevive a remocao da linha que a disparou). */
export function announceAdmin(message: string) {
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: message }));
}

/** Regiao aria-live fora das linhas da lista; exibe a mensagem por alguns segundos. */
export function AdminLiveRegion() {
  const [message, setMessage] = useState("");

  useEffect(() => {
    let timer: number | undefined;
    function onAnnounce(event: Event) {
      setMessage((event as CustomEvent<string>).detail);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMessage(""), 5000);
    }
    window.addEventListener(EVENT, onAnnounce);
    return () => {
      window.removeEventListener(EVENT, onAnnounce);
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <p role="status" aria-live="polite" className={message ? "surface rounded-2xl px-4 py-3 text-sm" : "sr-only"}>
      {message}
    </p>
  );
}
