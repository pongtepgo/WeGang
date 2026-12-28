import { useI18n } from '../lib/i18n';
import { Link } from '../lib/router';

// Plain-language privacy policy and terms, required by Google to publish the sign-in screen.
// Keep in sync with what the app actually does (docs/functional-spec.md).
const CONTACT = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) || '';
const UPDATED = '2026-12-28';

type Section = { h: string; p: string[] };

const privacy: Record<'th' | 'en', { title: string; intro: string; sections: Section[] }> = {
  th: {
    title: 'นโยบายความเป็นส่วนตัว',
    intro: 'WeGang เป็นแอปบันทึกการเดินทางสำหรับตัวคุณและเพื่อน เอกสารนี้อธิบายว่าเราเก็บข้อมูลอะไร ใช้ทำอะไร และคุณควบคุมได้อย่างไร',
    sections: [
      { h: 'ข้อมูลที่เก็บ', p: [
        'บัญชี Google: ชื่อ อีเมล และรูปโปรไฟล์ ใช้เพื่อเข้าสู่ระบบและแสดงชื่อของคุณให้สมาชิกในทริปเดียวกันเห็น เราไม่ได้รับรหัสผ่านของคุณ',
        'ข้อมูลทริป: ชื่อทริป เส้นทาง GPS ที่คุณบันทึก สถานที่ รูปและวิดีโอที่คุณเพิ่ม พร้อมพิกัดและเวลา',
        'แผนการเดินทาง: จุดที่เจ้าของทริปวางแผนไว้ (ชื่อ ชนิด พิกัด เวลาที่วางแผน) และการทำเครื่องหมายว่าถึงแล้ว พร้อมชื่อผู้ทำเครื่องหมาย',
        'การค้นหาสถานที่: ข้อความที่คุณพิมพ์ค้นหาถูกส่งผ่านเซิร์ฟเวอร์ของเราไปยัง Google Places เพื่อหาพิกัด และตำแหน่งแผนที่ที่คุณกำลังดูอยู่ใช้ช่วยจัดอันดับผลลัพธ์ เราไม่เก็บข้อความที่ค้นหา เก็บเพียงจำนวนครั้งต่อวันเพื่อจำกัดโควตา',
        'ตำแหน่งขณะปิดแอป: ถ้าคุณอนุญาตตำแหน่งแบบ "ตลอดเวลา" แอปบันทึกเส้นทางและแชร์ตำแหน่งสดต่อได้แม้ปิดแอปหรือปิดหน้าจอ เฉพาะตอนที่คุณกดเริ่มบันทึกเส้นทางหรือเปิดแชร์ตำแหน่ง ระหว่างนั้นมีการแจ้งเตือนค้างบนเครื่อง และปิดได้ทุกเมื่อ ถอนสิทธิ์ได้ในการตั้งค่าระบบ แอปยังใช้งานได้ตอนเปิดแอปอยู่',
        'ตำแหน่งสด: เฉพาะตอนที่คุณเปิดแชร์ในทริปกลุ่ม ระบบเก็บเฉพาะตำแหน่งล่าสุด (เขียนทับทุก 30 วินาที ไม่เก็บประวัติ) หยุดเองหลัง 12 ชั่วโมง และถูกลบเมื่อคุณกด "ไม่แชร์" หรือออกจากทริป',
        'ข้อมูลส่วนใหญ่อยู่ในเครื่องของคุณ และถูกสำรองขึ้นคลาวด์เมื่อคุณเข้าสู่ระบบเท่านั้น',
      ] },
      { h: 'ใครเห็นข้อมูลของคุณ', p: [
        'ทริปเดี่ยว: เห็นได้เฉพาะคุณ',
        'ทริปกลุ่ม: สมาชิกในทริปเห็นเส้นทาง สถานที่ รูป วิดีโอ และตำแหน่งสด (ถ้าเปิดแชร์) ของกันและกัน',
        'ลิงก์สาธารณะ: ถ้าเจ้าของทริปสร้างลิงก์ ใครมีลิงก์ก็ดูสถานที่ รูป วิดีโอ และเส้นทาง (ถ้าเลือก) ได้ จุดเริ่มต้นและจุดจบของเส้นทางถูกซ่อนได้ ตำแหน่งสดไม่แสดงบนลิงก์สาธารณะ เจ้าของยกเลิกลิงก์ได้ทุกเมื่อ',
        'เราไม่ขาย ไม่ให้เช่า และไม่ใช้ข้อมูลของคุณเพื่อโฆษณา',
      ] },
      { h: 'ผู้ให้บริการที่เกี่ยวข้อง', p: [
        'Supabase (ฐานข้อมูลและที่เก็บไฟล์ ภูมิภาคสิงคโปร์), Google (เข้าสู่ระบบ แผนที่ และค้นหาสถานที่), Cloudflare (โฮสต์เว็บไซต์), Expo (ส่งอัปเดตแอป) ผู้ให้บริการเหล่านี้ประมวลผลข้อมูลตามนโยบายของแต่ละราย',
      ] },
      { h: 'การลบข้อมูล', p: [
        'ลบทริปในแอปแล้ว ข้อมูลทริปและไฟล์ของคุณบนคลาวด์จะถูกลบในการซิงก์ครั้งถัดไป การออกจากทริปกลุ่มจะลบคุณออกจากรายชื่อสมาชิก แต่สิ่งที่คุณเพิ่มไว้ยังอยู่ในทริปนั้นจนกว่าเจ้าของจะลบทริป',
        'ลบบัญชีได้เองในแอป: หน้าตั้งค่า → บัญชีและสำรองข้อมูล → ลบบัญชี การดำเนินการนี้จะลบข้อมูลทั้งหมดของคุณบนคลาวด์ถาวร รวมถึงไฟล์รูปและวิดีโอ และทริปกลุ่มที่คุณเป็นเจ้าของ ไม่สามารถกู้คืนได้',
      ] },
      { h: 'ความปลอดภัย', p: ['ข้อมูลส่งผ่านการเชื่อมต่อแบบเข้ารหัส (HTTPS) และฐานข้อมูลจำกัดสิทธิ์ให้แต่ละคนเข้าถึงเฉพาะทริปที่ตัวเองเป็นสมาชิก'] },
    ],
  },
  en: {
    title: 'Privacy Policy',
    intro: 'WeGang is a travel journal app for you and your friends. This page explains what we collect, why, and how you stay in control.',
    sections: [
      { h: 'What we collect', p: [
        'Google account: your name, email address and profile picture, used to sign you in and to show your name to members of the same trip. We never receive your password.',
        'Trip data: trip names, GPS routes you record, places, and the photos and videos you add, with their coordinates and times.',
        'Trip plans: the stops the trip owner plans (name, type, coordinates, planned time) and who ticked a stop as reached, and when.',
        'Place search: the text you type is sent through our server to Google Places to find coordinates, and the map area you are viewing helps rank the results. We do not store what you search for, only a count per day to limit the quota.',
        'Location when the app is closed: if you allow location "all the time", the app can keep recording your route and sharing your live location when the app is closed or the screen is off, only after you start recording or turn on sharing. A notification stays visible meanwhile, you can stop at any time, and you can withdraw the permission in the system settings. The app still works while it is open.',
        'Live location: only while you share it in a group trip. Only your latest position is stored (overwritten every 30 seconds, no history); sharing stops by itself after 12 hours and the position is deleted when you stop sharing or leave the trip.',
        'Most data stays on your phone and is backed up to the cloud only when you are signed in.',
      ] },
      { h: 'Who can see your data', p: [
        'Solo trips: only you.',
        'Group trips: trip members see each other’s routes, places, photos, videos and live location (when shared).',
        'Public links: if a trip owner creates one, anyone with the link can see the places, photos, videos and, if chosen, routes. Route starts and ends can be hidden; live locations are never shown. The owner can revoke the link at any time.',
        'We do not sell or rent your data or use it for advertising.',
      ] },
      { h: 'Service providers', p: [
        'Supabase (database and file storage, Singapore region), Google (sign-in, maps and place search), Cloudflare (website hosting) and Expo (app updates) process data under their own policies.',
      ] },
      { h: 'Deleting your data', p: [
        'Deleting a trip in the app deletes its data and your files from the cloud at the next sync. Leaving a group trip removes you from its members; what you added stays in that trip until its owner deletes it.',
        'You can delete your account directly in the app: Settings → Account & backup → Delete account. This permanently deletes all your data from the cloud, including photos and videos, and any group trips you own. This cannot be undone.',
      ] },
      { h: 'Security', p: ['Data travels over encrypted connections (HTTPS), and the database only lets each person access trips they belong to.'] },
    ],
  },
};

