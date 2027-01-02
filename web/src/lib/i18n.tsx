import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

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
  'footer.delete': 'ลบบัญชี',
  'footer.openData': 'ข้อมูลเปิด',
  'del.title': 'ลบบัญชี WeGang และข้อมูลทั้งหมด',
  'del.intro': 'หน้านี้สำหรับขอลบบัญชี WeGang และข้อมูลของคุณ ทำได้ทั้งในแอป และที่หน้านี้โดยไม่ต้องเปิดหรือติดตั้งแอป',
  'del.whatTitle': 'สิ่งที่ถูกลบ',
  'del.what1': 'บัญชีและโปรไฟล์ของคุณ (ชื่อที่แสดง รูปโปรไฟล์ อีเมลที่ใช้ล็อกอิน)',
  'del.what2': 'ทริป เส้นทาง สถานที่ แผนการเดินทาง รูปและวิดีโอทั้งหมดที่คุณสำรองไว้บนคลาวด์ รวมถึงลิงก์สาธารณะของทริปเหล่านั้น',
  'del.what3': 'ตำแหน่งสดล่าสุดที่คุณแชร์ และตัวนับจำนวนครั้งที่ค้นหาสถานที่ (ระบบไม่เก็บข้อความที่คุณค้นหา)',
  'del.what4': 'สิ่งที่คุณเพิ่มไว้ในทริปของคนอื่น (ถ้ามี) และทริปกลุ่มที่คุณเป็นเจ้าของ สมาชิกคนอื่นจะเสียสิทธิ์เข้าถึงทริปนั้น',
  'del.noUndo': 'ข้อมูลถูกลบทันทีและกู้คืนไม่ได้ ข้อมูลที่อยู่ในโทรศัพท์ของคุณเองไม่ถูกลบจากหน้านี้ (ลบได้ด้วยการถอนการติดตั้งแอป)',
  'del.inAppTitle': 'วิธีที่ 1: ลบในแอป',
  'del.inAppSteps': 'เปิดแอป WeGang → ตั้งค่า → บัญชีและสำรองข้อมูล → ลบบัญชี',
  'del.webTitle': 'วิธีที่ 2: ลบที่หน้านี้',
  'del.signInHint': 'เข้าสู่ระบบด้วยบัญชี Google ที่ใช้กับ WeGang เพื่อยืนยันว่าเป็นเจ้าของบัญชี แล้วจะมีปุ่มลบบัญชีให้กด',
  'del.signedInAs': 'เข้าสู่ระบบอยู่ในชื่อ {email}',
  'del.button': 'ลบบัญชีของฉัน',
  'del.confirm': 'ยืนยันลบบัญชีและข้อมูลทั้งหมดถาวร? ย้อนกลับไม่ได้',
  'del.yes': 'ลบถาวร',
  'del.no': 'ยกเลิก',
  'del.working': 'กำลังลบ…',
  'del.done': 'ลบบัญชีและข้อมูลของคุณเรียบร้อยแล้ว',
  'del.error': 'ลบไม่สำเร็จ ลองใหม่อีกครั้ง หรือติดต่อเราตามช่องทางด้านล่าง',
  'poitype.cafe': 'คาเฟ่',
  'poitype.viewpoint': 'จุดชมวิว',
  'poitype.food': 'ร้านอาหาร',
  'poitype.temple': 'วัด/ศาสนสถาน',
  'poitype.rest': 'จุดพัก',
  'poitype.stay': 'ที่พัก',
  'poitype.fuel': 'ปั๊ม/ชาร์จ',
  'poitype.photo': 'จุดถ่ายรูป',
  'poitype.general': 'ทั่วไป',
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
  'footer.delete': 'Delete account',
  'footer.openData': 'Open data',
  'del.title': 'Delete your WeGang account and data',
  'del.intro': 'Use this page to delete your WeGang account and your data. You can do it in the app, or here without opening or installing the app.',
  'del.whatTitle': 'What is deleted',
  'del.what1': 'Your account and profile (display name, profile picture, the email you signed in with).',
  'del.what2': 'All trips, routes, places, trip plans, photos and videos you backed up to the cloud, including the public links of those trips.',
  'del.what3': 'Your latest shared live location and the counter of how many place searches you ran (the text you search for is not stored).',
  'del.what4': 'Anything you added to other people’s trips, and the group trips you own (other members lose access to those trips).',
  'del.noUndo': 'Data is deleted immediately and cannot be recovered. Data stored on your own phone is not removed from this page (uninstalling the app removes it).',
  'del.inAppTitle': 'Option 1: in the app',
  'del.inAppSteps': 'Open WeGang → Settings → Account & backup → Delete account.',
  'del.webTitle': 'Option 2: on this page',
  'del.signInHint': 'Sign in with the Google account you use with WeGang to confirm the account is yours. A delete button will appear.',
  'del.signedInAs': 'Signed in as {email}',
  'del.button': 'Delete my account',
  'del.confirm': 'Permanently delete your account and all your data? This cannot be undone.',
  'del.yes': 'Delete permanently',
  'del.no': 'Cancel',
  'del.working': 'Deleting…',
  'del.done': 'Your account and data have been deleted.',
  'del.error': 'Could not delete. Try again, or contact us using the details below.',
  'poitype.cafe': 'Cafe stop',
  'poitype.viewpoint': 'View point',
  'poitype.food': 'Restaurant',
  'poitype.temple': 'Temple & shrine',
  'poitype.rest': 'Rest area',
  'poitype.stay': 'Stay',
  'poitype.fuel': 'Fuel & charging',
  'poitype.photo': 'Photo spot',
  'poitype.general': 'General',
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
  // The app opens legal pages with ?lang=th|en so they match the language chosen in the app.
  const fromLink = new URLSearchParams(window.location.search).get('lang');
  if (fromLink === 'th' || fromLink === 'en') return fromLink;
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'th' || saved === 'en') return saved;
  return navigator.language.toLowerCase().startsWith('th') ? 'th' : 'en';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initialLang);
  // The font follows <html lang>: Prompt for Thai, Noto Sans for English.
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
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
