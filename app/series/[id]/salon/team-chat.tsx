"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import type { Chat } from "@/app/api/series/[id]/messages/route";
import { sendMessage, type SendState } from "./actions";

const REFRESH_INTERVAL = 10_000;

const sentAt = new Intl.DateTimeFormat("fr", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Zurich",
});

type Problem = "no-team" | "unavailable";

/** The chat is only kept in memory, and refreshed while the page is visible. */
export function TeamChat({ seriesId }: { seriesId: string }) {
  const [chat, setChat] = useState<Chat>();
  const [problem, setProblem] = useState<Problem>();
  const lastRequest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++lastRequest.current;
    const response = await fetch(`/api/series/${encodeURIComponent(seriesId)}/messages`).catch(
      () => null,
    );
    const next: Chat | null = response?.ok ? await response.json().catch(() => null) : null;
    // A slow answer must not replace a more recent one.
    if (request !== lastRequest.current) return;

    if (next) {
      setChat(next);
      setProblem(undefined);
    } else if (response?.status === 404) {
      setChat(undefined);
      setProblem("no-team");
    } else {
      // Keeps the messages already shown.
      setProblem("unavailable");
    }
  }, [seriesId]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (!document.hidden) void refresh();
    };
    refreshIfVisible();
    const timer = setInterval(refreshIfVisible, REFRESH_INTERVAL);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [refresh]);

  return <ChatView seriesId={seriesId} chat={chat} problem={problem} onSent={refresh} />;
}

type ViewProps = {
  seriesId: string;
  chat?: Chat;
  problem?: Problem;
  onSent: () => Promise<void>;
};

export function ChatView({ seriesId, chat, problem, onSent }: ViewProps) {
  const end = useRef<HTMLDivElement>(null);
  const shown = useRef(false);
  const last = chat?.messages.at(-1);

  // Goes to the latest message on arrival and after sending one, but never moves
  // someone who is reading older messages.
  useEffect(() => {
    if (!last) return;
    if (!shown.current || last.is_mine) end.current?.scrollIntoView({ block: "end" });
    shown.current = true;
  }, [last?.id, last?.is_mine]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {chat && (
        <>
          <h2>{chat.seriesName}</h2>
          {chat.messages.length > 0 ? (
            <div className="stack" role="log" aria-label="Messages">
              {chat.messages.map(({ id, sent_at, author, is_mine, body }) => (
                <div key={id} className={is_mine ? "message message-mine" : "message"}>
                  <p className="message-header">
                    <strong>{is_mine ? "Vous" : author}</strong>{" "}
                    <time dateTime={sent_at}>{sentAt.format(new Date(sent_at))}</time>
                  </p>
                  <p className="message-body">{body}</p>
                </div>
              ))}
            </div>
          ) : (
            <p>Aucun message pour l&apos;instant.</p>
          )}
          {chat.open ? (
            <MessageForm seriesId={seriesId} onSent={onSent} />
          ) : (
            <p>La série est terminée : le salon est fermé.</p>
          )}
        </>
      )}
      {!chat && !problem && <p>Chargement…</p>}
      {problem && (
        <p className="error" role="alert">
          {problem === "no-team"
            ? "Aucun salon à afficher : vous n'avez pas d'équipe dans cette série, ou vous n'êtes plus connecté."
            : "Les messages n'ont pas pu être actualisés. Nouvel essai dans quelques secondes."}
        </p>
      )}
      <div ref={end} />
    </>
  );
}

function MessageForm({ seriesId, onSent }: Pick<ViewProps, "seriesId" | "onSent">) {
  const [state, formAction, pending] = useActionState(
    async (previous: SendState, formData: FormData): Promise<SendState> => {
      try {
        const next = await sendMessage(previous, formData);
        await onSent();
        return next;
      } catch {
        // Typically no network: the text must not be lost.
        return {
          body: String(formData.get("body") ?? ""),
          message: "Le message n'a pas pu être envoyé. Vérifiez votre connexion, puis réessayez.",
        };
      }
    },
    {},
  );

  return (
    <form action={formAction} className="card">
      <input type="hidden" name="series_id" value={seriesId} />
      <div className="field">
        <label htmlFor="message-body">Votre message</label>
        <textarea
          id="message-body"
          name="body"
          rows={3}
          required
          maxLength={2000}
          defaultValue={state.body ?? ""}
          aria-describedby={state.message ? "message-error" : undefined}
        />
      </div>
      {state.message && (
        <p id="message-error" className="error" role="alert">
          {state.message}
        </p>
      )}
      <button className="button" disabled={pending}>
        {pending ? "Envoi…" : "Envoyer"}
      </button>
    </form>
  );
}
