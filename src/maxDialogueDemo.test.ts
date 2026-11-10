import {it,expect} from 'vitest';
import {initialDemoState,demoOptions,confirmDemoOptions,advanceDemo,makeFlowDemoProject,extendDemoSample,demoSampleLimit} from './projectFlowDemo';
import {demoSampleScope,demoArtworkScope} from './demoArtwork';
it('requires both option batches, preserves source opt in and waits for current source consent',()=>{
 let state={...initialDemoState(),step:1};expect(()=>confirmDemoOptions(state,0)).toThrow('两组');
 state={...state,optionDraft:{...demoOptions(state),step:3,answers:{...demoOptions(state).answers,source:'psd',sourceScope:'*'}}};
 state=confirmDemoOptions(state,0);expect(state.source).toBe(true);
 state={...state,step:7};state=advanceDemo(state,'tick',state.revision);expect(state.step).toBe(9);
 expect(advanceDemo(state,'tick',state.revision)).toBe(state);expect(advanceDemo(state,'source',state.revision)).toMatchObject({step:8,sourceAccepted:true});
});
it('integrated preview uses first width and all heights including explicit mobile scope, separate finals remain intact',()=>{
 const p=makeFlowDemoProject();p.workflowDemo={...initialDemoState(),step:5,sampleMode:'integrated_set',mobile:true,mobilePurpose:'手机主图',mobileSize:'750x1000'};
 const samples=demoSampleScope(p),finals=demoArtworkScope(p,['D1']);expect(samples).toHaveLength(3);expect(samples[0]).toMatchObject({width:1200,height:5400});expect(samples[0].modules).toHaveLength(4);expect(finals.map(a=>[a.width,a.height])).toEqual([[1200,1200],[1200,1600],[1200,1600],[750,1000]]);
});
it('explicit budget extension never resets sample attempts and rejects duplicate approval',()=>{
 const state={...initialDemoState(),step:5,sampleVersions:{D1:3,D2:1,D3:1}};
 const next=extendDemoSample(state,0,'D1');expect(next.sampleVersions).toEqual(state.sampleVersions);expect(demoSampleLimit(next,'D1')).toBe(4);expect(()=>extendDemoSample(next,0,'D1')).toThrow('变化');
});
