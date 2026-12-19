import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';

/** Landing page inside the OAuth popup. Messages the opener and closes;
 *  if the opener is gone (some browsers sever it), shows a clear result
 *  with a button back into the app instead of a blank window. */
export function OAuthComplete() {
  const [params] = useSearchParams();
  const success = params.get('status') === 'success';
  const message = params.get('message')
    || (success ? 'Google Drive connected successfully.' : 'Google Drive connection failed. Please try again.');
  const [showFallback, setShowFallback] = useState(false);

  useEffect(() => {
    let delivered = false;
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(
          { type: 'mycloudhub-drive-oauth', status: success ? 'success' : 'error', message },
          window.location.origin,
        );
        delivered = true;
      }
    } catch { /* opener severed by browser policy */ }
    const t = window.setTimeout(() => {
      if (delivered) window.close();
      // If close() was refused or there was no opener, show the result page.
      window.setTimeout(() => setShowFallback(true), 400);
    }, 350);
    return () => window.clearTimeout(t);
  }, [success, message]);

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-background">
      <div className="max-w-sm w-full text-center glass rounded-3xl p-8">
        {success
          ? <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-500 mb-4" />
          : <XCircle className="w-12 h-12 mx-auto text-red-500 mb-4" />}
        <h1 className="text-lg font-bold text-foreground mb-2">
          {success ? 'Drive connected' : 'Connection not completed'}
        </h1>
        <p className="text-sm text-muted-foreground mb-6">{message}</p>
        {showFallback && (
          <Link to="/drives" className="inline-flex items-center justify-center rounded-full px-5 h-11 text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600">
            Open Connected Drives
          </Link>
        )}
      </div>
    </div>
  );
}
