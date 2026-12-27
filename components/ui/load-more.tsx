import { Alert } from './alert';
import { Button } from './button';

export function LoadMore({ isLeft, isBusy, hasFailed, more }: { isLeft: boolean; isBusy: boolean; hasFailed: boolean; more: () => void }) {
  if (!isLeft) return null;
  return (
    <>
      {hasFailed && <Alert tone="error">No pudimos cargar más. Intenta de nuevo.</Alert>}
      <Button variant="secondary" busy={isBusy} onClick={more}>Ver más</Button>
    </>
  );
}
