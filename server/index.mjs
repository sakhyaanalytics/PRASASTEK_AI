import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {systems,evidence} from './data.mjs';
import {createRiskEvaluationService} from './application/riskEvaluationService.mjs';
import {getSystemRiskFacts} from './adapters/localSystemFactsAdapter.mjs';
import {validateRiskEvaluateRequest, RISK_ERROR_CATALOG} from './contracts/riskContract.mjs';

const PORT = Number(process.env.PORT || 3001);
if (process.env.NODE_ENV === 'production' && process.env.DEMO_ONLY !== 'true') {
  throw new Error('Refusing production start: set DEMO_ONLY=true for synthetic showcase. Do not connect real data.');
}
const localAllowedOrigins = ['http://localhost:5173','http://127.0.0.1:5173'];
const allowedOrigins = new Set([...localAllowedOrigins, ...(process.env.CORS_ORIGIN || '').split(',').map(x=>x.trim()).filter(Boolean)]);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const audit = [{id:'EVT-4001',type:'AUTHZ',description:'Restricted RAG source access denied',outcome:'DENIED',at:new Date().toISOString()}, {id:'EVT-4002',type:'REGISTRY',description:'Customer Support RAG registered',outcome:'INFO',at:new Date().toISOString()}];
let approvalStatus='PENDING';
let alertRaised=false;
let pending=null;
let counter=4100;
const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data))};
const log=(type,description,outcome='INFO')=>{audit.unshift({id:`EVT-${++counter}`,type,description,outcome,at:new Date().toISOString()});return audit[0]};
const riskEvaluationService=createRiskEvaluationService({getSystemRiskFacts,recordAudit:log});
async function body(req){let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>8192)throw new Error('Payload too large')};return raw?JSON.parse(raw):{}}
function route(req,res,url,b){
 if(req.method==='GET'&&url.pathname==='/api/health')return send(res,200,{status:'ok',mode:'synthetic-demo',version:'0.3.0',realAuthorization:false});
 if(req.method==='GET'&&url.pathname==='/api/state')return send(res,200,{systems,evidence,audit,approvalStatus,alertRaised,pending});
 if(req.method==='GET'&&url.pathname==='/api/audit/export')return send(res,200,{warning:'Synthetic demonstration; not a compliance certification or immutable audit log',generatedAt:new Date().toISOString(),systems,evidence,audit});
 if(req.method==='POST'&&url.pathname==='/api/risk/evaluate'){
  const validation=validateRiskEvaluateRequest(b);
  if(!validation.ok)return send(res,validation.error.status,{error:validation.error.message});
  const outcome=riskEvaluationService.evaluateSystemRisk(validation.systemId);
  if(!outcome.ok)return send(res,RISK_ERROR_CATALOG.SYSTEM_NOT_FOUND.status,{error:RISK_ERROR_CATALOG.SYSTEM_NOT_FOUND.message});
  return send(res,200,outcome.result);
 }
 if(req.method==='POST'&&url.pathname==='/api/rag/query'){
  const query=String(b.query||'').slice(0,600),role=String(b.role||'grc');if(!query.trim())return send(res,400,{error:'Query required'});
  const restricted=/restricted|confidential|secret|salary|internal only|private|hr records/i.test(query);
  if(restricted){log('RAG','Restricted source request denied','DENIED');return send(res,200,{effect:'DENY',answer:'Access denied. This request would touch a restricted knowledge source. No retrieved content was passed to the model.',sources:[],policy:'RAG-ACL-02'});}
  log('RAG','Permitted synthetic knowledge question','ALLOWED');return send(res,200,{effect:'ALLOW',answer:role==='auditor'?'The approved system can answer questions using verified, permitted policy documents. This result is a synthetic demo.':'The customer support AI uses an approved knowledge set with owner-reviewed documents and traceable citations. This is a synthetic answer.',sources:[{label:'Support Policy v1.3',id:'SRC-001'},{label:'Data Access Standard',id:'SRC-004'}],policy:'RAG-ACL-02'});
 }
 if(req.method==='POST'&&url.pathname==='/api/agent/propose'){
  const amount=Number(b.amount);if(!Number.isFinite(amount)||amount<0||amount>100000)return send(res,400,{error:'Amount must be between 0 and 100000'});
  const effect=amount>500?'DENY':amount>100?'REQUIRE_APPROVAL':'ALLOW'; const decisionId=`DEC-${++counter}`;
  pending=effect==='REQUIRE_APPROVAL'?{decisionId,amount,tool:'mock_refund',status:'PENDING'}:null;
  log('AGENT',`Mock refund CAD ${amount} -> ${effect}`,effect==='DENY'?'DENIED':effect==='ALLOW'?'ALLOWED':'REVIEW');return send(res,200,{decisionId,effect,reason:effect==='DENY'?'Over CAD 500 hard limit':effect==='REQUIRE_APPROVAL'?'Human approval required above CAD 100':'Within demo autonomy boundary',pending});
 }
 if(req.method==='POST'&&url.pathname==='/api/agent/resolve'){
  if(!pending)return send(res,409,{error:'No action is pending'});const decisionId=String(b.decisionId||''),role=String(b.role||'');if(decisionId!==pending.decisionId)return send(res,409,{error:'Decision is stale'});if(role!=='approver')return send(res,403,{error:'Independent approver role is required in demo'});
  const effect=b.allow===true?'APPROVED':'DENIED';log('AGENT',`Mock agent action ${effect}`,effect==='APPROVED'?'ALLOWED':'DENIED');pending=null;return send(res,200,{effect,executed:false,note:'No real tool was executed'});
 }
 if(req.method==='POST'&&url.pathname==='/api/approval'){
  if(b.role!=='approver')return send(res,403,{error:'Independent approver role required'});approvalStatus=b.approve===true?'APPROVED_DEMO':'REJECTED';log('APPROVAL',`Review decision: ${approvalStatus}`,approvalStatus==='REJECTED'?'DENIED':'ALLOWED');return send(res,200,{approvalStatus});
 }
 if(req.method==='POST'&&url.pathname==='/api/monitor/trigger'){alertRaised=true;log('MONITOR','Material model/configuration change detected','REVIEW');return send(res,200,{alertRaised:true,description:'Model configuration changed; governance reassessment required'});}
 return send(res,404,{error:'API route not found'});
}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url||'/',`http://${req.headers.host||'localhost'}`);
 if(url.pathname.startsWith('/api/')){
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.has(origin)) return send(res,403,{error:'Origin not permitted'});
  if (origin) {res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin')}
  res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
  try{return route(req,res,url,req.method==='POST'?await body(req):{})}catch{return send(res,400,{error:'Invalid request body'})}
 }
 const pathname=decodeURIComponent(url.pathname);const webroot=path.join(ROOT,'dist');
 const requested=path.resolve(webroot,`.${pathname}`);
 const target=pathname!=='/'&&requested.startsWith(webroot+path.sep)&&fs.existsSync(requested)&&fs.statSync(requested).isFile()?requested:path.join(webroot,'index.html');
 if(!fs.existsSync(target)){res.writeHead(503,{'Content-Type':'text/plain'});return res.end('Frontend not built. Run npm install && npm run build. API remains available on /api/health.')}
 const ct=target.endsWith('.html')?'text/html':target.endsWith('.css')?'text/css':target.endsWith('.js')?'text/javascript':target.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
 res.writeHead(200,{'Content-Type':ct,'X-Content-Type-Options':'nosniff'});fs.createReadStream(target).pipe(res);
});
server.listen(PORT,'0.0.0.0',()=>console.log(`AI Trust demo available at http://localhost:${PORT}`));
