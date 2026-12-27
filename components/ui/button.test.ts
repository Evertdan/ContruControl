import { expect, test, vi } from 'vitest';
import { Button } from './button';

const press = (busy: boolean) => {
  const onClick = vi.fn();
  const preventDefault = vi.fn();
  Button({ busy, onClick }).props.onClick({ preventDefault });
  return [onClick.mock.calls.length, preventDefault.mock.calls.length];
};

test('an idle button runs its action', () => expect(press(false)).toEqual([1, 0]));
test('a busy button ignores presses and does not send the form', () => expect(press(true)).toEqual([0, 1]));
