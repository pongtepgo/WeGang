import { useState } from 'react';
import { useI18n } from '../lib/i18n';
import { supabase } from '../lib/supabase';

// ODbL share-alike: the useful places that come from OpenStreetMap (with any changes WeGang admins made to them)
// are offered here under the same licence. Only published places are public, so only those are in the file.
const TEXT = {
  th: {
    title: 'ข้อมูลเปิด',
    p1: 'สถานที่มีประโยชน์บางส่วนในแอป WeGang (เช่น โรงพยาบาล ปั๊มน้ำมัน อู่ซ่อมรถ) นำมาจาก OpenStreetMap © ผู้ร่วมพัฒนา OpenStreetMap',
    p2: 'ข้อมูลส่วนนี้ รวมถึงส่วนที่ทีม WeGang แก้ไขหรือเพิ่มเติม เผยแพร่ภายใต้ Open Database License (ODbL) 1.0 ใครก็นำไปใช้ ดัดแปลง และเผยแพร่ต่อได้ โดยต้องแสดงที่มาและใช้สัญญาอนุญาตเดียวกัน',
    p3: 'ข้อมูลที่ทีม WeGang รวบรวมเอง (เช่น เบอร์ฉุกเฉิน) ไม่อยู่ในไฟล์นี้',
    download: 'ดาวน์โหลดไฟล์ JSON', preparing: 'กำลังเตรียมไฟล์…', failed: 'ดาวน์โหลดไม่สำเร็จ ลองใหม่อีกครั้ง', count: 'มี {n} รายการ', licence: 'อ่านสัญญาอนุญาต ODbL', osm: 'ลิขสิทธิ์ OpenStreetMap',
  },
  en: {
    title: 'Open data',
    p1: 'Some of the useful places in the WeGang app (for example hospitals, fuel stations and garages) come from OpenStreetMap © OpenStreetMap contributors.',
    p2: 'That data, including changes and additions made by the WeGang team, is published under the Open Database License (ODbL) 1.0. Anyone may use, adapt and share it, with attribution and under the same licence.',
    p3: 'Data the WeGang team collected itself (such as emergency numbers) is not in this file.',
    download: 'Download the JSON file', preparing: 'Preparing the file…', failed: 'The download did not work. Try again.', count: '{n} places', licence: 'Read the ODbL licence', osm: 'OpenStreetMap copyright',
  },
};

export function OpenData() {
  const { lang } = useI18n();
  const L = TEXT[lang];
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [count, setCount] = useState<number | null>(null);
  async function download() {
    if (!supabase) return;
    setState('busy');
    try {
      const places: unknown[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from('explore_places')
          .select('osm_id, name_th, name_en, lat, lng, phones, address, hours, url, note, updated_at, explore_categories(key, name_en)')
          .eq('source', 'osm')
          .order('osm_id')
          .range(from, from + 999);
        if (error) throw error;
        places.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      const file = {
        licence: 'ODbL-1.0',
        licence_url: 'https://opendatacommons.org/licenses/odbl/1-0/',
        attribution: '© OpenStreetMap contributors; changes © WeGang',
        source: 'https://www.openstreetmap.org/copyright',
        generated_at: new Date().toISOString(),
        places,
      };
      const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `wegang-osm-places-${file.generated_at.slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setCount(places.length);
      setState('idle');
    } catch {
      setState('failed');
    }
  }
  return (
    <article className="panel legal">
      <h1>{L.title}</h1>
      <p>{L.p1}</p>
      <p>{L.p2}</p>
      <p>{L.p3}</p>
      <p><button className="primary" onClick={download} disabled={state === 'busy'}>{state === 'busy' ? L.preparing : L.download}</button></p>
      {count !== null && <p className="muted">{L.count.replace('{n}', String(count))}</p>}
      {state === 'failed' && <p className="error">{L.failed}</p>}
      <p><a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noreferrer">{L.licence}</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">{L.osm}</a></p>
    </article>
  );
}
