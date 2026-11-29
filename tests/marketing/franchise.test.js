import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { createHmac } from 'node:crypto'
import { validateApplication, validateUpdate, installFranchiseIntake, installFranchiseAdmin } from '../../server/marketing/franchise.js'
import { installAuth } from '../../server/marketing/auth.js'
const sample = {requestId:'e4897522-97be-40bf-a96d-28c2e07d4321',name:'Candidat fictif',phone:'0555123456',email:'test@example.com',activity:'Commerce',wilaya:'Alger',city:'Centre',local:'En recherche',timeline:'6 mois',experience:'Vente',involvement:'Gérant',message:'Projet fictif',consent:true,budget:'1500000',surface:'80'}
test('candidature : normalisation et validation des données',()=>{
 const p=validateApplication(sample)
 assert.equal(p.profile.phone,'+213555123456');assert.equal(p.profile.budget,1500000)
 assert.equal(validateApplication({...sample,phone:'+213555123456'}).fingerprint,p.fingerprint)
 for(const change of [{phone:'abc'},{email:'pas-un-email'},{consent:false},{name:''},{message:'x'.repeat(5001)},{budget:-1},{surface:'abc'},{requestId:'abc'},{website:'spam'}]) assert.throws(()=>validateApplication({...sample,...change}))
 assert.equal(validateApplication({...sample,budget:'',surface:''}).profile.budget,null)
 assert.throws(()=>validateUpdate({version:1,status:'admin'}))
 assert.throws(()=>validateUpdate({version:1,status:'new',nextCall:'bad'}))
})
test('API : contrôle d’accès, soumission rejouée, conflit et limite partagée',async()=>{
 let stored=null,attempts=0, writes=0
 const db={query:async(sql,params)=>{
  if(sql.includes('franchise_rate_limits'))return {rows:[{attempts:++attempts}]}
  if(sql.startsWith('INSERT INTO marketing.franchise_leads')){writes++;if(stored)return {rowCount:0,rows:[]};stored={fingerprint:params[1]};return {rowCount:1,rows:[{id:'test'}]}}
  if(sql.startsWith('SELECT fingerprint'))return {rows:[stored]}
  throw Error('Unexpected database access')
 }}
 const cfg={env:{MARKETING_SESSION_SECRET:'test-secret'},origin:'https://app.example.com',secure:false}
 const app=express();app.use(express.json());installFranchiseIntake(app,db,cfg);installAuth(app,cfg,db);installFranchiseAdmin(app,db);app.use((e,req,res,next)=>{void next;res.status(e.status||500).json({error:e.message})})
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url=`http://127.0.0.1:${server.address().port}`
 try {
  assert.equal((await fetch(url+'/api/marketing/franchise')).status,401)
  const post=(body,origin='https://cosmos-algerie.com')=>fetch(url+'/api/marketing/franchise/apply',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)})
  assert.equal((await post(sample,'https://untrusted.example')).status,403);assert.equal(writes,0)
  const options=await fetch(url+'/api/marketing/franchise/apply',{method:'OPTIONS',headers:{Origin:'https://cosmos-algerie.com'}});assert.equal(options.status,204)
  assert.equal((await post({...sample,consent:false})).status,400);assert.equal(writes,0)
  assert.equal((await post(sample)).status,201);assert.equal((await post(sample)).status,200)
  assert.equal((await post({...sample,name:'Autre'})).status,409)
  attempts=10;assert.equal((await post(sample)).status,429)
 } finally {await new Promise(r=>server.close(r))}
})
test('le suivi concurrent est refusé et la transaction annulée',async()=>{
 const statements=[]
 const client={query:async sql=>{statements.push(sql);return sql.includes('FOR UPDATE')?{rowCount:1,rows:[{version:2,status:'new'}]}:{rows:[]}},release:()=>statements.push('release')}
 const cfg={env:{MARKETING_SESSION_SECRET:'secret'},origin:'https://app.example.com',secure:false}
 const db={connect:async()=>client}
 const app=express();app.use(express.json());installAuth(app,cfg,db);installFranchiseAdmin(app,db);app.use((e,req,res,next)=>{void next;res.status(e.status||500).json({error:e.message})})
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r))
 const exp=String(Date.now()+60000), sig=createHmac('sha256','secret').update(exp).digest('hex')
 try{
 const result=await fetch(`http://127.0.0.1:${server.address().port}/api/marketing/franchise/${sample.requestId}`,{method:'POST',headers:{Origin:cfg.origin,'Content-Type':'application/json',Cookie:`marketing_session=${exp}.${sig}`},body:JSON.stringify({version:1,status:'contacted',note:'Appel'})})
 assert.equal(result.status,409);assert.ok(statements.includes('ROLLBACK'));assert.equal(statements.at(-1),'release');assert.ok(!statements.some(s=>s.startsWith('UPDATE')))
 }finally{await new Promise(r=>server.close(r))}
})
