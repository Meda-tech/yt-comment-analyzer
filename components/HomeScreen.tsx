"use client";

import { useRouter } from "next/navigation";
import { useAnalysis } from "./AnalysisProvider";
import { InputCard } from "./InputCard";
import { ProgressStepper } from "./ProgressStepper";

/**
 * Home: heading, one-line explanation, one input. While a run is active the
 * same column shows the progress stepper instead.
 */
export function HomeScreen() {
  const router = useRouter();
  const { phase, steps, error, notice, input, start, cancel, reset } = useAnalysis();

  // Comments ready → open the report straight away; the AI analysis keeps running there.
  async function handleSubmit(value: string, options: Parameters<typeof start>[1]) {
    const ok = await start(value, options);
    if (ok) router.push("/report");
  }

  const running = phase === "running";

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center px-4 py-16 sm:px-6">
      {running ? (
        <section aria-labelledby="progress-heading">
          <h1 id="progress-heading" className="text-2xl font-semibold tracking-tight text-ink">
            Reading the comments
          </h1>
          <p className="mt-1 truncate text-muted" title={input}>
            {input}
          </p>
          <div className="mt-8 rounded-2xl border border-line bg-surface p-6 sm:p-8">
            <ProgressStepper steps={steps} onCancel={cancel} />
          </div>
        </section>
      ) : (
        <section aria-labelledby="home-heading" className="text-center">
          <h1
            id="home-heading"
            className="text-4xl leading-[1.08] font-semibold tracking-[-0.025em] text-balance text-ink sm:text-6xl"
          >
            What is your audience asking for?
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-lg text-pretty text-muted">
            Paste a YouTube video or channel. Get a report of what commenters request, ask, praise and complain about.
          </p>

          <div className="mt-10">
            <InputCard initialInput={input} onSubmit={handleSubmit} />
          </div>

          {phase === "error" && error && (
            <div
              role="alert"
              className="mt-6 rounded-xl border border-danger/25 bg-danger-soft px-4 py-3 text-left text-sm text-danger"
            >
              <p className="font-semibold">Couldn&apos;t fetch the comments</p>
              <p className="mt-0.5">{error}</p>
              <button type="button" onClick={reset} className="mt-2 font-medium underline underline-offset-4">
                Dismiss
              </button>
            </div>
          )}

          {phase === "idle" && notice && (
            <p role="status" className="mt-6 text-sm text-muted">
              {notice}
            </p>
          )}
        </section>
      )}
    </main>
  );
}
