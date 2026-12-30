import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { useDialogFocus } from './ui';

function isEmail(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim()); }

const GOOGLE_ACCOUNTS_KEY = 'cloudnotes_google_accounts';
const googleClientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
let googleScriptPromise = null;

function loadSavedGoogleAccounts() {
  try {
    const parsed = JSON.parse(localStorage.getItem(GOOGLE_ACCOUNTS_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    const unique = [...new Set(parsed.map((value) => String(value || '').trim().toLowerCase()).filter((value) => isEmail(value)))];
    return unique.slice(0, 6);
  } catch {
    return [];
  }
}

function persistSavedGoogleAccounts(accounts) {
  try { localStorage.setItem(GOOGLE_ACCOUNTS_KEY, JSON.stringify(accounts)); } catch { /* ignore */ }
}

function accountLabel(email) {
  const local = String(email || '').split('@')[0] || 'Google account';
  const label = local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
  return label || 'Google account';
}

function loadGoogleIdentityScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Google sign-in is not available here.'));
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (googleScriptPromise) return googleScriptPromise;
  googleScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-google-identity]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => {
        existing.remove();
        googleScriptPromise = null;
        reject(new Error('Could not load Google sign-in.'));
      }, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.googleIdentity = 'true';
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      googleScriptPromise = null;
      reject(new Error('Could not load Google sign-in. Check your connection and try again.'));
    };
    document.head.appendChild(script);
  });
  return googleScriptPromise;
}

function Icon({ children, className = 'h-5 w-5' }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
}

function Field({ id, label, type = 'text', value, onChange, placeholder, autoComplete, icon, rightSlot, error, hint, required = false }) {
  const errorId = `${id}-error`;
  return (
    <label className="block" htmlFor={id}>
      <span className="mb-1.5 block text-sm font-medium text-slate-700">{label}</span>
      <div className="relative">
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">{icon}</span>
        <input
          id={id}
          name={id}
          type={type}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoComplete={autoComplete}
          required={required}
          aria-required={required || undefined}
          aria-invalid={!!error}
          aria-describedby={error ? errorId : undefined}
          aria-errormessage={error ? errorId : undefined}
          className={`w-full rounded-xl border bg-white py-2.5 pl-11 pr-12 text-[15px] text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition placeholder:text-slate-400 ${error ? 'border-red-300 focus:border-red-400 focus:ring-4 focus:ring-red-100' : 'border-[#CBD5E1] hover:border-slate-400 focus:border-[#2563EB] focus:ring-4 focus:ring-blue-100'}`}
        />
        {rightSlot ? <div className="absolute right-3 top-1/2 -translate-y-1/2">{rightSlot}</div> : null}
      </div>
      {error ? <p id={errorId} className="mt-1.5 text-xs font-medium text-red-600">{error}</p> : hint ? <p className="mt-1.5 text-xs text-slate-500">{hint}</p> : null}
    </label>
  );
}

