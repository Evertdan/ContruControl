import { getAuthContext } from '@/core/access/application/get-auth-context';
import { importBudget } from '@/core/projects/application/import-budget';
import { AppError } from '@/core/shared/errors';
import { authorizeProject } from '@/core/shared/permissions';
import { observed } from '@/lib/server/observed';
import { readUpload } from '@/lib/server/read-upload';
import { currentIdentity } from '@/lib/server/session';

/** The body is the file itself. */
export const POST = observed('/api/projects/[id]/budget-items/import', async (request, { params }: { params: Promise<{ id: string }> }) => {
  const person = await getAuthContext(await currentIdentity());
  const { id } = await params;
  authorizeProject(person, 'budget.update', id.toLowerCase()); // before reading megabytes
  const asked = new URL(request.url).searchParams.get('dry_run') ?? 'false';
  // Another value may come from somebody who only wanted to check.
  if (asked !== 'true' && asked !== 'false') throw new AppError('VALIDATION_FAILED', 'dry_run debe ser true o false.');
  return Response.json(await importBudget(person, id, await readUpload(request, 5, 'Elige un archivo de Excel o CSV.'), asked === 'true'), { headers: { 'cache-control': 'no-store' } });
});
