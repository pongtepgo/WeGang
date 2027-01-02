import type { Session } from '@supabase/supabase-js';
import { APIProvider, Map, Marker, type MapMouseEvent } from '@vis.gl/react-google-maps';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ARTICLE_LIMITS, buildOverpassQuery, fromNominatim, OSM_IMPORT_RULES, OVERPASS_DEFAULT_URL, parseOverpass, THAI_PROVINCES, type OsmImportRow, type OverpassElement, LIMITS, validateArticle, type ArticleError, type ExploreArticle, NOMINATIM_DEFAULT_URL, NOMINATIM_MIN_INTERVAL_MS, nominatimSearchUrl, placeName, validatePlace,
  type ExploreCategory, type NominatimResult, type OsmFill, type PlaceError,
} from '../../../src/lib/explore.ts';
import {
  adminErrorCode, can, deleteArticle, importDrafts, setManyPublished, deletePlace, listAdminArticles, publicCoverUrl, removeCover, saveArticle, setArticlePublished, shrinkCover, uploadCover, grantRole, listAdminPlaces, listAdmins, listCategories, myRoles, revokeRole, ROLES,
  saveCategory, savePlace, setPublished, type AdminPlace, type AdminRow, type Role,
} from '../lib/admin';
import { Markdown } from '../components/Markdown';
import { signIn } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { supabase } from '../lib/supabase';

// Admin page (/admin). Nothing links here; the database decides what each admin may do, this page only follows it.
const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
// Can be pointed at another Nominatim server without touching the code (the OSM operators may ask us to switch).
const OVERPASS_URL = (import.meta.env.VITE_OVERPASS_URL as string | undefined) || OVERPASS_DEFAULT_URL;
const NOMINATIM_URL = (import.meta.env.VITE_NOMINATIM_URL as string | undefined) || NOMINATIM_DEFAULT_URL;
let lastOsmRequest = 0;
const osmCache = new globalThis.Map<string, OsmFill[]>();

