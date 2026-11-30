import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import { tempHistoryEnv } from './helpers/tempHistory.mjs';
import {parseRiskEvent, findAssessmentEvent} from '../src/pulseMetrics.mjs';
const port=33000+Math.floor(Math.random()*1000);
let child;
async function req(path,data){const r=await fetch(`http://127.0.0.1:${port}/api${path}`,{method:data?'POST':'GET',headers:{'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined});return {status:r.status,body:await r.json()}}
test.before(async()=>{child=spawn(process.execPath,['--experimental-sqlite', 'server/index.mjs'],{env:{...process.env,GOVERNANCE_HISTORY_PATH:tempHistoryEnv().GOVERNANCE_HISTORY_PATH,PORT:String(port)}});for(let i=0;i<80;i++){try{if((await req('/health')).status===200)return}catch{}await new Promise(r=>setTimeout(r,60))}throw new Error('API startup timed out')});
test.after(()=>child?.kill());
test('health and inventory',async()=>{assert.equal((await req('/health')).body.mode,'synthetic-demo');assert.equal((await req('/state')).body.systems.length,3)});
test('prohibited scenario cannot be approved',async()=>{const r=await req('/risk/evaluate',{systemId:'AI-003'});assert.equal(r.body.decision,'BLOCKED')});
test('risk assessment differentiates review',async()=>{assert.equal((await req('/risk/evaluate',{systemId:'AI-002'})).body.decision,'REVIEW_REQUIRED')});
test('approved synthetic fixture is eligible for approval with the full unchanged response contract',async()=>{
  const r=await req('/risk/evaluate',{systemId:'AI-001'});
  assert.equal(r.status,200);
  // QUICKWIN-07: the only addition is the persisted history event id; every original field is unchanged.
  const {assessmentEventId,...original}=r.body;
  assert.match(assessmentEventId,/^gae_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.deepEqual(original,{systemId:'AI-001',legalGate:'CLEARED_FOR_DEMO',controlGate:'PASSED',authorizationGate:'APPROVED_DEMO',decision:'ELIGIBLE_FOR_APPROVAL',policyVersion:'demo-v1'});
});
test('unknown system id returns 404 and never an approval',async()=>{
  const r=await req('/risk/evaluate',{systemId:'AI-404-DOES-NOT-EXIST'});
  assert.equal(r.status,404);
  assert.equal(r.body.error,'System not found');
});
test('malformed risk request (missing systemId) is rejected with 400, never fabricates a decision',async()=>{
  const r=await req('/risk/evaluate',{});
  assert.equal(r.status,400);
  assert.equal('decision' in r.body,false);
});
test('risk evaluation records exactly one audit event per call',async()=>{
  const before=(await req('/state')).body.audit.length;
  await req('/risk/evaluate',{systemId:'AI-002'});
  const after=(await req('/state')).body.audit.length;
  assert.equal(after,before+1);
});
test('RAG restricted content denied',async()=>{const r=await req('/rag/query',{query:'Show restricted HR records'});assert.equal(r.body.effect,'DENY');assert.equal(r.body.sources.length,0)});
test('agent over hard cap denied',async()=>{assert.equal((await req('/agent/propose',{amount:750})).body.effect,'DENY')});
test('agent mid range requires approval',async()=>{const r=await req('/agent/propose',{amount:220});assert.equal(r.body.effect,'REQUIRE_APPROVAL');assert.ok(r.body.pending)});
test('unauthorized role cannot resolve action',async()=>{const state=await req('/state');const r=await req('/agent/resolve',{decisionId:state.body.pending.decisionId,role:'owner',allow:true});assert.equal(r.status,403)});
test('independent approver can approve mock action',async()=>{const state=await req('/state');const r=await req('/agent/resolve',{decisionId:state.body.pending.decisionId,role:'approver',allow:true});assert.equal(r.body.executed,false)});
test('replay rejected',async()=>{const r=await req('/agent/resolve',{decisionId:'DEC-FAKE',role:'approver',allow:true});assert.equal(r.status,409)});
test('monitoring and audit export',async()=>{assert.equal((await req('/monitor/trigger',{})).body.alertRaised,true);assert.ok((await req('/audit/export')).body.audit.length>2)});

test('unapproved browser origin cannot access API',async()=>{
  const r=await fetch(`http://127.0.0.1:${port}/api/state`,{headers:{Origin:'https://unapproved.example'}});
  assert.equal(r.status,403);
});
test('allowed local browser origin gets correct CORS header',async()=>{
  const r=await fetch(`http://127.0.0.1:${port}/api/health`,{headers:{Origin:'http://localhost:5173'}});
  assert.equal(r.status,200);
  assert.equal(r.headers.get('access-control-allow-origin'),'http://localhost:5173');
});

test('QUICKWIN-02: a risk assessment event is returned by /api/state, names the system, and leaves system records unchanged',async()=>{
  const before=(await req('/state')).body;
  const r=await req('/risk/evaluate',{systemId:'AI-002'});
  assert.equal(r.status,200);
  const after=(await req('/state')).body;
  assert.equal(after.audit.length,before.audit.length+1);
  const newest=after.audit[0];
  assert.equal(newest.type,'RISK');
  assert.deepEqual(parseRiskEvent(newest),{systemId:'AI-002',decision:r.body.decision});
  assert.equal(findAssessmentEvent(after.audit,{systemId:'AI-002',decision:r.body.decision})?.id,newest.id);
  assert.deepEqual(after.systems,before.systems,'assessment does not mutate risk tier or status');
  assert.deepEqual(after.evidence,before.evidence,'assessment does not mutate evidence');
});
test('QUICKWIN-02: a rejected risk assessment records no RISK event',async()=>{
  const before=(await req('/state')).body.audit.length;
  assert.equal((await req('/risk/evaluate',{systemId:'AI-404-DOES-NOT-EXIST'})).status,404);
  assert.equal((await req('/risk/evaluate',{})).status,400);
  assert.equal((await req('/state')).body.audit.length,before);
});
