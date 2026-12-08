import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {systems,evidence} from './data.mjs';
import {createRiskEvaluationService} from './application/riskEvaluationService.mjs';
import {getSystemRiskFacts} from './adapters/localSystemFactsAdapter.mjs';
import {validateRiskEvaluateRequest, RISK_ERROR_CATALOG} from './contracts/riskContract.mjs';
import {createAgentGovernanceService} from './application/agentGovernanceService.mjs';
import {createInMemoryAgentPendingStore} from './adapters/inMemoryAgentPendingStore.mjs';
import {AGENT_ERROR_CATALOG, validateAgentProposeRequest, parseAgentResolveRequest} from './contracts/agentContract.mjs';
import {createRagQueryService} from './application/ragQueryService.mjs';
import {getPermittedSources, generateSyntheticAnswer} from './adapters/localRagKnowledgeAdapter.mjs';
import {validateRagQueryRequest} from './contracts/ragContract.mjs';
import {createApprovalGovernanceService} from './application/approvalGovernanceService.mjs';
import {createInMemoryApprovalStatusStore} from './adapters/inMemoryApprovalStatusStore.mjs';
import {APPROVAL_ERROR_CATALOG, parseApprovalRequest} from './contracts/approvalContract.mjs';
import {createMonitoringGovernanceService} from './application/monitoringGovernanceService.mjs';
import {createInMemoryAlertStateStore} from './adapters/inMemoryAlertStateStore.mjs';
import {validateMonitorTriggerRequest} from './contracts/monitorContract.mjs';
import {createTechnicalEvidenceService} from './application/technicalEvidenceService.mjs';
import {resolveGithubEvidenceConfig, isLoopbackAddress, DEMO_REPOSITORY_ASSOCIATIONS, ASSOCIATION_BASIS} from './adapters/githubEvidenceConfig.mjs';
import {createFixtureGithubAdapter} from './adapters/fixtureGithubAdapter.mjs';
import {createGithubReadOnlyAdapter} from './adapters/githubReadOnlyAdapter.mjs';
import {createGithubCliExecutor} from './adapters/githubCliExecutor.mjs';
import {validateTechnicalEvidenceQuery, TECHNICAL_EVIDENCE_ERROR_CATALOG} from './contracts/technicalEvidenceContract.mjs';
import {randomUUID, createHash} from 'node:crypto';
import {buildAssessmentEvent, validateHistoryQuery, HISTORY_ERROR_CATALOG, PROVENANCE} from './contracts/assessmentHistoryContract.mjs';
import {resolveAssessmentHistoryPath, prepareHistoryLocation, resolveLocalSqlitePath} from './adapters/assessmentHistoryConfig.mjs';
import {createSystemRegistrationService} from './application/systemRegistrationService.mjs';
import {REGISTRATION_ERROR_CATALOG, REGISTRY_PROVENANCE, REGISTRY_CAPACITY, CHANGE_ERROR_CATALOG, CHANGE_HISTORY_PROVENANCE} from './contracts/systemRegistrationContract.mjs';
import {createRegisteredSystemAssessmentService} from './application/registeredSystemAssessmentService.mjs';
import {REGISTERED_ASSESSMENT_ERROR_CATALOG, REGISTERED_ASSESSMENT_PROVENANCE} from './contracts/registeredAssessmentContract.mjs';
import {createControlMappingService} from './application/controlMappingService.mjs';
import {CONTROL_MAPPING_ERROR_CATALOG, CONTROL_MAPPING_PROVENANCE, CATALOG_ERROR_CATALOG} from './contracts/controlMappingContract.mjs';
import {CATALOG_PROVENANCE} from './domain/governanceControlCatalog.mjs';
import {createEvidenceService} from './application/evidenceService.mjs';
import {EVIDENCE_ERROR_CATALOG, EVIDENCE_PROVENANCE, EVIDENCE_MAX_REQUEST_BYTES, EVIDENCE_FILE_TYPES, EVIDENCE_MAX_FILE_BYTES, attachmentDisposition} from './contracts/evidenceContract.mjs';
import {createGovernanceReviewService} from './application/governanceReviewService.mjs';
import {GOVERNANCE_REVIEW_ERROR_CATALOG, GOVERNANCE_REVIEW_PROVENANCE, REVIEW_GOVERNANCE_BOUNDARY} from './contracts/governanceReviewContract.mjs';
import {createGovernanceMonitoringService} from './application/governanceMonitoringService.mjs';
import {createMonitoringScheduler} from './application/governanceMonitoringScheduler.mjs';
import {ALERT_ERROR_CATALOG, ALERT_PROVENANCE, MONITORING_BOUNDARY, MONITORING_INTERVAL, resolveMonitoringInterval, validateEvaluationRequest} from './contracts/governanceAlertContract.mjs';
import {createDriftMonitoringService} from './application/driftMonitoringService.mjs';
import {createPerformanceMonitoringService} from './application/performanceMonitoringService.mjs';
import {createLlmRagGovernanceService} from './application/llmRagGovernanceService.mjs';
import {createAgentRuntimeGovernanceService} from './application/agentRuntimeGovernanceService.mjs';
import {createAiLineageService} from './application/aiLineageService.mjs';
import {createThirdPartyRiskService} from './application/thirdPartyRiskService.mjs';
import {TPR_ERROR_CATALOG,TPR_PROVENANCE,TPR_MAX_REQUEST_BYTES,TPR_SETTINGS} from './contracts/thirdPartyRiskContract.mjs';
import {createRegulatoryCrosswalkService} from './application/regulatoryCrosswalkService.mjs';
import {RCW_ERROR_CATALOG,RCW_PROVENANCE,RCW_MAX_REQUEST_BYTES} from './contracts/regulatoryCrosswalkContract.mjs';
import {createIncidentManagementService} from './application/incidentManagementService.mjs';
import {INC_ERROR_CATALOG,INC_MAX_REQUEST_BYTES} from './contracts/incidentManagementContract.mjs';
import {createOperatingModelService} from './application/operatingModelService.mjs';
import {GOM_ERROR_CATALOG,GOM_MAX_REQUEST_BYTES} from './contracts/operatingModelContract.mjs';
import {createContinuousAssuranceService} from './application/continuousAssuranceService.mjs';
import {CA_ERROR_CATALOG,CA_MAX_REQUEST_BYTES} from './contracts/continuousAssuranceContract.mjs';
import {LINEAGE_ERROR_CATALOG as LIN_ERROR_CATALOG,LINEAGE_PROVENANCE,LINEAGE_LIMITS,LINEAGE_MAX_REQUEST_BYTES,COMPONENT_CATEGORIES as LIN_COMPONENT_CATEGORIES,RELATIONSHIP_TYPES as LIN_RELATIONSHIP_TYPES,DISCOVERY_ONLY_TYPES as LIN_DISCOVERY_ONLY_TYPES,SOURCE_SUBSYSTEMS as LIN_SOURCE_SUBSYSTEMS,REFERENCE_STATES as LIN_REFERENCE_STATES,PROVENANCE_TYPES as LIN_PROVENANCE_TYPES,DECLARABLE_PROVENANCE as LIN_DECLARABLE_PROVENANCE,COMPONENT_ORIGINS as LIN_COMPONENT_ORIGINS,REFERENCE_KINDS as LIN_REFERENCE_KINDS,TYPE_RULES as LIN_TYPE_RULES,INTERNAL_REFERENCE_PREFIXES as LIN_PREFIXES,TEXT_LIMITS as LIN_TEXT_LIMITS} from './contracts/aiLineageContract.mjs';
import {AGENT_ERROR_CATALOG as AGT_ERROR_CATALOG,AGENT_PROVENANCE,AGENT_LIMITS,AGENT_MAX_REQUEST_BYTES,AGENT_TYPES,AGENT_STATUSES,TOOL_STATUSES,SENSITIVITY_LEVELS,RUN_ROLES,RETROSPECTIVE_LABEL,EVENT_TYPES as AGT_EVENT_TYPES,TOOL_CATEGORIES as AGT_TOOL_CATEGORIES,ACCESS_CLASSES as AGT_ACCESS_CLASSES,CONFLICT_RESOLUTIONS,TRACE_STATES as AGT_TRACE_STATES,FINDING_CATEGORIES as AGT_FINDING_CATEGORIES,OUTCOMES as AGT_OUTCOMES,APPROVAL_STATUSES as AGT_APPROVAL_STATUSES,LIMIT_KEYS as AGT_LIMIT_KEYS,CALCULATION_VERSION as AGT_CALCULATION_VERSION} from './contracts/agentRuntimeContract.mjs';
import {LLM_ERROR_CATALOG,LLM_PROVENANCE,LLM_LIMITS,LLM_MAX_REQUEST_BYTES,DEFAULT_TEST_THRESHOLDS,DEFAULT_MINIMUM_CASE_COVERAGE,THRESHOLD_RANGE,COVERAGE_RANGE,APPLICATION_TYPES,TEST_CATEGORIES,EVALUATION_ROLES,CHECK_TYPES as LLM_CHECK_TYPES,METRIC_IDS as LLM_METRIC_IDS} from './contracts/llmRagGovernanceContract.mjs';
import {PERF_ERROR_CATALOG,PERF_PROVENANCE,PERF_LIMITS,PERF_MAX_REQUEST_BYTES,DEFAULT_CLASSIFICATION_THRESHOLDS,DEFAULT_REGRESSION_THRESHOLDS,DEFAULT_FAIRNESS_THRESHOLDS,DEFAULT_MINIMUM_SUPPORT,DEFAULT_MINIMUM_SAMPLES as PERF_DEFAULT_MINIMUM_SAMPLES,RANGES as PERF_RANGES,TASK_TYPES,LABEL_STATEMENT} from './contracts/performanceMonitoringContract.mjs';
import {DRIFT_ERROR_CATALOG, DRIFT_PROVENANCE, DRIFT_LIMITS, DRIFT_MAX_REQUEST_BYTES, DEFAULT_THRESHOLDS, THRESHOLD_RANGES, DEFAULT_MINIMUM_SAMPLES, MINIMUM_SAMPLES_RANGE, DEFAULT_NUMERIC_BINS, NUMERIC_BINS_RANGE, FEATURE_TYPES} from './contracts/driftMonitoringContract.mjs';

