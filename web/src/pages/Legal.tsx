import { useI18n } from '../lib/i18n';
import { Link } from '../lib/router';

// Plain-language privacy policy and terms, required by Google to publish the sign-in screen.
// Keep in sync with what the app actually does (docs/functional-spec.md).
const CONTACT = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) || '';
const UPDATED = '2027-01-02';

type Section = { h: string; p: string[] };

const privacy: Record<'th' | 'en', { title: string; intro: string; sections: Section[] }> = {
  th: {
    title: 'นโยบายความเป็นส่วนตัว',
    intro: 'WeGang เป็นแอปบันทึกการเดินทางสำหรับตัวคุณและเพื่อน เอกสารนี้อธิบายว่าเราเก็บข้อมูลอะไร ใช้ทำอะไร และคุณควบคุมได้อย่างไร',
    sections: [
      { h: 'ข้อมูลที่เก็บ', p: [
        'บัญชี Google: ชื่อ อีเมล และรูปโปรไฟล์ ใช้เพื่อเข้าสู่ระบบและแสดงชื่อและรูปของคุณให้สมาชิกในทริปเดียวกันเห็น เราไม่ได้รับรหัสผ่านของคุณ',
        'รูปโปรไฟล์ที่คุณอัปโหลดเอง: เก็บในที่เก็บไฟล์ส่วนตัว เห็นได้เฉพาะคุณและคนที่อยู่ในทริปเดียวกับคุณ ลบได้ในแอป (แท็บ "ฉัน")',
        'ข้อมูลทริป: ชื่อทริป เส้นทาง GPS ที่คุณบันทึก สถานที่ รูปและวิดีโอที่คุณเพิ่ม พร้อมพิกัดและเวลา',
        'แผนการเดินทาง: จุดที่เจ้าของทริปวางแผนไว้ (ชื่อ ชนิด พิกัด เวลาที่วางแผน) และการทำเครื่องหมายว่าถึงแล้ว พร้อมชื่อผู้ทำเครื่องหมาย',
        'การค้นหาสถานที่: ข้อความที่คุณพิมพ์ค้นหาถูกส่งผ่านเซิร์ฟเวอร์ของเราไปยัง Google Places เพื่อหาพิกัด และตำแหน่งแผนที่ที่คุณกำลังดูอยู่ใช้ช่วยจัดอันดับผลลัพธ์ เราไม่เก็บข้อความที่ค้นหา เก็บเพียงจำนวนครั้งต่อวันเพื่อจำกัดโควตา',
        'ตำแหน่งขณะปิดแอป: ถ้าคุณอนุญาตตำแหน่งแบบ "ตลอดเวลา" แอปบันทึกเส้นทางและแชร์ตำแหน่งสดต่อได้แม้ปิดแอปหรือปิดหน้าจอ เฉพาะตอนที่คุณกดเริ่มบันทึกเส้นทางหรือเปิดแชร์ตำแหน่ง ระหว่างนั้นมีการแจ้งเตือนค้างบนเครื่อง และปิดได้ทุกเมื่อ ถอนสิทธิ์ได้ในการตั้งค่าระบบ แอปยังใช้งานได้ตอนเปิดแอปอยู่',
        'ตำแหน่งสด: เฉพาะตอนที่คุณเปิดแชร์ในทริปกลุ่ม ระบบเก็บเฉพาะตำแหน่งล่าสุด (เขียนทับทุก 30 วินาที ไม่เก็บประวัติ) หยุดเองหลัง 12 ชั่วโมง และถูกลบเมื่อคุณกด "ไม่แชร์" หรือออกจากทริป',
        'การแจ้งเตือน: แอปเก็บรหัสอุปกรณ์สำหรับการแจ้งเตือน (push token) ของเครื่องที่คุณเข้าสู่ระบบ เพื่อส่งแจ้งเหตุฉุกเฉินจากเพื่อนในทริป ลบออกเมื่อคุณออกจากระบบหรือลบบัญชี การเตือนก่อนออกเดินทางทำงานในเครื่องของคุณเอง ไม่ผ่านเซิร์ฟเวอร์',
        'ปุ่มฉุกเฉิน: เมื่อคุณกดส่ง ระบบเก็บการแจ้งเหตุ (ประเภท ข้อความสั้น ๆ ที่คุณพิมพ์ ตำแหน่ง ณ ตอนนั้น เวลา) และรายชื่อผู้รับทราบ สมาชิกในทริปเดียวกันเห็นได้ ส่งการแจ้งเตือนผ่าน Expo Push Service และ Google Firebase Cloud Messaging ซึ่งเห็นเนื้อหาการแจ้งเตือนเพื่อส่งถึงเครื่องผู้รับ ปุ่มนี้ไม่ได้แจ้งตำรวจหรือหน่วยกู้ภัย',
        'ข้อมูลส่วนใหญ่อยู่ในเครื่องของคุณ และถูกสำรองขึ้นคลาวด์เมื่อคุณเข้าสู่ระบบเท่านั้น',
      ] },
      { h: 'ใครเห็นข้อมูลของคุณ', p: [
        'ทริปเดี่ยว: เห็นได้เฉพาะคุณ',
        'ทริปกลุ่ม: สมาชิกในทริปเห็นเส้นทาง สถานที่ รูป วิดีโอ และตำแหน่งสด (ถ้าเปิดแชร์) ของกันและกัน',
        'ลิงก์สาธารณะ: ถ้าเจ้าของทริปสร้างลิงก์ ใครมีลิงก์ก็ดูสถานที่ รูป วิดีโอ และเส้นทาง (ถ้าเลือก) ได้ จุดเริ่มต้นและจุดจบของเส้นทางถูกซ่อนได้ ตำแหน่งสดไม่แสดงบนลิงก์สาธารณะ เจ้าของยกเลิกลิงก์ได้ทุกเมื่อ',
        'เราไม่ขาย ไม่ให้เช่า และไม่ใช้ข้อมูลของคุณเพื่อโฆษณา',
      ] },
      { h: 'ผู้ให้บริการที่เกี่ยวข้อง', p: [
        'Supabase (ฐานข้อมูลและที่เก็บไฟล์ ภูมิภาคสิงคโปร์), Google (เข้าสู่ระบบ แผนที่ ค้นหาสถานที่ และ Firebase Cloud Messaging สำหรับการแจ้งเตือน), Cloudflare (โฮสต์เว็บไซต์), Expo (ส่งอัปเดตแอปและบริการแจ้งเตือน) ผู้ให้บริการเหล่านี้ประมวลผลข้อมูลตามนโยบายของแต่ละราย',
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
        'Google account: your name, email address and profile picture, used to sign you in and to show your name and picture to members of the same trip. We never receive your password.',
        'A profile picture you upload: kept in private storage, visible only to you and people in a trip with you. You can remove it in the app (the "Me" tab).',
        'Trip data: trip names, GPS routes you record, places, and the photos and videos you add, with their coordinates and times.',
        'Trip plans: the stops the trip owner plans (name, type, coordinates, planned time) and who ticked a stop as reached, and when.',
        'Place search: the text you type is sent through our server to Google Places to find coordinates, and the map area you are viewing helps rank the results. We do not store what you search for, only a count per day to limit the quota.',
        'Location when the app is closed: if you allow location "all the time", the app can keep recording your route and sharing your live location when the app is closed or the screen is off, only after you start recording or turn on sharing. A notification stays visible meanwhile, you can stop at any time, and you can withdraw the permission in the system settings. The app still works while it is open.',
        'Live location: only while you share it in a group trip. Only your latest position is stored (overwritten every 30 seconds, no history); sharing stops by itself after 12 hours and the position is deleted when you stop sharing or leave the trip.',
        'Notifications: the app stores your phone’s notification token (push token) while you are signed in, so friends in a trip can reach you with an emergency alert. It is removed when you sign out or delete your account. Departure reminders run on your own phone, not through our server.',
        'Emergency button: when you send an alert we store it (the kind, the short note you type, your position at that moment, the time) and who acknowledged it. Members of the same trip can see it. The notification is delivered through the Expo Push Service and Google Firebase Cloud Messaging, which see the notification text in order to deliver it. The button does not contact the police or rescue services.',
        'Most data stays on your phone and is backed up to the cloud only when you are signed in.',
      ] },
      { h: 'Who can see your data', p: [
        'Solo trips: only you.',
        'Group trips: trip members see each other’s routes, places, photos, videos and live location (when shared).',
        'Public links: if a trip owner creates one, anyone with the link can see the places, photos, videos and, if chosen, routes. Route starts and ends can be hidden; live locations are never shown. The owner can revoke the link at any time.',
        'We do not sell or rent your data or use it for advertising.',
      ] },
      { h: 'Service providers', p: [
        'Supabase (database and file storage, Singapore region), Google (sign-in, maps, place search and Firebase Cloud Messaging for notifications), Cloudflare (website hosting) and Expo (app updates and the notification service) process data under their own policies.',
      ] },
      { h: 'Deleting your data', p: [
        'Deleting a trip in the app deletes its data and your files from the cloud at the next sync. Leaving a group trip removes you from its members; what you added stays in that trip until its owner deletes it.',
        'You can delete your account directly in the app: Settings → Account & backup → Delete account. This permanently deletes all your data from the cloud, including photos and videos, and any group trips you own. This cannot be undone.',
      ] },
      { h: 'Security', p: ['Data travels over encrypted connections (HTTPS), and the database only lets each person access trips they belong to.'] },
    ],
  },
};

