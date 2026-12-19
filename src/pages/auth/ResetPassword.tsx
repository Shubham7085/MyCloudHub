import { useState, type FormEvent } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Lock, CheckCircle2, AlertCircle } from 'lucide-react';

export function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 8) return setError('Password must be at least 8 characters.');
    if (password !== confirm) return setError('Passwords do not match.');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Reset failed');
      setDone(true);
      setTimeout(() => navigate('/login'), 2200);
    } catch (err: any) {
      setError(err.message === 'Token expired'
        ? 'This link has expired. Request a new one from Forgot password.'
        : 'This link is invalid or has already been used. Request a new one.');
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <div className="w-full text-center">
        <AlertCircle className="w-10 h-10 mx-auto mb-4 text-red-500" />
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Incomplete link</h1>
        <p className="text-sm text-muted-foreground mt-3 mb-8">Open the full reset link from your email, or request a new one.</p>
        <Link to="/forgot-password"><Button className="w-full">Request a new reset link</Button></Link>
      </div>
    );
  }

  if (done) {
    return (
      <div className="w-full text-center">
        <div className="mx-auto w-12 h-12 bg-emerald-500/10 rounded-full flex items-center justify-center mb-6">
          <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Password badal gaya 🎉</h1>
        <p className="text-sm text-muted-foreground mt-3 mb-8">Now log in with your new password. Taking you to the login page…</p>
        <Link to="/login"><Button className="w-full">Log in</Button></Link>
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Create a new password</h1>
        <p className="text-sm text-muted-foreground mt-2">Kam se kam 8 character ka password rakhein.</p>
      </div>
      <form onSubmit={onSubmit} className="space-y-5">
        <div>
          <label className="block text-sm font-medium text-foreground mb-1.5">New password</label>
          <Input type="password" value={password} onChange={(e: any) => setPassword(e.target.value)} placeholder="••••••••" icon={<Lock className="w-4 h-4" />} autoComplete="new-password" />
        </div>
        <div>
          <label className="block text-sm font-medium text-foreground mb-1.5">Confirm password</label>
          <Input type="password" value={confirm} onChange={(e: any) => setConfirm(e.target.value)} placeholder="••••••••" icon={<Lock className="w-4 h-4" />} autoComplete="new-password" />
        </div>
        {error && <p className="text-sm font-medium text-red-500">{error}</p>}
        <Button type="submit" className="w-full" isLoading={busy}>Reset password</Button>
      </form>
    </div>
  );
}
