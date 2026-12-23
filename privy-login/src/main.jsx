// Dentro · Privy login bridge for the vanilla prototype.
// Builds to web/privy.js (esbuild, IIFE). Exposes window.SidesPrivy:
//   ready (Promise) · login() -> Promise<{token,user}> · logout() · getAccessToken() · state()
//   signTx(base64Tx, address, chain?) -> base64 signed tx. chain = "solana:devnet" (default: escrow payments, the server
//   built the tx and already signed it as fee payer) or "solana:mainnet" (v12 "Pay with any token": a Jupiter swap to
//   USDC built by /api/pay for the user's own wallet). Only signs; nothing is sent from the browser.
//   signMsg(text, address) -> base64 ed25519 signature. 15-dic (web al día con la app Seeker): ONLY the daily points text of
//   /api/me claim_challenge («Dentro daily points» + wallet, day, nonce, 5 min), nothing else: no transactions, no other text.
// The App ID is public; the app secret never reaches the browser.
import React, { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { PrivyProvider, usePrivy, useLogin, useLogout } from "@privy-io/react-auth";
import { toSolanaWalletConnectors, useWallets, useSignTransaction, useSignMessage, useCreateWallet } from "@privy-io/react-auth/solana";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import { assertAllowed } from "./txguard.js";
import { Buffer } from "buffer"; // 15-dic: Privy's Solana signMessage (daily points) calls Buffer at sign time; browsers have none
if (typeof globalThis.Buffer === "undefined") globalThis.Buffer = Buffer;
// v13.1: Privy needs an RPC per Solana chain to show/sign a transaction; without it the approval modal
// opens and closes ("No RPC configuration found for chain solana:mainnet").
// v15: HTTP reads go through our /api/rpc proxy (Helius, key on the server, read-only allowlist): the public
// mainnet RPC answers 403 to browsers, which left Privy's "Approve" button disabled ("error preparing your transaction").
const RPC_URL = net => new URL("/api/rpc?net=" + net, location.href).href;
const RPCS = {
  "solana:mainnet": { rpc: createSolanaRpc(RPC_URL("mainnet")), rpcSubscriptions: createSolanaRpcSubscriptions("wss://api.mainnet-beta.solana.com") },
  "solana:devnet": { rpc: createSolanaRpc(RPC_URL("devnet")), rpcSubscriptions: createSolanaRpcSubscriptions("wss://api.devnet.solana.com") },
};
// One approval at a time: a second request (e.g. escrow step while the swap is open) waits instead of replacing the modal.
let signQueue = Promise.resolve();

const APP_ID = (window.SIDES_PRIVY_APP_ID || "").trim();
let api = null, readyRes, pending = null, leaving = null;
const ready = new Promise(r => (readyRes = r));
const emit = (type, detail) => window.dispatchEvent(new CustomEvent("sides-privy", { detail: Object.assign({ type }, detail || {}) }));

function Bridge() {
  const p = usePrivy();
  const ref = useRef(p); ref.current = p;
  const { logout } = useLogout({ onSuccess: () => emit("logout") });
  const sol = useWallets(); const solRef = useRef(sol); solRef.current = sol;
  const { signTransaction } = useSignTransaction(); const signRef = useRef(signTransaction); signRef.current = signTransaction;
  const { signMessage } = useSignMessage(); const signMsgRef = useRef(signMessage); signMsgRef.current = signMessage;
  // Accounts that signed in without getting a Solana wallet (Privy's createOnLogin skipped or interrupted) would be stuck
  // with "no wallet": create the embedded wallet before handing the token to the app, which then re-reads the profile.
  const { createWallet } = useCreateWallet(); const createRef = useRef(createWallet); createRef.current = createWallet;
  const ensureWallet = async (user) => {
    const has = ((user && user.linkedAccounts) || []).some(a => a.type === "wallet" && a.chainType === "solana");
    if (has) return user;
    try { await createRef.current(); emit("wallet", {}); for (let i = 0; i < 20; i++) { const u = ref.current.user; if (((u && u.linkedAccounts) || []).some(a => a.type === "wallet" && a.chainType === "solana")) return u; await new Promise(r => setTimeout(r, 250)); } }
    catch (e) { emit("error", { error: "wallet_create: " + String(e && e.message || e) }); }
    return ref.current.user || user;
  };
  const { login } = useLogin({
    onComplete: async ({ user }) => {
      user = await ensureWallet(user);
      const token = await ref.current.getAccessToken();
      if (pending) { pending.resolve({ token, user }); pending = null; }
      emit("login", { user });
    },
    onError: (e) => { if (pending) { pending.reject(new Error(String(e || "exited"))); pending = null; } emit("error", { error: String(e) }); },
  });
  // Privy's login()/logout() close over the user of the render they came from: a login() captured while signed in
  // only warns "already logged in" after a logout, so the modal never reopens (#12). Always call the latest ones.
  const loginRef = useRef(login); loginRef.current = login;
  const logoutRef = useRef(logout); logoutRef.current = logout;
  useEffect(() => {
    api = {
      login: async () => {
        if (leaving) await leaving; // a sign-out still in flight: wait until Privy's state shows it
        return new Promise((resolve, reject) => {
          const c = ref.current;
          if (c.authenticated) return ensureWallet(c.user).then(user => c.getAccessToken().then(token => resolve({ token, user }))).catch(reject);
          if (pending) pending.reject(new Error("exited"));
          pending = { resolve, reject };
          try { loginRef.current(); } catch (e) { pending = null; reject(e); }
        });
      },
      logout: () => (leaving = leaving || Promise.resolve(logoutRef.current()).catch(() => {}).then(async () => {
        for (let i = 0; i < 20 && ref.current.authenticated; i++) await new Promise(r => setTimeout(r, 100));
        leaving = null;
      })),
      getAccessToken: () => ref.current.getAccessToken(),
      state: () => ({ ready: ref.current.ready, authenticated: ref.current.authenticated, user: ref.current.user }),
      signTx: (b64, address, chain, want) => { const run = signQueue.then(() => signOne(b64, address, chain, want)); signQueue = run.catch(() => {}); return run; },
      signMsg: (text, address) => { const run = signQueue.then(() => signMsgOne(text, address)); signQueue = run.catch(() => {}); return run; },
    };
    const signMsgOne = async (text, address) => {
        // guard: only the daily points claim text, for this wallet (see api/_walletauth.js claimChallenge)
        if (typeof text !== "string" || text.length > 600 || !text.startsWith("Dentro daily points\n") || !text.includes("\nWallet: " + address + "\n")) throw new Error("bad_message");
        let w = null;
        for (let i = 0; i < 20 && !w; i++) { w = (solRef.current.wallets || []).find(x => x.address === address) || null; if (!w) await new Promise(r => setTimeout(r, 250)); }
        if (!w) throw new Error("wallet_not_connected");
        const out = await signMsgRef.current({ message: new TextEncoder().encode(text), wallet: w, options: { uiOptions: { showWalletUIs: false } } });
        let bin = ""; out.signature.forEach(b => { bin += String.fromCharCode(b); });
        return btoa(bin);
    };
    const signOne = async (b64, address, chain, want) => {
        if (typeof b64 !== "string" || b64.length > 3000) throw new Error("bad_tx");
        // 3-dic: the network comes from /api/config (window.SIDES_NET). The main app (mainnet) never signs for devnet.
        const mainApp = !!(window.SIDES_NET && window.SIDES_NET.network === "mainnet");
        chain = chain || (mainApp ? "solana:mainnet" : "solana:devnet");
        if (chain !== "solana:devnet" && chain !== "solana:mainnet") throw new Error("bad_chain");
        if (mainApp && chain !== "solana:mainnet") throw new Error("bad_chain");
        let w = null;
        for (let i = 0; i < 20 && !w; i++) { w = (solRef.current.wallets || []).find(x => x.address === address) || null; if (!w) await new Promise(r => setTimeout(r, 250)); }
        if (!w) throw new Error("wallet_not_connected");
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        if (mainApp && !(want && want.op)) throw new Error("tx_not_allowed"); // real money: the page must say what is being approved
        assertAllowed(bytes, chain, undefined, want, address); // audit 2026-12-03: silent signing only for escrow / swap programs (src/txguard.js)
        // #34 · chain-abstracted payment: @privy-io/react-auth 3.52.0 (installed) ships `options.uiOptions.showWalletUIs`
        // on useSignTransaction (SendTransactionModalUIOptions, see dist/dts/solana.d.ts) — it skips the whole Approve /
        // "Transaction signed!" sheet for an embedded wallet when set to false, so the user never sees it. We tried the
        // app-wide `embeddedWallets: { showWalletUIs: false }` PrivyProvider setting first, but it is scoped per call here
        // instead so it only silences OUR escrow/swap signs, not e.g. a future export-wallet flow that still needs its UI.
        // Keep the #33 auto-closer as a safety net: if a future Privy version, a slow network, or an edge case still shows
        // a sheet (e.g. while the embedded wallet itself is still loading), the payment doesn't look stuck.
        let closer = null;
        const autoClose = () => {
          const btns = [...document.querySelectorAll("#privy-dialog button, [id^=privy] button")];
          const ok = /Transaction signed|Continuing in Dentro|You.re all set/i.test((document.getElementById("privy-dialog") || document.body).innerText || "");
          const b = ok && btns.find(x => /^\s*Close\s*$/i.test(x.innerText || ""));
          if (b) { clearInterval(closer); closer = null; setTimeout(() => b.click(), 700); }
        };
        closer = setInterval(autoClose, 300);
        let out;
        try { out = await signRef.current({ transaction: bytes, wallet: w, chain, options: { uiOptions: { showWalletUIs: false, successHeader: "Approved", successDescription: "Continuing in Dentro…" } } }); }
        finally { if (closer) clearInterval(closer); }
        let bin = ""; out.signedTransaction.forEach(b => { bin += String.fromCharCode(b); });
        return btoa(bin);
    };
  }, []);
  useEffect(() => { if (p.ready && api) { readyRes(api); emit("ready", { authenticated: p.authenticated }); } }, [p.ready, p.authenticated]);
  return null;
}

function mount() {
  if (!APP_ID) { emit("error", { error: "no_app_id" }); return; }
  const el = document.createElement("div"); el.id = "privyRoot"; document.body.appendChild(el);
  createRoot(el).render(
    <PrivyProvider appId={APP_ID} config={{
      loginMethods: ["email", "wallet"],
      appearance: { theme: "dark", accentColor: "#a78bfa", walletChainType: "solana-only", showWalletLoginFirst: false, landingHeader: "Sign in to Dentro" },
      embeddedWallets: { solana: { createOnLogin: "users-without-wallets" }, ethereum: { createOnLogin: "off" } },
      externalWallets: { solana: { connectors: toSolanaWalletConnectors() } },
      solana: { rpcs: RPCS },
    }}>
      <Bridge />
    </PrivyProvider>
  );
}
window.SidesPrivy = { ready, login: async () => (await ready).login(), logout: async () => (await ready).logout(), getAccessToken: async () => (await ready).getAccessToken(), state: () => (api ? api.state() : { ready: false }), signTx: async (t, a, c, w) => (await ready).signTx(t, a, c, w), signMsg: async (t, a) => (await ready).signMsg(t, a) };
mount();
