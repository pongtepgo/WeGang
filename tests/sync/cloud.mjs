// A fake Supabase backend with several users: membership-based reads, owner-only writes, RPCs, storage.
const norm = (id) => String(id).replace(/-/g, '').toLowerCase();
const dashed = (h) => { const n = norm(h); return /^[0-9a-f]{32}$/.test(n) ? `${n.slice(0,8)}-${n.slice(8,12)}-${n.slice(12,16)}-${n.slice(16,20)}-${n.slice(20)}` : h; };
let tick = 0; const nowIso = () => new Date(Date.UTC(2026, 11, 28, 12, 0, 0) + (++tick) * 1000).toISOString();

export class Cloud {
  constructor() {
    this.trips = new Map(); this.pois = new Map(); this.media = new Map(); this.points = new Map(); this.plan_stops = new Map(); this.poi_types = new Map();
    this.members = []; this.invites = []; this.profiles = new Map(); this.objects = new Map();
    this.maxRows = 1000; this.log = []; this.failNext = null; this.rejected = [];
  }
  addUser(id, name) { this.profiles.set(norm(id), { id: dashed(id), display_name: name, avatar_url: null }); }
  isMember(user, tripId) { return this.members.some((m) => norm(m.trip_id) === norm(tripId) && norm(m.user_id) === norm(user)); }
  isOwner(user, tripId) { return this.members.some((m) => norm(m.trip_id) === norm(tripId) && norm(m.user_id) === norm(user) && m.role === 'owner'); }
  sharesTripWithOwner(me, owner) { return this.members.some((o) => norm(o.user_id) === norm(owner) && o.role === 'owner' && this.isMember(me, o.trip_id)); }
  tableRows(name) { return [...(name === 'trip_members' ? this.members : name === 'profiles' ? [...this.profiles.values()] : name === 'trip_invites' ? this.invites : this[name === 'track_points' ? 'points' : name].values())]; }