const PORT = Number(process.env.PORT || 3001);
if (process.env.NODE_ENV === 'production' && process.env.DEMO_ONLY !== 'true') {
  throw new Error('Refusing production start: set DEMO_ONLY=true for synthetic showcase. Do not connect real data.');
}
const localAllowedOrigins = ['http://localhost:5173','http://127.0.0.1:5173'];
const allowedOrigins = new Set([...localAllowedOrigins, ...(process.env.CORS_ORIGIN || '').split(',').map(x=>x.trim()).filter(Boolean)]);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const audit = [{id:'EVT-4001',type:'AUTHZ',description:'Restricted RAG source access denied',outcome:'DENIED',at:new Date().toISOString()}, {id:'EVT-4002',type:'REGISTRY',description:'Customer Support RAG registered',outcome:'INFO',at:new Date().toISOString()}];
let counter=4100;
// Returns true so `const q=noQuery();if(q)return q;` guards actually stop the handler (QUICKWIN-16: previously
// undefined, so a refused query string fell through to a second write and crashed the process).
const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));return true};
// In-memory ledger (non-durable, cleared on restart). `extra` only ever carries the persisted
// assessmentEventId so clients can avoid showing one assessment twice.
const log=(type,description,outcome='INFO',extra)=>{audit.unshift({id:`EVT-${++counter}`,type,description,outcome,at:new Date().toISOString(),...(extra?{assessmentEventId:extra.assessmentEventId}:{})});return audit[0]};
// QUICKWIN-07: Persistent Local Governance History (structured risk-assessment events only).
// If the configured location is refused or unusable the store is unavailable and assessments fail closed.
// The SQLite adapter is loaded dynamically: if `node:sqlite` is unavailable (e.g. Node 22.12 started
// without --experimental-sqlite) only assessment history is disabled; the rest of the API still starts.
const historyStore=await (async()=>{const loc=resolveAssessmentHistoryPath(process.env,{root:ROOT});if(!loc.ok){console.error('Assessment history disabled:',loc.reason);return null}let createStore;try{({createSqliteAssessmentHistoryStore:createStore}=await import('./adapters/sqliteAssessmentHistoryStore.mjs'))}catch{console.error('Assessment history disabled: node:sqlite is unavailable (start Node with --experimental-sqlite).');return null}try{const store=createStore({filePath:prepareHistoryLocation(loc)});if(!store.status().available)console.error('Assessment history disabled: storage could not be opened.');return store}catch{console.error('Assessment history disabled: storage location could not be prepared.');return null}})();
// QUICKWIN-10: AI System Registration — its own local SQLite file (AI_SYSTEM_REGISTRY_PATH, same allowed
// roots as the history). If it cannot be opened only registration is disabled (503); fixtures are unaffected.
const registryStore=await (async()=>{const loc=resolveLocalSqlitePath(process.env,{root:ROOT,variable:'AI_SYSTEM_REGISTRY_PATH',defaultFileName:'ai-system-registry.sqlite'});if(!loc.ok){console.error('AI system registration disabled:',loc.reason);return null}let createStore;try{({createSqliteSystemRegistryStore:createStore}=await import('./adapters/sqliteSystemRegistryStore.mjs'))}catch{console.error('AI system registration disabled: node:sqlite is unavailable (start Node with --experimental-sqlite).');return null}try{const store=createStore({filePath:prepareHistoryLocation(loc),capacity:REGISTRY_CAPACITY});if(!store.status().available)console.error('AI system registration disabled: storage could not be opened.');return store}catch{console.error('AI system registration disabled: storage location could not be prepared.');return null}})();
const registrationService=createSystemRegistrationService({store:registryStore,reservedNames:systems.map(s=>s.name),fixtureIds:systems.map(s=>s.id),generateUuid:randomUUID,now:()=>new Date()});
const REGISTRY_PATH='/api/registry/systems';
// QUICKWIN-11: per-system ownership/lifecycle changes (POST) and change history (GET, read-only).
const REGISTRY_CHANGE_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/(ownership|lifecycle|history)$/;
const isRegistryPath=p=>p===REGISTRY_PATH||p.startsWith(REGISTRY_PATH+'/');
// Checked BEFORE the body is read: loopback clients only (no verified identity exists) and JSON-only writes.
const registryGuard=req=>{if(!isLoopbackAddress(req.socket.remoteAddress))return REGISTRATION_ERROR_CATALOG.LOCAL_ONLY;if((req.method==='POST'||req.method==='PATCH')&&!/^application\/json(\s*;|$)/i.test(String(req.headers['content-type']||'')))return REGISTRATION_ERROR_CATALOG.UNSUPPORTED_MEDIA_TYPE;return null};
const recordAssessment=input=>{if(!historyStore)throw new Error('history unavailable');return historyStore.append(buildAssessmentEvent(input,{generateUuid:randomUUID,now:()=>new Date()}))};
const riskEvaluationService=createRiskEvaluationService({getSystemRiskFacts,recordAudit:log,recordAssessment});
// QUICKWIN-12: assessments of locally registered systems. Ids resolve through the registry; declared facts go
// through the same deterministic evaluator; records go to the existing history database (no second store).
const registeredAssessmentService=createRegisteredSystemAssessmentService({resolveSystem:id=>registrationService.resolve(id),store:historyStore,evaluateSuppliedFacts:riskEvaluationService.evaluateSuppliedFacts,generateUuid:randomUUID,now:()=>new Date()});
const REGISTERED_ASSESSMENT_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/risk-assessments$/;
const ASSESSMENT_STATUS_PATH=REGISTRY_PATH+'/assessment-status';
// QUICKWIN-13: governance control catalog (server-owned) and per-system control mappings stored in the registry
// database. The assessment context of a mapping is read from the stored QUICKWIN-12 assessments (never the request).
const latestRegisteredAssessment=id=>{if(!historyStore||!historyStore.status().available)return {ok:false};try{const p=historyStore.listRegistered({systemId:id,limit:1});return {ok:true,record:p.records[0]??null}}catch{return {ok:false}}};
const latestRegisteredAssessments=max=>{if(!historyStore||!historyStore.status().available)return {ok:false};try{return {ok:true,bySystem:new Map(historyStore.latestRegistered(max).map(s=>[s.systemId,s.latest.eventId]))}}catch{return {ok:false}}};
const controlMappingService=createControlMappingService({resolveSystem:id=>registrationService.resolve(id),store:registryStore,latestAssessment:latestRegisteredAssessment,latestAssessments:latestRegisteredAssessments,generateUuid:randomUUID,now:()=>new Date()});
const CONTROL_CATALOG_PATH='/api/governance/controls';
const CONTROL_MAPPING_STATUS_PATH=REGISTRY_PATH+'/control-mapping-status';
// QUICKWIN-14: submitted evidence. Artifact bytes, metadata and history live in the registry database; an
// optional assessment reference is checked against the stored QUICKWIN-12 assessments of the same system.
const evidenceService=createEvidenceService({resolveSystem:id=>registrationService.resolve(id),store:registryStore,findAssessment:eventId=>{if(!historyStore||!historyStore.status().available)return {ok:false};try{return {ok:true,record:historyStore.findRegistered(eventId)}}catch{return {ok:false}}},latestAssessment:latestRegisteredAssessment,sha256Hex:bytes=>createHash('sha256').update(bytes).digest('hex'),generateUuid:randomUUID,now:()=>new Date()});
const EVIDENCE_STATUS_PATH=REGISTRY_PATH+'/evidence-status';
const EVIDENCE_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/evidence(?:\/([^/]+)(?:\/(history|download|integrity-checks))?)?$/;
const EVIDENCE_UPLOAD_ROUTE=/^\/api\/registry\/systems\/[^/]+\/evidence$/;
const EVIDENCE_LIMITS={maxFileBytes:EVIDENCE_MAX_FILE_BYTES,fileTypes:EVIDENCE_FILE_TYPES.map(t=>({mediaType:t.mediaType,extensions:t.extensions,label:t.label})),malwareScanning:false,contentValidation:false};
// Never served inline: attachment only, no sniffing, no caching, no active content even if opened directly.
const sendArtifact=(res,record,content)=>{res.writeHead(200,{'Content-Type':record.mediaType.startsWith('text/')?record.mediaType+'; charset=utf-8':record.mediaType,'Content-Length':String(content.length),'Content-Disposition':attachmentDisposition(record.fileName),'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin','X-Evidence-Sha256':record.sha256,'Access-Control-Expose-Headers':'Content-Disposition, X-Evidence-Sha256'});res.end(content)};
// QUICKWIN-15: governance reviews stored in the registry database. The latest assessment is read from the
// history database just before each registry transaction (two files: not one atomic snapshot — documented).
const governanceReviewService=createGovernanceReviewService({resolveSystem:id=>registrationService.resolve(id),store:registryStore,latestAssessment:latestRegisteredAssessment,latestAssessments:max=>{if(!historyStore||!historyStore.status().available)return {ok:false};try{return {ok:true,bySystem:new Map(historyStore.latestRegistered(max).map(s=>[s.systemId,s.latest]))}}catch{return {ok:false}}},sha256Hex:text=>createHash('sha256').update(text,'utf8').digest('hex'),generateUuid:randomUUID,now:()=>new Date()});
const REVIEW_STATUS_PATH=REGISTRY_PATH+'/governance-review-status';
const REVIEW_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/governance-reviews(?:\/([^/]+)(?:\/(history|findings)(?:\/([^/]+))?)?)?$/;
// QUICKWIN-16: governance monitoring & alerting. Alerts live in the registry database; the latest assessments are
// read from the history database before AND inside the registry transaction (cross-file re-check, not an atomic
// snapshot). Periodic evaluation is a bounded timer chain inside this process only (GOVERNANCE_MONITORING_INTERVAL_SECONDS).
const monitoringService=createGovernanceMonitoringService({store:registryStore,resolveSystem:id=>registrationService.resolve(id),latestAssessments:max=>{if(!historyStore||!historyStore.status().available)return {ok:false};try{return {ok:true,bySystem:new Map(historyStore.latestRegistered(max).map(s=>[s.systemId,s.latest]))}}catch{return {ok:false}}},systemLimit:REGISTRY_CAPACITY,generateUuid:randomUUID,now:()=>new Date()});
const monitoringInterval=resolveMonitoringInterval(process.env);
if(monitoringInterval.reason&&process.env.GOVERNANCE_MONITORING_INTERVAL_SECONDS!=='0')console.error('Governance monitoring:',monitoringInterval.reason);
const monitoringScheduler=createMonitoringScheduler({evaluate:t=>monitoringService.evaluate(t),mode:monitoringInterval.mode,intervalSeconds:monitoringInterval.intervalSeconds,reason:monitoringInterval.reason,startupDelayMs:MONITORING_INTERVAL.startupDelayMs,now:()=>new Date()});
monitoringService.attachSchedule(()=>monitoringScheduler.status());
const MON_RULES_PATH='/api/governance/monitoring/rules',MON_EVAL_PATH='/api/governance/monitoring/evaluations',MON_LATEST_PATH=MON_EVAL_PATH+'/latest',ALERTS_PATH='/api/governance/alerts';
const ALERT_ROUTE=/^\/api\/governance\/alerts\/([^/]+)(?:\/(history|acknowledgments))?$/;
const SYSTEM_ALERTS_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/governance-alerts$/;
const isMonitoringPath=p=>p.startsWith('/api/governance/monitoring/')||p===ALERTS_PATH||p.startsWith(ALERTS_PATH+'/');
// Same boundary as the registry: loopback clients only (no verified identity) and JSON-only writes.
const monitoringGuard=req=>{if(!isLoopbackAddress(req.socket.remoteAddress))return ALERT_ERROR_CATALOG.LOCAL_ONLY;if(req.method==='POST'&&!/^application\/json(\s*;|$)/i.test(String(req.headers['content-type']||'')))return ALERT_ERROR_CATALOG.UNSUPPORTED_MEDIA_TYPE;return null};
const CONTROL_MAPPINGS_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/control-mappings(?:\/([^/]+)(\/history)?)?$/;
// QUICKWIN-17: model & data drift monitoring of locally registered systems (registry database, same loopback/JSON guard).
// A newly stored monitoring window runs the QUICKWIN-16 evaluation once so drift alerts use the established engine.
const driftService=createDriftMonitoringService({resolveSystem:id=>registrationService.resolve(id),store:registryStore,sha256Hex:text=>createHash('sha256').update(text,'utf8').digest('hex'),generateUuid:randomUUID,now:()=>new Date(),
 onWindowEvaluated:()=>{const o=monitoringService.evaluate('MANUAL');if(!o.ok)return {triggered:false,reason:o.error.message+' Drift alerts will update at the next successful evaluation.'};const r=o.run;return {triggered:true,runId:r.runId,outcome:r.outcome,newAlerts:r.newAlerts,recurredAlerts:r.recurredAlerts,sourceChanges:r.sourceChanges,existingActive:r.existingActive,clearedAlerts:r.clearedAlerts,coalesced:o.coalesced}}});
const DRIFT_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/drift-monitoring(?:\/(configurations|baselines|windows|evaluations)(?:\/([^/]+))?)?$/;
const DRIFT_UPLOAD_ROUTE=/^\/api\/registry\/systems\/[^/]+\/drift-monitoring\/(baselines|windows)$/;
// QUICKWIN-18: model performance & subgroup fairness monitoring (registry database, same loopback/JSON guard). A newly
// stored evaluation runs the QUICKWIN-16 evaluation once so performance / fairness alerts use the established engine.
const perfService=createPerformanceMonitoringService({resolveSystem:id=>registrationService.resolve(id),store:registryStore,sha256Hex:text=>createHash('sha256').update(text,'utf8').digest('hex'),generateUuid:randomUUID,now:()=>new Date(),
 onEvaluationRecorded:()=>{const o=monitoringService.evaluate('MANUAL');if(!o.ok)return {triggered:false,reason:o.error.message+' Performance and fairness alerts will update at the next successful evaluation.'};const r=o.run;return {triggered:true,runId:r.runId,outcome:r.outcome,newAlerts:r.newAlerts,recurredAlerts:r.recurredAlerts,sourceChanges:r.sourceChanges,existingActive:r.existingActive,clearedAlerts:r.clearedAlerts,coalesced:o.coalesced}}});
const PERF_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/performance-monitoring(?:\/(configurations|references|windows|evaluations)(?:\/([^/]+))?)?$/;
const PERF_UPLOAD_ROUTE=/^\/api\/registry\/systems\/[^/]+\/performance-monitoring\/(references|windows)$/;
const PERF_SETTINGS={limits:PERF_LIMITS,taskTypes:TASK_TYPES,defaults:{classificationThresholds:DEFAULT_CLASSIFICATION_THRESHOLDS,regressionThresholds:DEFAULT_REGRESSION_THRESHOLDS,fairnessThresholds:DEFAULT_FAIRNESS_THRESHOLDS,minimumSupport:DEFAULT_MINIMUM_SUPPORT,minimumSamples:PERF_DEFAULT_MINIMUM_SAMPLES},ranges:PERF_RANGES,labelStatement:LABEL_STATEMENT};
// QUICKWIN-19: LLM & RAG governance of RECORDED interactions (registry database, same loopback/JSON guard; no model is
// invoked and nothing is fetched). A newly stored CURRENT evaluation runs the QUICKWIN-16 evaluation once so LLM / RAG
// alerts use the established engine.
const llmService=createLlmRagGovernanceService({resolveSystem:id=>registrationService.resolve(id),store:registryStore,sha256Hex:text=>createHash('sha256').update(text,'utf8').digest('hex'),generateUuid:randomUUID,now:()=>new Date(),
 onEvaluationRecorded:()=>{const o=monitoringService.evaluate('MANUAL');if(!o.ok)return {triggered:false,reason:o.error.message+' LLM and RAG alerts will update at the next successful evaluation.'};const r=o.run;return {triggered:true,runId:r.runId,outcome:r.outcome,newAlerts:r.newAlerts,recurredAlerts:r.recurredAlerts,sourceChanges:r.sourceChanges,existingActive:r.existingActive,clearedAlerts:r.clearedAlerts,coalesced:o.coalesced}}});
const agentService=createAgentRuntimeGovernanceService({resolveSystem:id=>registrationService.resolve(id),store:registryStore,sha256Hex:text=>createHash('sha256').update(text,'utf8').digest('hex'),generateUuid:randomUUID,now:()=>new Date(),
 onEvaluationRecorded:()=>{const o=monitoringService.evaluate('MANUAL');if(!o.ok)return {triggered:false,reason:o.error.message+' Agentic runtime alerts will update at the next successful evaluation.'};const r=o.run;return {triggered:true,runId:r.runId,outcome:r.outcome,newAlerts:r.newAlerts,recurredAlerts:r.recurredAlerts,sourceChanges:r.sourceChanges,existingActive:r.existingActive,clearedAlerts:r.clearedAlerts,coalesced:o.coalesced}}});
// QUICKWIN-21: AI lineage & AI-BOM (traceability of stored records and declarations; nothing is fetched or executed).
const linService=createAiLineageService({resolveSystem:id=>registrationService.resolve(id),store:registryStore,sha256Hex:text=>createHash('sha256').update(text,'utf8').digest('hex'),generateUuid:randomUUID,now:()=>new Date(),
 latestAssessment:latestRegisteredAssessment,findAssessment:eventId=>{if(!historyStore||!historyStore.status().available)return {ok:false};try{return {ok:true,record:historyStore.findRegistered(eventId)}}catch{return {ok:false}}},
 onLineageRecorded:()=>{const o=monitoringService.evaluate('MANUAL');if(!o.ok)return {triggered:false,reason:o.error.message+' AI lineage alerts will update at the next successful evaluation.'};const r=o.run;return {triggered:true,runId:r.runId,outcome:r.outcome,newAlerts:r.newAlerts,recurredAlerts:r.recurredAlerts,sourceChanges:r.sourceChanges,existingActive:r.existingActive,clearedAlerts:r.clearedAlerts,coalesced:o.coalesced}}});
// QUICKWIN-22: third-party AI risk management (declared supplier records only; nothing is fetched, verified or approved).
const tprService=createThirdPartyRiskService({resolveSystem:id=>registrationService.resolve(id),store:registryStore,sha256Hex:text=>createHash('sha256').update(text,'utf8').digest('hex'),generateUuid:randomUUID,now:()=>new Date(),
 onThirdPartyRecorded:()=>{const o=monitoringService.evaluate('MANUAL');if(!o.ok)return {triggered:false,reason:o.error.message+' Third-party AI risk alerts will update at the next successful evaluation.'};const r=o.run;return {triggered:true,runId:r.runId,outcome:r.outcome,newAlerts:r.newAlerts,recurredAlerts:r.recurredAlerts,sourceChanges:r.sourceChanges,existingActive:r.existingActive,clearedAlerts:r.clearedAlerts,coalesced:o.coalesced}}});
