// Supabase client, guest session and RPC calls. Only the public anon key is used here.
let config = null;
let client = null;
let accessToken = null;

export async function initSupabase() {
  if (client) return client;
  const res = await fetch('/api/config', { cache: 'no-store' });
  config = await res.json();
  if (!config.supabaseUrl || !config.supabaseAnonKey) return null;
  client = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'cineduo.auth' },
  });
  client.auth.onAuthStateChange((_event, session) => { accessToken = session?.access_token ?? null; });
  return client;
}

export const getClient = () => client;

let signingIn = null;
// Anonymous sign-in: a server-verified guest identity, without an account.
export function ensureSession() {
  signingIn ??= (async () => {
    const { data } = await client.auth.getSession();
    let session = data.session;
    if (!session) {
      const result = await client.auth.signInAnonymously();
      if (result.error) throw Object.assign(new Error(result.error.message), { code: 'AUTH' });
      session = result.data.session;
    }
    accessToken = session.access_token;
    return session;
  })().finally(() => { signingIn = null; });
  return signingIn;
}

export async function rpc(name, args) {
  const { data, error } = await client.rpc(name, args).abortSignal(AbortSignal.timeout(8000));
  if (error) {
    const code = /^[A-Z_]+$/.test(error.message) ? error.message : 'generic';
    throw Object.assign(new Error(error.message), { code });
  }
  return data;
}

// Survives page unload, unlike a normal request.
export function rpcOnExit(name, args) {
  if (!config || !accessToken) return;
  fetch(`${config.supabaseUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    keepalive: true,
    headers: { apikey: config.supabaseAnonKey, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  }).catch(() => {});
}
