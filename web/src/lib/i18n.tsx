import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

const th = {
  'app.tagline': 'ความทรงจำการเดินทางของแก๊งคุณ',
  'lang.switch': 'EN',
  'home.intro': 'ดูทริปของคุณและเพื่อนบนเว็บ: เส้นทาง สถานที่ รูปและวิดีโอ (ดูได้อย่างเดียว แก้ไขในแอป WeGang)',
  'home.signIn': 'เข้าสู่ระบบด้วย Google',
  'home.signOut': 'ออกจากระบบ',
  'home.myTrips': 'ทริปของฉัน',
  'home.empty': 'ยังไม่มีทริปบนคลาวด์ สำรองข้อมูลจากแอปก่อน แล้วทริปจะขึ้นที่นี่',
  'home.shared': 'ทริปกลุ่ม',
  'home.notConfigured': 'เว็บนี้ยังไม่ได้ตั้งค่าการเชื่อมต่อ (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY)',
  'common.loading': 'กำลังโหลด…',
  'common.error': 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง',
  'common.retry': 'ลองใหม่',
  'trip.back': '← ทริปของฉัน',
  'trip.notFound': 'ไม่พบทริปนี้ ลิงก์อาจถูกยกเลิกหรือไม่ถูกต้อง',
  'trip.noAccess': 'คุณไม่มีสิทธิ์ดูทริปนี้ หรือทริปถูกลบไปแล้ว',
  'trip.signInToView': 'เข้าสู่ระบบเพื่อดูทริปนี้',
  'trip.distance': 'ระยะทาง',
  'trip.places': 'สถานที่',
  'trip.photos': 'รูป',
  'trip.videos': 'วิดีโอ',
  'trip.people': 'คน',
  'trip.timeline': 'ไทม์ไลน์',
  'trip.emptyTimeline': 'ยังไม่มีสถานที่ รูป หรือวิดีโอ',
  'trip.you': 'คุณ',
  'trip.unknown': 'ไม่ทราบชื่อ',
  'trip.former': 'ออกจากทริปแล้ว',
  'trip.by': 'โดย {name}',
  'trip.public': 'ลิงก์สาธารณะ ดูได้อย่างเดียว',
  'trip.routesHidden': 'เจ้าของทริปไม่ได้แชร์เส้นทาง',
  'trip.routeEndsHidden': 'ซ่อนจุดเริ่มต้นและจุดจบของเส้นทาง',
  'trip.mapUnavailable': 'แผนที่ยังไม่ได้ตั้งค่า (VITE_GOOGLE_MAPS_API_KEY)',
  'trip.liveNow': 'ตำแหน่งสด',
  'trip.updated': 'อัปเดต {ago}',
  'trip.justNow': 'เมื่อสักครู่',
  'trip.minutesAgo': '{n} นาทีที่แล้ว',
  'trip.hoursAgo': '{n} ชั่วโมงที่แล้ว',
  'trip.place': 'สถานที่',
  'trip.photo': 'รูป',
  'trip.video': 'วิดีโอ',
  'trip.notSharing': '{name} ไม่ได้แชร์ตำแหน่งสดในทริปนี้ตอนนี้',
  'trip.showingLastRoutePoint': 'แสดงจุดสุดท้ายของเส้นทางแทน',
  'trip.noPositionYet': 'ยังไม่มีตำแหน่งหรือเส้นทางของ {name}',
  'trip.locationDenied': 'เบราว์เซอร์ไม่อนุญาตให้ใช้ตำแหน่ง',
  'media.close': 'ปิด',
  'media.prev': 'ก่อนหน้า',
  'media.next': 'ถัดไป',
  'footer.made': 'สร้างด้วย WeGang',
  'plan.title': 'แผนการเดินทาง',
  'plan.summary': '{n} จุด · ถึงแล้ว {done} · เส้นตรงประมาณ {distance}',
  'plan.planned': 'กำหนด {time}',
  'plan.reached': 'ถึงแล้ว {time}',
  'plan.reachedBy': 'ถึงแล้ว {time} · {name}',
  'plan.navigate': 'นำทาง',
  'plan.kind.start': 'จุดเริ่มต้น',
  'plan.kind.meetup': 'จุดนัดพบ',
  'plan.kind.poi': 'จุดที่น่าสนใจ',
  'plan.kind.rest': 'จุดจอดพัก',
  'plan.kind.fuel': 'จุดเติมน้ำมัน',
  'plan.kind.destination': 'จุดหมายปลายทาง',
  'plan.kind.other': 'อื่น ๆ',
  'trip.planShown': 'แสดงแผนการเดินทาง',
  'footer.privacy': 'นโยบายความเป็นส่วนตัว',
  'footer.terms': 'ข้อกำหนดการใช้งาน',
} as const;

