import React, { useEffect, useState } from 'react';
import { Bell, BellOff, Loader2 } from 'lucide-react';
import { PushService, type PushState } from '../../services/pushService';

/** Turn new-order notifications on or off for this phone or computer. */
export const PushCard: React.FC = () => {
  const [state, setState] = useState<PushState | 'loading'>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = () => PushService.state().then(setState).catch(() => setState('unsupported'));
  useEffect(() => { void refresh(); }, []);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await fn(); } catch (e: any) { setError(e?.message || 'Something went wrong.'); }
    setBusy(false); void refresh();
  };

  const note: Record<string, string> = {
    'needs-install': 'On iPhone: open this site in Safari, press Share, then Add to Home Screen. Open ZAYLOW from the Home Screen icon and come back here.',
    unsupported: 'This browser cannot show notifications. Use Chrome on Android or the Home Screen app on iPhone.',
    blocked: 'Notifications are blocked. Allow them for this app in the phone settings, then come back.',
  };

  return (
    <div className="k-card p-5 sm:p-6 space-y-4 k-rise" style={{ ['--i' as string]: 0 }}>
      <div>
        <h3 className="text-lg font-bold k-display">Order notifications</h3>
        <p className="text-sm k-muted mt-0.5">This phone gets a notification when a new website or CRM order arrives, with the customer name and Prepaid or COD. The sound is the phone's normal notification sound.</p>
      </div>
      {state === 'loading' ? <div className="k-skel h-12 rounded-2xl animate-pulse" /> : note[state] ? (
        <p className="k-card2 rounded-2xl px-4 py-3 text-sm" role="note">{note[state]}</p>
      ) : state === 'on' ? (
        <div className="flex items-center justify-between gap-3 k-card2 rounded-2xl px-4 py-3">
          <span className="text-sm font-semibold flex items-center gap-2"><Bell className="w-4 h-4 k-lime-text" /> On for this device</span>
          <button onClick={() => void act(() => PushService.turnOff())} disabled={busy} className="k-btn k-btn-ghost px-4 h-10 text-sm"><BellOff className="w-4 h-4" /> Turn off</button>
        </div>
      ) : (
        <button onClick={() => void act(() => PushService.turnOn())} disabled={busy} className="k-btn k-btn-lime px-5 py-3 text-sm w-full sm:w-auto">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bell className="w-4 h-4" />} Turn on notifications</button>
      )}
      {error && <p role="alert" className="text-sm k-bad">{error}</p>}
    </div>
  );
};
