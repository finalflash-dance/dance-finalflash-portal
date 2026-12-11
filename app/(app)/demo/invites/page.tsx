import { InvitesClient } from "../../invites/InvitesClient";

/** 新メンバーの招待のデモ (v1.67)。押しても DB には書かない */
export default function DemoInvites() {
  const created = Date.now() - 3 * 24 * 60 * 60 * 1000;
  return (
    <InvitesClient
      demo
      unavailable={false}
      initialInvite={{
        token: "Xk7f2QdemoDemoDemo0000",
        url: "https://example.com/join/Xk7f2QdemoDemoDemo0000",
        expiresAt: new Date(created + 14 * 24 * 60 * 60 * 1000).toISOString(),
        validDays: 14,
        signupCount: 12,
      }}
    />
  );
}
