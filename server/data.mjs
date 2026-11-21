export const systems = [
 {id:'AI-001',name:'Customer Support RAG',purpose:'Answers based on governed knowledge',owner:'Maya Chen',type:'RAG Application',model:'Claude via Bedrock',risk:'Medium',status:'Approved',evidence:100},
 {id:'AI-002',name:'Claims Decision Agent',purpose:'Claims triage with a controlled mock refund action',owner:'Avery Lewis',type:'Agentic AI',model:'Claude via Bedrock',risk:'High',status:'Review',evidence:75},
 {id:'AI-003',name:'HR Screening Copilot',purpose:'Sensitive candidate assessment demonstration',owner:'Jordan Patel',type:'Generative AI',model:'Synthetic model',risk:'Critical',status:'Blocked',evidence:50}
];
export const evidence = [
 {id:'EV-102',name:'Customer Support Model Card',system:'AI-001',control:'AI-DOC-01',status:'Verified',type:'PDF'},
 {id:'EV-108',name:'RAG Source Permission Test',system:'AI-001',control:'RAG-ACL-02',status:'Verified',type:'CSV'},
 {id:'EV-115',name:'Claims Tool Authorization Results',system:'AI-002',control:'AGT-AUTH-01',status:'Review',type:'PDF'},
 {id:'EV-121',name:'HR Fairness Evaluation',system:'AI-003',control:'AI-FAIR-03',status:'Expired',type:'PDF'}
];
