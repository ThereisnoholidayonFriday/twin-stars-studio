import {useEffect,useState} from 'react';
import {studioCall} from '../studioServices';
import {deliverableAssetIds} from '../deliverableAssets';
import type {Project} from '../types';
export function useDeliverableAssets(project:Project){
  const [state,setState]=useState<{projectId:string;runId?:string;run?:any;error?:string}>({projectId:project.id});
  useEffect(()=>{let live=true;const refresh=()=>{if(!project.skillRunId){setState({projectId:project.id});return;}void studioCall('runs.get',{id:project.skillRunId}).then(run=>{if(live)setState({projectId:project.id,runId:project.skillRunId,run});}).catch(()=>{if(live)setState({projectId:project.id,error:'暂时无法核对当前交付记录'});});};refresh();const unsubscribe=window.studioDesktop?.services?.onEvent(e=>{if(e.id===project.skillRunId)refresh();});const timer=setInterval(refresh,5000);return()=>{live=false;unsubscribe?.();clearInterval(timer);};},[project.id,project.skillRunId]);
  return {ids:state.projectId===project.id&&state.runId===project.skillRunId?deliverableAssetIds(state.run,project.assets):[],error:state.error};
}
