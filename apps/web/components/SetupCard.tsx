import {
  SETUP_COPY,
  SETUP_PRESET_KEYS,
  SETUP_PRESETS,
  SETUP_STEPS,
  type SetupStatus,
  type SetupStep,
  setupCounts,
  setupFinished,
} from "@garrison/db";
import Link from "next/link";
import { runSetupStep } from "@/app/servers/[guildId]/setup-actions";

/**
 * Gaming-ready setup on a new server's Overview: protect it, welcome people, post an LFG
 * panel, schedule the first raid, then let the AI assistant build the rest. Each step ticks
 * itself off from the server's real settings; Skip puts a step aside and Undo brings it back.
 * The header always shows how many of the five are done, with a progress bar.
 */
export function SetupCard({
  guildId,
  progress,
  channels,
  raidDefaults,
}: {
  guildId: string;
  progress: Record<SetupStep, SetupStatus>;
  channels: { id: string; name: string }[];
  raidDefaults: { date: string; time: string };
}) {
  const counts = setupCounts(progress);
  const finished = setupFinished(progress);

  if (finished) {
    return (
      <section className="g-card starter starter--done" id="setup" aria-labelledby="setup-title">
        <div className="starter__done">
          <span className="starter__done-mark" aria-hidden="true">
            ✓
          </span>
          <div>
            <h2 className="starter__title" id="setup-title">
              Garrison has this server ready to play
            </h2>
            <p className="starter__sub">
              {counts.done === counts.total
                ? "Protection, welcome, groups and the first raid are in place. The squad can start."
                : counts.done
                  ? `${counts.done} of ${counts.total} steps are on. Undo a skipped step if Garrison should still do it.`
                  : "Every step is settled. Undo a skipped step if Garrison should still do it."}
            </p>
          </div>
        </div>
        <Progress counts={counts} />
        <ul className="starter__done-list">
          {SETUP_STEPS.map((step) => (
            <li key={step} data-status={progress[step]}>
              <span>{SETUP_COPY[step].name}</span>
              {progress[step] === "done" ? (
                <span>Done</span>
              ) : (
                <form action={runSetupStep}>
                  <input type="hidden" name="guildId" value={guildId} />
                  <input type="hidden" name="step" value="undo" />
                  <input type="hidden" name="which" value={step} />
                  <button type="submit" className="g-btn g-btn--ghost g-btn--sm">
                    Undo
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
        <div className="starter__done-actions">
          <Link className="g-btn g-btn--primary" href={`/servers/${guildId}/quartermaster`}>
            Open the AI assistant
          </Link>
          <Link className="g-btn g-btn--ghost" href={`/servers/${guildId}/insights`}>
            Open Insights
          </Link>
          <Link className="g-btn g-btn--ghost" href={`/servers/${guildId}/rally`}>
            Open Groups and raids
          </Link>
          <form action={runSetupStep}>
            <input type="hidden" name="guildId" value={guildId} />
            <input type="hidden" name="step" value="hide" />
            <button type="submit" className="g-btn g-btn--ghost">
              Collapse
            </button>
          </form>
        </div>
      </section>
    );
  }

  return (
    <section className="g-card starter" id="setup" aria-labelledby="setup-title">
      <div className="starter__head">
        <div>
          <h2 className="starter__title" id="setup-title">
            Get this server ready to play
          </h2>
          <p className="starter__count">
            {counts.done} of {counts.total} done
            {counts.skipped ? ` · ${counts.skipped} skipped` : ""}
          </p>
          <p className="starter__sub">
            Protect it, welcome people, post an LFG panel, then schedule the first raid.
          </p>
        </div>
        <form action={runSetupStep}>
          <input type="hidden" name="guildId" value={guildId} />
          <input type="hidden" name="step" value="hide" />
          <button type="submit" className="g-btn g-btn--ghost g-btn--sm">
            Hide
          </button>
        </form>
      </div>
      <Progress counts={counts} />
      <ol className="starter__steps">
        {SETUP_STEPS.map((step, i) => (
          <SetupRow
            key={step}
            n={i + 1}
            step={step}
            status={progress[step]}
            guildId={guildId}
            channels={channels}
            raidDefaults={raidDefaults}
          />
        ))}
      </ol>
    </section>
  );
}

function Progress({ counts }: { counts: { done: number; skipped: number; total: number } }) {
  const settled = counts.done + counts.skipped;
  return (
    <div
      className="starter__progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={counts.total}
      aria-valuenow={counts.done}
      aria-label={`${counts.done} of ${counts.total} setup steps done`}
    >
      <span className="starter__progress-bar" data-done={settled} />
    </div>
  );
}

function SetupRow({
  n,
  step,
  status,
  guildId,
  channels,
  raidDefaults,
}: {
  n: number;
  step: SetupStep;
  status: SetupStatus;
  guildId: string;
  channels: { id: string; name: string }[];
  raidDefaults: { date: string; time: string };
}) {
  const copy = SETUP_COPY[step];
  return (
    <li
      className={`starter__step${status === "done" ? " is-done" : ""}${status === "skipped" ? " is-skipped" : ""}`}
    >
      <span className="starter__n" aria-hidden="true">
        {status === "done" ? "✓" : status === "skipped" ? "–" : n}
      </span>
      <div className="starter__body">
        <h3 className="starter__name">{copy.name}</h3>
        {status === "todo" ? <p className="starter__about">{copy.about}</p> : null}
      </div>
      {status === "done" ? (
        <span className="starter__state">Done</span>
      ) : status === "skipped" ? (
        <div className="starter__actions">
          <span className="starter__state starter__state--skipped">Skipped</span>
          <form action={runSetupStep}>
            <input type="hidden" name="guildId" value={guildId} />
            <input type="hidden" name="step" value="undo" />
            <input type="hidden" name="which" value={step} />
            <button type="submit" className="g-btn g-btn--ghost g-btn--sm">
              Undo
            </button>
          </form>
        </div>
      ) : (
        <form action={runSetupStep} className="starter__skip">
          <input type="hidden" name="guildId" value={guildId} />
          <input type="hidden" name="step" value="skip" />
          <input type="hidden" name="which" value={step} />
          <button type="submit" className="g-btn g-btn--ghost g-btn--sm">
            Skip
          </button>
        </form>
      )}
      {status === "todo" ? (
        <StepForm
          step={step}
          guildId={guildId}
          channels={channels}
          raidDefaults={raidDefaults}
          actionLabel={copy.action}
        />
      ) : null}
    </li>
  );
}

function ChannelSelect({ id, channels }: { id: string; channels: { id: string; name: string }[] }) {
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        Channel
      </label>
      <select id={id} name="channelId" className="g-input starter__select" required defaultValue="">
        <option value="" disabled>
          Pick a channel
        </option>
        {channels.map((c) => (
          <option key={c.id} value={c.id}>
            #{c.name}
          </option>
        ))}
      </select>
    </>
  );
}

function StepForm({
  step,
  guildId,
  channels,
  raidDefaults,
  actionLabel,
}: {
  step: SetupStep;
  guildId: string;
  channels: { id: string; name: string }[];
  raidDefaults: { date: string; time: string };
  actionLabel: string;
}) {
  if (step === "protect")
    return (
      <form action={runSetupStep} className="starter__do" data-need="manager">
        <input type="hidden" name="guildId" value={guildId} />
        <input type="hidden" name="step" value="protect" />
        <button type="submit" className="g-btn g-btn--primary g-btn--sm">
          {actionLabel}
        </button>
      </form>
    );
  if (step === "welcome" || step === "lfg")
    return (
      <form action={runSetupStep} className="starter__do" data-need="manager">
        <input type="hidden" name="guildId" value={guildId} />
        <input type="hidden" name="step" value={step} />
        <ChannelSelect id={`setup-${step}-channel`} channels={channels} />
        <button type="submit" className="g-btn g-btn--primary g-btn--sm">
          {actionLabel}
        </button>
      </form>
    );
  if (step === "raid")
    return (
      <form action={runSetupStep} className="starter__do starter__do--raid" data-need="manager">
        <input type="hidden" name="guildId" value={guildId} />
        <input type="hidden" name="step" value="raid" />
        <label className="sr-only" htmlFor="setup-raid-title">
          Raid title
        </label>
        <input
          id="setup-raid-title"
          name="title"
          className="g-input starter__raid-title"
          defaultValue="Raid night"
          maxLength={80}
          required
        />
        <ChannelSelect id="setup-raid-channel" channels={channels} />
        <label className="sr-only" htmlFor="setup-raid-date">
          Date
        </label>
        <input
          id="setup-raid-date"
          name="date"
          type="date"
          className="g-input"
          defaultValue={raidDefaults.date}
          required
        />
        <label className="sr-only" htmlFor="setup-raid-time">
          Time
        </label>
        <input
          id="setup-raid-time"
          name="time"
          type="time"
          className="g-input"
          defaultValue={raidDefaults.time}
          required
        />
        <input type="hidden" name="roles" value="Player 5" />
        <button type="submit" className="g-btn g-btn--primary g-btn--sm">
          {actionLabel}
        </button>
      </form>
    );
  return (
    <form action={runSetupStep} className="starter__do starter__do--presets">
      <input type="hidden" name="guildId" value={guildId} />
      <input type="hidden" name="step" value="build" />
      <fieldset className="starter__presets">
        <legend className="sr-only">Kind of server</legend>
        {SETUP_PRESET_KEYS.map((k, i) => (
          <label key={k} className="starter__preset">
            <input type="radio" name="preset" value={k} defaultChecked={i === 0} />
            <span className="starter__preset-name">{SETUP_PRESETS[k].label}</span>
            <span className="starter__preset-about">{SETUP_PRESETS[k].about}</span>
          </label>
        ))}
      </fieldset>
      <button type="submit" className="g-btn g-btn--primary g-btn--sm">
        {actionLabel}
      </button>
    </form>
  );
}