const terms: Record<'th' | 'en', { title: string; sections: Section[] }> = {
  th: {
    title: 'ข้อกำหนดการใช้งาน',
    sections: [
      { h: 'การใช้งาน', p: ['WeGang ให้บริการฟรีตามสภาพที่เป็นอยู่ อาจมีการเปลี่ยนแปลงหรือหยุดให้บริการได้ โปรดสำรองข้อมูลสำคัญของคุณ'] },
      { h: 'เนื้อหาของคุณ', p: ['คุณเป็นเจ้าของรูป วิดีโอ และข้อมูลที่เพิ่ม และรับผิดชอบสิ่งที่แชร์ให้ผู้อื่น โปรดขอความยินยอมก่อนแชร์รูปหรือตำแหน่งของคนอื่น'] },
      { h: 'ข้อห้าม', p: ['ห้ามใช้ WeGang ติดตามบุคคลโดยไม่ได้รับความยินยอม หรือเผยแพร่เนื้อหาที่ผิดกฎหมาย'] },
      { h: 'ความรับผิด', p: ['ตำแหน่ง GPS อาจคลาดเคลื่อน อย่าใช้ WeGang เป็นเครื่องมือนำทางหรือความปลอดภัยเพียงอย่างเดียว'] },
    ],
  },
  en: {
    title: 'Terms of Use',
    sections: [
      { h: 'Using WeGang', p: ['WeGang is provided free of charge, as is. It may change or stop; please keep backups of anything important.'] },
      { h: 'Your content', p: ['You own the photos, videos and data you add and are responsible for what you share. Ask for consent before sharing other people’s photos or location.'] },
      { h: 'Not allowed', p: ['Do not use WeGang to track anyone without their consent or to publish unlawful content.'] },
      { h: 'Liability', p: ['GPS positions can be inaccurate. Do not rely on WeGang alone for navigation or safety.'] },
    ],
  },
};

