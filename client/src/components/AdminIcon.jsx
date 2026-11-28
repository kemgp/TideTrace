import React from "react";

const paths = {
  pin: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0 M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4",
  review: "M14 3H4v18h16V11 M8 8h3 M8 12h3 M8 16h8 M15 5l2 2 4-4",
  comment: "M21 3H3v14h4v4l5-4h9z",
  flag: "M4 22V3 M4 3c6-4 10 4 16 0v11c-6 4-10-4-16 0",
  dashboard: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  users:
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  shield: "M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7z",
  book: "M12 5v16 M12 5C8 2 3 3 2 3v16c4-1 7 0 10 2 3-2 6-3 10-2V3c-4-1-7 0-10 2",
  history: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2",
  chart: "M4 20V10 M10 20V4 M16 20v-8 M22 20H2",
  log: "M5 3h14v18H5z M8 7h8 M8 11h8 M8 15h5",
  tag: "M3 3h8l10 10-8 8L3 11z M7 7h.01",
  link: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1 M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
  trash: "M3 6h18 M8 6V4h8v2 M6 6l1 15h10l1-15 M10 11v6 M14 11v6",
  check: "M5 12l5 5L20 7",
  bolt: "M13 2 4 14h7l-1 8 9-12h-7z",
  key: "M14 3a7 7 0 1 1-4 13l-6 6-3-3 6-6a7 7 0 0 1 7-10 M16 7h.01",
};
export default function AdminIcon({ name, size = 18 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name] || paths.dashboard} />
    </svg>
  );
}
