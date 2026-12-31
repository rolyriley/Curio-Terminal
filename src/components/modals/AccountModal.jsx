import React, { useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { CloudSync } from '../../services/cloudSync.js';

export function AccountModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'account');
  const configured = useStore(vaultStore, (s) => s.firebaseConfigured);
  const user = useStore(vaultStore, (s) => s.authUser);

  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  if (!open) return null;

  const close = () => { setErrMsg(''); vaultActions.setModal(null); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrMsg('');
    setBusy(true);
    try {
      if (mode === 'signin') {
        await CloudSync.signInEmail(email.trim(), password);
        vaultActions.toast(`Signed in as ${email.trim()}. Syncing Vault...`, 'success');
      } else {
        await CloudSync.signUpEmail(email.trim(), password);
        vaultActions.toast(`Account created for ${email.trim()}! Vault synced.`, 'success');
      }
      setPassword('');
    } catch (err) {
      setErrMsg(err.message || 'Authentication failed. Check your email & password.');
    } finally {
      setBusy(false);
    }
  };

  const handleGuest = async () => {
    setErrMsg('');
    try {
      await CloudSync.signInGuest();
      vaultActions.toast('Guest cloud session started.', 'info');
    } catch {
      vaultActions.toast('Could not start guest session.', 'error');
    }
  };

  const badge = !configured
    ? ['LOCAL SESSION', 'bg-amber-500/15 text-amber-300 border-amber-500/35']
    : user?.email
      ? ['SYNCED // ACCOUNT', 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35']
      : user
        ? ['SYNCED // GUEST', 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35']
        : ['SIGNED OUT', 'bg-slate-800 text-slate-300 border-slate-700'];

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={close}>
      <div className="glass-strong hud-corners rounded-lg w-full max-w-md p-5 space-y-4 animate-in" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 border-b border-slate-400/15 pb-3">
          <div>
            <span className="hud-label">Firebase Sync</span>
            <h2 className="text-base font-bold text-white">Cloud Account</h2>
          </div>
          <button type="button" onClick={close} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <div className="p-3.5 rounded-md bg-void border border-slate-400/15 space-y-1.5">
          <span className={`inline-block px-2 py-0.5 rounded-sm text-[10px] font-mono tracking-wider border ${badge[1]}`}>{badge[0]}</span>
          <p className="text-xs text-slate-300">
            {!configured
              ? 'Firebase config unavailable — running in local session.'
              : user?.email
                ? `Signed in as ${user.email}`
                : user
                  ? 'Auto-saving to cloud (Guest). Create an account below to keep your Vault across devices.'
                  : 'Sign in to load your synced Vault.'}
          </p>
          <p className="text-[10px] font-mono tabular-nums text-slate-500 break-all">UID: {user ? user.uid : '—'}</p>
        </div>

        {configured && user?.email && (
          <button type="button" onClick={() => vaultActions.signOutLocalReset()} className="btn btn-danger w-full !py-2 cursor-pointer">
            Sign Out of This Device
          </button>
        )}

        {configured && (!user || !user.email) && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-0.5 bg-void p-0.5 rounded-md border border-slate-400/15">
              <button
                type="button"
                onClick={() => { setMode('signin'); setErrMsg(''); }}
                className={`py-1.5 rounded-sm text-xs font-mono cursor-pointer ${mode === 'signin' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setMode('signup'); setErrMsg(''); }}
                className={`py-1.5 rounded-sm text-xs font-mono cursor-pointer ${mode === 'signup' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}
              >
                Create Account
              </button>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {mode === 'signin'
                ? 'Sign in with your account on any device to pull your entire Vault in real time.'
                : 'Creates an email/password login and links any Curios you forged in this guest session.'}
            </p>
            <form onSubmit={handleSubmit} className="space-y-2.5">
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" className="input-hud" />
              <input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (6+ chars)" className="input-hud" />
              {errMsg && <p className="text-xs font-mono text-rose-300 bg-rose-950/40 border border-rose-500/40 rounded-md p-2">{errMsg}</p>}
              <button type="submit" disabled={busy} className="btn btn-primary w-full !py-2 cursor-pointer">
                {busy ? 'Authenticating...' : mode === 'signin' ? 'Sign In & Sync' : 'Create Synced Account'}
              </button>
            </form>
            {!user && (
              <button type="button" onClick={handleGuest} className="btn w-full !py-2 cursor-pointer">
                Continue as Guest (Anonymous Cloud)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
