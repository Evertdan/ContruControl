import { stripVTControlCharacters } from 'node:util';
import { describeError, requestContext } from './log.ts';

const NEXT = '⨯';
const withheld = (value: unknown) => `(${typeof value} withheld)`;

/** What is needed to investigate. The message, its cause and the other fields can quote what a person typed. */
function describe(error: Error): string {
  const { type, code, constraint, frames } = describeError(error);
  const title = [type, code, constraint, requestContext().request_id].filter(Boolean).join(' ');
  return [title, ...frames.map((one) => `    at ${one.function} (${one.filename}:${one.lineno}:${one.colno})`)].join('\n');
}

/**
 * Next.js prints whole errors with console.error, and in production it has no option to change it.
 * From now on they are printed without their data. Any other text stays as it was, and every call
 * still prints something. Returns how to undo it.
 */
export function hideErrorData(): () => void {
  const print = console.error;
  let thrown: unknown; // the last thing that nobody caught, which may not be an Error
  const remember = (error: unknown) => void (thrown = error);
  process.on('uncaughtExceptionMonitor', remember);
  console.error = (...args: unknown[]) => {
    const [first, ...rest] = args;
    const start = typeof first === 'string' ? stripVTControlCharacters(first) : '';
    const ofNext = start.startsWith(NEXT);
    const safe = (value: unknown) => {
      if (value instanceof Error) return describe(value);
      if (ofNext && typeof value === 'string' && /^(uncaughtException|unhandledRejection): ?$/.test(value)) return value;
      return ofNext || (value !== undefined && value === thrown) ? withheld(value) : value;
    };
    // With one text, Next.js joins it to its mark.
    print(...(ofNext ? [start === NEXT ? first : `${NEXT} ${withheld(first)}`, ...rest.map(safe)] : args.map(safe)));
  };
  return () => {
    console.error = print;
    process.off('uncaughtExceptionMonitor', remember);
  };
}
