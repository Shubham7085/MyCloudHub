import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Mail, Lock, User, ShieldCheck, ArrowLeft } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';

export function Register() {
  const navigate = useNavigate();
  const setUser = useAuthStore((s) => s.setUser);
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (!cooldown) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown > 0]);

  const post = async (url: string, body: any) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'Something went wrong'), { retryAfter: data.retryAfter });
    return data;
  };

  const sendOtp = async () => {
    setError(null); setInfo(null);
    if (name.trim().length < 2) return setError('Enter your name');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return setError('Enter a valid email');
    setBusy(true);
    try {
      const d = await post('/api/auth/register/send-otp', { name: name.trim(), email: email.trim() });
      setStep(2); setCooldown(60);
      setInfo(d.message || 'OTP sent. Please check your inbox and Spam folder.');
    } catch (e: any) { setError(e.message); if (e.retryAfter) { setStep(2); setCooldown(e.retryAfter); } }
    finally { setBusy(false); }
  };

  const verify = async () => {
    setError(null);
    if (!/^\d{6}$/.test(otp)) return setError('Enter the 6-digit OTP sent to your email');
    if (password.length < 8) return setError('Password must be at least 8 characters');
    setBusy(true);
    try {
      const d = await post('/api/auth/register/verify', { name: name.trim(), email: email.trim(), otp, password });
      setUser(d.user); navigate('/');
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="w-full">
      <div className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Create your account</h1>
        <p className="text-sm text-muted-foreground mt-2">
          {step === 1 ? 'Enter your name and email; we will send a 6-digit OTP to your email.' : `${email} — OTP sent. Enter the code and a password to create your account.`}
        </p>
        <div className="flex gap-2 mt-4" aria-hidden>
          <span className="h-1.5 flex-1 rounded-full bg-gradient-to-r from-blue-600 to-violet-600" />
          <span className={`h-1.5 flex-1 rounded-full ${step === 2 ? 'bg-gradient-to-r from-blue-600 to-violet-600' : 'bg-slate-200 dark:bg-slate-700'}`} />
        </div>
      </div>

      {error && <div className="mb-5 p-3 rounded-xl bg-red-50 text-red-600 text-sm font-medium border border-red-100">{error}</div>}
      {info && !error && <div className="mb-5 p-3 rounded-xl bg-emerald-50 text-emerald-700 text-sm font-medium border border-emerald-100">{info}</div>}

      {step === 1 ? (
        <div className="space-y-5">
          <div>
            <label className="block text-sm font-medium text-foreground mb-1.5">Full name</label>
            <Input value={name} onChange={(e: any) => setName(e.target.value)} type="text" placeholder="Your name" autoComplete="name" icon={<User className="w-4 h-4" />} />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1.5">Email address</label>
            <Input value={email} onChange={(e: any) => setEmail(e.target.value)} type="email" placeholder="name@example.com" autoComplete="email" icon={<Mail className="w-4 h-4" />} />
          </div>
          <Button type="button" className="w-full" isLoading={busy} onClick={sendOtp}>Send OTP</Button>
        </div>
      ) : (
        <div className="space-y-5">
          <div>
            <label className="block text-sm font-medium text-foreground mb-1.5">Email OTP</label>
            <Input value={otp} onChange={(e: any) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              type="text" inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code"
              icon={<ShieldCheck className="w-4 h-4" />} className="tracking-[0.35em] text-lg font-bold" />
            <p className="mt-1.5 text-xs text-muted-foreground">The code is valid for 10 minutes. Check Spam if you do not see it.</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1.5">Password</label>
            <Input value={password} onChange={(e: any) => setPassword(e.target.value)} type="password"
              placeholder="At least 8 characters" autoComplete="new-password" icon={<Lock className="w-4 h-4" />} />
          </div>
          <Button type="button" className="w-full" isLoading={busy} onClick={verify}>Verify OTP & Create account</Button>
          <div className="flex items-center justify-between text-sm">
            <button type="button" className="inline-flex items-center gap-1 text-muted-foreground hover:opacity-80" onClick={() => { setStep(1); setError(null); }}>
              <ArrowLeft className="w-4 h-4" /> Change email
            </button>
            <button type="button" disabled={cooldown > 0 || busy} className="font-medium text-primary disabled:opacity-50" onClick={sendOtp}>
              {cooldown > 0 ? `Resend OTP (${cooldown}s)` : 'Resend OTP'}
            </button>
          </div>
        </div>
      )}

      <p className="mt-8 text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-primary hover:opacity-80 transition-opacity">Log in</Link>
      </p>
    </div>
  );
}
