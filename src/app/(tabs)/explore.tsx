import { ComingSoon } from '@/components/ComingSoon';
import { useI18n } from '@/i18n';

export default function ExploreScreen() {
  const { t } = useI18n();
  return <ComingSoon icon="compass" title={t('tabs.explore')} body={t('soon.explore')} />;
}
