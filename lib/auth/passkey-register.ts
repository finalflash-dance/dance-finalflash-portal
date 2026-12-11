import type { createClient } from "@/lib/supabase/client";

type BrowserClient = ReturnType<typeof createClient>;

/** サーバー (Supabase) が返す、パスキーを作るときの設定 (JSON。バイト列は base64url) */
interface CreationOptionsJSON {
  challenge: string;
  user: { id: string; name: string; displayName: string };
  excludeCredentials?: { id: string; type?: string; transports?: string[] }[];
  [key: string]: unknown;
}

/**
 * パスキーを作る (SPEC.md §3.3 / v1.68)。
 *
 * `auth.registerPasskey()` と同じ手順 (設定を取る → 端末で作る → サーバーで確かめる) だが、
 * 端末に保存されるパスキーの名前をユーザーID (例: 25BREAKはる) にする。Supabase はログイン用の
 * ダミーメール (`u_…@noemail.example.com`。§3.1) を名前に入れてくるので、端末の確認や
 * パスワード管理の一覧に「u_6e8f…@noemail.example.com」と出て、誰のものか分からなかった。
 *
 * 名前 (user.name / user.displayName) は端末が覚える表示用の文字で、サーバーの確かめ
 * (challenge・origin・RP ID) には入らない。user.id は変えない (ログインで会員を見分けるのに使う)。
 * 名前を引けないときは Supabase の名前のまま作る。デモの見本の接続では今までの registerPasskey に任せる。
 */
export async function registerPasskeyWithName(client: BrowserClient, knownName?: string | null) {
  const auth = client.auth;
  // デモの見本の接続 (lib/supabase/demo-client.ts) には passkey が無い
  if (!("passkey" in auth) || !auth.passkey) return auth.registerPasskey();

  // 通信を待ったあとだと端末の確認を出さないブラウザがあるので、名前は並べて取りに行く
  // 画面が名前を知っているとき (設定・再登録リンク・招待URL) はそれを使い、引きに行かない (v1.68)
  const known = knownName?.trim() || null;
  const [started, username] = await Promise.all([
    auth.passkey.startRegistration(),
    known ? Promise.resolve(known) : ownUsername(client),
  ]);
  if (started.error || !started.data) return { data: null, error: started.error };

  const options = withUserName(started.data.options as unknown as CreationOptionsJSON, username);
  let credential: PublicKeyCredential | null;
  try {
    credential = (await navigator.credentials.create({
      publicKey: toCreationOptions(options),
    })) as PublicKeyCredential | null;
  } catch (error) {
    // NotAllowedError (取り消し) などは name を残したまま返す (passkeyError が読む)
    return { data: null, error };
  }
  if (!credential) return { data: null, error: new Error("パスキーを作れませんでした。") };
  return auth.passkey.verifyRegistration({
    challengeId: started.data.challenge_id,
    // 型は Supabase の RegistrationResponseJSON と同じ形 (registerPasskey の手作りの分と同じ)
    credential: serializeCreation(credential) as unknown as Parameters<
      typeof auth.passkey.verifyRegistration
    >[0]["credential"],
  });
}

/** 名前を引けなかったときの名前。ダミーメールよりは何のパスキーか分かる */
export const FALLBACK_PASSKEY_NAME = "Final Flash";

/** ログイン用のダミーメール (§3.1)。これが端末に出ると誰のものか分からない */
function isDummyEmail(value: string | undefined): boolean {
  return !!value && /@noemail\.example\.com$/i.test(value);
}

/**
 * 名前と表示名をユーザーIDに差し替える (user.id はそのまま)。
 * ユーザーIDを引けなかったときも、ダミーメールのままにはしない (v1.68)
 */
export function withUserName(options: CreationOptionsJSON, username: string | null): CreationOptionsJSON {
  const name =
    username ?? (isDummyEmail(options.user.name) || isDummyEmail(options.user.displayName) ? FALLBACK_PASSKEY_NAME : null);
  if (!name) return options;
  return { ...options, user: { ...options.user, name, displayName: name } };
}

async function ownUsername(client: BrowserClient): Promise<string | null> {
  try {
    const { data: sessionData } = await client.auth.getSession();
    const userId = sessionData.session?.user.id;
    if (!userId) return null;
    const { data } = await client.from("profiles").select("username").eq("user_id", userId).maybeSingle();
    const username = (data as { username?: string } | null)?.username?.trim();
    return username || null;
  } catch {
    return null;
  }
}

function toCreationOptions(options: CreationOptionsJSON): PublicKeyCredentialCreationOptions {
  const { challenge, user, excludeCredentials, ...rest } = options;
  return {
    ...(rest as unknown as Omit<PublicKeyCredentialCreationOptions, "challenge" | "user">),
    challenge: base64UrlToBytes(challenge),
    user: { ...user, id: base64UrlToBytes(user.id) },
    ...(excludeCredentials?.length
      ? {
          excludeCredentials: excludeCredentials.map((cred) => ({
            ...cred,
            id: base64UrlToBytes(cred.id),
            type: "public-key" as const,
            transports: cred.transports as AuthenticatorTransport[] | undefined,
          })),
        }
      : {}),
  };
}

function serializeCreation(credential: PublicKeyCredential) {
  const response = credential.response as AuthenticatorAttestationResponse;
  const attachment = (credential as PublicKeyCredential & { authenticatorAttachment?: string | null })
    .authenticatorAttachment;
  return {
    id: credential.id,
    rawId: credential.id,
    response: {
      attestationObject: bytesToBase64Url(new Uint8Array(response.attestationObject)),
      clientDataJSON: bytesToBase64Url(new Uint8Array(response.clientDataJSON)),
      ...(typeof response.getTransports === "function" ? { transports: response.getTransports() } : {}),
    },
    type: "public-key" as const,
    clientExtensionResults: credential.getClientExtensionResults(),
    authenticatorAttachment: attachment ?? undefined,
  };
}

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
