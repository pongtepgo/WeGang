import type { Session } from '@supabase/supabase-js';
import { useState } from 'react';
import { signIn } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { supabase } from '../lib/supabase';
import { Contact } from './Legal';

// Web page for requesting account deletion without opening the app (required by Google Play).
// Signed-in people can delete right here; the same Edge Function as the in-app button does the work.
export function DeleteAccount({ session }: { session: Session | null | undefined }) {
  const { t } = useI18n();
  const [step, setStep] = useState<'idle' | 'confirm' | 'working' | 'done' | 'error'>('idle');

  async function remove() {
    if (!supabase) return;
    setStep('working');
    const { error } = await supabase.functions.invoke('delete-account');
    if (error) {
      setStep('error');
      return;
    }
    await supabase.auth.signOut({ scope: 'local' });
    setStep('done');
  }

  return (
    <article className="panel legal">
      <h1>{t('del.title')}</h1>
      <p>{t('del.intro')}</p>

      <h2>{t('del.whatTitle')}</h2>
      <ul>
        <li>{t('del.what1')}</li>
        <li>{t('del.what2')}</li>
        <li>{t('del.what3')}</li>
        <li>{t('del.what4')}</li>
      </ul>
      <p>{t('del.noUndo')}</p>

      <h2>{t('del.inAppTitle')}</h2>
      <p>{t('del.inAppSteps')}</p>

      <h2>{t('del.webTitle')}</h2>
      {step === 'done' ? (
        <p className="ok">{t('del.done')}</p>
      ) : !supabase ? (
        <p className="muted">{t('home.notConfigured')}</p>
      ) : session === undefined ? (
        <p className="muted">{t('common.loading')}</p>
      ) : !session ? (
        <>
          <p>{t('del.signInHint')}</p>
          <button className="primary" onClick={signIn}>{t('home.signIn')}</button>
        </>
      ) : (
        <>
          <p>{t('del.signedInAs', { email: session.user.email ?? '' })}</p>
          {step === 'confirm' || step === 'working' || step === 'error' ? (
            <div className="danger-box">
              <p><strong>{t('del.confirm')}</strong></p>
              {step === 'error' && <p className="error">{t('del.error')}</p>}
              <div className="row-buttons">
                <button onClick={() => setStep('idle')} disabled={step === 'working'}>{t('del.no')}</button>
                <button className="danger" onClick={remove} disabled={step === 'working'}>
                  {step === 'working' ? t('del.working') : t('del.yes')}
                </button>
              </div>
            </div>
          ) : (
            <button className="danger" onClick={() => setStep('confirm')}>{t('del.button')}</button>
          )}
        </>
      )}

      <Contact />
    </article>
  );
}