/** One search when the admin presses the button; at most one request per second; same query answered from memory. */
async function searchOsm(query: string, lang: 'th' | 'en'): Promise<OsmFill[]> {
  const key = `${lang}|${query.trim().toLowerCase()}`;
  const cached = osmCache.get(key);
  if (cached) return cached;
  const wait = lastOsmRequest + NOMINATIM_MIN_INTERVAL_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastOsmRequest = Date.now();
  // The site sends no Referer by default; the OSM policy asks to identify the site, so send the origin here.
  const res = await fetch(nominatimSearchUrl(NOMINATIM_URL, query, lang), { referrerPolicy: 'strict-origin', headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`nominatim ${res.status}`);
  const results = ((await res.json()) as NominatimResult[]).map(fromNominatim);
  osmCache.set(key, results);
  return results;
}

const TEXT = {
  th: {
    title: 'หน้าแอดมิน', signIn: 'เข้าสู่ระบบด้วย Google', notAdmin: 'บัญชีนี้ไม่มีสิทธิ์แอดมิน', loading: 'กำลังโหลด…', error: 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง',
    tabPlaces: 'สถานที่มีประโยชน์', tabCategories: 'หมวดหมู่', tabAdmins: 'แอดมิน',
    newPlace: '+ เพิ่มสถานที่', search: 'ค้นหา', allCategories: 'ทุกหมวด', published: 'เผยแพร่แล้ว', draft: 'ฉบับร่าง', publish: 'เผยแพร่', unpublish: 'ซ่อน', edit: 'แก้ไข', delete: 'ลบ',
    confirmDelete: 'ลบสถานที่นี้ถาวร?', count: '{n} รายการ', save: 'บันทึก', cancel: 'ยกเลิก', saved: 'บันทึกแล้ว',
    category: 'หมวด', nameTh: 'ชื่อภาษาไทย', nameEn: 'ชื่อภาษาอังกฤษ', location: 'ตำแหน่ง (คลิกบนแผนที่ หรือวาง "lat, lng")', clearLocation: 'ไม่มีตำแหน่ง',
    phones: 'เบอร์โทร (คั่นด้วยจุลภาค สูงสุด 5 เบอร์)', address: 'ที่อยู่', hours: 'เวลาเปิด', url: 'ลิงก์ (https://…)', note: 'หมายเหตุ', verifiedAt: 'วันที่ตรวจสอบข้อมูลล่าสุด',
    verifyHint: 'ใส่วันที่เมื่อคุณตรวจข้อมูลกับแหล่งทางการแล้ว (เบอร์ฉุกเฉินต้องตรวจทุกครั้ง)', mapMissing: 'ยังไม่ได้ตั้ง Google Maps key กรอกพิกัดเองได้',
    err: { category: 'เลือกหมวด', name: 'ใส่ชื่ออย่างน้อยหนึ่งภาษา', location: 'ตำแหน่งไม่ถูกต้อง', phones: 'เบอร์โทรไม่ถูกต้อง (ตัวเลข + - เว้นวรรค 3–20 ตัว สูงสุด 5 เบอร์)', url: 'ลิงก์ต้องขึ้นต้นด้วย https://', length: 'ข้อความยาวเกินไป', verified: 'วันที่ไม่ถูกต้อง' } as Record<PlaceError, string>,
    osmSearch: 'ค้นหาจาก OpenStreetMap', osmPlaceholder: 'ชื่อสถานที่ เช่น โรงพยาบาลสระบุรี', osmButton: 'ค้นหา', osmSearching: 'กำลังค้นหา…', osmNone: 'ไม่พบใน OpenStreetMap ลองคำอื่น หรือกรอกเอง', osmFailed: 'ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง', osmUse: 'ใช้ข้อมูลนี้', osmFilled: 'เติมข้อมูลจาก OpenStreetMap แล้ว ตรวจและแก้ไขได้ก่อนบันทึก', osmAttribution: 'ข้อมูล © ผู้ร่วมพัฒนา OpenStreetMap', osmDuplicate: 'สถานที่นี้จาก OpenStreetMap มีอยู่ในรายการแล้ว', osmNoPhone: 'ไม่มีเบอร์โทร', osmFromSource: 'มาจาก OpenStreetMap',
    tabImport: 'นำเข้าจาก OSM', province: 'จังหวัด', importKinds: 'ประเภทสถานที่', importSearch: 'ค้นหาใน OpenStreetMap', importSearching: 'กำลังค้นหา (อาจใช้เวลาถึง 1 นาที)…',
    importNoArea: 'ไม่พบเขตจังหวัดนี้ใน OpenStreetMap', importFound: 'พบ {n} แห่ง (นำเข้าแล้ว {done} แห่ง)', importNone: 'ไม่พบสถานที่ตามประเภทที่เลือก', importFailed: 'ค้นหาไม่สำเร็จ บริการอาจยุ่งอยู่ ลองใหม่ภายหลัง',
    importSelected: 'นำเข้า {n} รายการที่เลือกเป็นฉบับร่าง', importDone: 'นำเข้าแล้ว {n} รายการ เป็นฉบับร่าง ตรวจและเผยแพร่ได้ที่แท็บสถานที่มีประโยชน์', importAlready: 'นำเข้าแล้ว', importNoName: 'ไม่มีชื่อ (ข้าม)',
    selectAll: 'เลือกทั้งหมด', selectNone: 'ไม่เลือก', importNote: 'ข้อมูลที่นำเข้าใช้สัญญาอนุญาต ODbL ของ OpenStreetMap: แอปแสดงที่มา และเปิดให้ดาวน์โหลดที่หน้า /open-data',
    publishSelected: 'เผยแพร่ {n} รายการที่เลือก', hideSelected: 'ซ่อน {n} รายการที่เลือก', onlyDrafts: 'เฉพาะฉบับร่าง', onlyOsm: 'เฉพาะจาก OSM',
    tabNews: 'ข่าวสาร', kindLabel: 'ประเภท', newArticle: '+ เขียนบทความ', kindNews: 'ข่าวสาร', kindIdea: 'แนะนำที่เที่ยว', pinned: 'ปักหมุด', expires: 'หมดอายุหลังวันที่ (ไม่บังคับ)', expired: 'หมดอายุแล้ว',
    titleTh: 'หัวข้อภาษาไทย (บังคับ)', titleEn: 'หัวข้อภาษาอังกฤษ (ไม่บังคับ)', bodyTh: 'เนื้อหาภาษาไทย (บังคับ)', bodyEn: 'เนื้อหาภาษาอังกฤษ (ไม่บังคับ)', preview: 'ตัวอย่างที่ผู้ใช้จะเห็น',
    mdHelp: 'จัดรูปแบบได้: # หัวข้อใหญ่  ## หัวข้อรอง  **ตัวหนา**  - รายการ  [ข้อความ](https://ลิงก์)', sourceUrl: 'ลิงก์แหล่งข่าวต้นฉบับ (https://…)', cover: 'รูปปก (ระบบย่อให้ไม่เกิน 1600 px และ 2 MB)', removeCover: 'เอารูปออก', coverTooLarge: 'ย่อรูปให้ต่ำกว่า 2 MB ไม่ได้ ลองรูปอื่น',
    ideaLocation: 'ตำแหน่งของที่เที่ยว (ไม่บังคับ)', confirmDeleteArticle: 'ลบบทความนี้ถาวร?',
    artErr: { kind: 'เลือกประเภท', title: 'ใส่หัวข้อภาษาไทย', body: 'ใส่เนื้อหาภาษาไทย', length: 'ข้อความยาวเกินไป', url: 'ลิงก์ต้องขึ้นต้นด้วย https://', location: 'ตำแหน่งไม่ถูกต้อง', expires: 'วันที่ไม่ถูกต้อง' } as Record<ArticleError, string>,
    catName: 'ชื่อ (ไทย / อังกฤษ)', icon: 'ไอคอน (ชื่อจาก lucide.dev เช่น hospital)', color: 'สี', order: 'ลำดับ', active: 'แสดงในแอป', newCategory: '+ เพิ่มหมวด',
    adminsIntro: 'เพิ่มแอดมินด้วยอีเมลของบัญชี Google ที่เคยเข้าสู่ระบบแอปหรือเว็บ WeGang แล้ว', email: 'อีเมล', add: 'เพิ่ม', remove: 'เอาออก',
    roles: { super: 'แอดมินใหญ่ (ทุกอย่าง)', places: 'สถานที่มีประโยชน์', news: 'ข่าวสาร', market: 'Market (เฟส 9)', members: 'สมาชิก (เฟส 9)' } as Record<Role, string>,
    adminErr: { not_allowed: 'ไม่มีสิทธิ์', no_such_user: 'ไม่พบบัญชีนี้ ต้องเข้าสู่ระบบ WeGang อย่างน้อยหนึ่งครั้งก่อน', bad_role: 'บทบาทไม่ถูกต้อง', last_super: 'ต้องมีแอดมินใหญ่อย่างน้อย 1 คน', generic: 'ทำไม่สำเร็จ' } as Record<string, string>,
    confirmRevoke: 'เอาสิทธิ์ "{role}" ของ {email} ออก?',
  },
  en: {
    title: 'Admin', signIn: 'Sign in with Google', notAdmin: 'This account is not an admin.', loading: 'Loading…', error: 'Something went wrong. Try again.',
    tabPlaces: 'Useful places', tabCategories: 'Categories', tabAdmins: 'Admins',
    newPlace: '+ Add a place', search: 'Search', allCategories: 'All categories', published: 'Published', draft: 'Draft', publish: 'Publish', unpublish: 'Hide', edit: 'Edit', delete: 'Delete',
    confirmDelete: 'Delete this place for good?', count: '{n} places', save: 'Save', cancel: 'Cancel', saved: 'Saved',
    category: 'Category', nameTh: 'Thai name', nameEn: 'English name', location: 'Location (click the map, or paste "lat, lng")', clearLocation: 'No location',
    phones: 'Phone numbers (comma separated, up to 5)', address: 'Address', hours: 'Opening hours', url: 'Link (https://…)', note: 'Note', verifiedAt: 'Details last checked on',
    verifyHint: 'Set the date once you have checked the details against an official source (always for emergency numbers).', mapMissing: 'No Google Maps key; type the coordinates instead.',
    err: { category: 'Choose a category', name: 'Enter a name in at least one language', location: 'The location is not valid', phones: 'A phone number is not valid (digits, + - spaces, 3–20 characters, up to 5)', url: 'The link must start with https://', length: 'A text is too long', verified: 'The date is not valid' } as Record<PlaceError, string>,
    osmSearch: 'Search OpenStreetMap', osmPlaceholder: 'Place name, e.g. Saraburi Hospital', osmButton: 'Search', osmSearching: 'Searching…', osmNone: 'Not found in OpenStreetMap. Try other words, or fill it in yourself.', osmFailed: 'The search did not work. Try again.', osmUse: 'Use this', osmFilled: 'Filled in from OpenStreetMap. Check and edit before saving.', osmAttribution: 'Data © OpenStreetMap contributors', osmDuplicate: 'This OpenStreetMap place is already in the list.', osmNoPhone: 'no phone', osmFromSource: 'From OpenStreetMap',
    tabImport: 'Import from OSM', province: 'Province', importKinds: 'Kinds of places', importSearch: 'Search OpenStreetMap', importSearching: 'Searching (can take up to a minute)…',
    importNoArea: 'This province was not found in OpenStreetMap', importFound: '{n} found ({done} already imported)', importNone: 'No places of the chosen kinds', importFailed: 'The search did not work; the service may be busy. Try again later.',
    importSelected: 'Import {n} selected as drafts', importDone: '{n} imported as drafts. Check and publish them in Useful places.', importAlready: 'Imported', importNoName: 'No name (skipped)',
    selectAll: 'Select all', selectNone: 'Select none', importNote: 'Imported data is under the OpenStreetMap ODbL licence: the app shows the source and /open-data offers it for download.',
    publishSelected: 'Publish {n} selected', hideSelected: 'Hide {n} selected', onlyDrafts: 'Drafts only', onlyOsm: 'From OSM only',
    tabNews: 'News', kindLabel: 'Kind', newArticle: '+ Write an article', kindNews: 'News', kindIdea: 'Place idea', pinned: 'Pinned', expires: 'Expires after (optional)', expired: 'Expired',
    titleTh: 'Thai title (required)', titleEn: 'English title (optional)', bodyTh: 'Thai text (required)', bodyEn: 'English text (optional)', preview: 'What people will see',
    mdHelp: 'Formatting: # big heading  ## heading  **bold**  - list item  [text](https://link)', sourceUrl: 'Original source link (https://…)', cover: 'Cover picture (shrunk to at most 1600 px and 2 MB)', removeCover: 'Remove picture', coverTooLarge: 'Could not get this picture under 2 MB. Try another one.',
    ideaLocation: 'Location of the place (optional)', confirmDeleteArticle: 'Delete this article for good?',
    artErr: { kind: 'Choose a kind', title: 'Enter a Thai title', body: 'Enter the Thai text', length: 'A text is too long', url: 'The link must start with https://', location: 'The location is not valid', expires: 'The date is not valid' } as Record<ArticleError, string>,
    catName: 'Name (Thai / English)', icon: 'Icon (a name from lucide.dev, e.g. hospital)', color: 'Colour', order: 'Order', active: 'Shown in the app', newCategory: '+ Add a category',
    adminsIntro: 'Add an admin by the email of a Google account that has signed in to the WeGang app or website before.', email: 'Email', add: 'Add', remove: 'Remove',
    roles: { super: 'Super admin (everything)', places: 'Useful places', news: 'News', market: 'Market (phase 9)', members: 'Members (phase 9)' } as Record<Role, string>,
    adminErr: { not_allowed: 'Not allowed', no_such_user: 'No such account. They must sign in to WeGang once first.', bad_role: 'Unknown role', last_super: 'There must be at least one super admin', generic: 'That did not work' } as Record<string, string>,
    confirmRevoke: 'Remove "{role}" from {email}?',
  },
};
type Text = (typeof TEXT)['th'];
const fill = (s: string, vars: Record<string, string | number>) => Object.entries(vars).reduce((acc, [k, v]) => acc.split(`{${k}}`).join(String(v)), s);

export function Admin({ session }: { session: Session | null | undefined }) {
  const { lang } = useI18n();
  const L = TEXT[lang];
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [tab, setTab] = useState<'places' | 'categories' | 'import' | 'news' | 'admins'>('places');
  useEffect(() => {
    if (!supabase || !session) return;
    myRoles(supabase).then(setRoles, () => setRoles([]));
  }, [session]);
  if (!supabase) return <p className="panel">{L.error}</p>;
  if (session === undefined) return <p className="panel muted">{L.loading}</p>;
  if (!session) {
    return (
      <div className="panel">
        <h1>{L.title}</h1>
        <button className="primary" onClick={signIn}>{L.signIn}</button>
      </div>
    );
  }
  if (roles === null) return <p className="panel muted">{L.loading}</p>;
  if (roles.length === 0) return <p className="panel">{L.notAdmin}</p>;
  const tabs = [
    ...(can(roles, 'places') ? (['places', 'categories', 'import'] as const) : []),
    ...(can(roles, 'news') ? (['news'] as const) : []),
    ...(roles.includes('super') ? (['admins'] as const) : []),
  ];
  const current = tabs.includes(tab as never) ? tab : tabs[0];
  return (
    <div className="admin">
      <div className="admin-head">
        <h1>{L.title}</h1>
        <span className="muted">{session.user.email} · {roles.map((r) => L.roles[r]).join(', ')}</span>
      </div>
      <div className="admin-tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t} role="tab" aria-selected={current === t} className={current === t ? 'on' : ''} onClick={() => setTab(t)}>
            {t === 'places' ? L.tabPlaces : t === 'categories' ? L.tabCategories : t === 'import' ? L.tabImport : t === 'news' ? L.tabNews : L.tabAdmins}
          </button>
        ))}
      </div>
      {current === 'places' && <PlacesAdmin L={L} userId={session.user.id} />}
      {current === 'categories' && <CategoriesAdmin L={L} />}
      {current === 'import' && <ImportAdmin L={L} userId={session.user.id} />}
      {current === 'news' && <NewsAdmin L={L} userId={session.user.id} />}
      {current === 'admins' && <AdminsAdmin L={L} myId={session.user.id} />}
      {tabs.length === 0 && <p className="panel muted">{L.roles[roles[0]]}</p>}
    </div>
  );
}