export function Contact() {
  const { lang } = useI18n();
  return (
    <>
      <h2>{lang === 'th' ? 'ติดต่อ' : 'Contact'}</h2>
      <p>{CONTACT ? <a href={`mailto:${CONTACT}`}>{CONTACT}</a> : lang === 'th' ? 'ติดต่อผ่านผู้ที่ส่งแอปให้คุณ' : 'Contact the person who shared the app with you.'}</p>
    </>
  );
}

export function Privacy() {
  const { lang } = useI18n();
  const d = privacy[lang];
  return (
    <article className="panel legal">
      <h1>{d.title}</h1>
      <p className="muted">{lang === 'th' ? `ปรับปรุงล่าสุด ${UPDATED}` : `Last updated ${UPDATED}`}</p>
      <p>{d.intro}</p>
      {d.sections.map((s) => (
        <section key={s.h}>
          <h2>{s.h}</h2>
          {s.p.map((x) => <p key={x}>{x}</p>)}
        </section>
      ))}
      <p><Link to="/delete-account">{lang === 'th' ? 'ลบบัญชีและข้อมูลทั้งหมดผ่านเว็บ' : 'Delete your account and data on the web'}</Link></p>
      <Contact />
    </article>
  );
}

export function Terms() {
  const { lang } = useI18n();
  const d = terms[lang];
  return (
    <article className="panel legal">
      <h1>{d.title}</h1>
      <p className="muted">{lang === 'th' ? `ปรับปรุงล่าสุด ${UPDATED}` : `Last updated ${UPDATED}`}</p>
      {d.sections.map((s) => (
        <section key={s.h}>
          <h2>{s.h}</h2>
          {s.p.map((x) => <p key={x}>{x}</p>)}
        </section>
      ))}
      <Contact />
    </article>
  );
}
