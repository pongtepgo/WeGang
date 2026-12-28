import { useEffect } from 'react';
import { useI18n } from '../lib/i18n';
import type { MediaItem, Person } from '../lib/types';

type Props = { items: MediaItem[]; index: number; people: Map<string, Person>; onIndex: (i: number | null) => void };

export function MediaViewer({ items, index, people, onIndex }: Props) {
  const { t, locale } = useI18n();
  const item = items[index];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onIndex(null);
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      if (e.key === 'ArrowRight' && index < items.length - 1) onIndex(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, items.length, onIndex]);
  if (!item) return null;
  const person = people.get(item.by);
  return (
    <div className="viewer" role="dialog" aria-modal="true" onClick={() => onIndex(null)}>
      <div className="viewer-body" onClick={(e) => e.stopPropagation()}>
        {item.kind === 'photo' ? (
          <img src={item.url} alt={item.caption} />
        ) : (
          <video src={item.url} controls autoPlay playsInline preload="metadata" />
        )}
        <div className="viewer-meta">
          {item.caption && <p>{item.caption}</p>}
          <small>
            <span className="dot" style={{ background: person?.color }} /> {person?.name ?? t('trip.unknown')} ·{' '}
            {new Date(item.at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}
          </small>
        </div>
        <div className="viewer-nav">
          <button onClick={() => onIndex(index - 1)} disabled={index === 0} aria-label={t('media.prev')}>‹</button>
          <span>
            {index + 1} / {items.length}
          </span>
          <button onClick={() => onIndex(index + 1)} disabled={index === items.length - 1} aria-label={t('media.next')}>›</button>
          <button onClick={() => onIndex(null)} className="close">{t('media.close')}</button>
        </div>
      </div>
    </div>
  );
}
