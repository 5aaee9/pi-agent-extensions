import type { ReactNode } from "react";

/** Names of the icons in this file. */
export type IconName =
  | "speed"
  | "clock"
  | "output"
  | "thinking"
  | "requests"
  | "completed"
  | "stopped"
  | "busy"
  | "burst"
  | "forward"
  | "expand";

/**
 * Artwork on a 16-unit grid. All but the last five are copied from DSH's icon set
 * (MIT, Copyright (c) 2026 DeepSeek), which plugins cannot import, so the control
 * matches the ones beside it.
 */
const ART: Readonly<Record<IconName, { readonly box?: string; readonly body: ReactNode }>> = {
  speed: {
    body: (
      <>
        <path
          vectorEffect="non-scaling-stroke"
          d="M3.4041 13.096C2.49514 12.187 1.87614 11.0288 1.62537 9.76798C1.37459 8.50716 1.50331 7.20028 1.99525 6.01261C2.48719 4.82494 3.32025 3.80981 4.3891 3.09557C5.45795 2.38134 6.71458 2.00008 8.0001 2C9.28563 2.00008 10.5423 2.38134 11.6111 3.09557C12.68 3.80981 13.513 4.82494 14.005 6.01261C14.4969 7.20028 14.6256 8.50716 14.3748 9.76798C14.1241 11.0288 13.5051 12.187 12.5961 13.096"
          stroke="currentColor"
        ></path>
        <path
          vectorEffect="non-scaling-stroke"
          d="M8 8.49994L11.6114 4.88855"
          stroke="currentColor"
        ></path>
        <path
          d="M8 9.75C8.69036 9.75 9.25 9.19036 9.25 8.5C9.25 7.80964 8.69036 7.25 8 7.25C7.30964 7.25 6.75 7.80964 6.75 8.5C6.75 9.19036 7.30964 9.75 8 9.75Z"
          fill="currentColor"
        ></path>
      </>
    ),
  },
  clock: {
    body: (
      <>
        <circle
          vectorEffect="non-scaling-stroke"
          cx="8"
          cy="8"
          r="6.5"
          stroke="currentColor"
        ></circle>
        <path vectorEffect="non-scaling-stroke" d="M8 4V8.5L11 10" stroke="currentColor"></path>
      </>
    ),
  },
  output: {
    body: (
      <>
        <path vectorEffect="non-scaling-stroke" d="M8 1.95317V10.0469" stroke="currentColor"></path>
        <path
          vectorEffect="non-scaling-stroke"
          d="M4.25 6.29688L8 10.0469L11.75 6.29688"
          stroke="currentColor"
        ></path>
        <path
          vectorEffect="non-scaling-stroke"
          d="M1.5 10.0469V13.158C1.5 13.3937 1.60536 13.6198 1.79289 13.7865C1.98043 13.9532 2.23478 14.0469 2.5 14.0469H13.5C13.7652 14.0469 14.0196 13.9532 14.2071 13.7865C14.3946 13.6198 14.5 13.3937 14.5 13.158V10.0469"
          stroke="currentColor"
        ></path>
      </>
    ),
  },
  thinking: {
    box: ".75 .75 14.5 14.5",
    body: (
      <>
        <path
          vectorEffect="non-scaling-stroke"
          d="M10.2854 5.71481C12.9673 8.39663 14.1182 11.5938 12.8562 12.8559C11.5942 14.1179 8.39706 12.9669 5.71518 10.2851C3.03333 7.60323 1.88236 4.40608 3.14441 3.14403C4.40644 1.882 7.6036 3.03297 10.2854 5.71481Z"
          stroke="currentColor"
        ></path>
        <path
          vectorEffect="non-scaling-stroke"
          d="M10.2854 10.2851C7.6036 12.9669 4.40644 14.1179 3.14441 12.8559C1.88236 11.5938 3.03333 8.39663 5.71518 5.71481C8.39706 3.03297 11.5942 1.882 12.8562 3.14403C14.1182 4.40608 12.9673 7.60323 10.2854 10.2851Z"
          stroke="currentColor"
        ></path>
        <path
          d="M8.86291 8.0002C8.86291 8.47549 8.47762 8.86087 8.00224 8.86087C7.52694 8.86087 7.1416 8.47549 7.1416 8.0002C7.1416 7.52485 7.52694 7.13953 8.00224 7.13953C8.47762 7.13953 8.86291 7.52485 8.86291 8.0002Z"
          fill="currentColor"
        ></path>
      </>
    ),
  },
  requests: {
    body: (
      <>
        <path
          vectorEffect="non-scaling-stroke"
          d="M8.481371 2.304371 a1.159971 1.159971 0 0 0-.962742 0 L2.547971 4.566371 a.580029 .580029 0 0 0 0 1.0614 l4.9764 2.267829 a1.159971 1.159971 0 0 0 .962829 0 l4.9764-2.262 a.580029 .580029 0 0 0 0-1.0614Z"
          stroke="currentColor"
        ></path>
        <path
          vectorEffect="non-scaling-stroke"
          d="M2.199971 8 a.580029 .580029 0 0 0 .336429 .527829 l4.987971 2.267742 a1.159971 1.159971 0 0 0 .957 0 l4.9764-2.262 A.580029 .580029 0 0 0 13.800029 8"
          stroke="currentColor"
        ></path>
        <path
          vectorEffect="non-scaling-stroke"
          d="M2.199971 10.899971 a.580029 .580029 0 0 0 .336429 .527829 l4.987971 2.267829 a1.159971 1.159971 0 0 0 .957 0 l4.9764-2.262 A.580029 .580029 0 0 0 13.800029 10.899971"
          stroke="currentColor"
        ></path>
      </>
    ),
  },
  completed: {
    body: (
      <>
        <circle
          vectorEffect="non-scaling-stroke"
          cx="8"
          cy="8"
          r="6.5"
          stroke="currentColor"
        ></circle>
        <path
          vectorEffect="non-scaling-stroke"
          d="M4.5 8L7 10.5L11.5 6"
          stroke="currentColor"
          strokeLinejoin="round"
        ></path>
      </>
    ),
  },
  stopped: {
    body: (
      <>
        <circle cx="8" cy="8" r="6.5" stroke="currentColor" />
        <path d="M5.75 5.75L10.25 10.25M10.25 5.75L5.75 10.25" stroke="currentColor" />
      </>
    ),
  },
  busy: {
    body: (
      <>
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.3" />
        <path d="M8 2a6 6 0 0 1 6 6" stroke="currentColor" />
      </>
    ),
  },
  burst: {
    body: (
      <path
        d="M9 1.5L3.5 9H8L7 14.5L12.5 7H8L9 1.5Z"
        stroke="currentColor"
        strokeLinejoin="round"
      />
    ),
  },
  forward: { body: <path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" /> },
  expand: { body: <path d="M3.5 6L8 10.5L12.5 6" stroke="currentColor" /> },
};

/** An icon, decorative unless it has a label of its own. */
export function Icon({
  name,
  label,
  size,
}: {
  readonly name: IconName;
  readonly label?: string;
  /** Pixels, for places this package's styles do not reach. */
  readonly size?: number;
}) {
  const { box = "0 0 16 16", body } = ART[name];
  return (
    <svg
      className="better-tps-icon"
      data-icon={name}
      viewBox={box}
      width={size}
      height={size}
      fill="none"
      role={label === undefined ? undefined : "img"}
      aria-label={label}
      aria-hidden={label === undefined}
    >
      {label !== undefined && <title>{label}</title>}
      {body}
    </svg>
  );
}
