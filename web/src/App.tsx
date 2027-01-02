import { useSession } from './lib/auth';
import { I18nProvider, useI18n } from './lib/i18n';
import { Link, usePath } from './lib/router';
import { Admin } from './pages/Admin';
import { Home } from './pages/Home';
import { DeleteAccount } from './pages/DeleteAccount';
import { Privacy, Terms } from './pages/Legal';
import { MemberTrip } from './pages/MemberTrip';
import { OpenData } from './pages/OpenData';
import { SharedTrip } from './pages/SharedTrip';

function Shell() {
  const { t, toggle } = useI18n();
  const path = usePath();
  const session = useSession();
  const shared = path.match(/^\/s\/([^/]+)\/?$/);
  const member = path.match(/^\/trip\/([^/]+)\/?$/);
  return (
    <>
      <nav className="top">
        <Link to="/" className="brand"><img src="/logo.png" alt="" width="32" height="32" />WeGang</Link>
        <button className="link" onClick={toggle}>{t('lang.switch')}</button>
      </nav>
      <main>
        {path === '/admin' || path === '/admin/' ? (
          <Admin session={session} />
        ) : path === '/open-data' ? (
          <OpenData />
        ) : path === '/delete-account' ? (
          <DeleteAccount session={session} />
        ) : path === '/privacy' ? (
          <Privacy />
        ) : path === '/terms' ? (
          <Terms />
        ) : shared ? (
          <SharedTrip token={shared[1]} />
        ) : member ? (
          <MemberTrip tripId={member[1]} session={session} />
        ) : (
          <Home session={session} />
        )}
      </main>
      <footer className="muted">
        {t('footer.made')} · <Link to="/privacy">{t('footer.privacy')}</Link> · <Link to="/terms">{t('footer.terms')}</Link> · <Link to="/delete-account">{t('footer.delete')}</Link> · <Link to="/open-data">{t('footer.openData')}</Link>
      </footer>
    </>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <Shell />
    </I18nProvider>
  );
}
