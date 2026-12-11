import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";

/** 既に照合済みの本人に対し、メールを送らず HTTP 応答にセッション Cookie を書く。 */
export async function issueSession(
  admin: ReturnType<typeof createAdminClient>,
  supabase: Awaited<ReturnType<typeof createClient>>,
  email: string,
  userId: string,
): Promise<boolean> {
  const generated = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (generated.error || generated.data.user.id !== userId || !generated.data.properties.hashed_token) {
    return false;
  }
  const result = await supabase.auth.verifyOtp({
    type: "magiclink",
    token_hash: generated.data.properties.hashed_token,
  });
  return !result.error && result.data.user?.id === userId && !!result.data.session;
}
