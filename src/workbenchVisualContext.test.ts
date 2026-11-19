import {createHash} from 'node:crypto';
import {verifyProjectVisualReadings} from './projectVisualReading';
import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {projectDocumentContext} from './projectDocumentContext';
import {makeProject} from './data';
import type {DocumentAsset} from './types';
it('actual Workbench context prompt includes explicit image observation separately from source text',async()=>{
 const hash='b'.repeat(64);const doc:DocumentAsset={id:'image',name:'current.png',type:'image/png',size:1,status:'attached',storageKey:'blob',visualReading:{projectId:'p',documentId:'image',sourceVersion:hash,sourceStorageKey:'blob',scope:'original-image',status:'ready',observation:'CURRENT_VISUAL_EVIDENCE_482',digest:createHash('sha256').update('CURRENT_VISUAL_EVIDENCE_482').digest('hex'),imageCount:1,readCount:1,warnings:[],updatedAt:'now',modelId:'vision'}};
 const other={...doc,id:'other',visualReading:{...doc.visualReading!,projectId:'q',documentId:'other',observation:'OTHER_PROJECT_PRIVATE_937'}};
 const project={...makeProject('p'),id:'p',documents:[doc,other]};await verifyProjectVisualReadings(project);const context=projectDocumentContext(project,'draw',[doc]);
 const source=readFileSync('src/components/Workbench.tsx','utf8');const statement=source.split(/\r?\n/).find(line=>line.includes('if (automaticMaterials) automaticMaterialPrompt'))!;
 const prompt=new Function('automaticMaterials','materialContext',"let automaticMaterialPrompt='';"+statement+';return automaticMaterialPrompt;')(context,()=> 'SOURCE_TEXT_MARKER');
 expect(prompt).toContain('CURRENT_VISUAL_EVIDENCE_482');expect(prompt).not.toContain('OTHER_PROJECT_PRIVATE_937');expect(prompt).toContain('不是已核实事实');expect(prompt).toContain('SOURCE_TEXT_MARKER');expect(source).toContain('taskPrompt += automaticMaterialPrompt;');expect(context.documents).toEqual([]);
});
