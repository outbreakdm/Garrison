import type { WorkflowConditionKind, WorkflowEvent } from "@garrison/db/cards";
import type { StepKind } from "./draft";

/** The canvas's drawings, on the menu icons' 20-point grid and line weight (NavIcon). */
const PATHS = {
  join: "M11 3h5.5v14H11M3 10h9.5M9 6.5l3.5 3.5L9 13.5",
  leave: "M9 3H3.5v14H9M8 10h9M13.5 6.5L17 10l-3.5 3.5",
  image: "M3 4h14v12H3zM3.5 14l4-4 3 3 2.5-2.5 3.5 3.5M13 7.5h.01",
  shield: "M10 2.5l6 2.3v4.7c0 4-2.6 6.6-6 8-3.4-1.4-6-4-6-8V4.8zM7.5 10l1.8 1.8 3.2-3.6",
  give: "M3 3h6l7 7-3 3M6.2 6.2h.01M9.5 15.5L3 9V3M14 13v5M11.5 15.5h5",
  take: "M3 3h6l7 7-3 3M6.2 6.2h.01M9.5 15.5L3 9V3M11.5 15.5h5",
  boost: "M10 2.5l5 5v5l-5 5-5-5v-5zM10 6.5l2 2v3l-2 2-2-2v-3z",
  level: "M5 8l5-4 5 4M5 12l5-4 5 4M5 16l5-4 5 4",
  link: "M8.5 11.5l3-3M7 9l-2 2a2.8 2.8 0 0 0 4 4l2-2M13 11l2-2a2.8 2.8 0 0 0-4-4L9 7",
  raid: "M3.5 4.5h13v12h-13zM3.5 8h13M7 2.8v3M13 2.8v3M8 10.5l4 4M12 10.5l-4 4",
  flag: "M5 17.5v-15M5 3.5h10l-2.2 3.75L15 11H5",
  ticket: "M3 5h14v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM11.5 7v6",
  form: "M7.5 3h5v2.5h-5zM5.5 4.25H4v13.25h12V4.25h-1.5M7 9.5h6M7 12.5h6",
  approved: "M7.5 3h5v2.5h-5zM5.5 4.25H4v13.25h12V4.25h-1.5M7 11.5l2.2 2.2 3.8-4.2",
  role: "M3 3h6.5l7.5 7.5-6.5 6.5L3 9.5zM6.5 6.5h.01",
  clock: "M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM10 5.8V10l2.8 1.8",
  hash: "M8 3L6.5 17M13.5 3L12 17M3.5 7.5h13.5M3 12.5h13.5",
  mail: "M3 4.5h14v11H3zM3.5 5l6.5 5.5L16.5 5",
  plus: "M10 4.5v11M4.5 10h11",
  minus: "M4.5 10h11",
  more: "M5 10h.01M10 10h.01M15 10h.01",
  fit: "M3.5 7.5v-4h4M16.5 7.5v-4h-4M3.5 12.5v4h4M16.5 12.5v4h-4",
  grid: "M3.5 3.5h5v5h-5zM11.5 3.5h5v5h-5zM3.5 11.5h5v5h-5zM11.5 11.5h5v5h-5z",
  compact: "M4 5h12M4 10h12M4 15h12",
  runs: "M3.5 10a6.5 6.5 0 1 0 2-4.7L3.5 7M3.5 3.5V7H7M10 6.5V10l2.5 1.5",
  trash: "M4 5.5h12M8 5.5v-2h4v2M5.5 5.5l.8 11.5h7.4l.8-11.5",
  stop: "M10 17.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM6.5 10h7",
} as const;
export type FlowIconName = keyof typeof PATHS;

export const EVENT_ICONS: Record<WorkflowEvent, FlowIconName> = {
  member_joins: "join",
  member_verified: "shield",
  role_given: "give",
  role_taken: "take",
  boosts: "boost",
  level_reached: "level",
  account_linked: "link",
  raid_missed: "raid",
  case_made: "flag",
  ticket_opened: "ticket",
  application_sent: "form",
  application_accepted: "approved",
};
export const CONDITION_ICONS: Record<WorkflowConditionKind, FlowIconName> = {
  has_role: "role",
  lacks_role: "stop",
  account_younger: "clock",
  account_older: "clock",
  level_at_least: "level",
  raids_missed: "raid",
};
export const STEP_ICONS: Record<StepKind, FlowIconName> = {
  give_role: "give",
  take_role: "take",
  post: "hash",
  dm: "mail",
  wait: "clock",
};

export function FlowIcon({ name }: { name: FlowIconName }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 2.4 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
