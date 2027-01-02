// For support: takes the two steps away from who lost the phone and the recovery codes, 72 hours after checking who they are.
// Run it in the folder of the app, with its variables: node scripts/two-steps.mjs request | cancel | list
// It asks for the email, or reads it from the standard input: in the arguments, the history and the list of processes would keep it.
import { createInterface } from 'node:readline/promises';
import { text } from 'node:stream/consumers';
import { cancelRemoval, listRemovals, momentOf, requestRemoval } from '../core/access/application/lost-two-steps.ts';
import { AppError } from '../core/shared/errors.ts';
import { database } from '../db/client.ts';

const [action, ...more] = process.argv.slice(2);
async function askEmail() {
  if (!process.stdin.isTTY) return (await text(process.stdin)).trim();
  const terminal = createInterface({ input: process.stdin, output: process.stderr });
  return (await terminal.question('Correo de la persona: ').finally(() => terminal.close())).trim();
}
const actions = {
  request: async () => {
    const { is_new, due_at } = await requestRemoval(email);
    return `${is_new ? 'Solicitud guardada y correo enviado' : 'Ya había una solicitud'}. Se aplica a partir del ${momentOf(due_at)}.`;
  },
  cancel: async () => (await cancelRemoval(email), 'Solicitud cancelada.'),
  list: async () => (await listRemovals()).map((one) => `${one.email} · a partir del ${momentOf(one.due_at)}`).join('\n') || 'No hay solicitudes pendientes.',
};

const isKnown = Object.hasOwn(actions, action ?? '') && more.length === 0;
const email = isKnown && action !== 'list' ? await askEmail() : undefined;
if (!isKnown || email === '') {
  console.error('Uso: node scripts/two-steps.mjs request | cancel | list. El correo se escribe cuando lo pide, no aquí.');
  process.exitCode = 1;
} else {
  try {
    console.log(await actions[action]());
  } catch (error) {
    // Any other message may name somebody.
    console.error(error instanceof AppError ? error.message : `No se pudo terminar y no se guardó nada. Revisa la base y el servidor de correo (${error?.code ?? error?.name}).`);
    process.exitCode = 1;
  }
  await database().$client.end();
}