// Terms & Conditions: sections 1-7 are the owner's text. Sections 8-14 (service, account deletion, paid membership,
// Market, emergency button, changes, governing law) were added as standard wording for features that are built or planned;
// have a lawyer review the whole text before the Play Store release.
type TermsSection = Section & { link?: 'privacy' };
const terms: Record<'th' | 'en', { title: string; sections: TermsSection[] }> = {
  th: {
    title: 'ข้อกำหนดและเงื่อนไขการใช้งาน',
    sections: [
      { h: '1. การยอมรับข้อตกลง', p: ['เมื่อคุณสร้างบัญชีหรือใช้แอป WeGang (“แอปพลิเคชัน”) ถือว่าคุณยอมรับข้อตกลงและเงื่อนไขนี้ (“ข้อตกลง”) หากคุณไม่เห็นด้วย กรุณางดใช้แอปนี้'] },
      { h: '2. คุณสมบัติผู้ใช้', p: ['คุณต้องมีอายุ 18 ปีขึ้นไปในการใช้แอป WeGang โดยการใช้แอปฯ คุณยืนยันว่ามีสิทธิ์ทางกฎหมายในการเข้าร่วมข้อตกลงนี้'] },
      { h: '3. บัญชีผู้ใช้และความปลอดภัย', p: ['คุณต้องรับผิดชอบต่อความปลอดภัยของบัญชีผู้ใช้เองทุกประการ หากพบการใช้โดยไม่ได้รับอนุญาต กรุณาแจ้งเราทันที'] },
      { h: '4. การสร้างทริปกลุ่มและเนื้อหาจากผู้ใช้', p: [
        'WeGang อนุญาตให้คุณสร้างหรือเข้าร่วมทริป แชร์ข้อความ สถานที่ และเนื้อหาต่าง ๆ โดยคุณต้องรับผิดชอบต่อสิ่งที่คุณโพสต์ และต้องไม่โพสต์สิ่งผิดกฎหมายหรือรบกวนสิทธิผู้อื่น',
        'คุณเป็นเจ้าของรูป วิดีโอ และข้อมูลที่คุณเพิ่ม และอนุญาตให้ WeGang เก็บและแสดงเนื้อหานั้นให้สมาชิกทริปหรือผู้ที่ได้รับลิงก์จากคุณ เพื่อให้บริการเท่านั้น โปรดขอความยินยอมก่อนแชร์รูปหรือตำแหน่งของผู้อื่น',
      ] },
      { h: '5. ความปลอดภัยและการแชร์ตำแหน่ง', p: ['การแชร์ตำแหน่งและฟีเจอร์ด้านความปลอดภัยจัดทำขึ้นเพื่อความสะดวก ผู้ใช้ต้องรับผิดชอบความปลอดภัยของตนเองในระหว่างการเดินทาง WeGang จะไม่รับผิดชอบต่ออุบัติเหตุหรือความเสียหายที่อาจเกิดขึ้น ตำแหน่ง GPS อาจคลาดเคลื่อน อย่าใช้ WeGang เป็นเครื่องมือนำทางหรือความปลอดภัยเพียงอย่างเดียว'] },
      { h: '6. ความเป็นส่วนตัว', p: ['WeGang เคารพในความเป็นส่วนตัวของคุณ กรุณาอ่านนโยบายความเป็นส่วนตัวเพื่อรายละเอียดการใช้ข้อมูล'], link: 'privacy' },
      { h: '7. กิจกรรมต้องห้าม', p: [
        'คุณตกลงว่าจะไม่ใช้แอปในทางที่ผิด เช่น',
        '• แอบอ้างเป็นผู้อื่น',
        '• โพสต์สแปมหรือเนื้อหาอันตราย',
        '• ติดตามบุคคลอื่นโดยไม่ได้รับความยินยอม',
        '• ละเมิดกฎหมายใด ๆ',
      ] },
      { h: '8. การให้บริการ', p: ['WeGang ให้บริการตามสภาพที่เป็นอยู่ อาจมีการเปลี่ยนแปลง ระงับ หรือหยุดให้บริการบางส่วนหรือทั้งหมดได้ โปรดสำรองข้อมูลสำคัญของคุณ เราไม่รับประกันว่าบริการจะไม่มีข้อผิดพลาดหรือไม่หยุดชะงัก'] },
      { h: '9. การลบบัญชีและการยุติการใช้งาน', p: [
        'คุณลบบัญชีได้ทุกเมื่อในแอป (ตั้งค่า → บัญชีและสำรองข้อมูล → ลบบัญชี) หรือผ่านหน้าลบบัญชีบนเว็บไซต์ การลบจะลบข้อมูลของคุณบนคลาวด์ถาวร รวมถึงทริปกลุ่มที่คุณเป็นเจ้าของ และไม่สามารถกู้คืนได้',
        'เราอาจระงับหรือปิดบัญชีที่ฝ่าฝืนข้อตกลงนี้ หรือที่ใช้งานในทางที่เป็นอันตรายต่อผู้อื่น',
      ] },
      { h: '10. สมาชิกแบบเสียเงินและการชำระเงิน', p: [
        'ฟีเจอร์บางอย่างอาจต้องใช้สมาชิกแบบเสียเงิน (เมื่อเปิดให้บริการ) ราคาและรอบการชำระเงินจะแสดงให้เห็นก่อนคุณยืนยันการซื้อ',
        'การสมัครสมาชิกชำระผ่าน Google Play และต่ออายุอัตโนมัติจนกว่าคุณจะยกเลิกในการตั้งค่าการสมัครสมาชิกของ Google Play การคืนเงินเป็นไปตามนโยบายของ Google Play',
        'เราอาจเปลี่ยนราคาหรือสิทธิ์ของแต่ละแพ็กเกจ โดยจะแจ้งให้ทราบล่วงหน้าตามสมควร',
      ] },
      { h: '11. Market และผู้ขายภายนอก', p: [
        'Market แสดงสินค้าและบริการของผู้ขายหรือพาร์ตเนอร์ภายนอก WeGang ไม่ใช่ผู้ขาย และไม่รับผิดชอบต่อคุณภาพ การจัดส่ง การรับประกัน หรือข้อพิพาท การซื้อขายเป็นข้อตกลงระหว่างคุณกับผู้ขายตามเงื่อนไขของผู้ขาย ลิงก์บางรายการอาจพาไปยังเว็บไซต์ภายนอก',
      ] },
      { h: '12. ปุ่มฉุกเฉินและการแจ้งเตือน', p: [
        'ปุ่มฉุกเฉินส่งการแจ้งเตือนพร้อมตำแหน่งของคุณไปยังสมาชิกในทริปและเจ้าของทริปเท่านั้น ไม่ได้เป็นบริการฉุกเฉิน ไม่ได้แจ้งตำรวจ รถพยาบาล หรือหน่วยกู้ภัย และเราไม่รับประกันว่าการแจ้งเตือนจะถึงหรือมีคนเห็น เพราะขึ้นอยู่กับอินเทอร์เน็ต GPS แบตเตอรี่ และการตั้งค่าการแจ้งเตือนของเครื่อง',
        'หากเกิดเหตุฉุกเฉิน โปรดโทรหาหน่วยงานฉุกเฉินก่อน เช่น 191 (ตำรวจ) หรือ 1669 (เจ็บป่วยฉุกเฉิน) หรือเบอร์ฉุกเฉินของพื้นที่นั้น',
      ] },
      { h: '13. การแก้ไขข้อตกลง', p: ['เราอาจปรับปรุงข้อตกลงนี้เป็นครั้งคราว หากมีการเปลี่ยนแปลงสำคัญ เราจะแจ้งในแอปหรือบนเว็บไซต์ การใช้งานต่อหลังการแจ้งถือว่าคุณยอมรับข้อตกลงที่ปรับปรุงแล้ว'] },
      { h: '14. กฎหมายที่ใช้บังคับและการติดต่อ', p: ['ข้อตกลงนี้อยู่ภายใต้กฎหมายของประเทศไทย หากมีคำถามเกี่ยวกับข้อตกลง ติดต่อเราได้ตามช่องทางด้านล่าง'] },
    ],
  },
  en: {
    title: 'Terms & Conditions',
    sections: [
      { h: '1. Acceptance of Terms', p: ['By creating an account or using WeGang (“the App”), you agree to these Terms & Conditions (“Terms”). If you disagree, please refrain from using the App.'] },
      { h: '2. Eligibility', p: ['You must be at least 18 years old to use WeGang. By using the App, you confirm that you are legally eligible to enter into these Terms.'] },
      { h: '3. Account & Security', p: ['You are responsible for maintaining the confidentiality of your login information and all activities that occur under your account. Notify us immediately if you suspect unauthorized use.'] },
      { h: '4. Group Trips & User Content', p: [
        'WeGang lets you create/join group trips, share messages, locations, and other content. You are responsible for all content you post and must not post anything illegal, inappropriate, or infringe on others’ rights.',
        'You own the photos, videos and data you add, and you allow WeGang to store and show that content to your trip members or the people you give a link to, only to provide the service. Ask for consent before sharing other people’s photos or location.',
      ] },
      { h: '5. Safety & Location Sharing', p: ['Location and safety features are provided for convenience only. Users are solely responsible for their own safety during trips. WeGang is not responsible for any accidents, injuries, or losses that may occur. GPS positions can be inaccurate; do not rely on WeGang alone for navigation or safety.'] },
      { h: '6. Privacy', p: ['We respect your privacy. Please review our Privacy Policy for details about data collection and use.'], link: 'privacy' },
      { h: '7. Prohibited Activities', p: [
        'You agree not to misuse the App, including but not limited to:',
        '• Impersonating others',
        '• Posting spam or malicious content',
        '• Tracking another person without their consent',
        '• Violating any applicable laws',
      ] },
      { h: '8. Service', p: ['WeGang is provided “as is”. We may change, suspend or stop all or part of the service. Please keep backups of anything important. We do not promise that the service will be error-free or uninterrupted.'] },
      { h: '9. Account Deletion & Termination', p: [
        'You can delete your account at any time in the App (Settings → Account & backup → Delete account) or on the account deletion page of our website. Deleting it permanently removes your data from the cloud, including group trips you own, and cannot be undone.',
        'We may suspend or close accounts that break these Terms or are used in a way that harms others.',
      ] },
      { h: '10. Paid Memberships & Payments', p: [
        'Some features may require a paid membership (once offered). Prices and billing periods are shown before you confirm a purchase.',
        'Subscriptions are billed through Google Play and renew automatically until you cancel in your Google Play subscription settings. Refunds follow Google Play’s policy.',
        'We may change prices or what each plan includes, and will give reasonable notice.',
      ] },
      { h: '11. Market & Third-Party Sellers', p: [
        'Market lists products and services from third-party sellers and partners. WeGang is not the seller and is not responsible for quality, delivery, warranty or disputes. A purchase is an agreement between you and the seller under the seller’s terms. Some links lead to external websites.',
      ] },
      { h: '12. Emergency Button & Alerts', p: [
        'The emergency button sends an alert with your location to your trip members and the trip owner only. It is not an emergency service: it does not contact the police, ambulance or rescue services, and we cannot guarantee an alert is delivered or seen, because that depends on internet, GPS, battery and your device’s notification settings.',
        'In an emergency, call the emergency services first, for example 191 (police) or 1669 (medical emergency), or the local emergency number.',
      ] },
      { h: '13. Changes to These Terms', p: ['We may update these Terms from time to time. For important changes we will tell you in the App or on our website. Continuing to use the App after that means you accept the updated Terms.'] },
      { h: '14. Governing Law & Contact', p: ['These Terms are governed by the laws of Thailand. If you have questions about them, contact us using the details below.'] },
    ],
  },
};
const TERMS_UPDATED = '2027-01-02';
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
      <p className="muted">{lang === 'th' ? `ปรับปรุงล่าสุด ${TERMS_UPDATED}` : `Last updated ${TERMS_UPDATED}`}</p>
      {d.sections.map((s) => (
        <section key={s.h}>
          <h2>{s.h}</h2>
          {s.p.map((x) => <p key={x}>{x}</p>)}
          {s.link === 'privacy' && <p><Link to="/privacy">{privacy[lang].title}</Link></p>}
        </section>
      ))}
      <Contact />
    </article>
  );
}