export type Key = keyof typeof th;
const en: Record<Key, string> = {
  'app.tagline': "Your gang's travel memories",
  'lang.switch': 'ไทย',
  'home.intro': "See your and your friends' trips on the web: routes, places, photos and videos (view only; edit in the WeGang app).",
  'home.signIn': 'Sign in with Google',
  'home.signOut': 'Sign out',
  'home.myTrips': 'My trips',
  'home.empty': 'No trips in the cloud yet. Back up from the app and they will show here.',
  'home.shared': 'Group trip',
  'home.notConfigured': 'This site is not connected yet (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY).',
  'common.loading': 'Loading…',
  'common.error': 'Something went wrong. Please try again.',
  'common.retry': 'Try again',
  'trip.back': '← My trips',
  'trip.notFound': 'Trip not found. The link may have been revoked or is wrong.',
  'trip.noAccess': 'You do not have access to this trip, or it was deleted.',
  'trip.signInToView': 'Sign in to see this trip',
  'trip.distance': 'Distance',
  'trip.places': 'Places',
  'trip.photos': 'Photos',
  'trip.videos': 'Videos',
  'trip.people': 'People',
  'trip.timeline': 'Timeline',
  'trip.emptyTimeline': 'No places, photos or videos yet.',
  'trip.you': 'You',
  'trip.unknown': 'Unknown',
  'trip.former': 'left the trip',
  'trip.by': 'by {name}',
  'trip.public': 'Public link, view only',
  'trip.routesHidden': 'The owner did not share the routes',
  'trip.routeEndsHidden': 'Start and end of routes are hidden',
  'trip.mapUnavailable': 'Map not configured (VITE_GOOGLE_MAPS_API_KEY)',
  'trip.liveNow': 'Live location',
  'trip.updated': 'Updated {ago}',
  'trip.justNow': 'just now',
  'trip.minutesAgo': '{n} min ago',
  'trip.hoursAgo': '{n} h ago',
  'trip.place': 'Place',
  'trip.photo': 'Photo',
  'trip.video': 'Video',
  'trip.notSharing': '{name} is not sharing a live location in this trip right now',
  'trip.showingLastRoutePoint': 'showing the last point of their route instead',
  'trip.noPositionYet': 'no location or route for {name} yet',
  'trip.locationDenied': 'The browser did not allow location access',
  'media.close': 'Close',
  'media.prev': 'Previous',
  'media.next': 'Next',
  'footer.made': 'Made with WeGang',
  'plan.title': 'Trip plan',
  'plan.summary': '{n} stops · {done} reached · about {distance} in a straight line',
  'plan.planned': 'Planned {time}',
  'plan.reached': 'Reached {time}',
  'plan.reachedBy': 'Reached {time} · {name}',
  'plan.navigate': 'Navigate',
  'plan.kind.start': 'Start',
  'plan.kind.meetup': 'Meeting point',
  'plan.kind.poi': 'Place of interest',
  'plan.kind.rest': 'Rest stop',
  'plan.kind.fuel': 'Fuel stop',
  'plan.kind.destination': 'Destination',
  'plan.kind.other': 'Other',
  'trip.planShown': 'Trip plan shown',
  'footer.privacy': 'Privacy',
  'footer.terms': 'Terms',
};

export type Lang = 'th' | 'en';
type Value = { lang: Lang; toggle: () => void; t: (key: Key, vars?: Record<string, string | number>) => string; locale: string };
const Ctx = createContext<Value | null>(null);
const STORAGE_KEY = 'wegang.lang';

function initialLang(): Lang {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'th' || saved === 'en') return saved;
  return navigator.language.toLowerCase().startsWith('th') ? 'th' : 'en';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initialLang);
  const toggle = useCallback(() => {
    setLang((l) => {
      const next = l === 'th' ? 'en' : 'th';
      localStorage.setItem(STORAGE_KEY, next);
      document.documentElement.lang = next;
      return next;
    });
  }, []);
  const value = useMemo<Value>(() => {
    const dict: Record<Key, string> = lang === 'th' ? th : en;
    return {
      lang,
      toggle,
      locale: lang === 'th' ? 'th-TH' : 'en-GB',
      t: (key, vars) => {
        let text = dict[key] ?? key;
        if (vars) for (const [k, v] of Object.entries(vars)) text = text.split(`{${k}}`).join(String(v));
        return text;
      },
    };
  }, [lang, toggle]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n outside provider');
  return v;
}
