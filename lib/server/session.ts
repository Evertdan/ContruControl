/** Who is asking, according to the session. Nobody until CC-101 connects it, so every private route answers 401. */
export async function currentIdentity(): Promise<{ userId: string; organizationId: string | null } | null> {
  return null;
}