export function AuthPage({ onLogin, onSignup, onGoogle }) {
  const [mode, setMode] = useState('signin');
  const [panel, setPanel] = useState('main');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleOpen, setGoogleOpen] = useState(false);
  const [googleAccounts, setGoogleAccounts] = useState(() => loadSavedGoogleAccounts());
  const [googleEmail, setGoogleEmail] = useState('');
  const [googleAdding, setGoogleAdding] = useState(false);
  const [googleError, setGoogleError] = useState('');
  const [banner, setBanner] = useState(null);
  const [attempted, setAttempted] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '', resetToken: '', newPassword: '', confirmNew: '', remember: false, agree: true });
  const googleDialogRef = useRef(null);
  useDialogFocus({ open: googleOpen, onClose: closeGooglePicker, containerRef: googleDialogRef });

  const set = (k) => (e) => { const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value; setForm((p) => ({ ...p, [k]: v })); if (banner) setBanner(null); };

  const fieldErrors = useMemo(() => {
    const errs = {};
    const email = form.email.trim();
    if ((panel === 'main' || panel === 'forgot') && attempted && !email) errs.email = 'Email address is required.';
    else if ((panel === 'main' || panel === 'forgot') && email && !isEmail(email)) errs.email = 'Enter a valid email address.';
    if (panel === 'main' && mode === 'signup') {
      if (attempted && !form.name.trim()) errs.name = 'Full name is required.';
      else if (form.name.trim() && form.name.trim().length < 2) errs.name = 'Name is too short.';
      if (attempted && !form.password) errs.password = 'Password is required.';
      else if (form.password && form.password.length < 8) errs.password = 'Password must be at least 8 characters.';
      if (attempted && !form.confirm) errs.confirm = 'Please confirm your password.';
      else if (form.confirm && form.password !== form.confirm) errs.confirm = 'Passwords do not match.';
    }
    if (panel === 'main' && mode === 'signin' && attempted && !form.password) errs.password = 'Password is required.';
    if (panel === 'reset') {
      if (attempted && !form.resetToken.trim()) errs.resetToken = 'Reset token is required.';
      if (attempted && !form.newPassword) errs.newPassword = 'New password is required.';
      else if (form.newPassword && form.newPassword.length < 8) errs.newPassword = 'Password must be at least 8 characters.';
      if (attempted && !form.confirmNew) errs.confirmNew = 'Please confirm your new password.';
      else if (form.confirmNew && form.newPassword !== form.confirmNew) errs.confirmNew = 'Passwords do not match.';
    }
    return errs;
  }, [form, mode, panel, attempted]);

  function switchMode(next) { setMode(next); setPanel('main'); setBanner(null); setAttempted(false); setShowPassword(false); setShowConfirm(false); }
  function showError(err, fallback) {
    const message = err?.message || fallback;
    setBanner({ type: 'error', text: message });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setBanner(null);
    setAttempted(true);
    const email = form.email.trim().toLowerCase();
    const name = form.name.trim();

    if (panel === 'forgot') {
      if (!email) return setBanner({ type: 'error', text: 'Email address is required.' });
      if (!isEmail(email)) return setBanner({ type: 'error', text: 'Enter a valid email address.' });
      setBusy(true);
      try {
        const data = await api.forgotPassword({ email });
        setBanner({ type: 'success', text: data.message || 'If an account exists, a reset link has been sent.' });
        if (data.resetToken) setForm((p) => ({ ...p, resetToken: data.resetToken }));
        setAttempted(false);
        setPanel('reset');
      } catch (err) { showError(err, 'Could not send a reset link. Please try again.'); }
      finally { setBusy(false); }
      return;
    }

    if (panel === 'reset') {
      if (!form.resetToken.trim()) return setBanner({ type: 'error', text: 'Reset token is required.' });
      if (!form.newPassword) return setBanner({ type: 'error', text: 'New password is required.' });
      if (form.newPassword.length < 8) return setBanner({ type: 'error', text: 'Password must be at least 8 characters.' });
      if (form.newPassword !== form.confirmNew) return setBanner({ type: 'error', text: 'Passwords do not match.' });
      setBusy(true);
      try {
        const data = await api.resetPassword({ resetToken: form.resetToken.trim(), newPassword: form.newPassword });
        setBanner({ type: 'success', text: data.message || 'Password updated. You can sign in now.' });
        setForm((p) => ({ ...p, password: '', newPassword: '', confirmNew: '', resetToken: '' }));
        setAttempted(false);
        setPanel('main');
        setMode('signin');
      } catch (err) { showError(err, 'Could not reset the password. Please try again.'); }
      finally { setBusy(false); }
      return;
    }

    if (mode === 'signup') {
      if (!name) return setBanner({ type: 'error', text: 'Full name is required.' });
      if (name.length < 2) return setBanner({ type: 'error', text: 'Please enter your full name.' });
      if (!email) return setBanner({ type: 'error', text: 'Email address is required.' });
      if (!isEmail(email)) return setBanner({ type: 'error', text: 'Enter a valid email address.' });
      if (!form.password) return setBanner({ type: 'error', text: 'Password is required.' });
      if (form.password.length < 8) return setBanner({ type: 'error', text: 'Password must be at least 8 characters.' });
      if (form.password !== form.confirm) return setBanner({ type: 'error', text: 'Passwords do not match.' });
      if (!form.agree) return setBanner({ type: 'error', text: 'Please agree to the Terms and Privacy Policy to continue.' });
      setBusy(true);
      try {
        const data = typeof onSignup === 'function' ? await onSignup(name, email, form.password) : null;
        if (!data?.token && !data?.user) await onLogin(email, form.password);
      } catch (err) {
        showError(err, 'Could not create your account. Please check your details and try again.');
      } finally { setBusy(false); }
      return;
    }

    if (!email) return setBanner({ type: 'error', text: 'Email address is required.' });
    if (!isEmail(email)) return setBanner({ type: 'error', text: 'Enter a valid email address.' });
    if (!form.password) return setBanner({ type: 'error', text: 'Password is required.' });
    setBusy(true);
    try { await onLogin(email, form.password); }
    catch (err) { showError(err, 'Could not sign in. Please try again.'); }
    finally { setBusy(false); }
  }

  function rememberGoogleAccount(email) {
    const normalized = String(email || '').trim().toLowerCase();
    if (!isEmail(normalized)) return;
    const next = [normalized, ...loadSavedGoogleAccounts().filter((item) => item !== normalized)].slice(0, 6);
    persistSavedGoogleAccounts(next);
    setGoogleAccounts(next);
  }

  function removeGoogleAccount(email) {
    const next = loadSavedGoogleAccounts().filter((item) => item !== email);
    persistSavedGoogleAccounts(next);
    setGoogleAccounts(next);
    if (googleEmail.trim().toLowerCase() === email) setGoogleEmail('');
  }

  function openGooglePicker() {
    setBanner(null);
    setGoogleError('');
    const saved = loadSavedGoogleAccounts();
    const prefill = isEmail(form.email) ? form.email.trim().toLowerCase() : '';
    setGoogleAccounts(saved);
    setGoogleEmail(prefill && !saved.includes(prefill) ? prefill : '');
    setGoogleAdding(saved.length === 0 || (!!prefill && !saved.includes(prefill)));
    setGoogleOpen(true);
  }

  function closeGooglePicker() {
    if (googleBusy) return;
    setGoogleOpen(false);
    setGoogleError('');
  }

  async function signInWithGoogleEmail(email) {
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized) { setGoogleError('Enter the Google account email you want to sign in with.'); setGoogleAdding(true); return; }
    if (!isEmail(normalized)) { setGoogleError('Enter a valid Google account email.'); setGoogleAdding(true); return; }
    setGoogleError(''); setGoogleBusy(true);
    try {
      await onGoogle({ email: normalized });
      rememberGoogleAccount(normalized);
      setGoogleOpen(false);
    } catch (err) {
      setGoogleError(err?.message || 'Google sign-in is not available right now. Please use email sign-in.');
    } finally { setGoogleBusy(false); }
  }

  function handleGoogleAddSubmit(e) {
    e.preventDefault();
    signInWithGoogleEmail(googleEmail);
  }

  async function handleRealGoogle() {
    if (!googleClientId) return;
    setGoogleError(''); setGoogleBusy(true);
    try {
      await loadGoogleIdentityScript();
      const tokenResponse = await new Promise((resolve, reject) => {
        const client = window.google.accounts.oauth2.initTokenClient({
          client_id: googleClientId,
          scope: 'openid email profile',
          prompt: 'select_account',
          callback: (response) => {
            if (response?.error) reject(new Error(response.error === 'popup_closed' ? 'Google sign-in was cancelled.' : 'Google sign-in could not be completed.'));
            else resolve(response);
          },
          error_callback: () => reject(new Error('Google sign-in was cancelled.')),
        });
        client.requestAccessToken({ prompt: 'select_account' });
      });
      if (!tokenResponse?.access_token) throw new Error('Google did not return an access token.');
      const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenResponse.access_token}` },
      });
      if (!profileRes.ok) throw new Error('Could not load your Google profile.');
      const profile = await profileRes.json();
      if (!profile?.email) throw new Error('The selected Google account did not include an email address.');
      await onGoogle({ email: profile.email, name: profile.name, verified: profile.email_verified !== false });
      rememberGoogleAccount(profile.email);
      setGoogleOpen(false);
    } catch (err) {
      setGoogleError(err?.message || 'Google sign-in could not be completed.');
    } finally { setGoogleBusy(false); }
  }

  useEffect(() => {
    if (googleOpen && googleClientId) loadGoogleIdentityScript().catch(() => {});
  }, [googleOpen]);

  const heading = panel === 'forgot' ? 'Reset your password' : panel === 'reset' ? 'Create a new password' : mode === 'signup' ? 'Create your workspace' : 'Welcome back';
  const sub = panel === 'forgot' ? 'Enter your email and we’ll generate a secure reset token.' : panel === 'reset' ? 'Use your reset token and choose a strong new password.' : mode === 'signup' ? 'Start capturing ideas with a secure, beautiful notes workspace.' : 'Sign in to access your notes, folders, and synced workspace.';
  const primary = panel === 'forgot' ? 'Send reset link' : panel === 'reset' ? 'Update password' : mode === 'signup' ? 'Create account' : 'Sign in';

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[linear-gradient(135deg,#E2E8F0_0%,#D7E0EA_45%,#CBD5E1_100%)] px-4 py-5 sm:px-6 sm:py-6">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-20 top-[-8%] h-72 w-72 rounded-full bg-[#4338CA]/[0.12] blur-3xl" />
        <div className="absolute right-[-6%] top-[10%] h-80 w-80 rounded-full bg-[#0284C7]/[0.10] blur-3xl" />
        <div className="absolute bottom-[-10%] left-[35%] h-72 w-72 rounded-full bg-indigo-300/20 blur-3xl" />
        <div className="absolute inset-0 opacity-[0.45]" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(71,85,105,0.16) 1px, transparent 0)', backgroundSize: '28px 28px' }} />
      </div>

      <div className="relative mx-auto flex min-h-[calc(100vh-2.5rem)] w-full max-w-[1040px] items-center justify-center sm:min-h-[calc(100vh-3rem)]">
        <div className="grid w-full overflow-hidden rounded-[28px] border border-white/80 bg-white/70 shadow-[0_24px_80px_rgba(15,23,42,0.18),0_2px_8px_rgba(15,23,42,0.06)] backdrop-blur-xl lg:grid-cols-[40%_60%]">
          <div className="relative overflow-hidden bg-[linear-gradient(165deg,#0F172A_0%,#172554_35%,#1E3A8A_68%,#2563EB_100%)] px-8 py-9 text-white sm:px-10 lg:px-12 lg:py-9">
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute -right-16 top-16 h-56 w-56 rounded-full border border-white/10" />
              <div className="absolute -right-6 top-28 h-40 w-40 rounded-full border border-white/10" />
              <div className="absolute left-[-10%] top-[42%] h-48 w-48 rounded-full bg-sky-400/10 blur-3xl" />
              <svg className="absolute inset-y-0 right-[-1px] h-full w-28 text-white/10" viewBox="0 0 120 800" preserveAspectRatio="none" aria-hidden="true">
                <path d="M120 0C84 70 98 130 72 190C42 258 96 320 72 390C48 462 94 520 70 592C46 664 90 720 74 770L120 800V0Z" fill="currentColor" />
              </svg>
              <svg className="absolute bottom-0 left-0 w-full text-white/[0.06]" viewBox="0 0 600 220" preserveAspectRatio="none" aria-hidden="true">
                <path d="M0 140C70 110 120 170 190 145C260 120 310 70 390 95C470 120 520 160 600 130V220H0Z" fill="currentColor" />
              </svg>
            </div>

            <div className="relative z-10 flex h-full flex-col">
              <div className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.22em] text-blue-100/90 backdrop-blur">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Secure workspace
              </div>
              <div className="mt-8 flex h-[84px] w-[84px] items-center justify-center rounded-[24px] border border-white/20 bg-white/12 shadow-[0_10px_30px_rgba(0,0,0,0.18)] backdrop-blur-md">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-[#1D4ED8] shadow-sm">
                  <Icon className="h-7 w-7"><path d="M8 3.5h7.5A2.5 2.5 0 0 1 18 6v13l-2.2-1.3L13.5 19l-2.25-1.3L9 19l-2.25-1.3L4.5 19V6A2.5 2.5 0 0 1 7 3.5h1Z"/><path d="M8 3.5V17"/><path d="m13.2 7.2 1.9 1.9-4.6 4.6-2.5.6.6-2.5 4.6-4.6Z"/></Icon>
                </div>
              </div>
              <p className="mt-6 text-sm font-medium uppercase tracking-[0.2em] text-blue-100/75">Welcome to</p>
              <h1 className="mt-2 text-4xl font-bold tracking-tight text-white sm:text-5xl">CloudNotes</h1>
              <p className="mt-4 max-w-sm text-base leading-7 text-blue-50/82">Your ideas deserve a calm, secure home. Capture thoughts, organize work, and pick up right where you left off.</p>

              <div className="mt-8 space-y-3.5">
                {['Rich notes with color and formatting', 'Fast search across your workspace', 'Private by default, built for focus'].map((item) => (
                  <div key={item} className="flex items-center gap-3 text-sm text-blue-50/90">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/12 text-emerald-300 ring-1 ring-white/10"><Icon className="h-3.5 w-3.5"><path d="m5 12 4 4 10-10"/></Icon></span>
                    <span>{item}</span>
                  </div>
                ))}
              </div>

              <div className="mt-auto pt-8">
                <div className="inline-flex items-center gap-3 rounded-2xl border border-white/12 bg-white/8 px-4 py-3 text-xs text-blue-50/85 backdrop-blur">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-400/15 text-emerald-300"><Icon className="h-4 w-4"><path d="M12 2 4 5v6c0 5.5 3.4 8.4 8 11 4.6-2.6 8-5.5 8-11V5l-8-3Z"/><path d="m9 12 2 2 4-5"/></Icon></span>
                  <span className="font-medium tracking-wide">256-bit Encrypted <span className="mx-1.5 text-white/35">•</span> Instant Cloud Sync</span>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-[#F8FAFC]/95 px-6 py-7 sm:px-9 sm:py-8 lg:px-12 lg:py-8">
            <div className="mx-auto max-w-[480px]">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.24em] text-[#2563EB]">CloudNotes</p>
                  <h2 className="mt-2 text-[28px] font-semibold leading-tight tracking-tight text-slate-900">{heading}</h2>
                  <p className="mt-1.5 text-[15px] leading-6 text-slate-600">{sub}</p>
                </div>
              </div>

              {panel === 'main' && (
                <div className="mt-5 inline-flex rounded-2xl border border-slate-200 bg-slate-100/80 p-1 shadow-inner">
                  {['signin', 'signup'].map((tab) => (
                    <button key={tab} type="button" onClick={() => switchMode(tab)} className={`rounded-xl px-5 py-2 text-sm font-semibold transition ${mode === tab ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-800'}`}>
                      {tab === 'signin' ? 'Sign In' : 'Sign Up'}
                    </button>
                  ))}
                </div>
              )}

              {banner && (
                <div className={`mt-5 flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm ${banner.type === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`} role="alert" aria-live="polite">
                  <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${banner.type === 'error' ? 'bg-red-100 text-red-600' : 'bg-emerald-100 text-emerald-600'}`}>
                    <Icon className="h-3.5 w-3.5">{banner.type === 'error' ? <path d="M12 8v5m0 3h.01M12 3l9 16H3l9-16Z"/> : <path d="m5 12 4 4 10-10"/>}</Icon>
                  </span>
                  <span className="leading-6">{banner.text}</span>
                </div>
              )}

              <form className="mt-5 space-y-3.5" onSubmit={handleSubmit} noValidate>
                {panel === 'main' && mode === 'signup' && (
                  <Field id="name" label="Full name" value={form.name} onChange={set('name')} placeholder="Enter your full name" autoComplete="name" required error={fieldErrors.name} icon={<Icon className="h-5 w-5"><path d="M20 21a8 8 0 0 0-16 0"/><circle cx="12" cy="7" r="4"/></Icon>} />
                )}
                {(panel === 'main' || panel === 'forgot') && (
                  <Field id="email" label="Email address" type="email" value={form.email} onChange={set('email')} placeholder="you@example.com" autoComplete="email" required error={fieldErrors.email} icon={<Icon className="h-5 w-5"><path d="M4 6h16v12H4z"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></Icon>} />
                )}
                {panel === 'main' && (
                  <Field id="password" label="Password" type={showPassword ? 'text' : 'password'} value={form.password} onChange={set('password')} placeholder={mode === 'signup' ? 'Create a password' : 'Enter your password'} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} required error={fieldErrors.password} hint={mode === 'signup' ? 'Use at least 8 characters.' : undefined} icon={<Icon className="h-5 w-5"><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></Icon>} rightSlot={<button type="button" onClick={() => setShowPassword((v) => !v)} className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-700">{showPassword ? 'Hide' : 'Show'}</button>} />
                )}
                {panel === 'main' && mode === 'signup' && (
                  <Field id="confirm" label="Confirm password" type={showConfirm ? 'text' : 'password'} value={form.confirm} onChange={set('confirm')} placeholder="Re-enter your password" autoComplete="new-password" required error={fieldErrors.confirm} icon={<Icon className="h-5 w-5"><path d="m9 11 2 2 4-5"/><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></Icon>} rightSlot={<button type="button" onClick={() => setShowConfirm((v) => !v)} className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-700">{showConfirm ? 'Hide' : 'Show'}</button>} />
                )}
                {panel === 'reset' && (
                  <>
                    <label className="block" htmlFor="resetToken">
                      <span className="mb-1.5 block text-sm font-medium text-slate-700">Reset token</span>
                      <textarea
                        id="resetToken"
                        name="resetToken"
                        value={form.resetToken}
                        onChange={set('resetToken')}
                        rows={3}
                        placeholder="Paste your reset token"
                        required
                        aria-required="true"
                        aria-invalid={!!fieldErrors.resetToken}
                        aria-describedby={fieldErrors.resetToken ? 'resetToken-error' : undefined}
                        aria-errormessage={fieldErrors.resetToken ? 'resetToken-error' : undefined}
                        className={`w-full rounded-xl border bg-white px-4 py-2.5 text-[15px] text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none transition placeholder:text-slate-400 ${fieldErrors.resetToken ? 'border-red-300 focus:border-red-400 focus:ring-4 focus:ring-red-100' : 'border-[#CBD5E1] focus:border-[#2563EB] focus:ring-4 focus:ring-blue-100'}`}
                      />
                      {fieldErrors.resetToken ? <p id="resetToken-error" className="mt-1.5 text-xs font-medium text-red-600">{fieldErrors.resetToken}</p> : null}
                    </label>
                    <Field id="newPassword" label="New password" type={showPassword ? 'text' : 'password'} value={form.newPassword} onChange={set('newPassword')} placeholder="At least 8 characters" autoComplete="new-password" required error={fieldErrors.newPassword} icon={<Icon className="h-5 w-5"><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></Icon>} rightSlot={<button type="button" onClick={() => setShowPassword((v) => !v)} className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-700">{showPassword ? 'Hide' : 'Show'}</button>} />
                    <Field id="confirmNew" label="Confirm new password" type={showPassword ? 'text' : 'password'} value={form.confirmNew} onChange={set('confirmNew')} placeholder="Re-enter new password" autoComplete="new-password" required error={fieldErrors.confirmNew} icon={<Icon className="h-5 w-5"><path d="m9 11 2 2 4-5"/><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></Icon>} />
                  </>
                )}

                {panel === 'main' && mode === 'signin' && (
                  <div className="flex items-center justify-between gap-4 pt-1 text-sm">
                    <label className="inline-flex items-center gap-2.5 text-slate-600"><input type="checkbox" checked={form.remember} onChange={set('remember')} className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" /><span>Remember me</span></label>
                    <button type="button" onClick={() => { setPanel('forgot'); setBanner(null); }} className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]">Forgot password?</button>
                  </div>
                )}
                {panel === 'main' && mode === 'signup' && (
                  <label className="flex items-start gap-3 pt-1 text-sm text-slate-600">
                    <input type="checkbox" checked={form.agree} onChange={set('agree')} className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
                    <span>I agree to the <button type="button" onClick={() => setBanner({ type: 'success', text: 'Terms and Privacy Policy are demo placeholders for this project.' })} className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]">Terms</button> and <button type="button" onClick={() => setBanner({ type: 'success', text: 'Privacy Policy is a demo placeholder for this project.' })} className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]">Privacy Policy</button>.</span>
                  </label>
                )}
                {panel === 'forgot' && (
                  <div className="flex items-center justify-between gap-4 pt-1 text-sm">
                    <button type="button" onClick={() => { setPanel('main'); setMode('signin'); setBanner(null); }} className="font-semibold text-slate-600 hover:text-slate-900">Back to sign in</button>
                    <button type="button" onClick={() => { setPanel('reset'); setBanner(null); }} className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]">I have a reset token</button>
                  </div>
                )}
                {panel === 'reset' && (
                  <div className="pt-1 text-sm"><button type="button" onClick={() => { setPanel('main'); setMode('signin'); setBanner(null); }} className="font-semibold text-slate-600 hover:text-slate-900">Back to sign in</button></div>
                )}

                <button type="submit" disabled={busy} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(135deg,#1D4ED8_0%,#3B82F6_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_10px_24px_rgba(37,99,235,0.28)] transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_16px_30px_rgba(37,99,235,0.34)] focus:outline-none focus:ring-4 focus:ring-blue-200 disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-70">
                  {busy ? (<><svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4Z" /></svg>Please wait...</>) : primary}
                </button>
              </form>

              {panel === 'main' && (
                <>
                  <div className="my-4 flex items-center gap-4">
                    <span className="h-px flex-1 bg-slate-200" />
                    <span className="text-xs font-medium uppercase tracking-[0.18em] text-slate-400">or continue with</span>
                    <span className="h-px flex-1 bg-slate-200" />
                  </div>
                  <button type="button" onClick={openGooglePicker} disabled={googleBusy} className="inline-flex w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 hover:border-slate-400 focus:outline-none focus:ring-4 focus:ring-slate-100 disabled:cursor-not-allowed disabled:opacity-70">
                    {googleBusy ? <svg className="h-4 w-4 animate-spin text-slate-500" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4Z" /></svg> : <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.805 10.023H12v3.955h5.617c-.242 1.3-.97 2.402-2.067 3.143v2.612h3.347c1.958-1.803 3.088-4.462 3.088-7.62 0-.735-.066-1.442-.18-2.09Z"/><path fill="#34A853" d="M12 22c2.7 0 4.965-.895 6.62-2.267l-3.347-2.612c-.927.622-2.114.99-3.273.99-2.517 0-4.65-1.7-5.412-3.985H3.127v2.697A9.996 9.996 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.588 14.126A5.996 5.996 0 0 1 6.275 12c0-.738.127-1.452.313-2.126V7.177H3.127A9.996 9.996 0 0 0 2 12c0 1.614.386 3.141 1.127 4.823l3.461-2.697Z"/><path fill="#EA4335" d="M12 5.958c1.468 0 2.786.505 3.823 1.496l2.868-2.868C16.961 2.99 14.696 2 12 2A9.996 9.996 0 0 0 3.127 7.177l3.461 2.697c.762-2.285 2.895-3.916 5.412-3.916Z"/></svg>}
                    <span>{googleBusy ? 'Connecting...' : 'Continue with Google'}</span>
                  </button>
                </>
              )}

              <p className="mt-5 text-center text-sm text-slate-600">
                {panel !== 'main' ? (
                  <>Need an account? <button type="button" onClick={() => { setPanel('main'); setMode('signup'); setBanner(null); }} className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]">Create one</button></>
                ) : mode === 'signin' ? (
                  <>Don&apos;t have an account? <button type="button" onClick={() => switchMode('signup')} className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]">Sign up</button></>
                ) : (
                  <>Already have an account? <button type="button" onClick={() => switchMode('signin')} className="font-semibold text-[#2563EB] hover:text-[#1D4ED8]">Sign in</button></>
                )}
              </p>
            </div>
          </div>
        </div>
      </div>

      {googleOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm"
          onMouseDown={(e) => { if (e.target === e.currentTarget) closeGooglePicker(); }}
        >
          <div
            ref={googleDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="google-picker-title"
            aria-describedby="google-picker-note"
            className="flex max-h-[calc(100vh-2rem)] w-full max-w-[440px] flex-col overflow-hidden rounded-[24px] border border-white/70 bg-white shadow-[0_28px_80px_rgba(15,23,42,0.35)]"
          >
            <div className="relative shrink-0 border-b border-slate-200/80 bg-[linear-gradient(135deg,#F8FAFC_0%,#EEF2F7_100%)] px-6 py-4">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.805 10.023H12v3.955h5.617c-.242 1.3-.97 2.402-2.067 3.143v2.612h3.347c1.958-1.803 3.088-4.462 3.088-7.62 0-.735-.066-1.442-.18-2.09Z"/><path fill="#34A853" d="M12 22c2.7 0 4.965-.895 6.62-2.267l-3.347-2.612c-.927.622-2.114.99-3.273.99-2.517 0-4.65-1.7-5.412-3.985H3.127v2.697A9.996 9.996 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.588 14.126A5.996 5.996 0 0 1 6.275 12c0-.738.127-1.452.313-2.126V7.177H3.127A9.996 9.996 0 0 0 2 12c0 1.614.386 3.141 1.127 4.823l3.461-2.697Z"/><path fill="#EA4335" d="M12 5.958c1.468 0 2.786.505 3.823 1.496l2.868-2.868C16.961 2.99 14.696 2 12 2A9.996 9.996 0 0 0 3.127 7.177l3.461 2.697c.762-2.285 2.895-3.916 5.412-3.916Z"/></svg>
                </span>
                <div>
                  <h2 id="google-picker-title" className="text-lg font-semibold tracking-tight text-slate-900">Choose an account</h2>
                  <p className="text-sm text-slate-500">to continue to CloudNotes</p>
                </div>
              </div>
              <button type="button" onClick={closeGooglePicker} disabled={googleBusy} aria-label="Close Google account chooser" className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-50">
                <Icon className="h-4 w-4"><path d="M6 6l12 12M18 6 6 18"/></Icon>
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
              {googleClientId ? (
                <button
                  type="button"
                  onClick={handleRealGoogle}
                  disabled={googleBusy}
                  className="flex w-full items-center gap-3 rounded-xl border border-slate-300 bg-white p-3 text-left transition hover:border-[#2563EB] hover:bg-blue-50/40 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white shadow-sm">
                    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.805 10.023H12v3.955h5.617c-.242 1.3-.97 2.402-2.067 3.143v2.612h3.347c1.958-1.803 3.088-4.462 3.088-7.62 0-.735-.066-1.442-.18-2.09Z"/><path fill="#34A853" d="M12 22c2.7 0 4.965-.895 6.62-2.267l-3.347-2.612c-.927.622-2.114.99-3.273.99-2.517 0-4.65-1.7-5.412-3.985H3.127v2.697A9.996 9.996 0 0 0 12 22Z"/><path fill="#FBBC05" d="M6.588 14.126A5.996 5.996 0 0 1 6.275 12c0-.738.127-1.452.313-2.126V7.177H3.127A9.996 9.996 0 0 0 2 12c0 1.614.386 3.141 1.127 4.823l3.461-2.697Z"/><path fill="#EA4335" d="M12 5.958c1.468 0 2.786.505 3.823 1.496l2.868-2.868C16.961 2.99 14.696 2 12 2A9.996 9.996 0 0 0 3.127 7.177l3.461 2.697c.762-2.285 2.895-3.916 5.412-3.916Z"/></svg>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-800">Choose a Google account</span>
                    <span className="block truncate text-xs text-slate-500">Opens Google&apos;s secure account chooser</span>
                  </span>
                  {googleBusy ? (
                    <svg className="h-4 w-4 shrink-0 animate-spin text-slate-500" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4Z" /></svg>
                  ) : (
                    <Icon className="h-4 w-4 shrink-0 text-slate-400"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></Icon>
                  )}
                </button>
              ) : null}

              {googleClientId && googleAccounts.length > 0 ? (
                <div className="my-3 flex items-center gap-3">
                  <span className="h-px flex-1 bg-slate-200" />
                  <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">or pick a saved account</span>
                  <span className="h-px flex-1 bg-slate-200" />
                </div>
              ) : null}

              {googleAccounts.length > 0 ? (
                <div className="space-y-2" role="list" aria-label="Saved Google accounts">
                  {googleAccounts.map((account) => (
                    <div key={account} role="listitem" className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-1.5 transition hover:border-slate-300 hover:bg-slate-50">
                      <button
                        type="button"
                        onClick={() => signInWithGoogleEmail(account)}
                        disabled={googleBusy}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1.5 py-1 text-left focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-70"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E8F0FE] text-sm font-semibold text-[#1A73E8]">{account.charAt(0).toUpperCase()}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-slate-800">{accountLabel(account)}</span>
                          <span className="block truncate text-xs text-slate-500">{account}</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeGoogleAccount(account)}
                        disabled={googleBusy}
                        aria-label={`Remove ${account} from saved accounts`}
                        className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600 focus:outline-none focus:ring-2 focus:ring-red-200 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Icon className="h-4 w-4"><path d="M18 6 6 18M6 6l12 12"/></Icon>
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}

              {!googleAdding ? (
                <button
                  type="button"
                  onClick={() => { setGoogleAdding(true); setGoogleError(''); }}
                  disabled={googleBusy}
                  className="mt-2 flex w-full items-center gap-3 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-left transition hover:border-[#2563EB] hover:bg-blue-50/50 focus:outline-none focus:ring-4 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Icon className="h-4 w-4"><path d="M12 5v14M5 12h14"/></Icon></span>
                  <span className="text-sm font-semibold text-slate-700">Add another account</span>
                </button>
              ) : (
                <form onSubmit={handleGoogleAddSubmit} className="mt-2 rounded-xl border border-slate-200 bg-white p-3" noValidate>
                  <label className="block" htmlFor="googleEmail">
                    <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">Add Google account email</span>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                        <Icon className="h-4 w-4"><path d="M4 6h16v12H4z"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></Icon>
                      </span>
                      <input
                        id="googleEmail"
                        name="googleEmail"
                        type="email"
                        value={googleEmail}
                        onChange={(e) => { setGoogleEmail(e.target.value); if (googleError) setGoogleError(''); }}
                        placeholder="you@gmail.com"
                        autoComplete="email"
                        autoFocus
                        required
                        aria-required="true"
                        aria-invalid={!!googleError}
                        aria-describedby={googleError ? 'google-email-error' : undefined}
                        aria-errormessage={googleError ? 'google-email-error' : undefined}
                        className={`w-full rounded-lg border bg-white py-2 pl-10 pr-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 ${googleError ? 'border-red-300 focus:border-red-400 focus:ring-4 focus:ring-red-100' : 'border-[#CBD5E1] hover:border-slate-400 focus:border-[#2563EB] focus:ring-4 focus:ring-blue-100'}`}
                      />
                    </div>
                  </label>
                  <div className="mt-2.5 flex items-center justify-end gap-2">
                    <button type="button" onClick={() => { setGoogleAdding(false); setGoogleEmail(''); setGoogleError(''); }} disabled={googleBusy} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-60">Cancel</button>
                    <button type="submit" disabled={googleBusy} className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#1D4ED8] focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:cursor-not-allowed disabled:opacity-70">
                      {googleBusy ? (<><svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4Z" /></svg>Adding...</>) : 'Add & continue'}
                    </button>
                  </div>
                </form>
              )}

              {googleError ? <p id="google-email-error" className="mt-2.5 text-xs font-medium text-red-600" role="alert">{googleError}</p> : null}

              <p id="google-picker-note" className="mt-3 text-[11px] leading-5 text-slate-500">
                {googleClientId
                  ? 'Saved accounts stay in this browser. Google sign-in opens Google\'s own secure account chooser.'
                  : (
                    <>Saved accounts stay in this browser. Add <code className="rounded bg-slate-100 px-1 py-0.5 font-semibold text-slate-600">VITE_GOOGLE_CLIENT_ID</code> to enable Google&apos;s real account chooser.</>
                  )}
              </p>

              <div className="mt-3 flex justify-end">
                <button type="button" onClick={closeGooglePicker} disabled={googleBusy} className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-60">Close</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}