// ─── places ────────────────────────────────────────────────────────────────────────────────────────
type Draft = { id: string | null; osmId: string | null; categoryId: string; nameTh: string; nameEn: string; lat: number | null; lng: number | null; coord: string; phones: string; address: string; hours: string; url: string; note: string; verifiedAt: string };
const emptyDraft = (categoryId: string): Draft => ({ id: null, osmId: null, categoryId, nameTh: '', nameEn: '', lat: null, lng: null, coord: '', phones: '', address: '', hours: '', url: '', note: '', verifiedAt: '' });
const draftOf = (p: AdminPlace): Draft => ({
  id: p.id, osmId: (p as AdminPlace & { osm_id?: string | null }).osm_id ?? null, categoryId: p.category_id, nameTh: p.name_th ?? '', nameEn: p.name_en ?? '', lat: p.lat, lng: p.lng,
  coord: p.lat !== null && p.lng !== null ? `${p.lat}, ${p.lng}` : '', phones: p.phones.join(', '), address: p.address, hours: p.hours,
  url: p.url ?? '', note: p.note, verifiedAt: p.verified_at ?? '',
});

function PlacesAdmin({ L, userId }: { L: Text; userId: string }) {
  const { lang } = useI18n();
  const [categories, setCategories] = useState<ExploreCategory[]>([]);
  const [places, setPlaces] = useState<AdminPlace[] | null>(null);
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [onlyDrafts, setOnlyDrafts] = useState(false);
  const [onlyOsm, setOnlyOsm] = useState(false);
  const load = useCallback(async () => {
    try {
      const [c, p] = await Promise.all([listCategories(supabase!), listAdminPlaces(supabase!)]);
      setCategories(c);
      setPlaces(p);
    } catch {
      setError(L.error);
    }
  }, [L]);
  useEffect(() => {
    void load();
  }, [load]);
  const byId = useMemo(() => new globalThis.Map(categories.map((c) => [c.id, c])), [categories]);
  const shown = (places ?? [])
    .filter((p) => !filter || p.category_id === filter)
    .filter((p) => (!onlyDrafts || !p.published) && (!onlyOsm || p.source === 'osm'))
    .filter((p) => !query || [p.name_th, p.name_en, p.address, ...p.phones].some((v) => (v ?? '').toLowerCase().includes(query.toLowerCase())));

  async function act(fn: () => Promise<void>) {
    setError('');
    try {
      await fn();
      await load();
    } catch {
      setError(L.error);
    }
  }

  if (draft) return <PlaceForm L={L} draft={draft} categories={categories} onCancel={() => setDraft(null)} onSaved={async () => { setDraft(null); await load(); }} userId={userId} />;
  return (
    <section className="panel wide">
      <div className="admin-toolbar">
        <button className="primary" onClick={() => setDraft(emptyDraft(filter || categories[0]?.id || ''))}>{L.newPlace}</button>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={L.category}>
          <option value="">{L.allCategories}</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{lang === 'th' ? c.name_th : c.name_en}</option>)}
        </select>
        <input type="search" placeholder={L.search} value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="inline"><input type="checkbox" checked={onlyDrafts} onChange={(e) => setOnlyDrafts(e.target.checked)} /> {L.onlyDrafts}</label>
        <label className="inline"><input type="checkbox" checked={onlyOsm} onChange={(e) => setOnlyOsm(e.target.checked)} /> {L.onlyOsm}</label>
        <span className="muted">{fill(L.count, { n: shown.length })}</span>
      </div>
      <div className="admin-toolbar">
        <button onClick={() => setSelected(new Set(shown.map((p) => p.id)))}>{L.selectAll}</button>
        <button onClick={() => setSelected(new Set())}>{L.selectNone}</button>
        <button disabled={selected.size === 0} onClick={() => act(async () => { await setManyPublished(supabase!, [...selected], true); setSelected(new Set()); })}>{fill(L.publishSelected, { n: selected.size })}</button>
        <button disabled={selected.size === 0} onClick={() => act(async () => { await setManyPublished(supabase!, [...selected], false); setSelected(new Set()); })}>{fill(L.hideSelected, { n: selected.size })}</button>
      </div>
      {error && <p className="error">{error}</p>}
      {!places && <p className="muted">{L.loading}</p>}
      <table className="admin-table">
        <tbody>
          {shown.map((p) => (
            <tr key={p.id}>
              <td><input type="checkbox" aria-label={placeName(p, lang)} checked={selected.has(p.id)} onChange={(e) => setSelected((cur) => { const next = new Set(cur); if (e.target.checked) next.add(p.id); else next.delete(p.id); return next; })} /></td>
              <td><span className={p.published ? 'tag ok' : 'tag'}>{p.published ? L.published : L.draft}</span></td>
              <td>
                <strong>{placeName(p, lang)}</strong>
                <div className="muted small">{[byId.get(p.category_id) ? (lang === 'th' ? byId.get(p.category_id)!.name_th : byId.get(p.category_id)!.name_en) : '', p.phones.join(', '), p.verified_at ? `✓ ${p.verified_at}` : ''].filter(Boolean).join(' · ')}</div>
              </td>
              <td className="row-buttons">
                <button onClick={() => setDraft(draftOf(p))}>{L.edit}</button>
                <button onClick={() => act(() => setPublished(supabase!, p.id, !p.published))}>{p.published ? L.unpublish : L.publish}</button>
                <button className="link danger-text" onClick={() => window.confirm(L.confirmDelete) && act(() => deletePlace(supabase!, p.id))}>{L.delete}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function parseCoord(text: string): { lat: number; lng: number } | null {
  const m = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
}

function PlaceForm({ L, draft: initial, categories, onCancel, onSaved, userId }: { L: Text; draft: Draft; categories: ExploreCategory[]; onCancel: () => void; onSaved: () => void; userId: string }) {
  const { lang } = useI18n();
  const [d, setD] = useState(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<Draft>) => setD((cur) => ({ ...cur, ...patch }));
  const [osmQuery, setOsmQuery] = useState('');
  const [osmResults, setOsmResults] = useState<OsmFill[] | null>(null);
  const [osmBusy, setOsmBusy] = useState(false);
  const [osmNote, setOsmNote] = useState('');
  const [mapKey, setMapKey] = useState(0);
  async function runOsm() {
    if (osmQuery.trim().length < 2 || osmBusy) return;
    setOsmBusy(true);
    setOsmNote('');
    try {
      const results = await searchOsm(osmQuery, lang);
      setOsmResults(results);
      if (results.length === 0) setOsmNote(L.osmNone);
    } catch {
      setOsmResults(null);
      setOsmNote(L.osmFailed);
    } finally {
      setOsmBusy(false);
    }
  }
  // Fills the form; every field stays editable. Empty OSM fields do not wipe what the admin already typed.
  function applyOsm(f: OsmFill) {
    setD((cur) => ({
      ...cur,
      osmId: f.osmId,
      nameTh: f.nameTh || cur.nameTh,
      nameEn: f.nameEn || cur.nameEn,
      lat: f.lat ?? cur.lat,
      lng: f.lng ?? cur.lng,
      coord: f.lat !== null && f.lng !== null ? `${f.lat}, ${f.lng}` : cur.coord,
      phones: f.phones.length ? f.phones.join(', ') : cur.phones,
      address: f.address || cur.address,
      hours: f.hours || cur.hours,
      url: f.url || cur.url,
    }));
    setOsmResults(null);
    setOsmNote(L.osmFilled);
    setMapKey((k) => k + 1); // re-centre the map on the new pin
  }
  function setCoordText(coord: string) {
    const c = parseCoord(coord);
    set({ coord, lat: c?.lat ?? null, lng: c?.lng ?? null });
  }
  function pick(e: MapMouseEvent) {
    const ll = e.detail.latLng;
    if (ll) set({ lat: Number(ll.lat.toFixed(6)), lng: Number(ll.lng.toFixed(6)), coord: `${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}` });
  }
  async function save() {
    if (d.coord.trim() && !parseCoord(d.coord)) return setError(L.err.location);
    const r = validatePlace({ categoryId: d.categoryId, nameTh: d.nameTh, nameEn: d.nameEn, lat: d.lat, lng: d.lng, phones: d.phones.split(','), address: d.address, hours: d.hours, url: d.url, note: d.note, verifiedAt: d.verifiedAt });
    if (!r.ok) return setError(L.err[r.error]);
    setSaving(true);
    setError('');
    try {
      await savePlace(supabase!, d.id, { ...r.row, source: d.osmId ? 'osm' : 'admin', osm_id: d.osmId }, userId);
      onSaved();
    } catch (e) {
      setError((e as { code?: string })?.code === '23505' ? L.osmDuplicate : L.error);
      setSaving(false);
    }
  }
  const center = d.lat !== null && d.lng !== null ? { lat: d.lat, lng: d.lng } : { lat: 13.75, lng: 100.5 };
  return (
    <section className="panel wide admin-form">
      <div className="osm-search">
        <strong>{L.osmSearch}</strong>
        <div className="row-buttons">
          <input value={osmQuery} onChange={(e) => setOsmQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && runOsm()} placeholder={L.osmPlaceholder} />
          <button type="button" onClick={runOsm} disabled={osmBusy || osmQuery.trim().length < 2}>{osmBusy ? L.osmSearching : L.osmButton}</button>
        </div>
        {osmResults && osmResults.length > 0 && (
          <ul className="osm-results">
            {osmResults.map((f, i) => (
              <li key={f.osmId ?? i}>
                <div>
                  <strong>{f.nameTh || f.nameEn || f.address}</strong>
                  <div className="muted small">{[f.nameTh && f.nameEn ? f.nameEn : '', f.address, f.phones.join(', ') || L.osmNoPhone].filter(Boolean).join(' · ')}</div>
                </div>
                <button type="button" onClick={() => applyOsm(f)}>{L.osmUse}</button>
              </li>
            ))}
          </ul>
        )}
        {osmNote && <p className="muted small">{osmNote}</p>}
        <p className="muted small"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{L.osmAttribution}</a></p>
      </div>
      {d.osmId && <p className="muted small">{L.osmFromSource}: {d.osmId}</p>}
      <label>{L.category}
        <select value={d.categoryId} onChange={(e) => set({ categoryId: e.target.value })}>
          {categories.map((c) => <option key={c.id} value={c.id}>{lang === 'th' ? c.name_th : c.name_en}</option>)}
        </select>
      </label>
      <div className="two">
        <label>{L.nameTh}<input value={d.nameTh} maxLength={LIMITS.name} onChange={(e) => set({ nameTh: e.target.value })} /></label>
        <label>{L.nameEn}<input value={d.nameEn} maxLength={LIMITS.name} onChange={(e) => set({ nameEn: e.target.value })} /></label>
      </div>
      <label>{L.location}
        <div className="row-buttons">
          <input value={d.coord} onChange={(e) => setCoordText(e.target.value)} placeholder="13.7563, 100.5018" />
          <button type="button" onClick={() => set({ coord: '', lat: null, lng: null })}>{L.clearLocation}</button>
        </div>
      </label>
      {API_KEY ? (
        <div className="admin-map">
          <APIProvider apiKey={API_KEY}>
            <Map key={mapKey} defaultCenter={center} defaultZoom={d.lat !== null ? 14 : 6} gestureHandling="greedy" onClick={pick}>
              {d.lat !== null && d.lng !== null && <Marker position={{ lat: d.lat, lng: d.lng }} />}
            </Map>
          </APIProvider>
        </div>
      ) : (
        <p className="muted">{L.mapMissing}</p>
      )}
      <label>{L.phones}<input value={d.phones} onChange={(e) => set({ phones: e.target.value })} placeholder="1669, 02-123 4567" /></label>
      <label>{L.address}<input value={d.address} maxLength={LIMITS.address} onChange={(e) => set({ address: e.target.value })} /></label>
      <label>{L.hours}<input value={d.hours} maxLength={LIMITS.hours} onChange={(e) => set({ hours: e.target.value })} /></label>
      <label>{L.url}<input value={d.url} maxLength={LIMITS.url} onChange={(e) => set({ url: e.target.value })} /></label>
      <label>{L.note}<textarea value={d.note} maxLength={LIMITS.note} onChange={(e) => set({ note: e.target.value })} /></label>
      <label>{L.verifiedAt}<input type="date" value={d.verifiedAt} onChange={(e) => set({ verifiedAt: e.target.value })} /></label>
      <p className="muted small">{L.verifyHint}</p>
      {error && <p className="error">{error}</p>}
      <div className="row-buttons">
        <button className="primary" onClick={save} disabled={saving}>{L.save}</button>
        <button onClick={onCancel}>{L.cancel}</button>
      </div>
    </section>
  );
}

// ─── categories ────────────────────────────────────────────────────────────────────────────────────
function CategoriesAdmin({ L }: { L: Text }) {
  const [rows, setRows] = useState<ExploreCategory[] | null>(null);
  const [error, setError] = useState('');
  const [savedId, setSavedId] = useState<string | null>(null);
  const load = useCallback(() => listCategories(supabase!).then(setRows, () => setError(L.error)), [L]);
  useEffect(() => {
    void load();
  }, [load]);
  const edit = (id: string, patch: Partial<ExploreCategory>) => setRows((cur) => cur?.map((r) => (r.id === id ? { ...r, ...patch } : r)) ?? null);
  async function save(r: ExploreCategory) {
    setError('');
    try {
      await saveCategory(supabase!, r.id.startsWith('new-') ? null : r.id, {
        name_th: r.name_th.trim(), name_en: r.name_en.trim(), icon: r.icon.trim() || 'map-pin', color: r.color, position: Number(r.position) || 0, is_active: r.is_active,
      });
      setSavedId(r.id);
      await load();
    } catch {
      setError(L.error);
    }
  }
  return (
    <section className="panel wide">
      {error && <p className="error">{error}</p>}
      {!rows && <p className="muted">{L.loading}</p>}
      <table className="admin-table">
        <thead><tr><th>{L.catName}</th><th>{L.icon}</th><th>{L.color}</th><th>{L.order}</th><th>{L.active}</th><th /></tr></thead>
        <tbody>
          {rows?.map((r) => (
            <tr key={r.id}>
              <td><input value={r.name_th} maxLength={LIMITS.categoryName} onChange={(e) => edit(r.id, { name_th: e.target.value })} /><input value={r.name_en} maxLength={LIMITS.categoryName} onChange={(e) => edit(r.id, { name_en: e.target.value })} /></td>
              <td><input value={r.icon} onChange={(e) => edit(r.id, { icon: e.target.value })} /></td>
              <td><input type="color" value={r.color} onChange={(e) => edit(r.id, { color: e.target.value })} /></td>
              <td><input type="number" value={r.position} onChange={(e) => edit(r.id, { position: Number(e.target.value) })} style={{ width: 64 }} /></td>
              <td><input type="checkbox" checked={r.is_active} onChange={(e) => edit(r.id, { is_active: e.target.checked })} /></td>
              <td><button onClick={() => save(r)}>{savedId === r.id ? L.saved : L.save}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button onClick={() => setRows((cur) => [...(cur ?? []), { id: `new-${Date.now()}`, key: null, name_th: '', name_en: '', icon: 'map-pin', color: '#253C59', position: (cur?.length ?? 0), is_active: true }])}>{L.newCategory}</button>
    </section>
  );
}

// ─── admins ────────────────────────────────────────────────────────────────────────────────────────
function AdminsAdmin({ L, myId }: { L: Text; myId: string }) {
  const [rows, setRows] = useState<AdminRow[] | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('places');
  const [error, setError] = useState('');
  const load = useCallback(() => listAdmins(supabase!).then(setRows, (e) => setError(L.adminErr[adminErrorCode(e)])), [L]);
  useEffect(() => {
    void load();
  }, [load]);
  async function act(fn: () => Promise<void>) {
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError(L.adminErr[adminErrorCode(e)]);
    }
  }
  return (
    <section className="panel wide">
      <p className="muted">{L.adminsIntro}</p>
      <div className="admin-toolbar">
        <input type="email" placeholder={L.email} value={email} onChange={(e) => setEmail(e.target.value)} />
        <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => <option key={r} value={r}>{L.roles[r]}</option>)}
        </select>
        <button className="primary" disabled={!email.trim()} onClick={() => act(async () => { await grantRole(supabase!, email, role); setEmail(''); })}>{L.add}</button>
      </div>
      {error && <p className="error">{error}</p>}
      {!rows && !error && <p className="muted">{L.loading}</p>}
      <table className="admin-table">
        <tbody>
          {rows?.map((a) => (
            <tr key={a.user_id}>
              <td><strong>{a.display_name || a.email}</strong><div className="muted small">{a.email}{a.user_id === myId ? ' (you)' : ''}</div></td>
              <td className="row-buttons">
                {a.roles.map((r) => (
                  <span key={r} className="tag">
                    {L.roles[r]}{' '}
                    <button className="link" aria-label={L.remove} onClick={() => window.confirm(fill(L.confirmRevoke, { role: L.roles[r], email: a.email })) && act(() => revokeRole(supabase!, a.user_id, r))}>×</button>
                  </span>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

// ─── news ──────────────────────────────────────────────────────────────────────────────────────────
type ArticleDraft = {
  id: string; isNew: boolean; kind: 'news' | 'idea'; titleTh: string; titleEn: string; bodyTh: string; bodyEn: string; sourceUrl: string;
  coord: string; lat: number | null; lng: number | null; pinned: boolean; expiresAt: string; coverPath: string | null; newCover: Blob | null; newCoverUrl: string | null;
};
const newArticle = (): ArticleDraft => ({
  id: crypto.randomUUID(), isNew: true, kind: 'news', titleTh: '', titleEn: '', bodyTh: '', bodyEn: '', sourceUrl: '', coord: '', lat: null, lng: null,
  pinned: false, expiresAt: '', coverPath: null, newCover: null, newCoverUrl: null,
});
/** The date part, in Thai time, of a stored expiry (stored as the end of that day). */
const expiryDate = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 7 * 3600_000).toISOString().slice(0, 10) : '');
const articleDraftOf = (a: ExploreArticle): ArticleDraft => ({
  id: a.id, isNew: false, kind: a.kind, titleTh: a.title_th, titleEn: a.title_en ?? '', bodyTh: a.body_th, bodyEn: a.body_en ?? '', sourceUrl: a.source_url ?? '',
  coord: a.lat !== null && a.lng !== null ? `${a.lat}, ${a.lng}` : '', lat: a.lat, lng: a.lng, pinned: a.pinned, expiresAt: expiryDate(a.expires_at),
  coverPath: a.cover_path, newCover: null, newCoverUrl: null,
});

function NewsAdmin({ L, userId }: { L: Text; userId: string }) {
  const [rows, setRows] = useState<ExploreArticle[] | null>(null);
  const [draft, setDraft] = useState<ArticleDraft | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => listAdminArticles(supabase!).then(setRows, () => setError(L.error)), [L]);
  useEffect(() => {
    void load();
  }, [load]);
  async function act(fn: () => Promise<void>) {
    setError('');
    try {
      await fn();
      await load();
    } catch {
      setError(L.error);
    }
  }
  if (draft) return <ArticleForm L={L} initial={draft} userId={userId} onCancel={() => setDraft(null)} onSaved={async () => { setDraft(null); await load(); }} />;
  const now = Date.now();
  return (
    <section className="panel wide">
      <div className="admin-toolbar">
        <button className="primary" onClick={() => setDraft(newArticle())}>{L.newArticle}</button>
      </div>
      {error && <p className="error">{error}</p>}
      {!rows && <p className="muted">{L.loading}</p>}
      <table className="admin-table">
        <tbody>
          {rows?.map((a) => {
            const expired = a.expires_at !== null && Date.parse(a.expires_at) <= now;
            return (
              <tr key={a.id}>
                <td>
                  <span className={a.published && !expired ? 'tag ok' : 'tag'}>{expired ? L.expired : a.published ? L.published : L.draft}</span>
                  {a.pinned && <span className="tag">📌 {L.pinned}</span>}
                </td>
                <td>
                  <strong>{a.title_th}</strong>
                  <div className="muted small">{[a.kind === 'idea' ? L.kindIdea : L.kindNews, a.published_at ? a.published_at.slice(0, 10) : '', a.expires_at ? `→ ${expiryDate(a.expires_at)}` : ''].filter(Boolean).join(' · ')}</div>
                </td>
                <td className="row-buttons">
                  <button onClick={() => setDraft(articleDraftOf(a))}>{L.edit}</button>
                  <button onClick={() => act(() => setArticlePublished(supabase!, a.id, !a.published))}>{a.published ? L.unpublish : L.publish}</button>
                  <button className="link danger-text" onClick={() => window.confirm(L.confirmDeleteArticle) && act(() => deleteArticle(supabase!, a))}>{L.delete}</button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function ArticleForm({ L, initial, userId, onCancel, onSaved }: { L: Text; initial: ArticleDraft; userId: string; onCancel: () => void; onSaved: () => void }) {
  const [d, setD] = useState(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [previewLang, setPreviewLang] = useState<'th' | 'en'>('th');
  const set = (patch: Partial<ArticleDraft>) => setD((cur) => ({ ...cur, ...patch }));
  const existingCover = publicCoverUrl(supabase!, d.coverPath);
  async function pickCover(file: File | undefined) {
    if (!file) return;
    setError('');
    try {
      const blob = await shrinkCover(file);
      if (d.newCoverUrl) URL.revokeObjectURL(d.newCoverUrl);
      set({ newCover: blob, newCoverUrl: URL.createObjectURL(blob) });
    } catch {
      setError(L.coverTooLarge);
    }
  }
  async function save() {
    if (d.coord.trim() && !parseCoord(d.coord)) return setError(L.artErr.location);
    const r = validateArticle({ kind: d.kind, titleTh: d.titleTh, titleEn: d.titleEn, bodyTh: d.bodyTh, bodyEn: d.bodyEn, sourceUrl: d.sourceUrl, lat: d.lat, lng: d.lng, pinned: d.pinned, expiresAt: d.expiresAt });
    if (!r.ok) return setError(L.artErr[r.error]);
    setSaving(true);
    setError('');
    let uploaded: string | null = null;
    try {
      if (d.newCover) uploaded = await uploadCover(supabase!, d.id, d.newCover);
      const coverPath = uploaded ?? d.coverPath;
      await saveArticle(supabase!, d.id, d.isNew, { ...r.row, cover_path: coverPath }, userId);
      // The old picture is removed only once the article points at the new one (or at none).
      if (initial.coverPath && initial.coverPath !== coverPath) await removeCover(supabase!, initial.coverPath);
      onSaved();
    } catch {
      if (uploaded) await removeCover(supabase!, uploaded);
      setError(L.error);
      setSaving(false);
    }
  }
  const center = d.lat !== null && d.lng !== null ? { lat: d.lat, lng: d.lng } : { lat: 13.75, lng: 100.5 };
  return (
    <section className="panel wide admin-form">
      <div className="two">
        <label>{L.kindLabel}
          <select value={d.kind} onChange={(e) => set({ kind: e.target.value as 'news' | 'idea' })}>
            <option value="news">{L.kindNews}</option>
            <option value="idea">{L.kindIdea}</option>
          </select>
        </label>
        <label>{L.expires}<input type="date" value={d.expiresAt} onChange={(e) => set({ expiresAt: e.target.value })} /></label>
      </div>
      <label className="inline"><input type="checkbox" checked={d.pinned} onChange={(e) => set({ pinned: e.target.checked })} /> {L.pinned}</label>
      <label>{L.titleTh}<input value={d.titleTh} maxLength={ARTICLE_LIMITS.title} onChange={(e) => set({ titleTh: e.target.value })} /></label>
      <label>{L.titleEn}<input value={d.titleEn} maxLength={ARTICLE_LIMITS.title} onChange={(e) => set({ titleEn: e.target.value })} /></label>
      <p className="muted small">{L.mdHelp}</p>
      <label>{L.bodyTh}<textarea rows={10} value={d.bodyTh} maxLength={ARTICLE_LIMITS.body} onChange={(e) => set({ bodyTh: e.target.value })} /></label>
      <label>{L.bodyEn}<textarea rows={6} value={d.bodyEn} maxLength={ARTICLE_LIMITS.body} onChange={(e) => set({ bodyEn: e.target.value })} /></label>
      <div>
        <div className="row-buttons">
          <strong>{L.preview}</strong>
          <button type="button" className={previewLang === 'th' ? 'primary' : ''} onClick={() => setPreviewLang('th')}>ไทย</button>
          <button type="button" className={previewLang === 'en' ? 'primary' : ''} onClick={() => setPreviewLang('en')}>EN</button>
        </div>
        <div className="md-preview">
          <h2>{previewLang === 'en' && d.titleEn ? d.titleEn : d.titleTh}</h2>
          <Markdown source={previewLang === 'en' && d.bodyEn ? d.bodyEn : d.bodyTh} />
        </div>
      </div>
      <label>{L.sourceUrl}<input value={d.sourceUrl} maxLength={ARTICLE_LIMITS.url} onChange={(e) => set({ sourceUrl: e.target.value })} placeholder="https://" /></label>
      <label>{L.cover}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => pickCover(e.target.files?.[0])} /></label>
      {(d.newCoverUrl || existingCover) && (
        <div>
          <img className="cover-preview" src={d.newCoverUrl ?? existingCover!} alt="" />
          <button type="button" onClick={() => set({ newCover: null, newCoverUrl: null, coverPath: null })}>{L.removeCover}</button>
        </div>
      )}
      {d.kind === 'idea' && (
        <>
          <label>{L.ideaLocation}
            <div className="row-buttons">
              <input value={d.coord} onChange={(e) => { const c = parseCoord(e.target.value); set({ coord: e.target.value, lat: c?.lat ?? null, lng: c?.lng ?? null }); }} placeholder="13.7563, 100.5018" />
              <button type="button" onClick={() => set({ coord: '', lat: null, lng: null })}>{L.clearLocation}</button>
            </div>
          </label>
          {API_KEY && (
            <div className="admin-map">
              <APIProvider apiKey={API_KEY}>
                <Map defaultCenter={center} defaultZoom={d.lat !== null ? 13 : 6} gestureHandling="greedy" onClick={(e: MapMouseEvent) => { const ll = e.detail.latLng; if (ll) set({ lat: Number(ll.lat.toFixed(6)), lng: Number(ll.lng.toFixed(6)), coord: `${ll.lat.toFixed(6)}, ${ll.lng.toFixed(6)}` }); }}>
                  {d.lat !== null && d.lng !== null && <Marker position={{ lat: d.lat, lng: d.lng }} />}
                </Map>
              </APIProvider>
            </div>
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
      <div className="row-buttons">
        <button className="primary" onClick={save} disabled={saving}>{L.save}</button>
        <button onClick={onCancel}>{L.cancel}</button>
      </div>
    </section>
  );
}

// ─── OpenStreetMap import ──────────────────────────────────────────────────────────────────────────
function ImportAdmin({ L, userId }: { L: Text; userId: string }) {
  const { lang } = useI18n();
  const [categories, setCategories] = useState<ExploreCategory[]>([]);
  const [existing, setExisting] = useState<Set<string>>(new Set());
  const [province, setProvince] = useState('สระบุรี');
  const [kinds, setKinds] = useState<string[]>(OSM_IMPORT_RULES.map((r) => r.key));
  const [rows, setRows] = useState<OsmImportRow[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const load = useCallback(async () => {
    const [c, p] = await Promise.all([listCategories(supabase!), listAdminPlaces(supabase!)]);
    setCategories(c);
    setExisting(new Set(p.map((x) => (x as AdminPlace & { osm_id?: string | null }).osm_id).filter((x): x is string => !!x)));
  }, []);
  useEffect(() => {
    load().catch(() => setNote(L.error));
  }, [load, L]);
  const catByKey = useMemo(() => new globalThis.Map(categories.filter((c) => c.key).map((c) => [c.key!, c])), [categories]);
  const importable = (r: OsmImportRow) => !!r.osmId && !existing.has(r.osmId) && !!(r.nameTh || r.nameEn) && catByKey.has(r.categoryKey);

  async function search() {
    setBusy(true);
    setNote('');
    setRows(null);
    try {
      const res = await fetch(OVERPASS_URL, {
        method: 'POST',
        body: new URLSearchParams({ data: buildOverpassQuery(province, kinds) }),
        referrerPolicy: 'strict-origin',
      });
      if (!res.ok) throw new Error(`overpass ${res.status}`);
      const { elements } = (await res.json()) as { elements: OverpassElement[] };
      const result = parseOverpass(elements ?? []);
      if (!result.areaFound) return setNote(L.importNoArea);
      setRows(result.rows);
      setPicked(new Set(result.rows.filter(importable).map((r) => r.osmId!)));
      setNote(result.rows.length ? fill(L.importFound, { n: result.rows.length, done: result.rows.filter((r) => r.osmId && existing.has(r.osmId)).length }) : L.importNone);
    } catch {
      setNote(L.importFailed);
    } finally {
      setBusy(false);
    }
  }
  async function importPicked() {
    if (!rows) return;
    setBusy(true);
    try {
      const chosen = rows.filter((r) => r.osmId && picked.has(r.osmId) && importable(r));
      const toSave = chosen.flatMap((r) => {
        const v = validatePlace({ categoryId: catByKey.get(r.categoryKey)!.id, nameTh: r.nameTh, nameEn: r.nameEn, lat: r.lat, lng: r.lng, phones: r.phones, address: r.address, hours: r.hours, url: r.url, note: '', verifiedAt: '' });
        return v.ok ? [{ ...v.row, osm_id: r.osmId }] : [];
      });
      const n = await importDrafts(supabase!, toSave, userId);
      setNote(fill(L.importDone, { n }));
      setRows(null);
      await load();
    } catch {
      setNote(L.error);
    } finally {
      setBusy(false);
    }
  }
  const catLabel = (key: string) => { const c = catByKey.get(key); return c ? (lang === 'th' ? c.name_th : c.name_en) : key; };
  return (
    <section className="panel wide admin-form">
      <p className="muted small">{L.importNote} <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a></p>
      <label>{L.province}
        <select value={province} onChange={(e) => setProvince(e.target.value)}>
          {THAI_PROVINCES.map((p) => <option key={p.th} value={p.th}>{lang === 'th' ? p.th : p.en}</option>)}
        </select>
      </label>
      <div>
        <strong className="small">{L.importKinds}</strong>
        <div className="row-buttons">
          {OSM_IMPORT_RULES.map((r) => (
            <label key={r.key} className="inline">
              <input type="checkbox" checked={kinds.includes(r.key)} onChange={(e) => setKinds((cur) => (e.target.checked ? [...cur, r.key] : cur.filter((k) => k !== r.key)))} /> {catLabel(r.key)}
            </label>
          ))}
        </div>
      </div>
      <div className="row-buttons">
        <button className="primary" disabled={busy || kinds.length === 0} onClick={search}>{busy && !rows ? L.importSearching : L.importSearch}</button>
      </div>
      {note && <p className="muted">{note}</p>}
      {rows && rows.length > 0 && (
        <>
          <div className="row-buttons">
            <button onClick={() => setPicked(new Set(rows.filter(importable).map((r) => r.osmId!)))}>{L.selectAll}</button>
            <button onClick={() => setPicked(new Set())}>{L.selectNone}</button>
            <button className="primary" disabled={busy || picked.size === 0} onClick={importPicked}>{fill(L.importSelected, { n: picked.size })}</button>
          </div>
          <table className="admin-table">
            <tbody>
              {rows.map((r, i) => {
                const ok = importable(r);
                const done = !!r.osmId && existing.has(r.osmId);
                return (
                  <tr key={r.osmId ?? i} className={ok ? '' : 'muted'}>
                    <td><input type="checkbox" disabled={!ok} checked={!!r.osmId && picked.has(r.osmId)} onChange={(e) => setPicked((cur) => { const next = new Set(cur); if (e.target.checked) next.add(r.osmId!); else next.delete(r.osmId!); return next; })} /></td>
                    <td>
                      <strong>{r.nameTh || r.nameEn || L.importNoName}</strong>{done && <span className="tag">{L.importAlready}</span>}
                      <div className="muted small">{[catLabel(r.categoryKey), r.nameTh && r.nameEn ? r.nameEn : '', r.phones.join(', '), r.address].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td className="small"><a href={`https://www.openstreetmap.org/${r.osmId}`} target="_blank" rel="noreferrer">{r.osmId}</a></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
