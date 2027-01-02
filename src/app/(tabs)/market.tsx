import { ComingSoon } from '@/components/ComingSoon';
import { useI18n } from '@/i18n';

export default function MarketScreen() {
  const { t } = useI18n();
  return <ComingSoon icon="store" title={t('tabs.market')} body={t('soon.market')} />;
}