const TPR_DIR_ROUTE=/^\/api\/registry\/systems\/third-party-(suppliers|concentration|questionnaire|export)(?:\/([^/]+)(?:\/(offerings|subprocessors|impact)(?:\/([^/]+))?)?)?$/;
const TPR_SYS_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/third-party-risk(?:\/(dependencies|assessments|monitoring-status|export|lineage-candidates)(?:\/([^/]+)(?:\/(revisions)(?:\/([^/]+))?)?)?)?$/;
const TPR_WRITE_ROUTE=/^\/api\/registry\/systems\/(?:third-party-|[^/]+\/third-party-risk(?:\/|$))/;
// QUICKWIN-23 regulatory crosswalks: catalog directory + per-system traceability (recorded interpretations only; nothing is fetched).
const rcwService=createRegulatoryCrosswalkService({resolveSystem:id=>registrationService.resolve(id),store:registryStore,sha256Hex:text=>createHash('sha256').update(text,'utf8').digest('hex'),generateUuid:randomUUID,now:()=>new Date(),
 onRegulatoryRecorded:()=>{const o=monitoringService.evaluate('MANUAL');if(!o.ok)return {triggered:false,reason:o.error.message+' Regulatory traceability alerts will update at the next successful evaluation.'};const r=o.run;return {triggered:true,runId:r.runId,outcome:r.outcome,newAlerts:r.newAlerts,recurredAlerts:r.recurredAlerts,sourceChanges:r.sourceChanges,existingActive:r.existingActive,clearedAlerts:r.clearedAlerts,coalesced:o.coalesced}}});
const RCW_DIR_ROUTE=/^\/api\/registry\/systems\/regulatory-catalog(?:\/(documents|editions|requirements|compare)(?:\/([^/]+)(?:\/(editions|requirements))?)?)?$/;
const RCW_SYS_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/regulatory-crosswalks(?:\/(applicability|crosswalks|compare|export)(?:\/([^/]+))?)?$/;
const RCW_WRITE_ROUTE=/^\/api\/registry\/systems\/(?:regulatory-catalog(?:\/|$)|[^/]+\/regulatory-crosswalks(?:\/|$))/;
// QUICKWIN-24 AI incident management: recorded incidents, triage, transitions, links, response actions and reviews (nothing is executed or sent).
const incService=createIncidentManagementService({resolveSystem:id=>registrationService.resolve(id),store:registryStore,sha256Hex:text=>createHash('sha256').update(text,'utf8').digest('hex'),now:()=>new Date(),
 onIncidentRecorded:()=>{const o=monitoringService.evaluate('MANUAL');if(!o.ok)return {triggered:false,reason:o.error.message+' Incident-management alerts will update at the next successful evaluation.'};const r=o.run;return {triggered:true,runId:r.runId,outcome:r.outcome,newAlerts:r.newAlerts,recurredAlerts:r.recurredAlerts,sourceChanges:r.sourceChanges,existingActive:r.existingActive,clearedAlerts:r.clearedAlerts,coalesced:o.coalesced}}});
const INC_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/incidents(?:\/([^/]+)(?:\/(triage|transitions|closure|links|actions|reporting-reviews|post-incident-review|timeline|link-candidates|export)(?:\/([^/]+))?)?)?$/;
const INC_WRITE_ROUTE=/^\/api\/registry\/systems\/[^/]+\/incidents(?:\/|$)/;
// QUICKWIN-25 governance operating model: declared roles, RACI, forums, schedules, sessions, outcomes, escalations and follow-up actions (enterprise-wide; nothing is authorized or sent).
const gomService=createOperatingModelService({store:registryStore,sha256Hex:text=>createHash('sha256').update(text,'utf8').digest('hex'),now:()=>new Date(),
 onRecorded:()=>{const o=monitoringService.evaluate('MANUAL');if(!o.ok)return {triggered:false,reason:o.error.message+' Operating-model alerts will update at the next successful evaluation.'};const r=o.run;return {triggered:true,runId:r.runId,outcome:r.outcome,newAlerts:r.newAlerts,recurredAlerts:r.recurredAlerts,sourceChanges:r.sourceChanges,existingActive:r.existingActive,clearedAlerts:r.clearedAlerts,coalesced:o.coalesced}}});
const GOM_PREFIX='/api/governance/operating-model';
const GOM_ROUTE=/^\/api\/governance\/operating-model(?:\/(overview|roles|assignments|forums|schedules|sessions|escalations|actions|reference-candidates|history|export)(?:\/([^/]+)(?:\/(references|outcomes))?)?)?$/;
const isOperatingModelPath=p=>p===GOM_PREFIX||p.startsWith(GOM_PREFIX+'/');
// QUICKWIN-26 unified continuous assurance: read-only aggregation of QW10–QW25 records into immutable, user-requested
// assurance snapshots (no verdict, score or certification; no source record is changed; nothing is scheduled or sent).
const caService=createContinuousAssuranceService({store:registryStore,sha256Hex:text=>createHash('sha256').update(text,'utf8').digest('hex'),now:()=>new Date(),
 latestAssessments:max=>{if(!historyStore||!historyStore.status().available)return {ok:false};try{return {ok:true,bySystem:new Map(historyStore.latestRegistered(max).map(s=>[s.systemId,s.latest]))}}catch{return {ok:false}}},
 findAssessment:eventId=>{if(!historyStore||!historyStore.status().available)return {ok:false};try{return {ok:true,record:historyStore.findRegistered(eventId)}}catch{return {ok:false}}},
 latestAssessment:latestRegisteredAssessment});
const CA_PREFIX='/api/governance/continuous-assurance';
const CA_ROUTE=/^\/api\/governance\/continuous-assurance(?:\/(checks|overview|evaluations|compare|systems|open-concerns)(?:\/([^/]+)(?:\/(observations|sources|export))?)?)?$/;
const isContinuousAssurancePath=p=>p===CA_PREFIX||p.startsWith(CA_PREFIX+'/');
const continuousAssuranceGuard=req=>{if(!isLoopbackAddress(req.socket.remoteAddress))return CA_ERROR_CATALOG.LOCAL_ONLY;if(req.method==='POST'&&!/^application\/json(\s*;|$)/i.test(String(req.headers['content-type']||'')))return CA_ERROR_CATALOG.UNSUPPORTED_MEDIA_TYPE;return null};
const operatingModelGuard=req=>{if(!isLoopbackAddress(req.socket.remoteAddress))return GOM_ERROR_CATALOG.LOCAL_ONLY;if((req.method==='POST'||req.method==='PATCH')&&!/^application\/json(\s*;|$)/i.test(String(req.headers['content-type']||'')))return GOM_ERROR_CATALOG.UNSUPPORTED_MEDIA_TYPE;return null};
const LIN_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/ai-lineage(?:\/(components|relationships|lineage|impact|snapshots|compare|monitoring-status)(?:\/([^/]+)(?:\/(export))?)?)?$/;
const LIN_WRITE_ROUTE=/^\/api\/registry\/systems\/[^/]+\/ai-lineage\//;
const LIN_SETTINGS={limits:LINEAGE_LIMITS,textLimits:LIN_TEXT_LIMITS,componentCategories:LIN_COMPONENT_CATEGORIES,relationshipTypes:LIN_RELATIONSHIP_TYPES,discoveryOnlyTypes:LIN_DISCOVERY_ONLY_TYPES,sourceSubsystems:LIN_SOURCE_SUBSYSTEMS,
 referenceStates:LIN_REFERENCE_STATES,provenanceTypes:LIN_PROVENANCE_TYPES,declarableProvenance:LIN_DECLARABLE_PROVENANCE,origins:LIN_COMPONENT_ORIGINS,referenceKinds:LIN_REFERENCE_KINDS,typeRules:LIN_TYPE_RULES,
 internalReferencePrefixes:Object.fromEntries(Object.entries(LIN_PREFIXES).map(([k,v])=>[k,{subsystem:v.subsystem,category:v.category}]))};
const AGT_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/agent-runtime(?:\/(agents|tools|policies|runs|evaluations|events|monitoring-status)(?:\/([^/]+)(?:\/(events|evaluate))?)?)?$/;
const AGT_WRITE_ROUTE=/^\/api\/registry\/systems\/[^/]+\/agent-runtime\//;
const AGT_SETTINGS={limits:AGENT_LIMITS,agentTypes:AGENT_TYPES,agentStatuses:AGENT_STATUSES,toolStatuses:TOOL_STATUSES,sensitivityLevels:SENSITIVITY_LEVELS,roles:RUN_ROLES,eventTypes:AGT_EVENT_TYPES,toolCategories:AGT_TOOL_CATEGORIES,accessClasses:AGT_ACCESS_CLASSES,
 conflictResolutions:CONFLICT_RESOLUTIONS,traceStates:AGT_TRACE_STATES,findingCategories:AGT_FINDING_CATEGORIES,outcomes:AGT_OUTCOMES,approvalStatuses:AGT_APPROVAL_STATUSES,limitKeys:AGT_LIMIT_KEYS,calculationVersion:AGT_CALCULATION_VERSION,retrospectiveLabel:RETROSPECTIVE_LABEL};
