// Line icons of docs/maquetado/assets/icons, 24 × 24.
const paths = {
  close: 'm6 6 12 12M18 6 6 18',
  sync: 'M20 10a8 8 0 0 0-14.8-4L3 9m0-5v5h5M4 14a8 8 0 0 0 14.8 4l2.2-3m0 5v-5h-5',
};
export type IconName = keyof typeof paths;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={size < 20 ? 2.2 : 1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}
