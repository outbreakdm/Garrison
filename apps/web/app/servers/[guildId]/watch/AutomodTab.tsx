import {
  AI_CATEGORIES,
  type AiCategory,
  AUTOMOD_LIMITS,
  type AutomodConfig,
  type Entitlements,
  PATTERN_LIMITS,
  WORDS_HARD_MAX,
} from "@garrison/db";
import { AutoSaveCard } from "@/components/AutoSave";
import { ProTag } from "@/components/cards/CardEditor";
import { LevelCards, Segmented } from "@/components/choices";
import { EditSheet } from "@/components/EditSheet";
import { HowItWorks } from "@/components/HowItWorks";
import { ListField } from "@/components/ListField";
import { SetupLayout } from "@/components/PageLayouts";
import { PresetFill } from "@/components/PresetFill";
import { RecValue } from "@/components/RecValue";
import { RowSwitch, SettingRow, SettingRows } from "@/components/SettingRow";
import { CheckList, HeaderSwitch } from "@/components/settings";
import { contentKey } from "@/lib/flash";
import { undoChange } from "../settings/actions";
import { saveAutomod } from "./actions";
import { PatternTester } from "./PatternTester";
import { RuleExamples } from "./RuleExamples";

const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const STRICT = { low: "Relaxed", medium: "Balanced", high: "Strict" } as const;

/**
 * Automod: each rule on a line with what it does to the message, its numbers and lists in a
 * popup beside messages it would catch. All of it is one stored row, so every save sends only
 * its own fields.
 */
