// Line icons of docs/maquetado/assets/icons, 24 × 24.
const paths = {
  add: 'M12 5v14M5 12h14',
  back: 'm14.5 6-6 6 6 6',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',
  box: 'm3 7 9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10M7 5l9 4',
  building: 'M3 21h18M5 21V3h10v18M15 9h4v12M8 7h1m2 0h1M8 11h1m2 0h1M8 15h1m2 0h1',
  calculator: 'M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2zM8 7h8M8 11h2m4 0h2M8 15h2m4 0h2M8 18h2m4 0h2',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM8.5 13a3.5 3.5 0 1 0 7 0 3.5 3.5 0 1 0 -7 0',
  cart: 'M3 4h2l2 13h13l2-9H6M8 20a1 1 0 1 0 2 0 1 1 0 1 0 -2 0M17 20a1 1 0 1 0 2 0 1 1 0 1 0 -2 0',
  chart: 'M5 3h10l4 4v14H5zM15 3v4h4M8 17v-3m4 3v-6m4 6v-4',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  chevron: 'm9 5 7 7-7 7',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  close: 'm6 6 12 12M18 6 6 18',
  cloud: 'M6 18a4 4 0 0 1-.3-8 6.5 6.5 0 0 1 12.7.5A3.8 3.8 0 0 1 18 18z',
  down: 'm5 9 7 7 7-7',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  file: 'M6 3h9l4 4v14H6zM15 3v5h4M9 12h6m-6 4h6',
  grid: 'M4.2 3h4.6a1.2 1.2 0 0 1 1.2 1.2v4.6a1.2 1.2 0 0 1 -1.2 1.2h-4.6a1.2 1.2 0 0 1 -1.2 -1.2v-4.6a1.2 1.2 0 0 1 1.2 -1.2zM15.2 3h4.6a1.2 1.2 0 0 1 1.2 1.2v4.6a1.2 1.2 0 0 1 -1.2 1.2h-4.6a1.2 1.2 0 0 1 -1.2 -1.2v-4.6a1.2 1.2 0 0 1 1.2 -1.2zM4.2 14h4.6a1.2 1.2 0 0 1 1.2 1.2v4.6a1.2 1.2 0 0 1 -1.2 1.2h-4.6a1.2 1.2 0 0 1 -1.2 -1.2v-4.6a1.2 1.2 0 0 1 1.2 -1.2zM15.2 14h4.6a1.2 1.2 0 0 1 1.2 1.2v4.6a1.2 1.2 0 0 1 -1.2 1.2h-4.6a1.2 1.2 0 0 1 -1.2 -1.2v-4.6a1.2 1.2 0 0 1 1.2 -1.2z',
  help: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0 -18 0M9 9a3 3 0 1 1 4 2.8c-1 .5-1 1.2-1 2.2m0 3h0',
  minus: 'M5 12h14',
  machine: 'M4 14h8V7H8v7m4-4h5l3 4v2h-8M3 16h15a3 3 0 0 1 0 6H3a3 3 0 0 1 0-6zM6 19h8M3 10V5h5',
  menu: 'M4 6h16M4 12h16M4 18h16',
  people: 'M6 7a3 3 0 1 0 6 0 3 3 0 1 0 -6 0M3 20v-3a6 6 0 0 1 12 0v3M17 4a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 4v3',
  receipt: 'M5 3h14v18l-3-2-4 2-4-2-3 2zM9 7h6M9 11h6m-6 4h4',
  search: 'M4 10.5a6.5 6.5 0 1 0 13 0 6.5 6.5 0 1 0 -13 0M16 16l4 4',
  shield: 'M12 3 4 6v6c0 4 3 7 8 9 5-2 8-5 8-9V6zM8.5 12l2.2 2.2 4.8-5',
  site: 'M3 21h18M5 21V9l7-4 7 4v12M9 21v-5h6v5M9 10v2m6-2v2M12 5V2',
  sliders: 'M4 6h3m4 0h9M4 12h9m4 0h3M4 18h5m4 0h7M7 6a2 2 0 1 0 4 0 2 2 0 1 0 -4 0M13 12a2 2 0 1 0 4 0 2 2 0 1 0 -4 0M9 18a2 2 0 1 0 4 0 2 2 0 1 0 -4 0',
  sync: 'M20 10a8 8 0 0 0-14.8-4L3 9m0-5v5h5M4 14a8 8 0 0 0 14.8 4l2.2-3m0 5v-5h-5',
  tasks: 'M7 5h10a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-12a2 2 0 0 1 2 -2zM10 3h4a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1zM8 12l1.5 1.5L12 11m2 2h2m-8 4 1.5 1.5L12 16m2 2h2',
  truck: 'M2 5h12v12H2zM14 9h4l4 4v4h-8M18 9v4h4M4 18a2 2 0 1 0 4 0 2 2 0 1 0 -4 0M16 18a2 2 0 1 0 4 0 2 2 0 1 0 -4 0',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5',
  user: 'M8 8a4 4 0 1 0 8 0 4 4 0 1 0 -8 0M4 21v-2a8 8 0 0 1 16 0v2',
  wallet: 'M4 7V5a2 2 0 0 1 2-2h12v4M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10H5a2 2 0 0 1-2-2zM15 11h6v5h-6a2.5 2.5 0 0 1 0-5zM15 13.5a0.5 0.5 0 1 0 1 0 0.5 0.5 0 1 0 -1 0',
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
