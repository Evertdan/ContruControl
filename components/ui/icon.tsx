// Line icons of docs/maquetado/assets/icons, 24 × 24.
const paths = {
  add: 'M12 5v14M5 12h14',
  back: 'm14.5 6-6 6 6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  close: 'm6 6 12 12M18 6 6 18',
  cloud: 'M6 18a4 4 0 0 1-.3-8 6.5 6.5 0 0 1 12.7.5A3.8 3.8 0 0 1 18 18z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  file: 'M6 3h9l4 4v14H6zM15 3v5h4M9 12h6m-6 4h6',
  shield: 'M12 3 4 6v6c0 4 3 7 8 9 5-2 8-5 8-9V6zM8.5 12l2.2 2.2 4.8-5',
  site: 'M3 21h18M5 21V9l7-4 7 4v12M9 21v-5h6v5M9 10v2m6-2v2M12 5V2',
  sync: 'M20 10a8 8 0 0 0-14.8-4L3 9m0-5v5h5M4 14a8 8 0 0 0 14.8 4l2.2-3m0 5v-5h-5',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5',
  warning: 'M12 3 2.8 20h18.4zM12 9v5m0 3h0',
};
export type IconName = keyof typeof paths;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={size < 20 ? 2.2 : 1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