  client(user) {
    const c = this; const me = norm(user);
    const visible = (table, row) => {
      if (table === 'trips') return c.isMember(me, row.id);
      if (table === 'trip_members') return c.isMember(me, row.trip_id);
      if (table === 'profiles') return true;
      if (table === 'trip_invites') return c.isOwner(me, row.trip_id);
      if (table === 'poi_types') return norm(row.user_id ?? me) === me || c.sharesTripWithOwner(me, row.user_id);
      return c.isMember(me, row.trip_id);
    };
    const fail = (what) => { if (c.failNext && c.failNext(what, me)) return { error: { message: 'Network request failed' } }; return null; };
    return {
      from(table) {
        return {
          async upsert(batch, opts) {
            c.log.push(['upsert', table, me, batch.length]); const f = fail(`upsert:${table}`); if (f) return f;
            const keyOf = (r) => table === 'track_points' ? `${norm(r.trip_id)}|${norm(r.user_id ?? me)}|${r.session}|${r.ts}` : norm(r.id);
            const seen = new Set();
            for (const r of batch) { const k = keyOf(r); if (seen.has(k)) return { error: { message: 'ON CONFLICT DO UPDATE command cannot affect row a second time' } }; seen.add(k); }
            const store = table === 'track_points' ? c.points : c[table];
            const staged = [];
            for (const r of batch) {
              const k = keyOf(r); const existing = store.get(k);
              if (table === 'trips') {
                if (existing && norm(existing.user_id) !== me) { c.rejected.push(['trips', k]); return { error: { message: 'new row violates row-level security policy for table "trips"' } }; }
                staged.push([k, { ...r, user_id: existing?.user_id ?? dashed(me), updated_at: nowIso() }, !existing]);
              } else if (table === 'poi_types') {
                if ((r.user_id && norm(r.user_id) !== me) || (existing && norm(existing.user_id) !== me)) { c.rejected.push([table, k]); return { error: { message: 'new row violates row-level security policy for table "poi_types"' } }; }
                staged.push([k, { ...r, user_id: dashed(me), updated_at: nowIso(), created_at: existing?.created_at ?? r.created_at ?? nowIso() }, false]);
              } else {
                const owner = r.user_id ?? me;
                const allowed = table === 'plan_stops' ? c.isOwner(me, r.trip_id) : c.isMember(me, r.trip_id);
                if (norm(owner) !== me || !allowed || (existing && norm(existing.user_id) !== me)) { c.rejected.push([table, k]); return { error: { message: `new row violates row-level security policy for table "${table}"` } }; }
                // An upsert only sets the columns it sends: a plan stop keeps its tick.
                const base = table === 'plan_stops' ? (existing ?? { done_at: null, done_by: null }) : {};
                staged.push([k, { ...base, ...r, user_id: dashed(me), updated_at: nowIso(), created_at: existing?.created_at ?? r.created_at ?? nowIso() }, false]);
              }
            }
            for (const [k, row, isNew] of staged) { store.set(k, row); if (isNew) c.members.push({ trip_id: dashed(row.id), user_id: dashed(me), role: 'owner', joined_at: nowIso() }); }
            return { error: null };
          },
          delete() { return { async eq(col, val) {
            c.log.push(['delete', table, me]); const f = fail(`delete:${table}`); if (f) return f;
            const k = norm(val); const store = table === 'track_points' ? c.points : c[table]; const row = store.get(k);
            if (!row) return { error: null };
            if (table === 'trips') { if (norm(row.user_id) === me) { store.delete(k); c.members = c.members.filter((m) => norm(m.trip_id) !== k); for (const t of ['pois', 'media', 'points']) for (const [kk, r] of c[t]) if (norm(r.trip_id) === k) c[t].delete(kk); c.invites = c.invites.filter((i) => norm(i.trip_id) !== k); } }
            else if (norm(row.user_id) === me) store.delete(k);
            return { error: null }; } }; },
          select() {
            const q = { filters: [], orders: [] };
            const chain = {
              eq(col, v) { q.filters.push((r) => norm(r[col]) === norm(v)); return chain; },
              neq(col, v) { q.filters.push((r) => norm(r[col]) !== norm(v)); return chain; },
              gte(col, v) { q.filters.push((r) => r[col] >= v); c.log.push(['gte', table, col, v]); return chain; },
              in(col, vs) { const set = new Set(vs.map(norm)); q.filters.push((r) => set.has(norm(r[col]))); return chain; },
              order(col) { q.orders.push(col); return chain; },
              range(from, to) {
                c.log.push(['select', table, me, from, to]);
                const f = fail(`select:${table}`); if (f) return Promise.resolve(f);
                let rows = c.tableRows(table).filter((r) => visible(table, r)).filter((r) => q.filters.every((fn) => fn(r)));
                rows.sort((a, b) => { for (const col of q.orders) { if (a[col] < b[col]) return -1; if (a[col] > b[col]) return 1; } return 0; });
                rows = rows.slice(from, Math.min(to + 1, from + c.maxRows)).map((r) => ({ ...r, ...(r.id && table !== 'profiles' ? { id: dashed(r.id) } : {}), ...(r.trip_id ? { trip_id: dashed(r.trip_id) } : {}), ...(r.user_id ? { user_id: dashed(r.user_id) } : {}) }));
                return Promise.resolve({ data: rows, error: null });
              },
              then(res, rej) { return chain.range(0, 999).then(res, rej); },
            };
            return chain;
          },
        };
      },
      async rpc(name, args) {
        c.log.push(['rpc', name, me]); const f = fail(`rpc:${name}`); if (f) return f;
        const err = (m) => ({ data: null, error: { message: m } });
        if (name === 'create_trip_invite') { if (!c.isOwner(me, args.p_trip)) return err('forbidden'); const code = Array.from({ length: 10 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join(''); c.invites.push({ id: `inv-${c.invites.length}`, trip_id: dashed(args.p_trip), code, max_uses: args.p_max_uses, uses: 0, expires_at: 'x', revoked_at: null }); return { data: code, error: null }; }
        if (name === 'join_trip') { const clean = String(args.p_code).toUpperCase().replace(/[^A-Z0-9]/g, ''); const inv = c.invites.find((i) => i.code === clean); if (!inv || inv.revoked_at || inv.uses >= inv.max_uses) return err('invalid_invite'); if (!c.isMember(me, inv.trip_id)) { c.members.push({ trip_id: inv.trip_id, user_id: dashed(me), role: 'member', joined_at: nowIso() }); inv.uses++; } return { data: dashed(inv.trip_id), error: null }; }
        if (name === 'leave_trip') { if (c.isOwner(me, args.p_trip)) return err('owner_cannot_leave'); c.members = c.members.filter((m) => !(norm(m.trip_id) === norm(args.p_trip) && norm(m.user_id) === me)); return { data: null, error: null }; }
        if (name === 'remove_trip_member') { if (!c.isOwner(me, args.p_trip)) return err('forbidden'); c.members = c.members.filter((m) => !(norm(m.trip_id) === norm(args.p_trip) && norm(m.user_id) === norm(args.p_user) && m.role !== 'owner')); return { data: null, error: null }; }
        if (name === 'set_plan_stop_done') { const st = c.plan_stops.get(norm(args.p_stop)); if (!st || !c.isMember(me, st.trip_id)) return err('forbidden'); st.done_at = args.p_done ? nowIso() : null; st.done_by = args.p_done ? dashed(me) : null; return { data: null, error: null }; }
        return err('unknown function');
      },
      storage: { from() { return {
        async upload(path, body, opts) { const f = fail('upload'); if (f) return f; const [owner, trip] = path.split('/'); if (norm(owner) !== me || !c.isMember(me, trip)) return { error: { message: 'new row violates row-level security policy' } }; c.objects.set(path, opts.contentType); return { error: null }; },
        async remove(paths) { for (const p of paths) if (norm(p.split('/')[0]) === me) c.objects.delete(p); return { error: null }; },
        async createSignedUrl(path) { const [, trip] = path.split('/'); if (!c.objects.has(path) || !c.isMember(me, trip)) return { data: null, error: { message: 'Object not found' } }; return { data: { signedUrl: `https://signed.example/${path}` }, error: null }; },
      }; } },
    };
  }
}
