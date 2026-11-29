import { createHash, createHmac } from 'node:crypto'
import { parsePhoneNumberFromString } from 'libphonenumber-js'

export const statuses = ['new', 'to_call', 'contacted', 'meeting', 'qualified', 'on_hold', 'accepted', 'rejected']
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }) }
const hash = value => createHash('sha256').update(value).digest('hex')
function text(value, name, max, required = true) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) fail(`Vérifiez le champ ${name}.`)
  return value.trim()
}
export function validateApplication(body) {
  if (!body || !uuid.test(body.requestId || '')) fail('Identifiant de demande invalide.')
  if (body.website) fail('Demande non acceptée.')
  if (body.consent !== true) fail('Votre accord de contact est nécessaire.')
  const p = {}
  for (const [key, label, max] of [
    ['name','nom',120], ['email','e-mail',254], ['activity','activité',160],
    ['wilaya','wilaya',100], ['city','ville',180], ['local','local',160],
    ['timeline','délai',160], ['experience','expérience',160], ['involvement','implication',160], ['message','projet',5000],
  ]) p[key] = text(body[key], label, max)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) fail('Adresse e-mail invalide.')
  const phone = parsePhoneNumberFromString(text(body.phone, 'téléphone', 30), 'DZ')
  if (!phone?.isValid()) fail('Numéro de téléphone invalide.')
  p.phone = phone.number
  for (const key of ['surface', 'budget']) {
    const v = body[key]
    p[key] = v === '' || v == null ? null : Number(v)
    if (p[key] !== null && (!Number.isFinite(p[key]) || p[key] < (key === 'surface' ? 1 : 0) || p[key] > (key === 'surface' ? 100000 : 1e12))) fail(`Valeur ${key} invalide.`)
  }
  p.consent = true
  p.source = 'cosmos-franchise'
  return { requestId: body.requestId, profile: p, fingerprint: hash(JSON.stringify(p)) }
}
export function validateUpdate(body) {
  if (!body || !Number.isInteger(body.version) || body.version < 1 || !statuses.includes(body.status)) fail('Mise à jour invalide.')
  const note = text(body.note ?? '', 'note', 5000, false)
  const nextCall = body.nextCall ? new Date(body.nextCall) : null
  if (nextCall && (!Number.isFinite(nextCall.getTime()) || nextCall.getUTCFullYear() > 2100)) fail('Date de rappel invalide.')
  return { status: body.status, note, nextCall: nextCall?.toISOString() || null, version: body.version }
}
export function installFranchiseIntake(app, db, cfg) {
  const path = '/api/marketing/franchise/apply'
  app.use(path, (req, res, next) => {
    res.set('Cache-Control', 'no-store').vary('Origin')
    const origin = req.headers.origin
    if (!['https://cosmos-algerie.com', 'https://www.cosmos-algerie.com'].includes(origin)) return res.status(403).json({ error: 'Origine non autorisée.' })
    res.set('Access-Control-Allow-Origin', origin)
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
    res.set('Access-Control-Allow-Headers', 'Content-Type')
    if (req.method === 'OPTIONS') return res.sendStatus(204)
    next()
  })
  app.post(path, async (req, res) => {
    const a = validateApplication(req.body)
    const ip = cfg.env.VERCEL === '1' ? String(req.headers['x-vercel-forwarded-for'] || req.socket.remoteAddress) : req.socket.remoteAddress
    const bucket = createHmac('sha256', cfg.env.MARKETING_SESSION_SECRET).update(ip || 'unknown').digest('hex')
    const limit = await db.query(`INSERT INTO marketing.franchise_rate_limits(bucket,attempts,resets_at) VALUES($1,1,now()+interval '1 hour')
      ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN marketing.franchise_rate_limits.resets_at<=now() THEN 1 ELSE marketing.franchise_rate_limits.attempts+1 END,
      resets_at=CASE WHEN marketing.franchise_rate_limits.resets_at<=now() THEN now()+interval '1 hour' ELSE marketing.franchise_rate_limits.resets_at END RETURNING attempts`, [bucket])
    if (limit.rows[0].attempts > 10) { res.set('Retry-After','3600'); return res.status(429).json({ error: 'Trop de demandes. Réessayez dans une heure.' }) }
    const inserted = await db.query(`INSERT INTO marketing.franchise_leads(request_id,fingerprint,profile) VALUES($1,$2,$3) ON CONFLICT(request_id) DO NOTHING RETURNING id`, [a.requestId,a.fingerprint,a.profile])
    if (!inserted.rowCount) {
      const old = await db.query('SELECT fingerprint FROM marketing.franchise_leads WHERE request_id=$1',[a.requestId])
      if (old.rows[0]?.fingerprint !== a.fingerprint) fail('Cette demande a déjà été enregistrée avec des informations différentes. Rechargez la page pour une nouvelle candidature.',409)
    }
    res.status(inserted.rowCount ? 201 : 200).json({ received: true })
  })
}
export function installFranchiseAdmin(app, db) {
  const base = '/api/marketing/franchise'
  app.get(base, async (req,res) => {
    const q = String(req.query.q || '').slice(0,180)
    const status = String(req.query.status || '')
    if (status && !statuses.includes(status)) fail('Statut invalide.')
    const page = Math.max(1, Math.min(100000, Number.parseInt(req.query.page,10)||1))
    const due = req.query.due === '1'
    const params = ['%'+q.replace(/[\\%_]/g,'\\$&')+'%', status, due]
    const where = `WHERE (profile->>'name' ILIKE $1 OR profile->>'phone' ILIKE $1 OR profile->>'wilaya' ILIKE $1 OR profile->>'city' ILIKE $1 OR profile->>'email' ILIKE $1) AND ($2='' OR status=$2) AND (NOT $3 OR next_call<=now())`
    const [leads,count,stats] = await Promise.all([
      db.query(`SELECT * FROM marketing.franchise_leads ${where} ORDER BY created_at DESC,id LIMIT 24 OFFSET $4`,[...params,(page-1)*24]),
      db.query(`SELECT count(*)::int AS total FROM marketing.franchise_leads ${where}`,params),
      db.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE status='new')::int AS new,count(*) FILTER(WHERE next_call<=now())::int AS due,count(*) FILTER(WHERE status IN ('qualified','accepted'))::int AS qualified FROM marketing.franchise_leads`),
    ])
    res.json({ leads: leads.rows.map(({ fingerprint: _f, request_id: _r, ...lead })=>lead), total:count.rows[0].total,stats:stats.rows[0],page })
  })
  app.get(base+'/:id', async(req,res)=>{
    if(!uuid.test(req.params.id)) fail('Dossier invalide.')
    const lead=await db.query('SELECT * FROM marketing.franchise_leads WHERE id=$1',[req.params.id])
    if(!lead.rowCount) fail('Dossier introuvable.',404)
    const events=await db.query('SELECT id,kind,detail,created_at FROM marketing.franchise_events WHERE lead_id=$1 ORDER BY created_at DESC,id',[req.params.id])
    const { fingerprint: _f, request_id: _r, ...record } = lead.rows[0]
    res.json({lead:record,events:events.rows})
  })
  app.post(base+'/:id', async(req,res)=>{
    if(!uuid.test(req.params.id)) fail('Dossier invalide.')
    const u=validateUpdate(req.body)
    const client=await db.connect()
    try {
      await client.query('BEGIN')
      const old=await client.query('SELECT status,next_call,version FROM marketing.franchise_leads WHERE id=$1 FOR UPDATE',[req.params.id])
      if(!old.rowCount) fail('Dossier introuvable.',404)
      if(old.rows[0].version!==u.version) fail('Ce dossier a été modifié. Fermez puis rouvrez la fiche avant de réessayer.',409)
      const saved=await client.query('UPDATE marketing.franchise_leads SET status=$2,next_call=$3,version=version+1,updated_at=now() WHERE id=$1 RETURNING version',[req.params.id,u.status,u.nextCall])
      await client.query('INSERT INTO marketing.franchise_events(lead_id,kind,detail) VALUES($1,$2,$3)',[req.params.id,'followup',{ from:old.rows[0].status,status:u.status,note:u.note,nextCall:u.nextCall,actor:'Équipe COSMOS' }])
      await client.query('COMMIT')
      res.json({ok:true,version:saved.rows[0].version})
    } catch(e) { await client.query('ROLLBACK'); throw e } finally { client.release() }
  })
}
