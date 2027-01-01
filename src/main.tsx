import React from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import "../docs/design/tokens.css";
import "./style.css";

type Reply = { message: string };
type Status = { kind: "idle" | "success" | "error"; message: string };

function App() {
  const [name, setName] = React.useState("Lens");
  const [status, setStatus] = React.useState<Status>({ kind: "idle", message: "" });
  const [pending, setPending] = React.useState(false);

  async function checkConnection(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    try {
      const reply = await invoke<Reply>("greet", { name });
      setStatus({ kind: "success", message: reply.message });
    } catch (error) {
      setStatus({ kind: "error", message: typeof error === "string" ? error : "The native command could not be reached." });
    } finally {
      setPending(false);
    }
  }

  return <main className="page">
    <header className="bar">Lens</header>
    <section className="content" aria-labelledby="title">
      <p className="eyebrow">DESKTOP SMOKE TEST</p>
      <h1 id="title">Welcome to Lens</h1>
      <p>This early build checks that the desktop window can communicate with Rust. Your study workspace is still in development.</p>
      <form onSubmit={checkConnection}>
        <label htmlFor="name">Name</label>
        <div className="controls">
          <input id="name" value={name} onChange={(event) => setName(event.target.value)} />
          <button type="submit" disabled={pending}>{pending ? "Checking?" : "Check connection"}</button>
        </div>
      </form>
      <p className={status.kind} role="status" aria-live="polite">{status.message}</p>
    </section>
  </main>;
}

createRoot(document.getElementById("root")!).render(<App />);
