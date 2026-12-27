"use client";

import { blankCard, type CustomCard } from "@garrison/db/cards";
import { WelcomePreview } from "@/app/servers/[guildId]/herald/WelcomePreview";
import type { FlowIconName } from "@/app/servers/[guildId]/workflows/FlowIcon";
import { Card, Line } from "@/app/servers/[guildId]/workflows/FlowMap";
import { NavIcon, type NavIconName } from "@/components/NavIcon";

const MENU: { name: string; id: string; items: [NavIconName, string, ("on" | "off")?][] }[] = [
  {
    name: "",
    id: "steel",
    items: [
      ["overview", "Overview"],
      ["ai", "AI assistant"],
      ["workflows", "Workflows", "on"],
      ["insights", "Insights"],
    ],
  },
  {
    name: "Safety",
    id: "cobalt",
    items: [
      ["moderation", "Moderation", "on"],
      ["security", "Security", "on"],
      ["logs", "Logs", "on"],
    ],
  },
  {
    name: "Members",
    id: "orchid",
    items: [
      ["welcome", "Welcome", "on"],
      ["roles", "Role menus", "on"],
      ["invites", "Invites"],
      ["accounts", "Game accounts", "off"],
    ],
  },
];
const STEPS: [FlowIconName, string, string | undefined, string][] = [
  ["give", "Give a role", "@Recruit", "First, before any message"],
  ["hash", "Welcome card", "#welcome", "Welcome to {server}"],
  ["image", "Welcome image", "Frost", "Drawn in the welcome card"],
  ["mail", "Welcome DM", undefined, "Read this first"],
];
const CARD: CustomCard = {
  ...blankCard("Welcome to {server}"),
  blocks: [{ kind: "text", text: "Everyone say hi to {user}, member {count}." }],
};

/**
 * The landing page's product shot: the dashboard on its Welcome page, drawn with the same canvas
 * cards and Discord preview the page itself uses. A picture: nothing in it can be pressed.
 */
export function HeroApp() {
  return (
    <figure
      className="lp-app"
      data-tint="orchid"
      aria-label="Example: the dashboard's Welcome page. Someone joins, then Garrison gives a role, posts a welcome card with their picture and sends a DM. The Discord message shows beside it."
    >
      <div className="lp-app__in" aria-hidden="true" inert>
        <div className="lp-app__rail">
          <div className="lp-app__server">
            <span className="lp-app__tile">I</span>
            <span>
              <strong>Iron Vanguard</strong>
              <small>Example server</small>
            </span>
          </div>
          {MENU.map((g) => (
            <div className="lp-app__group" key={g.id} data-id={g.id}>
              {g.name ? <span className="lp-app__name">{g.name}</span> : null}
              {g.items.map(([icon, name, light]) => (
                <span
                  className="lp-app__item"
                  key={name}
                  data-here={name === "Welcome" ? "" : undefined}
                >
                  <NavIcon name={icon} />
                  {name}
                  {light ? <i className={`lp-app__light lp-app__light--${light}`} /> : null}
                </span>
              ))}
            </div>
          ))}
        </div>
        <div className="lp-app__sheet">
          <div className="lp-app__bar">
            <span className="lp-app__mark">
              <NavIcon name="welcome" />
            </span>
            <span className="lp-app__title">
              <strong>Welcome</strong>
              <small>Greet people, see them off, give first roles</small>
            </span>
            <span className="lp-app__seg">
              <span data-on="">Someone joins</span>
              <span>Someone leaves</span>
            </span>
          </div>
          <div className="lp-app__stage">
            <div className="lp-app__map flow-map">
              <Card
                kind="start"
                icon="join"
                words={{ title: "Someone joins", line: "Not bots, and not during a raid" }}
              />
              {STEPS.map(([icon, title, chip, line]) => (
                <div className="flow-step" key={title}>
                  <Line />
                  <Card
                    kind="step"
                    icon={icon}
                    words={{ title, chip, line }}
                    tools={
                      title === "Welcome card" ? { open: true, onOpen: () => undefined } : undefined
                    }
                  />
                </div>
              ))}
            </div>
            <div className="lp-app__panel">
              <strong className="lp-app__panel-title">Welcome card</strong>
              <span className="lp-app__field">
                <span>Channel</span>
                <span className="g-input">#welcome</span>
              </span>
              <span className="lp-app__field">
                <span>Preview</span>
                <WelcomePreview
                  part="join"
                  card={CARD}
                  channelId="1"
                  image={{ image: "frost", alone: false, ping: true, top: "", bottom: "" }}
                  channels={[{ id: "1", name: "welcome" }]}
                  roleNames={[]}
                  sample={{ name: "kestrel", server: "Iron Vanguard", avatar: null }}
                />
              </span>
              <span className="lp-app__foot">
                <span className="g-btn g-btn--secondary">Turn off</span>
                <span className="g-btn g-btn--primary">Done</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </figure>
  );
}
