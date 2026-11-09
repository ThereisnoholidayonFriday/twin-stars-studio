import {it,expect} from 'vitest';
import { messageDocumentIds } from './composerReferences';
import { retainedCanvasUndo } from './canvasUndo';
import { editorDimension, editorFitScale, transformedSize, pixelBounds } from './editorGeometry';
import { addConversation, patchConversation, conversationProject } from './projectConversations';
import { addCanvas, patchCanvas, canvasProject } from './projectCanvases';
import { makeProject } from './data';
import type { DocumentAsset } from './types';
import { createProjectExport, validateImportedProject } from './utils';
it('uses stable document ids and refuses ambiguous legacy names',()=>{
  const docs=[{id:'one',name:'需求.pdf'},{id:'two',name:'需求.pdf'},{id:'three',name:'品牌.pdf'}] as DocumentAsset[];
  const message={id:'m',role:'user',text:'',time:'',attachments:['需求.pdf','品牌.pdf']};
  expect(messageDocumentIds(message,docs)).toEqual(['three']);
  expect(messageDocumentIds({...message,documentIds:['two']},docs)).toEqual(['two']);
  expect(messageDocumentIds({...message,documentIds:['missing']},docs)).toEqual([]);
});
it('validates imported document references and does not import undo snapshots',()=>{
  const project=makeProject('导入','fine');
  project.messages=[{id:'m',role:'user',text:'test',time:new Date().toISOString(),documentIds:['doc']}];
  project.canvasUndo={undo:[{nodes:[],edges:[]}],redo:[]};
  const exported=createProjectExport(project);
  expect(validateImportedProject(exported).canvasUndo).toBeUndefined();
  const malformed=structuredClone(exported);Object.assign(malformed.project.messages[0],{documentIds:'doc'});
  expect(()=>validateImportedProject(malformed)).toThrow();
});
it('retains draft references and edit restoration in the correct conversation after serialization',()=>{
  let project=addConversation(makeProject('测试', 'fine'),'child','子对话');
  const composerSession={documentIds:['doc'],editingMessageId:'message',beforeEdit:{text:'草稿',images:['image'],documents:['original']}};
  project=patchConversation(project,'child',{composerSession});
  project=JSON.parse(JSON.stringify(project));
  expect(conversationProject(project,'child').composerSession).toEqual(composerSession);
  expect(conversationProject(project,project.id+'-chat').composerSession).toBeUndefined();
});
it('retains bounded undo and redo for the correct canvas after reopening',()=>{
  let project=addCanvas(makeProject('测试', 'fine'),'child-canvas','分画布');
  const canvasUndo=retainedCanvasUndo({undo:Array.from({length:40},()=>({nodes:[],edges:[]})),redo:[{nodes:[],edges:[]}]});
  expect(canvasUndo.undo).toHaveLength(30);
  project=JSON.parse(JSON.stringify(patchCanvas(project,'child-canvas',{canvasUndo})));
  expect(canvasProject(project,'child-canvas').canvasUndo).toEqual(canvasUndo);
  expect(canvasProject(project,project.canvases![0].id).canvasUndo).toBeUndefined();
});
it('handles negative transform scales and keeps a large canvas fitted in a small viewport',()=>{
  expect(editorDimension(20000)).toBe(20000);expect(editorDimension(-10)).toBe(1024);
  expect(transformedSize(100,-2,8)).toBe(200);expect(transformedSize(100,NaN,8)).toBe(100);
  expect(editorFitScale(16000,16000,400,400,1)*16000).toBeLessThanOrEqual(328);
  expect(pixelBounds({x:-10.5,y:-4.25,width:30,height:20})).toEqual({left:-11,top:-5,width:31,height:21});
});