export function AutomodTab({
  guildId,
  am,
  ent,
  roles,
  channels,
  patternState,
}: {
  guildId: string;
  am: AutomodConfig;
  ent: Entitlements;
  roles: { id: string; name: string; managed: boolean }[];
  channels: { id: string; name: string }[];
  /** What Discord said about the patterns. */
  patternState: { tone: string; text: string } | null;
}) {
  const saves = {
    action: saveAutomod,
    undo: undoChange,
    guildId,
    // Every panel starts over after an Undo of any of them: they share one stored row.
    stamp: contentKey(am),
  };
  // What a caught message gets, as the chip on each rule that's running.
  const then =
    am.action === "warn"
      ? "Removes, warns"
      : am.action === "timeout"
        ? `Removes, ${am.timeoutMinutes} min timeout`
        : "Removes";
  const skipped = [
    am.exemptRoleIds.length ? many(am.exemptRoleIds.length, "role") : "",
    am.exemptChannelIds.length ? many(am.exemptChannelIds.length, "channel") : "",
  ].filter(Boolean);
  const tuning = ent["automod.aiTuning"];

  return (
    <SetupLayout>
      <AutoSaveCard
        {...saves}
        id="automod"
        title="Rules"
        saveLabel="Save automod"
        fields={["enabled", "scamLinks", "invites"]}
        footer={
          <SettingRows>
            <SettingRow
              name="Spam"
              help={
                am.spamCount
                  ? `More than ${many(am.spamCount, "message")} in ${am.spamSeconds} s.`
                  : "Too many messages at once."
              }
              value={am.spamCount ? then : "Off"}
              off={!am.spamCount}
              control={
                <EditSheet
                  {...saves}
                  id="spam-edit"
                  title="Spam"
                  about="Removes messages from someone who posts too many too fast."
                  trigger="Edit"
                  triggerLabel="Edit the spam rule"
                  fields={["spamCount", "spamSeconds"]}
                  saveLabel="Save rule"
                >
                  <div className="sheet-form">
                    <PresetFill
                      name="_spam"
                      label="How strict"
                      current={{ spamCount: am.spamCount, spamSeconds: am.spamSeconds }}
                      options={[
                        {
                          value: "relaxed",
                          label: "Relaxed",
                          line: "10 messages in 10 s",
                          fills: { spamCount: 10, spamSeconds: 10 },
                        },
                        {
                          value: "balanced",
                          label: "Balanced",
                          line: "6 messages in 8 s",
                          fills: { spamCount: 6, spamSeconds: 8 },
                          recommended: true,
                        },
                        {
                          value: "strict",
                          label: "Strict",
                          line: "4 in 8 s",
                          fills: { spamCount: 4, spamSeconds: 8 },
                        },
                      ]}
                    />
                    <div className="field-row">
                      <label className="g-field" htmlFor="spamCount">
                        <span>Messages allowed</span>
                        <input
                          className="g-input"
                          id="spamCount"
                          name="spamCount"
                          type="number"
                          min={0}
                          max={AUTOMOD_LIMITS.spamCount}
                          defaultValue={am.spamCount}
                        />
                        <span className="g-help">0 turns the rule off.</span>
                      </label>
                      <label className="g-field" htmlFor="spamSeconds">
                        <span>Within seconds</span>
                        <input
                          className="g-input"
                          id="spamSeconds"
                          name="spamSeconds"
                          type="number"
                          min={2}
                          max={AUTOMOD_LIMITS.spamSeconds}
                          defaultValue={am.spamSeconds}
                        />
                      </label>
                    </div>
                    <RuleExamples kind="spam" off="The rule is off, so nothing counts as spam." />
                  </div>
                </EditSheet>
              }
            />
            <SettingRow
              name="Mass mentions"
              help={
                am.mentionLimit
                  ? `More than ${many(am.mentionLimit, "person or role", "people or roles")} in one message.`
                  : "One message that pings many people."
              }
              value={am.mentionLimit ? then : "Off"}
              off={!am.mentionLimit}
              control={
                <EditSheet
                  {...saves}
                  id="mentions-edit"
                  title="Mass mentions"
                  trigger="Edit"
                  triggerLabel="Edit the mass mentions rule"
                  fields={["mentionLimit"]}
                  saveLabel="Save rule"
                  narrow
                >
                  <div className="sheet-form">
                    <label className="g-field" htmlFor="mentionLimit">
                      <span>People and roles allowed in one message</span>
                      <input
                        className="g-input"
                        id="mentionLimit"
                        name="mentionLimit"
                        type="number"
                        min={0}
                        max={AUTOMOD_LIMITS.mentionLimit}
                        defaultValue={am.mentionLimit}
                      />
                      <RecValue field="mentionLimit" value={5} initial={am.mentionLimit} />
                      <span className="g-help">0 turns the rule off.</span>
                    </label>
                    <RuleExamples kind="mentions" off="The rule is off, so any number is fine." />
                  </div>
                </EditSheet>
              }
            />
            <SettingRow
              id="words"
              name="Blocked words"
              help={
                am.words.length
                  ? `${many(am.words.length, "word")}, whole words in any case.`
                  : "Words and phrases nobody can post."
              }
              value={am.words.length ? then : "None"}
              off={!am.words.length}
              control={
                <EditSheet
                  {...saves}
                  id="words-edit"
                  title="Blocked words"
                  about="Whole words, any case, and through look-alike letters."
                  trigger={am.words.length ? "Edit" : "Add words"}
                  triggerLabel={am.words.length ? "Edit the blocked words" : undefined}
                  fields={["words"]}
                  saveLabel="Save words"
                >
                  <div className="sheet-split">
                    <div className="sheet-fields">
                      <ListField
                        name="words"
                        noun="word"
                        defaultItems={am.words}
                        max={ent["automod.words"]}
                        maxLength={AUTOMOD_LIMITS.word}
                        placeholder="A word or phrase"
                      />
                      {ent["automod.words"] < WORDS_HARD_MAX ? (
                        <span className="g-help">Pro holds {WORDS_HARD_MAX}.</span>
                      ) : null}
                    </div>
                    <RuleExamples
                      kind="words"
                      off="Add a word to see what it catches and what it leaves."
                    />
                  </div>
                </EditSheet>
              }
            />
            <SettingRow
              id="patterns"
              name="Patterns"
              help={
                patternState?.text ??
                "Regular expressions Discord checks before anyone sees the message."
              }
              value={
                am.regexPatterns.length
                  ? `${many(am.regexPatterns.length, "pattern")}, blocked`
                  : "None"
              }
              off={!am.regexPatterns.length || !am.enabled}
              control={
                <EditSheet
                  {...saves}
                  id="patterns-edit"
                  title="Patterns"
                  about="Regular expressions Discord's own AutoMod checks: a match is blocked before anyone sees it."
                  trigger={am.regexPatterns.length ? "Edit" : "Add a pattern"}
                  triggerLabel={am.regexPatterns.length ? "Edit the patterns" : undefined}
                  fields={["regexPatterns", "regexAllow"]}
                  saveLabel="Save patterns"
                >
                  <div className="sheet-split">
                    <div className="sheet-fields">
                      <div className="mono-list">
                        <ListField
                          name="regexPatterns"
                          noun="pattern"
                          defaultItems={am.regexPatterns}
                          max={Math.min(ent["automod.patterns"], PATTERN_LIMITS.patterns)}
                          maxLength={PATTERN_LIMITS.length}
                          placeholder="fr[e3]{2}\s*n[i1]tro"
                        />
                      </div>
                      <span className="g-help">
                        Discord reads Rust's pattern syntax: no look-ahead or back-references.
                        {ent["automod.patterns"] < PATTERN_LIMITS.patterns
                          ? ` Free blocks ${ent["automod.patterns"]}; Pro up to ${PATTERN_LIMITS.patterns}.`
                          : ""}
                      </span>
                      <fieldset className="editor-group">
                        <legend className="g-label">Always allowed</legend>
                        <ListField
                          name="regexAllow"
                          noun="word"
                          defaultItems={am.regexAllow}
                          max={PATTERN_LIMITS.allow}
                          maxLength={PATTERN_LIMITS.allowLength}
                          placeholder="A word the patterns never block"
                        />
                      </fieldset>
                      <HowItWorks>
                        Garrison records a case and does what automod does after removing a message.
                        Any case matches. People with Manage Server, and the roles and channels
                        automod skips, are never checked.
                      </HowItWorks>
                    </div>
                    <PatternTester formId="patterns-edit-form" />
                  </div>
                </EditSheet>
              }
            />
            <SettingRow
              name="After removing a message"
              help="For every rule here. A warning counts toward the escalation ladder."
              value={
                am.action === "warn"
                  ? "Warn"
                  : am.action === "timeout"
                    ? `Time out ${am.timeoutMinutes} min`
                    : "Nothing more"
              }
              off={am.action === "delete"}
              control={
                <EditSheet
                  {...saves}
                  id="action-edit"
                  title="After removing a message"
                  trigger="Edit"
                  triggerLabel="Edit what happens after a message is removed"
                  fields={["action", "timeoutMinutes"]}
                  saveLabel="Save"
                  narrow
                >
                  <div className="sheet-form">
                    <Segmented
                      name="action"
                      label="The sender gets"
                      value={am.action}
                      options={[
                        { value: "delete", label: "Nothing more", recommended: true },
                        { value: "warn", label: "A warning" },
                        { value: "timeout", label: "A timeout" },
                      ]}
                    />
                    <label className="g-field when-timeout" htmlFor="timeoutMinutes">
                      <span>Time out for (minutes)</span>
                      <input
                        className="g-input"
                        id="timeoutMinutes"
                        name="timeoutMinutes"
                        type="number"
                        min={1}
                        max={AUTOMOD_LIMITS.timeoutMinutes}
                        defaultValue={am.timeoutMinutes}
                      />
                      <RecValue field="timeoutMinutes" value={10} initial={am.timeoutMinutes} />
                    </label>
                  </div>
                </EditSheet>
              }
            />
            <SettingRow
              id="exempt"
              name="Who automod skips"
              help="Staff with Manage Messages are never checked."
              value={skipped.length ? skipped.join(", ") : "Only staff"}
              off={!skipped.length}
              control={
                <EditSheet
                  {...saves}
                  id="exempt-edit"
                  title="Who automod skips"
                  trigger="Edit"
                  triggerLabel="Edit who automod skips"
                  fields={["exemptRoleIds", "exemptChannelIds"]}
                  saveLabel="Save"
                >
                  <div className="sheet-form">
                    <CheckList
                      name="exemptRoleIds"
                      label="These roles"
                      value={am.exemptRoleIds}
                      options={roles
                        .filter((r) => !r.managed)
                        .map((r) => ({ id: r.id, label: `@${r.name}` }))}
                    />
                    <CheckList
                      name="exemptChannelIds"
                      label="These channels"
                      value={am.exemptChannelIds}
                      options={channels.map((c) => ({ id: c.id, label: `#${c.name}` }))}
                    />
                  </div>
                </EditSheet>
              }
            />
          </SettingRows>
        }
      >
        <SettingRows>
          <SettingRow
            id="links"
            name="Scam and phishing links"
            help="Fake Nitro, Steam gifts and look-alike login pages. Works even with automod off."
            htmlFor="scam-links"
            value={am.scamLinks ? "Removes, 1 h timeout" : "Off"}
            off={!am.scamLinks}
            control={<RowSwitch id="scam-links" name="scamLinks" defaultChecked={am.scamLinks} />}
          />
          <SettingRow
            name="Invites to other servers"
            help="This server's own invites are fine."
            htmlFor="rule-invites"
            value={am.invites ? then : "Off"}
            off={!am.invites}
            control={<RowSwitch id="rule-invites" name="invites" defaultChecked={am.invites} />}
          />
        </SettingRows>
      </AutoSaveCard>

      <AutoSaveCard
        {...saves}
        id="ai"
        title="AI moderation"
        saveLabel="Save AI moderation"
        fields={["aiEnabled"]}
        aside={
          <HeaderSwitch
            name="aiEnabled"
            form="ai-form"
            defaultChecked={am.aiEnabled}
            label="AI moderation on"
            disabled={!ent["automod.ai"] && !am.aiEnabled}
          />
        }
        footer={
          <SettingRows>
            <SettingRow
              name={
                <>
                  Looks for <ProTag on={tuning} />
                </>
              }
              help={(tuning
                ? am.aiCategories
                : (["harassment", "hate", "sexual", "selfharm"] as AiCategory[])
              )
                .map((c) => AI_CATEGORIES[c].label.replace(/ \(.*/, ""))
                .join(", ")}
              value={tuning ? STRICT[am.aiStrictness] : "Balanced"}
              control={
                tuning ? (
                  <EditSheet
                    {...saves}
                    id="ai-edit"
                    title="What AI moderation looks for"
                    trigger="Edit"
                    triggerLabel="Edit what AI moderation looks for"
                    fields={["aiCategories", "aiStrictness"]}
                    saveLabel="Save"
                  >
                    <div className="sheet-form">
                      <fieldset className="choice">
                        <legend className="choice__legend">Look for</legend>
                        <div className="chip-row">
                          {(Object.keys(AI_CATEGORIES) as AiCategory[]).map((c) => (
                            <label className="check" key={c}>
                              <input
                                type="checkbox"
                                name="aiCategories"
                                value={c}
                                defaultChecked={am.aiCategories.includes(c)}
                              />
                              <span>{AI_CATEGORIES[c].label}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                      <LevelCards
                        name="aiStrictness"
                        label="How strict"
                        value={am.aiStrictness}
                        options={[
                          { value: "low", label: "Relaxed", line: "Only clear cases" },
                          {
                            value: "medium",
                            label: "Balanced",
                            line: "Clear and likely cases",
                            recommended: true,
                          },
                          {
                            value: "high",
                            label: "Strict",
                            line: "Catches more, more false alarms",
                          },
                        ]}
                      />
                    </div>
                  </EditSheet>
                ) : null
              }
            />
          </SettingRows>
        }
      >
        <p className="g-help">
          Reads messages for what word lists can't catch. Their text is scored by OpenAI's
          moderation model and isn't kept by Garrison.
        </p>
        <HowItWorks>
          It runs once Garrison's host has an OpenAI key. A flagged message is treated like any
          other rule's, except self-harm, which only alerts staff.
        </HowItWorks>
      </AutoSaveCard>
    </SetupLayout>
  );
}
