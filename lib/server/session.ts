/** Who the identity service says is asking. Nobody until CC-101 connects it, so every private route answers 401. */
export async function currentIdentity(): Promise<{ userId: string; clerkOrganizationId: string | null } | null> {
  return null;
}