const LLM_ROUTE=/^\/api\/registry\/systems\/([^/]+)\/llm-rag-governance(?:\/(configurations|prompts|knowledge-sources|documents|snapshots|suites|evaluations|monitoring-status)(?:\/([^/]+))?)?$/;
const LLM_WRITE_ROUTE=/^\/api\/registry\/systems\/[^/]+\/llm-rag-governance\//;
const LLM_SETTINGS={limits:LLM_LIMITS,applicationTypes:APPLICATION_TYPES,testCategories:TEST_CATEGORIES,roles:EVALUATION_ROLES,checkTypes:LLM_CHECK_TYPES,metricIds:LLM_METRIC_IDS,defaults:{testThresholds:DEFAULT_TEST_THRESHOLDS,minimumCaseCoverage:DEFAULT_MINIMUM_CASE_COVERAGE},ranges:{threshold:THRESHOLD_RANGE,minimumCaseCoverage:COVERAGE_RANGE}};
const DRIFT_SETTINGS={limits:DRIFT_LIMITS,defaults:{thresholds:DEFAULT_THRESHOLDS,minimumSamples:DEFAULT_MINIMUM_SAMPLES,numericBins:DEFAULT_NUMERIC_BINS},ranges:{thresholds:THRESHOLD_RANGES,minimumSamples:MINIMUM_SAMPLES_RANGE,numericBins:NUMERIC_BINS_RANGE},featureTypes:FEATURE_TYPES};
const agentPendingStore=createInMemoryAgentPendingStore();
const agentGovernanceService=createAgentGovernanceService({getPending:agentPendingStore.getPending,setPending:agentPendingStore.setPending,generateDecisionId:()=>`DEC-${++counter}`,recordAudit:log});
const ragQueryService=createRagQueryService({getPermittedSources,generateAnswer:generateSyntheticAnswer,recordAudit:log});
const approvalStatusStore=createInMemoryApprovalStatusStore('PENDING');
const approvalGovernanceService=createApprovalGovernanceService({getApprovalStatus:approvalStatusStore.getApprovalStatus,setApprovalStatus:approvalStatusStore.setApprovalStatus,recordAudit:log});
const alertStateStore=createInMemoryAlertStateStore(false);
const monitoringGovernanceService=createMonitoringGovernanceService({getAlertRaised:alertStateStore.getAlertRaised,setAlertRaised:alertStateStore.setAlertRaised,recordAudit:log});
// QUICKWIN-06: read-only GitHub technical metadata. Fixture adapter by default; the live gh-CLI
// adapter is constructed only after explicit live authorization (githubEvidenceConfig.mjs).
const githubEvidenceConfig=resolveGithubEvidenceConfig(process.env);
const githubMetadataAdapter=githubEvidenceConfig.mode==='fixture'?createFixtureGithubAdapter({scenario:githubEvidenceConfig.scenario}):githubEvidenceConfig.mode==='live'?createGithubReadOnlyAdapter({executeGhCommand:createGithubCliExecutor()}):null;
const technicalEvidenceService=createTechnicalEvidenceService({config:githubEvidenceConfig,adapter:githubMetadataAdapter,systemExists:id=>systems.some(s=>s.id===id),associations:DEMO_REPOSITORY_ASSOCIATIONS,associationBasis:ASSOCIATION_BASIS});
// QUICKWIN-14: bounded reader for the evidence upload route only. The declared Content-Length is checked
// before anything is read and the received byte count while reading; on overflow nothing more is kept.
class BodyTooLarge extends Error {}
function boundedBody(req,limit){return new Promise((resolve,reject)=>{const declared=Number(req.headers['content-length']);if(Number.isFinite(declared)&&declared>limit)return reject(new BodyTooLarge());const chunks=[];let n=0,over=false;req.on('data',chunk=>{if(over)return;n+=chunk.length;if(n>limit){over=true;chunks.length=0;reject(new BodyTooLarge());return}chunks.push(chunk)});req.on('end',()=>{if(over)return;try{const raw=Buffer.concat(chunks,n).toString('utf8');resolve(raw?JSON.parse(raw):{})}catch(e){reject(e)}});req.on('error',reject)})}
// Refuse an oversize upload: the rest of the body is discarded (never stored) so the client can read the 413;
// a client that keeps sending beyond twice the bound is disconnected.
function refuseTooLarge(req,res,error){const cap=2*Math.max(EVIDENCE_MAX_REQUEST_BYTES,DRIFT_MAX_REQUEST_BYTES,PERF_MAX_REQUEST_BYTES,LLM_MAX_REQUEST_BYTES,AGENT_MAX_REQUEST_BYTES,LINEAGE_MAX_REQUEST_BYTES,TPR_MAX_REQUEST_BYTES,RCW_MAX_REQUEST_BYTES,INC_MAX_REQUEST_BYTES,GOM_MAX_REQUEST_BYTES);const declared=Number(req.headers['content-length']);if(Number.isFinite(declared)&&declared>cap)res.setHeader('Connection','close');else{let drained=0;req.on('data',c=>{drained+=c.length;if(drained>cap)req.socket?.destroy()})}req.resume();return send(res,error.status,{error:error.message,code:error.code})}
async function body(req){let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>8192)throw new Error('Payload too large')};return raw?JSON.parse(raw):{}}
function route(req,res,url,b){
 if(req.method==='GET'&&url.pathname==='/api/health')return send(res,200,{status:'ok',mode:'synthetic-demo',version:'0.3.0',realAuthorization:false});
 if(req.method==='GET'&&url.pathname==='/api/state')return send(res,200,{systems,evidence,audit,approvalStatus:approvalStatusStore.getApprovalStatus(),alertRaised:alertStateStore.getAlertRaised(),pending:agentPendingStore.getPending()});
 if(req.method==='GET'&&url.pathname==='/api/audit/export')return send(res,200,{warning:'Synthetic demonstration; not a compliance certification or immutable audit log',generatedAt:new Date().toISOString(),systems,evidence,audit});
 if(req.method==='POST'&&url.pathname==='/api/risk/evaluate'){
  const validation=validateRiskEvaluateRequest(b);
  if(!validation.ok)return send(res,validation.error.status,{error:validation.error.message});
  const outcome=riskEvaluationService.evaluateSystemRisk(validation.systemId);
  if(!outcome.ok&&outcome.errorCode==='HISTORY_WRITE_FAILED')return send(res,HISTORY_ERROR_CATALOG.WRITE_FAILED.status,{error:HISTORY_ERROR_CATALOG.WRITE_FAILED.message});
  if(!outcome.ok)return send(res,RISK_ERROR_CATALOG.SYSTEM_NOT_FOUND.status,{error:RISK_ERROR_CATALOG.SYSTEM_NOT_FOUND.message});
  return send(res,200,outcome.result);
 }
 if(req.method==='GET'&&url.pathname==='/api/governance/assessment-history'){
  // No verified identity in this build: read access is limited to loopback clients (plus the global origin check).
  if(!isLoopbackAddress(req.socket.remoteAddress))return send(res,HISTORY_ERROR_CATALOG.LOCAL_ONLY.status,{error:HISTORY_ERROR_CATALOG.LOCAL_ONLY.message});
  // QUICKWIN-12: a registered system id is accepted when it resolves through the registry.
  const v=validateHistoryQuery(url.searchParams,id=>systems.some(s=>s.id===id)||registrationService.resolve(id).ok);
  if(!v.ok)return send(res,v.error.status,{error:v.error.message});
  const st=historyStore?historyStore.status():null;
  if(!historyStore||!st||!st.available)return send(res,HISTORY_ERROR_CATALOG.UNAVAILABLE.status,{error:HISTORY_ERROR_CATALOG.UNAVAILABLE.message});
  let page;try{page=historyStore.list({systemId:v.systemId,limit:v.limit,before:v.before})}catch{return send(res,HISTORY_ERROR_CATALOG.UNAVAILABLE.status,{error:HISTORY_ERROR_CATALOG.UNAVAILABLE.message})}
  return send(res,200,{records:page.records,page:{limit:v.limit,returned:page.records.length,total:page.total,nextBefore:page.nextBefore},filter:{systemId:v.systemId},provenance:PROVENANCE,integrity:{unreadableRecords:st.unreadableRecords}});
 }
 if(url.pathname===REGISTRY_PATH&&req.method==='POST'){
  const o=registrationService.register(b);
  if(!o.ok)return send(res,o.error.status,{error:o.error.message,code:o.error.code,...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{})});
  return send(res,o.status,{record:o.record,replayed:o.replayed,provenance:REGISTRY_PROVENANCE});
 }
 // ---- QUICKWIN-22 third-party AI risk (declared supplier records; checked before any /systems/{id} route) ----
 {
  const dir=TPR_DIR_ROUTE.exec(url.pathname),sysR=dir?null:TPR_SYS_ROUTE.exec(url.pathname);
  if(dir||sysR){
   const E=TPR_ERROR_CATALOG;
   const fail=o=>send(res,o.error.status,{error:o.error.message,code:o.error.code,...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{}),...(o.currentRevision?{currentRevision:o.currentRevision}:{}),...(o.existingId?{existingId:o.existingId}:{}),...(o.cycle?{cycle:o.cycle}:{})});
   const notAllowed=allow=>{res.setHeader('Allow',allow);return fail({error:E.METHOD_NOT_ALLOWED})};
   const noQuery=()=>[...url.searchParams.keys()].length?fail({error:E.INVALID_INPUT,fieldErrors:{query:'Query parameters are not supported here.'}}):null;
   const meta={boundary:tprService.boundary,provenance:TPR_PROVENANCE};
   const out=(o,key)=>o.ok?send(res,o.status??200,{[key]:o[key],replayed:o.replayed,retired:o.retired,...(o.aliasAdvisories?{aliasAdvisories:o.aliasAdvisories}:{}),...(o.unresolved!==undefined?{unresolved:o.unresolved}:{}),monitoring:o.monitoring,...meta}):fail(o);
   const getItem=(o,extra)=>{if(!o.ok)return fail(o);const {ok:_ok,...rest}=o;return send(res,200,{...rest,...meta,...(extra||{})})};
   const notFound=()=>send(res,404,{error:'API route not found'});
   const sendExport=o=>{if(!o.ok)return fail(o);const bytes=Buffer.from(o.body,'utf8');
    res.writeHead(200,{'Content-Type':o.contentType,'Content-Length':String(bytes.length),'Content-Disposition':attachmentDisposition(o.fileName),'X-Content-Type-Options':'nosniff','Cache-Control':'no-store',
     'Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin','X-Third-Party-Export-Sha256':o.contentSha256,'Access-Control-Expose-Headers':'Content-Disposition, X-Third-Party-Export-Sha256'});
    res.end(bytes);return true};
   if(dir){
    const [,kind,supplierId,sub,itemId]=dir;
    if(kind!=='suppliers'){if(supplierId)return notFound();if(req.method!=='GET')return notAllowed('GET');
     if(kind==='concentration')return getItem(tprService.concentration(url.searchParams));
     if(kind==='questionnaire')return getItem(tprService.questionnaire(url.searchParams),{settings:TPR_SETTINGS});
     return sendExport(tprService.exportDirectory(url.searchParams))}
    if(!supplierId){if(req.method==='GET')return getItem(tprService.listSuppliers(url.searchParams),{settings:TPR_SETTINGS});if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;return out(tprService.registerSupplier(b),'supplier')}
    if(!sub){if(req.method==='GET'){const q=noQuery();if(q)return q;return getItem(tprService.supplierDetail(supplierId))}if(req.method!=='PATCH')return notAllowed('GET, PATCH');const q=noQuery();if(q)return q;return out(tprService.reviseSupplier(supplierId,b),'supplier')}
    if(sub==='impact'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');return getItem(tprService.impact(supplierId,url.searchParams))}
    const q=noQuery();if(q)return q;
    if(sub==='offerings'){if(!itemId){if(req.method!=='POST')return notAllowed('POST');return out(tprService.registerOffering(supplierId,b),'offering')}
     if(req.method==='GET')return getItem(tprService.offeringDetail(supplierId,itemId));if(req.method!=='PATCH')return notAllowed('GET, PATCH');return out(tprService.reviseOffering(supplierId,itemId,b),'offering')}
    if(!itemId){if(req.method!=='POST')return notAllowed('POST');return out(tprService.declareSubprocessor(supplierId,b),'subprocessor')}
    if(req.method==='GET')return getItem(tprService.subprocessorDetail(supplierId,itemId));if(req.method!=='PATCH')return notAllowed('GET, PATCH');return out(tprService.reviseSubprocessor(supplierId,itemId,b),'subprocessor');
   }
   const [,systemId,kind,itemId,sub,revision]=sysR;
   if(!kind){if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;return getItem(tprService.overview(systemId),{settings:TPR_SETTINGS})}
   if(kind==='export'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');return sendExport(tprService.exportSystem(systemId,url.searchParams))}
   if(kind==='monitoring-status'||kind==='lineage-candidates'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');if(kind==='lineage-candidates')return getItem(tprService.lineageCandidates(systemId,url.searchParams));const q=noQuery();if(q)return q;return getItem(tprService.monitoringStatus(systemId))}
   const q=noQuery();if(q)return q;
   if(kind==='dependencies'){if(sub)return notFound();
    if(!itemId){if(req.method!=='POST')return notAllowed('POST');return out(tprService.declareDependency(systemId,b),'dependency')}
    if(req.method==='GET')return getItem(tprService.dependencyDetail(systemId,itemId));if(req.method!=='PATCH')return notAllowed('GET, PATCH');return out(tprService.reviseDependency(systemId,itemId,b),'dependency')}
   if(!itemId){if(req.method!=='POST')return notAllowed('POST');return out(tprService.recordAssessment(systemId,b),'assessment')}
   if(!sub){if(req.method!=='GET')return notAllowed('GET');return getItem(tprService.assessmentDetail(systemId,itemId))}
   if(!revision){if(req.method!=='POST')return notAllowed('POST');return out(tprService.reviseAssessment(systemId,itemId,b),'assessment')}
   if(req.method!=='GET')return notAllowed('GET');return getItem(tprService.assessmentRevision(systemId,itemId,revision));
  }
 }
 // ---- QUICKWIN-23 regulatory crosswalks (recorded references, applicability and control crosswalks; checked before any /systems/{id} route) ----
 {
  const dir=RCW_DIR_ROUTE.exec(url.pathname),sysR=dir?null:RCW_SYS_ROUTE.exec(url.pathname);
  if(dir||sysR){
   const E=RCW_ERROR_CATALOG;
   const fail=o=>send(res,o.error.status,{error:o.error.message,code:o.error.code,...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{}),...(o.currentRevision?{currentRevision:o.currentRevision}:{})});
   const notAllowed=allow=>{res.setHeader('Allow',allow);return fail({error:E.METHOD_NOT_ALLOWED})};
   const noQuery=()=>[...url.searchParams.keys()].length?fail({error:E.INVALID_INPUT,fieldErrors:{query:'Query parameters are not supported here.'}}):null;
   const meta={boundary:rcwService.boundary,provenance:RCW_PROVENANCE};
   const out=(o,key)=>o.ok?send(res,o.status??200,{[key]:o[key],replayed:o.replayed,retired:o.retired,monitoring:o.monitoring,...meta}):fail(o);
   const getItem=o=>{if(!o.ok)return fail(o);const {ok:_ok,...rest}=o;return send(res,200,{...rest,...meta})};
   const notFound=()=>send(res,404,{error:'API route not found'});
   const sendExport=o=>{if(!o.ok)return fail(o);const bytes=Buffer.from(o.body,'utf8');
    res.writeHead(200,{'Content-Type':o.contentType,'Content-Length':String(bytes.length),'Content-Disposition':attachmentDisposition(o.fileName),'X-Content-Type-Options':'nosniff','Cache-Control':'no-store',
     'Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin','X-Regulatory-Crosswalk-Export-Sha256':o.contentSha256,'Access-Control-Expose-Headers':'Content-Disposition, X-Regulatory-Crosswalk-Export-Sha256'});
    res.end(bytes);return true};
   if(dir){
    const [,kind,itemId,sub]=dir;
    if(!kind){if(req.method!=='GET')return notAllowed('GET');return getItem(rcwService.catalog(url.searchParams))}
    if(kind==='compare'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');return getItem(rcwService.compare(url.searchParams))}
    const q=noQuery();if(q)return q;
    if(kind==='documents'){
     if(!itemId){if(req.method!=='POST')return notAllowed('POST');return out(rcwService.registerDocument(b),'document')}
     if(!sub){if(req.method!=='GET')return notAllowed('GET');return getItem(rcwService.document(itemId))}
     if(sub!=='editions')return notFound();if(req.method!=='POST')return notAllowed('POST');return out(rcwService.registerEdition(itemId,b),'edition')}
    if(kind==='editions'){if(!itemId||sub!=='requirements')return notFound();if(req.method!=='POST')return notAllowed('POST');return out(rcwService.registerRequirement(itemId,b),'requirement')}
    if(!itemId||sub)return notFound();
    if(req.method==='GET')return getItem(rcwService.requirement(itemId));if(req.method!=='PATCH')return notAllowed('GET, PATCH');return out(rcwService.reviseRequirement(itemId,b),'requirement');
   }
   const [,systemId,kind,itemId]=sysR;
   if(!kind){if(req.method!=='GET')return notAllowed('GET');return getItem(rcwService.overview(systemId,url.searchParams))}
   if(kind==='export'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');return sendExport(rcwService.exportSystem(systemId,url.searchParams))}
   if(kind==='compare'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');return getItem(rcwService.compare(url.searchParams,systemId))}
   const q=noQuery();if(q)return q;
   if(kind==='applicability'){
    if(!itemId){if(req.method!=='POST')return notAllowed('POST');return out(rcwService.recordApplicability(systemId,b),'applicability')}
    if(req.method==='GET')return getItem(rcwService.applicabilityDetail(systemId,itemId));if(req.method!=='PATCH')return notAllowed('GET, PATCH');return out(rcwService.reviseApplicability(systemId,itemId,b),'applicability')}
   if(!itemId){if(req.method!=='POST')return notAllowed('POST');return out(rcwService.recordCrosswalk(systemId,b),'crosswalk')}
   if(req.method==='GET')return getItem(rcwService.crosswalkDetail(systemId,itemId));if(req.method!=='PATCH')return notAllowed('GET, PATCH');return out(rcwService.reviseCrosswalk(systemId,itemId,b),'crosswalk');
  }
 }
 // ---- QUICKWIN-26 unified continuous assurance (read-only aggregation; immutable snapshots; no source record is changed) ----
 if(isContinuousAssurancePath(url.pathname)){
  const E=CA_ERROR_CATALOG;
  const fail=o=>send(res,o.error.status,{error:o.error.message,code:o.error.code,...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{}),...(o.currentLatestEvaluationId!==undefined?{currentLatestEvaluationId:o.currentLatestEvaluationId}:{})});
  const notAllowed=allow=>{res.setHeader('Allow',allow);return fail({error:E.METHOD_NOT_ALLOWED})};
  const out=o=>{if(!o.ok)return fail(o);const {ok:_ok,status,...rest}=o;return send(res,status??200,rest)};
  const notFound=()=>send(res,404,{error:'API route not found'});
  const noQuery=()=>[...url.searchParams.keys()].length?fail({error:E.INVALID_INPUT,fieldErrors:{query:'Query parameters are not supported here.'}}):null;
  const sendExport=o=>{if(!o.ok)return fail(o);const bytes=Buffer.from(o.body,'utf8');
   res.writeHead(200,{'Content-Type':o.contentType,'Content-Length':String(bytes.length),'Content-Disposition':attachmentDisposition(o.fileName),'X-Content-Type-Options':'nosniff','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin','X-Continuous-Assurance-Export-Sha256':o.contentSha256,'Access-Control-Expose-Headers':'Content-Disposition, X-Continuous-Assurance-Export-Sha256'});
   res.end(bytes);return true};
  const m=CA_ROUTE.exec(url.pathname);
  if(!m||!m[1])return notFound();
  const [,resource,itemId,sub]=m;
  if(resource==='checks'||resource==='overview'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;return out(resource==='checks'?caService.checks():caService.overview())}
  if(resource==='open-concerns'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');return out(caService.openConcerns(url.searchParams))}
  if(resource==='compare'){
   if(itemId&&itemId!=='export'||sub)return notFound();if(req.method!=='GET')return notAllowed('GET');
   return itemId==='export'?sendExport(caService.exportComparison(url.searchParams)):out(caService.compare(url.searchParams));
  }
  if(resource==='systems'){if(!itemId||sub)return notFound();if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;return out(caService.system(decodeURIComponent(itemId)))}
  if(!itemId){if(req.method==='GET')return out(caService.listEvaluations(url.searchParams));if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;return out(caService.evaluate(b))}
  if(req.method!=='GET')return notAllowed('GET');
  const id=decodeURIComponent(itemId);
  if(!sub){const q=noQuery();if(q)return q;return out(caService.evaluationDetail(id))}
  if(sub==='observations')return out(caService.observations(id,url.searchParams));
  if(sub==='sources')return out(caService.sources(id,url.searchParams));
  return sendExport(caService.exportEvaluation(id,url.searchParams));
 }
 // ---- QUICKWIN-25 governance operating model (enterprise-wide accountability records; no authorization, no notification) ----
 if(isOperatingModelPath(url.pathname)){
  const E=GOM_ERROR_CATALOG;
  const fail=o=>send(res,o.error.status,{error:o.error.message,code:o.error.code,...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{}),...(o.currentRevision!==undefined?{currentRevision:o.currentRevision}:{}),
   ...(o.unmet?{unmet:o.unmet}:{}),...(o.allowedTransitions?{allowedTransitions:o.allowedTransitions}:{}),...(o.existingId?{existingId:o.existingId}:{})});
  const notAllowed=allow=>{res.setHeader('Allow',allow);return fail({error:E.METHOD_NOT_ALLOWED})};
  const out=o=>{if(!o.ok)return fail(o);const {ok:_ok,status,...rest}=o;return send(res,status??200,rest)};
  const getItem=o=>{if(!o.ok)return fail(o);const {ok:_ok,...rest}=o;return send(res,200,rest)};
  const notFound=()=>send(res,404,{error:'API route not found'});
  const noQuery=()=>[...url.searchParams.keys()].length?fail({error:E.INVALID_INPUT,fieldErrors:{query:'Query parameters are not supported here.'}}):null;
  const m=GOM_ROUTE.exec(url.pathname);
  if(!m||!m[1])return notFound();
  const [,resource,itemId,sub]=m;
  if(resource==='overview'||resource==='reference-candidates'||resource==='history'||resource==='export'){
   if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');
   if(resource==='overview')return getItem(gomService.overview(url.searchParams));
   if(resource==='reference-candidates')return getItem(gomService.candidates(url.searchParams));
   if(resource==='history')return getItem(gomService.history(url.searchParams));
   const o=gomService.exportModel(url.searchParams);if(!o.ok)return fail(o);const bytes=Buffer.from(o.body,'utf8');
   res.writeHead(200,{'Content-Type':o.contentType,'Content-Length':String(bytes.length),'Content-Disposition':attachmentDisposition(o.fileName),'X-Content-Type-Options':'nosniff','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin','X-Operating-Model-Export-Sha256':o.contentSha256,'Access-Control-Expose-Headers':'Content-Disposition, X-Operating-Model-Export-Sha256'});
   res.end(bytes);return true;
  }
  if(!itemId){if(req.method==='GET')return getItem(gomService.list(resource,url.searchParams));if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;return out(gomService.create(resource,b))}
  if(sub){
   if(resource!=='sessions')return notFound();if(req.method!=='POST')return notAllowed('POST');const q=noQuery();if(q)return q;
   return out(sub==='references'?gomService.addSessionReference(itemId,b):gomService.recordOutcome(itemId,b));
  }
  if(req.method==='GET')return getItem(gomService.detail(resource,itemId,url.searchParams));
  if(req.method!=='PATCH')return notAllowed('GET, PATCH');
  {const q=noQuery();if(q)return q}
  return out(gomService.revise(resource,itemId,b));
 }
 // ---- QUICKWIN-24 AI incident management (recorded incidents and responses; checked before any /systems/{id} route) ----
 {
  const m=INC_ROUTE.exec(url.pathname);
  if(m){
   const E=INC_ERROR_CATALOG;
   const fail=o=>send(res,o.error.status,{error:o.error.message,code:o.error.code,...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{}),...(o.currentRevision!==undefined?{currentRevision:o.currentRevision}:{}),
    ...(o.unmet?{unmet:o.unmet}:{}),...(o.allowedTransitions?{allowedTransitions:o.allowedTransitions}:{}),...(o.existingIncidentId?{existingIncidentId:o.existingIncidentId}:{}),
    ...(o.primarySystemId?{primarySystemId:o.primarySystemId}:{}),...(o.sourceSystemId?{sourceSystemId:o.sourceSystemId}:{})});
   const notAllowed=allow=>{res.setHeader('Allow',allow);return fail({error:E.METHOD_NOT_ALLOWED})};
   const noQuery=()=>[...url.searchParams.keys()].length?fail({error:E.INVALID_INPUT,fieldErrors:{query:'Query parameters are not supported here.'}}):null;
   const out=o=>{if(!o.ok)return fail(o);const {ok:_ok,status,...rest}=o;return send(res,status??200,rest)};
   const getItem=o=>{if(!o.ok)return fail(o);const {ok:_ok,...rest}=o;return send(res,200,rest)};
   const notFound=()=>send(res,404,{error:'API route not found'});
   const sendExport=o=>{if(!o.ok)return fail(o);const bytes=Buffer.from(o.body,'utf8');
    res.writeHead(200,{'Content-Type':o.contentType,'Content-Length':String(bytes.length),'Content-Disposition':attachmentDisposition(o.fileName),'X-Content-Type-Options':'nosniff','Cache-Control':'no-store',
     'Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin','X-Incident-Export-Sha256':o.contentSha256,'Access-Control-Expose-Headers':'Content-Disposition, X-Incident-Export-Sha256'});
    res.end(bytes);return true};
   const [,systemId,incidentId,kind,itemId]=m;
   if(!incidentId){if(req.method==='GET')return getItem(incService.list(systemId,url.searchParams));if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;return out(incService.register(systemId,b))}
   if(!kind){if(req.method!=='GET')return notAllowed('GET');return getItem(incService.detail(systemId,incidentId,url.searchParams))}
   if(kind==='export'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');return sendExport(incService.exportIncident(systemId,incidentId,url.searchParams))}
   if(kind==='timeline'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');return getItem(incService.timeline(systemId,incidentId,url.searchParams))}
   if(kind==='link-candidates'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');return getItem(incService.linkCandidates(systemId,incidentId,url.searchParams))}
   const q=noQuery();if(q)return q;
   if(kind==='actions'&&itemId){if(req.method!=='PATCH')return notAllowed('PATCH');return out(incService.reviseAction(systemId,incidentId,itemId,b))}
   if(itemId)return notFound();
   if(kind==='triage'){if(req.method!=='PATCH')return notAllowed('PATCH');return out(incService.triage(systemId,incidentId,b))}
   if(req.method!=='POST')return notAllowed('POST');
   if(kind==='transitions')return out(incService.transition(systemId,incidentId,b));
   if(kind==='closure')return out(incService.close(systemId,incidentId,b));
   if(kind==='links')return out(incService.link(systemId,incidentId,b));
   if(kind==='actions')return out(incService.recordAction(systemId,incidentId,b));
   if(kind==='reporting-reviews')return out(incService.reportingReview(systemId,incidentId,b));
   return out(incService.postReview(systemId,incidentId,b));
  }
 }
 if(url.pathname===REGISTRY_PATH&&req.method==='GET'){
  if([...url.searchParams.keys()].length)return send(res,400,{error:'This endpoint does not accept query parameters.',code:REGISTRATION_ERROR_CATALOG.INVALID_INPUT.code});
  const o=registrationService.list();
  if(!o.ok)return send(res,o.error.status,{error:o.error.message,code:o.error.code});
  return send(res,200,{records:o.records,total:o.records.length,capacity:REGISTRY_CAPACITY,provenance:REGISTRY_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
 }
 if(url.pathname===ASSESSMENT_STATUS_PATH){
  const e=REGISTERED_ASSESSMENT_ERROR_CATALOG;
  if(req.method!=='GET'){res.setHeader('Allow','GET');return send(res,e.METHOD_NOT_ALLOWED.status,{error:e.METHOD_NOT_ALLOWED.message,code:e.METHOD_NOT_ALLOWED.code})}
  if([...url.searchParams.keys()].length)return send(res,e.INVALID_INPUT.status,{error:e.INVALID_INPUT.message,code:e.INVALID_INPUT.code});
  const o=registeredAssessmentService.summary(REGISTRY_CAPACITY);
  if(!o.ok)return send(res,o.error.status,{error:o.error.message,code:o.error.code});
  return send(res,200,{statuses:o.statuses,provenance:REGISTERED_ASSESSMENT_PROVENANCE});
 }
 const assessRoute=REGISTERED_ASSESSMENT_ROUTE.exec(url.pathname);
 if(assessRoute){
  const systemId=assessRoute[1];const fail=(e,fe)=>send(res,e.status,{error:e.message,code:e.code,...(fe?{fieldErrors:fe}:{})});
  if(req.method==='GET'){
   const o=registeredAssessmentService.list(systemId,url.searchParams);
   if(!o.ok)return fail(o.error);
   return send(res,200,{systemId:o.systemId,records:o.records,page:{limit:o.limit,returned:o.records.length,total:o.total},provenance:REGISTERED_ASSESSMENT_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
  }
  if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return fail(REGISTERED_ASSESSMENT_ERROR_CATALOG.METHOD_NOT_ALLOWED)}
  if([...url.searchParams.keys()].length)return fail(REGISTERED_ASSESSMENT_ERROR_CATALOG.INVALID_INPUT);
  const o=registeredAssessmentService.assess(systemId,b);
  if(!o.ok)return fail(o.error,o.fieldErrors);
  return send(res,o.status,{assessment:o.assessment,replayed:o.replayed,provenance:REGISTERED_ASSESSMENT_PROVENANCE});
 }
 if(url.pathname===CONTROL_CATALOG_PATH){
  // Non-sensitive, server-owned illustrative catalog: read-only, origin-checked like other GET routes.
  const e=CATALOG_ERROR_CATALOG;
  if(req.method!=='GET'){res.setHeader('Allow','GET');return send(res,e.METHOD_NOT_ALLOWED.status,{error:e.METHOD_NOT_ALLOWED.message,code:e.METHOD_NOT_ALLOWED.code})}
  if([...url.searchParams.keys()].length)return send(res,e.INVALID_INPUT.status,{error:e.INVALID_INPUT.message,code:e.INVALID_INPUT.code});
  const c=controlMappingService.catalog();
  return send(res,200,{catalogVersion:c.catalogVersion,categories:c.categories,controls:c.controls,total:c.controls.length,provenance:CATALOG_PROVENANCE});
 }
 if(url.pathname===CONTROL_MAPPING_STATUS_PATH){
  const e=CONTROL_MAPPING_ERROR_CATALOG;
  if(req.method!=='GET'){res.setHeader('Allow','GET');return send(res,e.METHOD_NOT_ALLOWED.status,{error:e.METHOD_NOT_ALLOWED.message,code:e.METHOD_NOT_ALLOWED.code})}
  if([...url.searchParams.keys()].length)return send(res,e.INVALID_INPUT.status,{error:e.INVALID_INPUT.message,code:e.INVALID_INPUT.code});
  const o=controlMappingService.summary(REGISTRY_CAPACITY);
  if(!o.ok)return send(res,o.error.status,{error:o.error.message,code:o.error.code});
  return send(res,200,{statuses:o.statuses,assessmentContextAvailable:o.assessmentContextAvailable,provenance:CONTROL_MAPPING_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
 }
 const mapRoute=CONTROL_MAPPINGS_ROUTE.exec(url.pathname);
 if(mapRoute){
  const [,systemId,mappingId,hist]=mapRoute;const E=CONTROL_MAPPING_ERROR_CATALOG;
  const fail=(e,extra)=>send(res,e.status,{error:e.message,code:e.code,...(extra||{})});
  const notAllowed=allow=>{res.setHeader('Allow',allow);return fail(E.METHOD_NOT_ALLOWED)};
  if(!mappingId){
   if(req.method==='GET'){
    const o=controlMappingService.list(systemId,url.searchParams);
    if(!o.ok)return fail(o.error);
    return send(res,200,{systemId:o.systemId,system:o.system,latestAssessment:o.latestAssessment,records:o.records,total:o.records.length,provenance:CONTROL_MAPPING_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
   }
   if(req.method!=='POST')return notAllowed('GET, POST');
   if([...url.searchParams.keys()].length)return fail(E.INVALID_INPUT);
   const o=controlMappingService.create(systemId,b);
   if(!o.ok)return fail(o.error,{...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{}),...(o.mappingId?{mappingId:o.mappingId}:{})});
   return send(res,o.status,{mapping:o.mapping,event:o.event,replayed:o.replayed,provenance:CONTROL_MAPPING_PROVENANCE});
  }
  if(hist||req.method==='GET'){
   if(req.method!=='GET')return notAllowed('GET');
   // GET …/{mappingId} and GET …/{mappingId}/history return the same document: the mapping with its change history.
   const o=controlMappingService.history(systemId,mappingId,url.searchParams);
   if(!o.ok)return fail(o.error);
   return send(res,200,{systemId:o.systemId,mapping:o.mapping,latestAssessment:o.latestAssessment,events:o.events,page:{limit:o.limit,returned:o.events.length,total:o.total},provenance:CONTROL_MAPPING_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
  }
  if(req.method!=='PATCH')return notAllowed('GET, PATCH');
  if([...url.searchParams.keys()].length)return fail(E.INVALID_INPUT);
  const o=controlMappingService.update(systemId,mappingId,b);
  if(!o.ok)return fail(o.error,o.fieldErrors?{fieldErrors:o.fieldErrors}:undefined);
  return send(res,o.status,{mapping:o.mapping,event:o.event,replayed:o.replayed,provenance:CONTROL_MAPPING_PROVENANCE});
 }
 if(url.pathname===EVIDENCE_STATUS_PATH){
  const e=EVIDENCE_ERROR_CATALOG;
  if(req.method!=='GET'){res.setHeader('Allow','GET');return send(res,e.METHOD_NOT_ALLOWED.status,{error:e.METHOD_NOT_ALLOWED.message,code:e.METHOD_NOT_ALLOWED.code})}
  if([...url.searchParams.keys()].length)return send(res,e.INVALID_INPUT.status,{error:e.INVALID_INPUT.message,code:e.INVALID_INPUT.code});
  const o=evidenceService.summary(REGISTRY_CAPACITY);
  if(!o.ok)return send(res,o.error.status,{error:o.error.message,code:o.error.code});
  return send(res,200,{statuses:o.statuses,provenance:EVIDENCE_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
 }
 const evRoute=EVIDENCE_ROUTE.exec(url.pathname);
 if(evRoute){
  const [,systemId,evidenceId,sub]=evRoute;const E=EVIDENCE_ERROR_CATALOG;
  const fail=(e,fe)=>send(res,e.status,{error:e.message,code:e.code,...(fe?{fieldErrors:fe}:{})});
  const notAllowed=allow=>{res.setHeader('Allow',allow);return fail(E.METHOD_NOT_ALLOWED)};
  const doc=o=>({systemId:o.systemId,record:o.record,latestAssessment:o.latestAssessment,events:o.events,page:{limit:o.limit,returned:o.events.length,total:o.total},provenance:EVIDENCE_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
  if(!evidenceId){
   if(req.method==='GET'){
    const o=evidenceService.list(systemId,url.searchParams);
    if(!o.ok)return fail(o.error);
    return send(res,200,{systemId:o.systemId,system:o.system,latestAssessment:o.latestAssessment,records:o.records,total:o.total,limits:EVIDENCE_LIMITS,provenance:EVIDENCE_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
   }
   if(req.method!=='POST')return notAllowed('GET, POST');
   if([...url.searchParams.keys()].length)return fail(E.INVALID_INPUT);
   const o=evidenceService.create(systemId,b);
   if(!o.ok)return fail(o.error,o.fieldErrors);
   return send(res,o.status,{record:o.record,event:o.event,replayed:o.replayed,provenance:EVIDENCE_PROVENANCE});
  }
  if(sub==='download'){
   if(req.method!=='GET')return notAllowed('GET');
   if([...url.searchParams.keys()].length)return fail(E.INVALID_INPUT);
   const o=evidenceService.download(systemId,evidenceId);
   if(!o.ok)return fail(o.error);
   return sendArtifact(res,o.record,o.content);
  }
  if(sub==='integrity-checks'){
   if(req.method!=='POST')return notAllowed('POST');
   if([...url.searchParams.keys()].length)return fail(E.INVALID_INPUT);
   const o=evidenceService.checkIntegrity(systemId,evidenceId,b);
   if(!o.ok)return fail(o.error,o.fieldErrors);
   return send(res,o.status,{record:o.record,event:o.event,integrity:o.integrity,replayed:o.replayed,provenance:EVIDENCE_PROVENANCE});
  }
  if(sub==='history'||req.method==='GET'){
   if(req.method!=='GET')return notAllowed('GET');
   // GET …/{evidenceId} and GET …/{evidenceId}/history return the same document: the record with its history.
   const o=evidenceService.history(systemId,evidenceId,url.searchParams);
   if(!o.ok)return fail(o.error);
   return send(res,200,doc(o));
  }
  if(req.method!=='PATCH')return notAllowed('GET, PATCH');
  if([...url.searchParams.keys()].length)return fail(E.INVALID_INPUT);
  const o=evidenceService.update(systemId,evidenceId,b);
  if(!o.ok)return fail(o.error,o.fieldErrors);
  return send(res,o.status,{record:o.record,event:o.event,replayed:o.replayed,provenance:EVIDENCE_PROVENANCE});
 }
 if(url.pathname===REVIEW_STATUS_PATH){
  const e=GOVERNANCE_REVIEW_ERROR_CATALOG;
  if(req.method!=='GET'){res.setHeader('Allow','GET');return send(res,e.METHOD_NOT_ALLOWED.status,{error:e.METHOD_NOT_ALLOWED.message,code:e.METHOD_NOT_ALLOWED.code})}
  if([...url.searchParams.keys()].length)return send(res,e.INVALID_INPUT.status,{error:e.INVALID_INPUT.message,code:e.INVALID_INPUT.code});
  const o=governanceReviewService.summary(REGISTRY_CAPACITY);
  if(!o.ok)return send(res,o.error.status,{error:o.error.message,code:o.error.code});
  return send(res,200,{statuses:o.statuses,systemsWithoutReviews:o.systemsWithoutReviews,registeredSystems:o.registeredSystems,contextAvailable:o.contextAvailable,governanceBoundary:REVIEW_GOVERNANCE_BOUNDARY,provenance:GOVERNANCE_REVIEW_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
 }
 const reviewRoute=REVIEW_ROUTE.exec(url.pathname);
 if(reviewRoute){
  const [,systemId,reviewId,sub,findingId]=reviewRoute;const E=GOVERNANCE_REVIEW_ERROR_CATALOG;
  const fail=(e,extra)=>send(res,e.status,{error:e.message,code:e.code,...(extra||{})});
  const failWith=o=>fail(o.error,{...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{}),...(o.reviewId?{reviewId:o.reviewId}:{})});
  const notAllowed=allow=>{res.setHeader('Allow',allow);return fail(E.METHOD_NOT_ALLOWED)};
  const noQuery=()=>[...url.searchParams.keys()].length?fail(E.INVALID_INPUT):null;
  const saved=o=>send(res,o.status,{review:o.review,event:o.event,...(o.finding!==undefined?{finding:o.finding}:{}),...(o.baseline!==undefined?{baseline:o.baseline}:{}),replayed:o.replayed,governanceBoundary:REVIEW_GOVERNANCE_BOUNDARY,provenance:GOVERNANCE_REVIEW_PROVENANCE});
  if(!reviewId){
   if(req.method==='GET'){
    const o=governanceReviewService.list(systemId,url.searchParams);
    if(!o.ok)return failWith(o);
    return send(res,200,{systemId:o.systemId,system:o.system,systemRevision:o.systemRevision,currentContext:o.currentContext,contextFingerprint:o.contextFingerprint,contextAvailable:o.contextAvailable,records:o.records,total:o.total,activeReviewId:o.activeReviewId,governanceBoundary:REVIEW_GOVERNANCE_BOUNDARY,provenance:GOVERNANCE_REVIEW_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
   }
   if(req.method!=='POST')return notAllowed('GET, POST');
   const q=noQuery();if(q)return q;
   const o=governanceReviewService.create(systemId,b);
   if(!o.ok)return failWith(o);
   return saved(o);
  }
  if(sub==='history'&&findingId)return send(res,404,{error:'API route not found'});
  if(sub==='findings'){
   if(!findingId){
    if(req.method!=='POST')return notAllowed('POST');
    const q=noQuery();if(q)return q;
    const o=governanceReviewService.addFinding(systemId,reviewId,b);
    if(!o.ok)return failWith(o);
    return saved(o);
   }
   if(req.method!=='PATCH')return notAllowed('PATCH');
   const q=noQuery();if(q)return q;
   const o=governanceReviewService.updateFinding(systemId,reviewId,findingId,b);
   if(!o.ok)return failWith(o);
   return saved(o);
  }
  if(sub==='history'||req.method==='GET'){
   if(req.method!=='GET')return notAllowed('GET');
   // GET …/{reviewId} and GET …/{reviewId}/history return the same document: the review, its baselines,
   // findings, the current-context comparison and its bounded newest-first history.
   const o=governanceReviewService.detail(systemId,reviewId,url.searchParams);
   if(!o.ok)return failWith(o);
   return send(res,200,{systemId:o.systemId,system:o.system,systemRevision:o.systemRevision,review:o.review,contextStatus:o.contextStatus,contextChanges:o.contextChanges,currentContext:o.currentContext,contextFingerprint:o.contextFingerprint,originalBaseline:o.originalBaseline,currentBaseline:o.currentBaseline,baselineCount:o.baselineCount,findings:o.findings,findingCounts:o.findingCounts,events:o.events,page:{limit:o.limit,returned:o.events.length,total:o.totalEvents},governanceBoundary:REVIEW_GOVERNANCE_BOUNDARY,provenance:GOVERNANCE_REVIEW_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
  }
  if(req.method!=='PATCH')return notAllowed('GET, PATCH');
  const q=noQuery();if(q)return q;
  const o=governanceReviewService.act(systemId,reviewId,b);
  if(!o.ok)return failWith(o);
  return saved(o);
 }
 // ---- QUICKWIN-17 model & data drift monitoring ----
 const driftRoute=DRIFT_ROUTE.exec(url.pathname);
 if(driftRoute){
  const [,systemId,kind,itemId]=driftRoute;const E=DRIFT_ERROR_CATALOG;
  const fail=o=>send(res,o.error.status,{error:o.error.message,code:o.error.code,...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{}),...(o.evaluationId?{evaluationId:o.evaluationId}:{})});
  const notAllowed=allow=>{res.setHeader('Allow',allow);return fail({error:E.METHOD_NOT_ALLOWED})};
  const noQuery=()=>[...url.searchParams.keys()].length?fail({error:E.INVALID_INPUT}):null;
  const meta={boundary:driftService.boundary,performanceDrift:driftService.performanceDrift,provenance:DRIFT_PROVENANCE};
  if(!kind){
   if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;
   const o=driftService.listConfigurations(systemId);if(!o.ok)return fail(o);
   return send(res,200,{systemId:o.systemId,configurations:o.configurations,methods:driftService.methods,settings:DRIFT_SETTINGS,...meta});
  }
  if(kind==='configurations'){
   if(!itemId){
    if(req.method==='GET'){const q=noQuery();if(q)return q;const o=driftService.listConfigurations(systemId);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,configurations:o.configurations,total:o.configurations.length,...meta})}
    if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;
    const o=driftService.createConfiguration(systemId,b);if(!o.ok)return fail(o);
    return send(res,o.status,{configuration:o.configuration,replayed:o.replayed,...meta});
   }
   if(req.method==='GET'){const q=noQuery();if(q)return q;const o=driftService.configurationDetail(systemId,itemId);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,configuration:o.configuration,revisions:o.revisions,...meta})}
   if(req.method!=='PATCH')return notAllowed('GET, PATCH');const q=noQuery();if(q)return q;
   const o=driftService.updateConfiguration(systemId,itemId,b);if(!o.ok)return fail(o);
   return send(res,o.status,{configuration:o.configuration,replayed:o.replayed,...meta});
  }
  if(kind==='baselines'){
   if(!itemId){
    if(req.method==='GET'){const q=noQuery();if(q)return q;const o=driftService.listBaselines(systemId);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,baselines:o.baselines,total:o.baselines.length,...meta})}
    if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;
    const o=driftService.recordBaseline(systemId,b);if(!o.ok)return fail(o);
    return send(res,o.status,{baseline:o.baseline,replayed:o.replayed,...meta});
   }
   if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;
   const o=driftService.baselineDetail(systemId,itemId);if(!o.ok)return fail(o);
   return send(res,200,{systemId:o.systemId,baseline:o.baseline,...meta});
  }
  if(kind==='windows'&&!itemId){
   if(req.method==='GET'){const o=driftService.listEvaluations(systemId,url.searchParams);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,evaluations:o.evaluations,page:{limit:o.limit,returned:o.evaluations.length,total:o.total},...meta})}
   if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;
   const o=driftService.submitWindow(systemId,b);if(!o.ok)return fail(o);
   return send(res,o.status,{evaluation:o.evaluation,replayed:o.replayed,monitoring:o.monitoring,...meta});
  }
  if(kind==='evaluations'){
   if(req.method!=='GET')return notAllowed('GET');
   if(!itemId){const o=driftService.listEvaluations(systemId,url.searchParams);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,evaluations:o.evaluations,page:{limit:o.limit,returned:o.evaluations.length,total:o.total},...meta})}
   const q=noQuery();if(q)return q;
   const o=driftService.evaluationDetail(systemId,itemId);if(!o.ok)return fail(o);
   return send(res,200,{systemId:o.systemId,evaluation:o.evaluation,baseline:o.baseline,configurationRevision:o.configurationRevision,methods:driftService.methods,...meta});
  }
  return send(res,404,{error:'API route not found'});
 }
 // ---- QUICKWIN-18 model performance & subgroup fairness monitoring ----
 const perfRoute=PERF_ROUTE.exec(url.pathname);
 if(perfRoute){
  const [,systemId,kind,itemId]=perfRoute;const E=PERF_ERROR_CATALOG;
  const fail=o=>send(res,o.error.status,{error:o.error.message,code:o.error.code,...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{}),...(o.evaluationId?{evaluationId:o.evaluationId}:{})});
  const notAllowed=allow=>{res.setHeader('Allow',allow);return fail({error:E.METHOD_NOT_ALLOWED})};
  const noQuery=()=>[...url.searchParams.keys()].length?fail({error:E.INVALID_INPUT}):null;
  const meta={boundary:perfService.boundary,provenance:PERF_PROVENANCE};
  if(!kind){
   if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;
   const o=perfService.listConfigurations(systemId);if(!o.ok)return fail(o);
   return send(res,200,{systemId:o.systemId,configurations:o.configurations,methods:perfService.methods,settings:PERF_SETTINGS,...meta});
  }
  if(kind==='configurations'){
   if(!itemId){
    if(req.method==='GET'){const q=noQuery();if(q)return q;const o=perfService.listConfigurations(systemId);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,configurations:o.configurations,total:o.configurations.length,...meta})}
    if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;
    const o=perfService.createConfiguration(systemId,b);if(!o.ok)return fail(o);
    return send(res,o.status,{configuration:o.configuration,replayed:o.replayed,...meta});
   }
   if(req.method==='GET'){const q=noQuery();if(q)return q;const o=perfService.configurationDetail(systemId,itemId);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,configuration:o.configuration,revisions:o.revisions,...meta})}
   if(req.method!=='PATCH')return notAllowed('GET, PATCH');const q=noQuery();if(q)return q;
   const o=perfService.updateConfiguration(systemId,itemId,b);if(!o.ok)return fail(o);
   return send(res,o.status,{configuration:o.configuration,replayed:o.replayed,...meta});
  }
  if(kind==='references'){
   if(!itemId){
    if(req.method==='GET'){const q=noQuery();if(q)return q;const o=perfService.listReferences(systemId);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,references:o.references,total:o.references.length,...meta})}
    if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;
    const o=perfService.recordReference(systemId,b);if(!o.ok)return fail(o);
    return send(res,o.status,{reference:o.reference,replayed:o.replayed,...meta});
   }
   if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;
   const o=perfService.referenceDetail(systemId,itemId);if(!o.ok)return fail(o);
   return send(res,200,{systemId:o.systemId,reference:o.reference,...meta});
  }
  if(kind==='windows'&&!itemId){
   if(req.method==='GET'){const o=perfService.listEvaluations(systemId,url.searchParams);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,evaluations:o.evaluations,page:{limit:o.limit,returned:o.evaluations.length,total:o.total},...meta})}
   if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;
   const o=perfService.submitWindow(systemId,b);if(!o.ok)return fail(o);
   return send(res,o.status,{evaluation:o.evaluation,replayed:o.replayed,monitoring:o.monitoring,...meta});
  }
  if(kind==='evaluations'){
   if(req.method!=='GET')return notAllowed('GET');
   if(!itemId){const o=perfService.listEvaluations(systemId,url.searchParams);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,evaluations:o.evaluations,page:{limit:o.limit,returned:o.evaluations.length,total:o.total},...meta})}
   const q=noQuery();if(q)return q;
   const o=perfService.evaluationDetail(systemId,itemId);if(!o.ok)return fail(o);
   return send(res,200,{systemId:o.systemId,evaluation:o.evaluation,reference:o.reference,configurationRevision:o.configurationRevision,methods:perfService.methods,...meta});
  }
  return send(res,404,{error:'API route not found'});
 }
 // ---- QUICKWIN-19 LLM & RAG governance (recorded interactions only) ----
 const llmRoute=LLM_ROUTE.exec(url.pathname);
 if(llmRoute){
  const [,systemId,kind,itemId]=llmRoute;const E=LLM_ERROR_CATALOG;
  const fail=o=>send(res,o.error.status,{error:o.error.message,code:o.error.code,...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{}),...(o.evaluationId?{evaluationId:o.evaluationId}:{})});
  const notAllowed=allow=>{res.setHeader('Allow',allow);return fail({error:E.METHOD_NOT_ALLOWED})};
  const noQuery=()=>[...url.searchParams.keys()].length?fail({error:E.INVALID_INPUT}):null;
  const meta={boundary:llmService.boundary,provenance:LLM_PROVENANCE};
  const out=(o,key,extra={})=>o.ok?send(res,o.status??200,{[key]:o[key],...(o.replayed!==undefined?{replayed:o.replayed}:{}),...extra,...meta}):fail(o);
  if(!kind){
   if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;
   const o=llmService.overview(systemId);if(!o.ok)return fail(o);
   return send(res,200,{systemId:o.systemId,configurations:o.configurations,methods:llmService.methods,settings:LLM_SETTINGS,...meta});
  }
  if(kind==='monitoring-status'){
   if(itemId)return send(res,404,{error:'API route not found'});if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;
   const o=llmService.monitoringStatus(systemId);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,findings:o.findings,counts:o.counts,...meta});
  }
  if(kind==='evaluations'){
   if(!itemId){
    if(req.method==='GET'){const o=llmService.listEvaluations(systemId,url.searchParams);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,evaluations:o.evaluations,page:{limit:o.limit,returned:o.evaluations.length,total:o.total},...meta})}
    if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;
    const o=llmService.submitEvaluation(systemId,b);return out(o,'evaluation',o.ok?{monitoring:o.monitoring}:{});
   }
   if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;
   const o=llmService.evaluationDetail(systemId,itemId);if(!o.ok)return fail(o);
   return send(res,200,{systemId:o.systemId,evaluation:o.evaluation,testCases:o.testCases,reference:o.reference,comparison:o.comparison,configurationRevision:o.configurationRevision,prompt:o.prompt,lineage:o.lineage,methods:llmService.methods,...meta});
  }
  // Collections: POST creates; items: GET reads, PATCH records a new revision (never an overwrite).
  const H={configurations:{create:'createConfiguration',get:'configurationDetail',patch:'updateConfiguration',key:'configuration'},prompts:{create:'createPrompt',get:'promptDetail',patch:'revisePrompt',key:'prompt'},
   'knowledge-sources':{create:'createSource',key:'source'},documents:{create:'registerDocument',get:'documentDetail',patch:'reviseDocument',key:'document'},snapshots:{create:'createSnapshot',get:'snapshotDetail',key:'snapshot'},
   suites:{create:'createSuite',get:'suiteDetail',patch:'reviseSuite',key:'suite'}}[kind];
  if(!itemId){
   if(kind==='configurations'&&req.method==='GET'){const q=noQuery();if(q)return q;const o=llmService.overview(systemId);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,configurations:o.configurations,total:o.configurations.length,...meta})}
   if(req.method!=='POST')return notAllowed(kind==='configurations'?'GET, POST':'POST');const q=noQuery();if(q)return q;
   return out(llmService[H.create](systemId,b),H.key);
  }
  const allow=['GET',...(H.patch?['PATCH']:[])].join(', ');
  if(!H.get)return notAllowed('POST');
  if(req.method==='GET'){const q=noQuery();if(q)return q;const o=llmService[H.get](systemId,itemId);if(!o.ok)return fail(o);const {ok:_ok,...rest}=o;return send(res,200,{...rest,...meta})}
  if(req.method!=='PATCH'||!H.patch)return notAllowed(allow);const q=noQuery();if(q)return q;
  return out(llmService[H.patch](systemId,itemId,b),H.key);
 }
 // ---- QUICKWIN-20 agentic runtime governance (recorded traces only; no agent, tool or model is executed) ----
 const agtRoute=AGT_ROUTE.exec(url.pathname);
 if(agtRoute){
  const [,systemId,kind,itemId,sub]=agtRoute;const E=AGT_ERROR_CATALOG;
  const fail=o=>send(res,o.error.status,{error:o.error.message,code:o.error.code,...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{}),...(o.runId?{runId:o.runId}:{})});
  const notAllowed=allow=>{res.setHeader('Allow',allow);return fail({error:E.METHOD_NOT_ALLOWED})};
  const noQuery=()=>[...url.searchParams.keys()].length?fail({error:E.INVALID_INPUT}):null;
  const meta={boundary:agentService.boundary,provenance:AGENT_PROVENANCE};
  const out=(o,key,extra={})=>o.ok?send(res,o.status??200,{[key]:o[key],...(o.replayed!==undefined?{replayed:o.replayed}:{}),...(o.ingest?{ingest:o.ingest}:{}),...extra,...meta}):fail(o);
  const getItem=o=>{if(!o.ok)return fail(o);const {ok:_ok,...rest}=o;return send(res,200,{...rest,...meta})};
  const notFound=()=>send(res,404,{error:'API route not found'});
  if(!kind){
   if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;
   const o=agentService.overview(systemId);if(!o.ok)return fail(o);const {ok:_ok,...rest}=o;
   return send(res,200,{...rest,methods:agentService.methods,settings:AGT_SETTINGS,...meta});
  }
  if(kind==='monitoring-status'){
   if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;
   const o=agentService.monitoringStatus(systemId);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,findings:o.findings,counts:o.counts,...meta});
  }
  if(kind==='events'){if(!itemId||sub)return notFound();if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;return getItem(agentService.eventDetail(systemId,itemId))}
  if(kind==='evaluations'){
   if(sub)return notFound();if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;
   if(!itemId){const o=agentService.listEvaluations(systemId);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,evaluations:o.evaluations,total:o.total,...meta})}
   const o=agentService.evaluationDetail(systemId,itemId);if(!o.ok)return fail(o);const {ok:_ok,...rest}=o;return send(res,200,{...rest,methods:agentService.methods,...meta});
  }
  if(kind==='runs'){
   if(!itemId){
    if(req.method==='GET'){const o=agentService.listRuns(systemId,url.searchParams);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,runs:o.runs,page:{limit:o.limit,returned:o.runs.length,total:o.total},...meta})}
    if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;
    return out(agentService.createRun(systemId,b),'run');
   }
   if(sub==='events'){if(req.method!=='POST')return notAllowed('POST');const q=noQuery();if(q)return q;return out(agentService.appendEvents(systemId,itemId,b),'run')}
   if(sub==='evaluate'){if(req.method!=='POST')return notAllowed('POST');const q=noQuery();if(q)return q;const o=agentService.evaluateRun(systemId,itemId,b);return out(o,'evaluation',o.ok?{monitoring:o.monitoring}:{})}
   if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;
   return getItem(agentService.runDetail(systemId,itemId));
  }
  if(sub)return notFound();
  // Catalog collections: GET lists (from the overview), POST creates; items: GET reads, PATCH records a new revision (never an overwrite).
  const H={agents:{create:'createAgent',get:'agentDetail',patch:'reviseAgent',key:'agent',list:'agents'},tools:{create:'createTool',get:'toolDetail',patch:'reviseTool',key:'tool',list:'tools'},policies:{create:'createPolicy',get:'policyDetail',patch:'revisePolicy',key:'policy',list:'policies'}}[kind];
  if(!itemId){
   if(req.method==='GET'){const q=noQuery();if(q)return q;const o=agentService.overview(systemId);if(!o.ok)return fail(o);return send(res,200,{systemId:o.systemId,[H.list]:o[H.list],total:o[H.list].length,catalogRevision:o.catalogRevision,...meta})}
   if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;
   return out(agentService[H.create](systemId,b),H.key);
  }
  if(req.method==='GET'){const q=noQuery();if(q)return q;return getItem(agentService[H.get](systemId,itemId))}
  if(req.method!=='PATCH')return notAllowed('GET, PATCH');const q=noQuery();if(q)return q;
  return out(agentService[H.patch](systemId,itemId,b),H.key);
 }
 // ---- QUICKWIN-21 AI lineage & AI-BOM (stored records and declarations only; nothing is fetched, crawled or executed) ----
 const linRoute=LIN_ROUTE.exec(url.pathname);
 if(linRoute){
  const [,systemId,kind,itemId,sub]=linRoute;const E=LIN_ERROR_CATALOG;
  const fail=o=>send(res,o.error.status,{error:o.error.message,code:o.error.code,...(o.fieldErrors?{fieldErrors:o.fieldErrors}:{}),...(o.currentRevision?{currentRevision:o.currentRevision}:{})});
  const notAllowed=allow=>{res.setHeader('Allow',allow);return fail({error:E.METHOD_NOT_ALLOWED})};
  const noQuery=()=>[...url.searchParams.keys()].length?fail({error:E.INVALID_INPUT,fieldErrors:{query:'Query parameters are not supported here.'}}):null;
  const meta={boundary:linService.boundary,provenance:LINEAGE_PROVENANCE};
  const out=(o,key)=>o.ok?send(res,o.status??200,{[key]:o[key],replayed:o.replayed,...(o.warnings?{warnings:o.warnings}:{}),...(o.duplicateOfLatest!==undefined?{duplicateOfLatest:o.duplicateOfLatest}:{}),monitoring:o.monitoring,...meta}):fail(o);
  const getItem=o=>{if(!o.ok)return fail(o);const {ok:_ok,...rest}=o;return send(res,200,{...rest,...meta})};
  const notFound=()=>send(res,404,{error:'API route not found'});
  if(!kind){if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;const o=linService.overview(systemId);if(!o.ok)return fail(o);const {ok:_ok,...rest}=o;return send(res,200,{...rest,settings:LIN_SETTINGS})}
  if(kind==='monitoring-status'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;return getItem(linService.monitoringStatus(systemId))}
  if(kind==='lineage'||kind==='impact'||kind==='compare'){if(itemId)return notFound();if(req.method!=='GET')return notAllowed('GET');return getItem(kind==='lineage'?linService.lineage(systemId,url.searchParams):kind==='impact'?linService.impact(systemId,url.searchParams):linService.compare(systemId,url.searchParams))}
  if(kind==='components'){
   if(sub)return notFound();
   if(!itemId){if(req.method==='GET')return getItem(linService.listComponents(systemId,url.searchParams));if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;return out(linService.registerComponent(systemId,b),'component')}
   let key;try{key=decodeURIComponent(itemId)}catch{return fail({error:E.COMPONENT_NOT_FOUND})}
   if(req.method==='GET'){const q=noQuery();if(q)return q;return getItem(linService.componentDetail(systemId,key))}
   if(req.method!=='PATCH')return notAllowed('GET, PATCH');const q=noQuery();if(q)return q;return out(linService.reviseComponent(systemId,key,b),'component');
  }
  if(kind==='relationships'){
   if(sub)return notFound();
   if(!itemId){if(req.method==='GET'){const q=noQuery();if(q)return q;return getItem(linService.listRelationships(systemId))}if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;return out(linService.declareRelationship(systemId,b),'relationship')}
   if(req.method==='GET'){const q=noQuery();if(q)return q;return getItem(linService.relationshipDetail(systemId,itemId))}
   if(req.method!=='PATCH')return notAllowed('GET, PATCH');const q=noQuery();if(q)return q;return out(linService.reviseRelationship(systemId,itemId,b),'relationship');
  }
  if(kind==='snapshots'){
   if(!itemId){if(req.method==='GET'){const q=noQuery();if(q)return q;return getItem(linService.listSnapshots(systemId))}if(req.method!=='POST')return notAllowed('GET, POST');const q=noQuery();if(q)return q;return out(linService.generateSnapshot(systemId,b),'snapshot')}
   if(req.method!=='GET')return notAllowed('GET');
   if(!sub){const q=noQuery();if(q)return q;return getItem(linService.snapshotDetail(systemId,itemId))}
   const o=linService.exportSnapshot(systemId,itemId,url.searchParams);if(!o.ok)return fail(o);
   const bytes=Buffer.from(o.body,'utf8');
   res.writeHead(200,{'Content-Type':o.contentType,'Content-Length':String(bytes.length),'Content-Disposition':attachmentDisposition(o.fileName),'X-Content-Type-Options':'nosniff','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'none'; sandbox",'Cross-Origin-Resource-Policy':'same-origin','X-AI-BOM-Content-Sha256':o.contentSha256,'Access-Control-Expose-Headers':'Content-Disposition, X-AI-BOM-Content-Sha256'});
   res.end(bytes);return true;
  }
  return notFound();
 }
 // ---- QUICKWIN-16 governance monitoring & alerting ----
 {
  const E=ALERT_ERROR_CATALOG;const fail=(e,extra)=>send(res,e.status,{error:e.message,code:e.code,...(extra||{})});
  const notAllowed=allow=>{res.setHeader('Allow',allow);return fail(E.METHOD_NOT_ALLOWED)};
  const noQuery=()=>[...url.searchParams.keys()].length?fail(E.INVALID_INPUT):null;
  if(url.pathname===MON_RULES_PATH){if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;return send(res,200,monitoringService.rules())}
  if(url.pathname===MON_LATEST_PATH){if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;const o=monitoringService.latest();const {ok:_ok,...rest}=o;return send(res,200,{...rest,boundary:MONITORING_BOUNDARY,provenance:ALERT_PROVENANCE})}
  if(url.pathname===MON_EVAL_PATH){
   if(req.method!=='POST')return notAllowed('POST');const q=noQuery();if(q)return q;
   if(!validateEvaluationRequest(b).ok)return fail(E.INVALID_INPUT);
   const o=monitoringService.evaluate('MANUAL');
   if(!o.ok)return fail(o.error,o.failure?{failure:o.failure}:undefined);
   return send(res,201,{run:o.run,coalesced:o.coalesced,boundary:MONITORING_BOUNDARY,provenance:ALERT_PROVENANCE});
  }
  if(url.pathname===ALERTS_PATH){
   if(req.method!=='GET')return notAllowed('GET');
   const o=monitoringService.list(url.searchParams);if(!o.ok)return fail(o.error);
   return send(res,200,{alerts:o.alerts,total:o.total,page:{limit:o.limit,returned:o.alerts.length},filter:o.filter,counts:o.counts,boundary:MONITORING_BOUNDARY,provenance:ALERT_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
  }
  const alertRoute=ALERT_ROUTE.exec(url.pathname);
  if(alertRoute){
   const [,alertId,sub]=alertRoute;
   if(sub==='acknowledgments'){if(req.method!=='POST')return notAllowed('POST');const q=noQuery();if(q)return q;const o=monitoringService.acknowledge(alertId,b);if(!o.ok)return fail(o.error,o.fieldErrors?{fieldErrors:o.fieldErrors}:undefined);return send(res,o.status,{alert:o.alert,event:o.event,replayed:o.replayed,boundary:MONITORING_BOUNDARY,provenance:ALERT_PROVENANCE})}
   if(req.method!=='GET')return notAllowed('GET');
   // GET …/{alertId} and …/{alertId}/history return the same document: the alert, its rule and bounded newest-first history.
   const o=monitoringService.detail(alertId,url.searchParams);if(!o.ok)return fail(o.error);
   return send(res,200,{alert:o.alert,rule:o.rule,events:o.events,page:{limit:o.limit,returned:o.events.length,total:o.totalEvents},boundary:MONITORING_BOUNDARY,provenance:ALERT_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
  }
  const sysAlerts=SYSTEM_ALERTS_ROUTE.exec(url.pathname);
  if(sysAlerts){
   if(req.method!=='GET')return notAllowed('GET');const q=noQuery();if(q)return q;
   const o=monitoringService.systemAlerts(sysAlerts[1]);if(!o.ok)return fail(o.error);
   return send(res,200,{systemId:o.systemId,alerts:o.alerts,counts:o.counts,boundary:MONITORING_BOUNDARY,provenance:ALERT_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
  }
 }
 const changeRoute=REGISTRY_CHANGE_ROUTE.exec(url.pathname);
 if(changeRoute){
  const [,systemId,op]=changeRoute;const fail=(e,fe)=>send(res,e.status,{error:e.message,code:e.code,...(fe?{fieldErrors:fe}:{})});
  if(op==='history'){
   if(req.method!=='GET'){res.setHeader('Allow','GET');return fail(CHANGE_ERROR_CATALOG.METHOD_NOT_ALLOWED)}
   const o=registrationService.history(systemId,url.searchParams);
   if(!o.ok)return fail(o.error);
   return send(res,200,{systemId,record:o.record,revision:o.revision,records:o.records,page:{limit:o.limit,returned:o.records.length,total:o.total},provenance:CHANGE_HISTORY_PROVENANCE,integrity:{unreadableRecords:o.unreadableRecords}});
  }
  if(req.method!=='POST'){res.setHeader('Allow','POST');return fail(CHANGE_ERROR_CATALOG.METHOD_NOT_ALLOWED)}
  if([...url.searchParams.keys()].length)return fail(CHANGE_ERROR_CATALOG.INVALID_INPUT);
  const o=registrationService.change(systemId,op==='ownership'?'OWNERSHIP':'LIFECYCLE',b);
  if(!o.ok)return fail(o.error,o.fieldErrors);
  return send(res,o.status,{record:o.record,change:o.change,revision:o.revision,replayed:o.replayed,provenance:CHANGE_HISTORY_PROVENANCE});
 }
 if(req.method==='POST'&&url.pathname==='/api/rag/query'){
  const validation=validateRagQueryRequest(b);
  if(!validation.ok)return send(res,validation.error.status,{error:validation.error.message});
  return send(res,200,ragQueryService.evaluateQuery({query:validation.query,role:validation.role}));
 }
 if(req.method==='POST'&&url.pathname==='/api/agent/propose'){
  const validation=validateAgentProposeRequest(b);
  if(!validation.ok)return send(res,validation.error.status,{error:validation.error.message});
  return send(res,200,agentGovernanceService.proposeMockAction(validation.amount));
 }
 if(req.method==='POST'&&url.pathname==='/api/agent/resolve'){
  const resolveRequest=parseAgentResolveRequest(b);
  const outcome=agentGovernanceService.resolvePendingAction(resolveRequest);
  if(!outcome.ok){const err=AGENT_ERROR_CATALOG[outcome.rejection];return send(res,err.status,{error:err.message});}
  return send(res,200,outcome.result);
 }
 if(req.method==='POST'&&url.pathname==='/api/approval'){
  const approvalRequest=parseApprovalRequest(b);
  const outcome=approvalGovernanceService.submitApprovalReview(approvalRequest);
  if(!outcome.ok){const err=APPROVAL_ERROR_CATALOG[outcome.rejection];return send(res,err.status,{error:err.message});}
  return send(res,200,outcome.result);
 }
 if(req.method==='GET'&&(url.pathname==='/api/technical-evidence/github'||url.pathname==='/api/technical-evidence/github/status')){
  // Live (possibly private) metadata is never served to non-loopback clients: this demo has no verified identity.
  if(githubEvidenceConfig.mode==='live'&&!isLoopbackAddress(req.socket.remoteAddress)){const e=TECHNICAL_EVIDENCE_ERROR_CATALOG.LIVE_RESTRICTED;return send(res,e.status,{error:e.message})}
  if(url.pathname.endsWith('/status'))return send(res,200,technicalEvidenceService.getConnectorStatus());
  const v=validateTechnicalEvidenceQuery(url.searchParams);if(!v.ok)return send(res,v.error.status,{error:v.error.message});
  return technicalEvidenceService.getSystemTechnicalEvidence(v.systemId).then(o=>{if(!o.ok){const e=TECHNICAL_EVIDENCE_ERROR_CATALOG.UNKNOWN_SYSTEM;return send(res,e.status,{error:e.message})}return send(res,200,o.result)}).catch(()=>send(res,502,{error:'Technical evidence could not be retrieved.'}));
 }
 if(req.method==='POST'&&url.pathname==='/api/monitor/trigger'){validateMonitorTriggerRequest(b);return send(res,200,monitoringGovernanceService.triggerMonitoringReview());}
 return send(res,404,{error:'API route not found'});
}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url||'/',`http://${req.headers.host||'localhost'}`);
 if(url.pathname.startsWith('/api/')){
  const origin = req.headers.origin;
  if (origin && !allowedOrigins.has(origin)) return send(res,403,{error:'Origin not permitted'});
  if (origin) {res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin')}
  res.setHeader('Access-Control-Allow-Methods','GET,POST,PATCH,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
  if(isRegistryPath(url.pathname)){const denied=registryGuard(req);if(denied)return send(res,denied.status,{error:denied.message,code:denied.code})}
  // A refused request's body is discarded and the connection closed, so unread bytes never reach a reused connection.
  if(isOperatingModelPath(url.pathname)){const denied=operatingModelGuard(req);if(denied){res.setHeader('Connection','close');req.resume();return send(res,denied.status,{error:denied.message,code:denied.code})}}
  if(isContinuousAssurancePath(url.pathname)){const denied=continuousAssuranceGuard(req);if(denied){res.setHeader('Connection','close');req.resume();return send(res,denied.status,{error:denied.message,code:denied.code})}}
  if(req.method==='POST'&&isContinuousAssurancePath(url.pathname)){
   const E=CA_ERROR_CATALOG;let parsed;
   try{parsed=await boundedBody(req,CA_MAX_REQUEST_BYTES)}catch(e){if(e instanceof BodyTooLarge)return refuseTooLarge(req,res,E.REQUEST_TOO_LARGE);return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
   try{return route(req,res,url,parsed)}catch{return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
  }
  if(isMonitoringPath(url.pathname)){const denied=monitoringGuard(req);if(denied){res.setHeader('Connection','close');req.resume();return send(res,denied.status,{error:denied.message,code:denied.code})}}
  if(req.method==='POST'&&DRIFT_UPLOAD_ROUTE.test(url.pathname)){
   const E=DRIFT_ERROR_CATALOG;let parsed;
   try{parsed=await boundedBody(req,DRIFT_MAX_REQUEST_BYTES)}catch(e){if(e instanceof BodyTooLarge)return refuseTooLarge(req,res,E.REQUEST_TOO_LARGE);return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
   try{return route(req,res,url,parsed)}catch{return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
  }
  if(req.method==='POST'&&PERF_UPLOAD_ROUTE.test(url.pathname)){
   const E=PERF_ERROR_CATALOG;let parsed;
   try{parsed=await boundedBody(req,PERF_MAX_REQUEST_BYTES)}catch(e){if(e instanceof BodyTooLarge)return refuseTooLarge(req,res,E.REQUEST_TOO_LARGE);return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
   try{return route(req,res,url,parsed)}catch{return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
  }
  if((req.method==='POST'||req.method==='PATCH')&&LLM_WRITE_ROUTE.test(url.pathname)){
   const E=LLM_ERROR_CATALOG;let parsed;
   try{parsed=await boundedBody(req,LLM_MAX_REQUEST_BYTES)}catch(e){if(e instanceof BodyTooLarge)return refuseTooLarge(req,res,E.REQUEST_TOO_LARGE);return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
   try{return route(req,res,url,parsed)}catch{return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
  }
  if((req.method==='POST'||req.method==='PATCH')&&AGT_WRITE_ROUTE.test(url.pathname)){
   const E=AGT_ERROR_CATALOG;let parsed;
   try{parsed=await boundedBody(req,AGENT_MAX_REQUEST_BYTES)}catch(e){if(e instanceof BodyTooLarge)return refuseTooLarge(req,res,E.REQUEST_TOO_LARGE);return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
   try{return route(req,res,url,parsed)}catch{return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
  }
  if((req.method==='POST'||req.method==='PATCH')&&isOperatingModelPath(url.pathname)){
   const E=GOM_ERROR_CATALOG;let parsed;
   try{parsed=await boundedBody(req,GOM_MAX_REQUEST_BYTES)}catch(e){if(e instanceof BodyTooLarge)return refuseTooLarge(req,res,E.REQUEST_TOO_LARGE);return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
   try{return route(req,res,url,parsed)}catch{return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
  }
  if((req.method==='POST'||req.method==='PATCH')&&INC_WRITE_ROUTE.test(url.pathname)){
   const E=INC_ERROR_CATALOG;let parsed;
   try{parsed=await boundedBody(req,INC_MAX_REQUEST_BYTES)}catch(e){if(e instanceof BodyTooLarge)return refuseTooLarge(req,res,E.REQUEST_TOO_LARGE);return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
   try{return route(req,res,url,parsed)}catch{return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
  }
  if((req.method==='POST'||req.method==='PATCH')&&RCW_WRITE_ROUTE.test(url.pathname)){
   const E=RCW_ERROR_CATALOG;let parsed;
   try{parsed=await boundedBody(req,RCW_MAX_REQUEST_BYTES)}catch(e){if(e instanceof BodyTooLarge)return refuseTooLarge(req,res,E.REQUEST_TOO_LARGE);return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
   try{return route(req,res,url,parsed)}catch{return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
  }
  if((req.method==='POST'||req.method==='PATCH')&&TPR_WRITE_ROUTE.test(url.pathname)){
   const E=TPR_ERROR_CATALOG;let parsed;
   try{parsed=await boundedBody(req,TPR_MAX_REQUEST_BYTES)}catch(e){if(e instanceof BodyTooLarge)return refuseTooLarge(req,res,E.REQUEST_TOO_LARGE);return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
   try{return route(req,res,url,parsed)}catch{return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
  }
  if((req.method==='POST'||req.method==='PATCH')&&LIN_WRITE_ROUTE.test(url.pathname)){
   const E=LIN_ERROR_CATALOG;let parsed;
   try{parsed=await boundedBody(req,LINEAGE_MAX_REQUEST_BYTES)}catch(e){if(e instanceof BodyTooLarge)return refuseTooLarge(req,res,E.REQUEST_TOO_LARGE);return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
   try{return route(req,res,url,parsed)}catch{return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
  }
  if(req.method==='POST'&&EVIDENCE_UPLOAD_ROUTE.test(url.pathname)){
   const E=EVIDENCE_ERROR_CATALOG;let parsed;
   try{parsed=await boundedBody(req,EVIDENCE_MAX_REQUEST_BYTES)}catch(e){if(e instanceof BodyTooLarge)return refuseTooLarge(req,res,E.REQUEST_TOO_LARGE);return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
   try{return route(req,res,url,parsed)}catch{return send(res,400,{error:'Invalid request body',code:E.INVALID_INPUT.code})}
  }
  try{return route(req,res,url,req.method==='POST'||req.method==='PATCH'?await body(req):{})}catch{return send(res,400,{error:'Invalid request body'})}
 }
 const pathname=decodeURIComponent(url.pathname);const webroot=path.join(ROOT,'dist');
 const requested=path.resolve(webroot,`.${pathname}`);
 const target=pathname!=='/'&&requested.startsWith(webroot+path.sep)&&fs.existsSync(requested)&&fs.statSync(requested).isFile()?requested:path.join(webroot,'index.html');
 if(!fs.existsSync(target)){res.writeHead(503,{'Content-Type':'text/plain'});return res.end('Frontend not built. Run npm install && npm run build. API remains available on /api/health.')}
 const ct=target.endsWith('.html')?'text/html':target.endsWith('.css')?'text/css':target.endsWith('.js')?'text/javascript':target.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
 res.writeHead(200,{'Content-Type':ct,'X-Content-Type-Options':'nosniff'});fs.createReadStream(target).pipe(res);
});
server.listen(PORT,'0.0.0.0',()=>{console.log(`AI Trust demo available at http://localhost:${PORT}`);monitoringScheduler.start()});
// QUICKWIN-16: stop periodic evaluation and close the databases cleanly with the process.
const shutdown=()=>{monitoringScheduler.stop();server.close();try{registryStore?.close()}catch{/* already closed */}try{historyStore?.close()}catch{/* already closed */}process.exit(0)};
process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
